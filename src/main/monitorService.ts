import type { AlertEvent, AlertRules, AppSettings, MonitorSnapshot, StockQuote } from '../shared/types'
import { validateRules, validateSettings } from '../shared/settings'
import { createAlert, simulateAlert } from './alertEvents'
import { Antigravity, messageOf } from './antigravity'
import { evaluateQuoteBatch } from './quoteBatch'
import { RefreshScheduler } from './refreshScheduler'
import { ResearchQueue } from './researchQueue'
import { Store } from './store'
import { normalizeSymbol, XueqiuClient } from './xueqiu'

export class MonitorService {
  private quotes: Record<string, StockQuote> = {}
  private missingQuotes: string[] = []
  private lastUpdatedAt: number | null = null
  private error: string | null = null
  private readonly scheduler: RefreshScheduler
  private readonly researchQueue: ResearchQueue

  constructor(
    private readonly store: Store,
    private readonly market: XueqiuClient,
    ai: Antigravity,
    private readonly publish: (snapshot: MonitorSnapshot) => void,
    notify: (alert: AlertEvent) => void,
  ) {
    this.researchQueue = new ResearchQueue(store, ai, notify, (error) => {
      if (error) this.error = error
      this.emit()
    })
    this.scheduler = new RefreshScheduler(
      () => this.poll(),
      () => store.current.paused ? null : store.current.settings.pollSeconds * 1000,
      () => this.emit(),
    )
  }

  snapshot(): MonitorSnapshot {
    const missingError = this.missingQuotes.length
      ? `雪球未返回有效行情：${this.missingQuotes.join('、')}。请核对代码或稍后刷新。`
      : null
    return {
      ...this.store.current, quotes: { ...this.quotes }, missingQuotes: [...this.missingQuotes],
      refreshing: this.scheduler.refreshing, lastUpdatedAt: this.lastUpdatedAt, error: this.error ?? missingError,
    }
  }

  start() {
    if (!this.store.current.paused) void this.refresh()
  }

  stop() {
    this.scheduler.stop()
    this.researchQueue.stop()
  }

  addStock(input: string) {
    const symbol = normalizeSymbol(input)
    const { stocks } = this.store.current
    if (stocks.some((stock) => stock.symbol === symbol)) throw new Error(`${symbol} 已在自选股中。`)
    if (stocks.length >= 200) throw new Error('自选股最多支持 200 只。')
    this.store.update({ stocks: [...stocks, { symbol, rules: {} }] })
    this.emit()
    this.scheduler.requestFreshData()
  }

  removeStock(symbol: string) {
    const { stocks, trends, settings } = this.store.current
    const remainingTrends = { ...trends }
    delete remainingTrends[symbol]
    this.store.update({
      stocks: stocks.filter((stock) => stock.symbol !== symbol), trends: remainingTrends,
      settings: settings.traySymbol === symbol ? { ...settings, traySymbol: '' } : settings,
    })
    delete this.quotes[symbol]
    this.missingQuotes = this.missingQuotes.filter((item) => item !== symbol)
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
    if (cookieChanged && !this.store.current.paused) this.scheduler.requestFreshData()
    else this.scheduler.schedule()
  }

  setPaused(paused: boolean) {
    this.store.update({ paused })
    this.emit()
    if (paused) this.scheduler.schedule()
    else this.scheduler.requestFreshData()
  }

  refresh() {
    return this.scheduler.refresh()
  }

  research(symbol: string, simulated: boolean) {
    const stock = this.requireStock(symbol)
    const quote = this.quotes[symbol]
    if (simulated) {
      const rules = { ...this.store.current.settings.rules, ...stock.rules }
      return this.record(simulateAlert(symbol, quote, rules))
    }
    if (!quote) throw new Error('这只股票还没有可用行情，请刷新后再试。')
    return this.record(createAlert(quote, {
      kind: 'manual', changePercent: quote.percent, threshold: null, referencePrice: quote.lastClose,
      trend: this.store.current.trends[symbol] ?? null,
    }, false))
  }

  markRead(id: string) {
    const { alerts } = this.store.current
    const alert = alerts.find((item) => item.id === id)
    if (!alert?.unread) return
    this.store.update({ alerts: alerts.map((item) => item === alert ? { ...item, unread: false } : item) })
    this.emit()
  }

  retryResearch(id: string) {
    this.researchQueue.retry(id)
  }

  private async poll() {
    const { stocks, settings } = this.store.current
    if (!stocks.length) return
    const requested = stocks.map((stock) => stock.symbol)
    let incoming: StockQuote[]
    try {
      incoming = await this.market.quotes(requested, settings.manualCookie)
    } catch (error) {
      const remaining = new Set(this.store.current.stocks.map((stock) => stock.symbol))
      this.missingQuotes = requested.filter((symbol) => remaining.has(symbol))
      this.error = `行情更新失败。${messageOf(error)}`
      return
    }
    if (this.scheduler.isStopped) return
    try {
      const now = Date.now()
      const { quotes, trends, changed, signals, missing, received } = evaluateQuoteBatch(requested, incoming, this.snapshot(), now)
      this.quotes = quotes
      this.missingQuotes = missing
      const created = signals.map(({ quote, signal }) => ({ ...createAlert(quote, signal, false), unread: true }))
      if (changed) this.store.update({ trends, alerts: [...created, ...this.store.current.alerts] })
      if (received) this.lastUpdatedAt = now
      this.error = null
      for (const alert of created) this.researchQueue.start(alert)
    } catch (error) {
      this.error = `行情更新失败。${messageOf(error)}`
    }
  }

  private record(alert: AlertEvent) {
    this.store.update({ alerts: [alert, ...this.store.current.alerts] })
    this.emit()
    this.researchQueue.start(alert)
    return alert.id
  }

  private requireStock(symbol: string) {
    const stock = this.store.current.stocks.find((item) => item.symbol === symbol)
    if (!stock) throw new Error('这只股票已不在自选股中。')
    return stock
  }

  private emit() {
    if (!this.scheduler.isStopped) this.publish(this.snapshot())
  }
}
