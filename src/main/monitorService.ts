import { randomUUID } from 'node:crypto'
import type { AlertEvent, AlertRules, AlertSignal, AppSettings, MonitorSnapshot, StockQuote } from '../shared/types'
import { validateRules, validateSettings } from '../shared/settings'
import { AlertEngine } from './alertEngine'
import { Antigravity, messageOf } from './antigravity'
import { Store } from './store'
import { normalizeSymbol, XueqiuClient } from './xueqiu'

export class MonitorService {
  private engine: AlertEngine
  private quotes: Record<string, StockQuote> = {}
  private lastUpdatedAt: number | null = null
  private error: string | null = null
  private timer?: ReturnType<typeof setTimeout>
  private activeRefresh?: Promise<void>
  private researchQueue = Promise.resolve()
  private refreshQueued = false
  private stopped = false

  constructor(
    private readonly store: Store,
    private readonly market: XueqiuClient,
    private readonly ai: Antigravity,
    private readonly publish: (snapshot: MonitorSnapshot) => void,
    private readonly notify: (alert: AlertEvent) => void,
  ) {
    this.engine = new AlertEngine(store.current.trends)
  }

  snapshot(): MonitorSnapshot {
    return { ...this.store.current, quotes: { ...this.quotes }, refreshing: Boolean(this.activeRefresh), lastUpdatedAt: this.lastUpdatedAt, error: this.error }
  }

  start() {
    if (!this.store.current.paused) void this.refresh()
  }

  stop() {
    this.stopped = true
    clearTimeout(this.timer)
  }

  addStock(input: string) {
    const symbol = normalizeSymbol(input)
    const { stocks } = this.store.current
    if (stocks.some((stock) => stock.symbol === symbol)) throw new Error(`${symbol} 已在自选股中。`)
    if (stocks.length >= 200) throw new Error('自选股最多支持 200 只。')
    this.store.update({ stocks: [...stocks, { symbol, rules: {} }] })
    this.emit()
    if (this.activeRefresh) this.refreshQueued = true
    else void this.refresh()
  }

  removeStock(symbol: string) {
    const { stocks, trends } = this.store.current
    const remainingTrends = { ...trends }
    delete remainingTrends[symbol]
    this.store.update({ stocks: stocks.filter((stock) => stock.symbol !== symbol), trends: remainingTrends })
    this.engine.remove(symbol)
    delete this.quotes[symbol]
    if (!this.store.current.stocks.length) this.error = null
    this.emit()
  }

  updateRules(symbol: string, rules: Partial<AlertRules>) {
    validateRules(rules)
    this.requireStock(symbol)
    this.store.update({ stocks: this.store.current.stocks.map((stock) => stock.symbol === symbol ? { ...stock, rules } : stock) })
    this.emit()
  }

  saveSettings(settings: AppSettings) {
    validateSettings(settings)
    const cookieChanged = settings.manualCookie !== this.store.current.settings.manualCookie
    this.store.update({ settings })
    this.emit()
    if (cookieChanged && !this.store.current.paused) {
      if (this.activeRefresh) this.refreshQueued = true
      else void this.refresh()
    } else if (!this.activeRefresh) {
      this.schedule()
    }
  }

  setPaused(paused: boolean) {
    this.store.update({ paused })
    clearTimeout(this.timer)
    this.emit()
    if (!paused) {
      if (this.activeRefresh) this.refreshQueued = true
      else void this.refresh()
    }
  }

  refresh(): Promise<void> {
    if (this.activeRefresh) return this.activeRefresh
    if (this.stopped) return Promise.resolve()
    clearTimeout(this.timer)
    this.activeRefresh = this.poll().finally(() => {
      this.activeRefresh = undefined
      this.emit()
      if (this.refreshQueued) {
        this.refreshQueued = false
        void this.refresh()
      } else {
        this.schedule()
      }
    })
    this.emit()
    return this.activeRefresh
  }

  research(symbol: string, simulated: boolean) {
    const stock = this.requireStock(symbol)
    const quote = this.quotes[symbol]
    if (simulated) {
      const rules = { ...this.store.current.settings.rules, ...stock.rules }
      const time = Date.now()
      const baseline = quote?.lastClose ?? 100
      const threshold = rules.dailyThreshold
      const current = baseline * (1 + threshold / 100)
      const sample: StockQuote = {
        symbol, name: quote?.name ?? symbol, current, lastClose: baseline, percent: threshold,
        change: current - baseline, timestamp: time, region: quote?.region ?? '', marketStatus: '模拟',
        open: baseline, high: Math.max(current, baseline), low: Math.min(current, baseline),
        volume: null, amount: null, turnoverRate: null, amplitude: Math.abs(threshold),
      }
      const signal = new AlertEngine().evaluate(sample, rules, time)
      if (!signal) throw new Error('模拟行情未达到配置阈值。')
      return this.record(sample, signal, true)
    }
    if (!quote) throw new Error('这只股票还没有可用行情，请刷新后再试。')
    return this.record(quote, {
      kind: 'manual', changePercent: quote.percent, threshold: null, referencePrice: quote.lastClose,
      trend: this.store.current.trends[symbol] ?? null,
    }, false)
  }

  retryResearch(id: string) {
    const existing = this.store.current.alerts.find((item) => item.id === id)
    if (!existing) throw new Error('找不到对应的异动记录。')
    if (existing.report.status === 'pending') return
    const updated: AlertEvent = { ...existing, report: { status: 'pending' } }
    this.store.update({ alerts: this.store.current.alerts.map((item) => item.id === id ? updated : item) })
    this.emit()
    this.startResearch(updated, false)
  }

  private async poll() {
    const { stocks, settings } = this.store.current
    if (!stocks.length) return
    try {
      const incoming = await this.market.quotes(stocks.map((stock) => stock.symbol), settings.manualCookie)
      if (this.stopped) return
      const { stocks: currentStocks, paused, settings: currentSettings, alerts, trends } = this.store.current
      const fresh = new Map(incoming.map((quote) => [quote.symbol, quote]))
      const created: AlertEvent[] = []
      const missing: string[] = []
      const now = Date.now()
      for (const stock of currentStocks) {
        const quote = fresh.get(stock.symbol)
        if (!quote) {
          if (stocks.some((requested) => requested.symbol === stock.symbol)) missing.push(stock.symbol)
          continue
        }
        if (this.quotes[stock.symbol]?.timestamp > quote.timestamp) continue
        this.quotes[stock.symbol] = quote
        if (paused) continue
        const signal = this.engine.evaluate(quote, { ...currentSettings.rules, ...stock.rules }, now)
        if (signal) created.push(this.createAlert(quote, signal, false))
      }
      const nextTrends = this.engine.snapshot()
      if (created.length || Object.keys(nextTrends).some((symbol) => nextTrends[symbol] !== trends[symbol])) {
        this.store.update({ trends: nextTrends, alerts: [...created, ...alerts] })
      }
      if (incoming.length) this.lastUpdatedAt = now
      this.error = missing.length ? `雪球未返回有效行情：${missing.join('、')}。请核对代码或稍后刷新。` : null
      for (const alert of created) this.startResearch(alert)
    } catch (error) {
      this.engine = new AlertEngine(this.store.current.trends)
      this.error = `行情更新失败。${messageOf(error)}`
    }
  }

  private createAlert(quote: StockQuote, signal: AlertSignal, simulated: boolean): AlertEvent {
    return { ...signal, id: randomUUID(), createdAt: Date.now(), quote, simulated, report: { status: 'pending' } }
  }

  private record(quote: StockQuote, signal: AlertSignal, simulated: boolean) {
    const alert = this.createAlert(quote, signal, simulated)
    this.store.update({ alerts: [alert, ...this.store.current.alerts] })
    this.emit()
    this.startResearch(alert)
    return alert.id
  }

  private startResearch(alert: AlertEvent, sendNotification = true) {
    const { settings } = this.store.current
    if (sendNotification && settings.notifications && alert.kind !== 'manual') this.notify(alert)
    this.researchQueue = this.researchQueue.then(async () => {
      if (this.stopped) return
      const report = await this.ai.research(alert, settings.ai).catch((error: unknown) => ({ status: 'failed' as const, error: messageOf(error) }))
      if (this.stopped) return
      this.store.update({ alerts: this.store.current.alerts.map((item) => item.id === alert.id ? { ...item, report } : item) })
      this.emit()
    }).catch((error: unknown) => {
      this.error = `调研结果保存失败。${messageOf(error)}`
      this.emit()
    })
  }

  private requireStock(symbol: string) {
    const stock = this.store.current.stocks.find((item) => item.symbol === symbol)
    if (!stock) throw new Error('这只股票已不在自选股中。')
    return stock
  }

  private schedule() {
    clearTimeout(this.timer)
    if (this.stopped || this.store.current.paused) return
    this.timer = setTimeout(() => void this.refresh(), this.store.current.settings.pollSeconds * 1000)
  }

  private emit() {
    if (!this.stopped) this.publish(this.snapshot())
  }
}
