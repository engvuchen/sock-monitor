import { isHolidayMarketStatus, isMarketOpen, marketCodeOf, marketDateOf, type MarketCode } from '../shared/marketHours'
import type { AlertEvent, AlertRules, AppSettings, MonitorSnapshot, StockQuote } from '../shared/types'
import { validateRules, validateSettings } from '../shared/settings'
import { createAlert } from './alertEvents'
import { Antigravity, messageOf } from './antigravity'
import { evaluateQuoteBatch } from './quoteBatch'
import { RefreshScheduler } from './refreshScheduler'
import { ResearchQueue } from './researchQueue'
import { Store } from './store'
import { normalizeSymbol, XueqiuClient } from './xueqiu'

export class MonitorService {
  private quotes: Record<string, StockQuote> = {}
  private readonly holidayDates: Partial<Record<MarketCode, string>> = {}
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
      (force) => this.poll(force),
      () => this.delayMs(),
      () => this.emit(),
    )
  }

  snapshot(): MonitorSnapshot {
    const offHours = this.isOffHours(Date.now())
    const missingError = this.missingQuotes.length
      ? `雪球未返回有效行情：${this.missingQuotes.join('、')}。请核对代码或稍后刷新。`
      : null
    return {
      ...this.store.current, offHours, quotes: { ...this.quotes }, missingQuotes: [...this.missingQuotes],
      refreshing: this.scheduler.refreshing, lastUpdatedAt: this.lastUpdatedAt, error: this.error ?? missingError,
    }
  }

  start() {
    if (!this.store.current.paused) void this.refresh(false)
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
    const { stocks, trends, samples, settings } = this.store.current
    const remainingTrends = { ...trends }
    const remainingSamples = { ...samples }
    delete remainingTrends[symbol]
    delete remainingSamples[symbol]
    this.store.update({
      stocks: stocks.filter((stock) => stock.symbol !== symbol), trends: remainingTrends,
      samples: remainingSamples,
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
    const previous = this.store.current.settings
    const refreshNeeded = settings.manualCookie !== previous.manualCookie || settings.skipOffHours !== previous.skipOffHours
    this.store.update({ settings })
    this.emit()
    if (refreshNeeded && !this.store.current.paused) this.scheduler.requestFreshData()
    else this.scheduler.schedule()
  }

  setPaused(paused: boolean) {
    this.store.update({ paused })
    this.emit()
    if (paused) this.scheduler.schedule()
    else this.scheduler.requestFreshData()
  }

  refresh(force = true) {
    return this.scheduler.refresh(force)
  }

  research(symbol: string) {
    this.requireStock(symbol)
    const quote = this.quotes[symbol]
    if (!quote) throw new Error('这只股票还没有可用行情，请刷新后再试。')
    const alert = createAlert(quote, {
      kind: 'manual', changePercent: quote.percent, threshold: null, referencePrice: quote.lastClose,
      trend: this.store.current.trends[symbol] ?? null,
    })
    this.store.update({ alerts: [alert, ...this.store.current.alerts] })
    this.emit()
    this.researchQueue.start(alert)
    return alert.id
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

  private isMarketActive(market: MarketCode, now: number) {
    return isMarketOpen(market, now) && this.holidayDates[market] !== marketDateOf(market, now)
  }

  private pollingSymbols(force: boolean, now: number) {
    const { stocks, settings } = this.store.current
    return stocks
      .filter(({ symbol }) => force || !settings.skipOffHours || !this.quotes[symbol] || this.isMarketActive(marketCodeOf(symbol), now))
      .map(({ symbol }) => symbol)
  }

  private isOffHours(now = Date.now()) {
    const { paused, settings, stocks } = this.store.current
    return !paused && settings.skipOffHours && stocks.length > 0 &&
      stocks.every(({ symbol }) => !this.isMarketActive(marketCodeOf(symbol), now))
  }

  private delayMs() {
    const { paused, settings } = this.store.current
    if (paused) return null
    if (this.isOffHours() || (settings.skipOffHours && !this.pollingSymbols(false, Date.now()).length)) return 60_000
    return settings.pollSeconds * 1000
  }

  private updateHolidayDates(incoming: StockQuote[], now: number) {
    const holidays = new Map<MarketCode, boolean>()
    for (const quote of incoming) {
      const market = marketCodeOf(quote.symbol)
      holidays.set(market, holidays.get(market) !== false && isHolidayMarketStatus(quote.marketStatus))
    }
    for (const [market, holiday] of holidays) {
      if (!holiday) delete this.holidayDates[market]
      else if (isMarketOpen(market, now)) this.holidayDates[market] = marketDateOf(market, now)
    }
  }

  private async poll(force: boolean) {
    const requested = this.pollingSymbols(force, Date.now())
    if (!requested.length) return
    const { settings } = this.store.current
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
      this.updateHolidayDates(incoming, now)
      const { quotes, trends, samples, changed, signals, missing, received } = evaluateQuoteBatch(
        requested, incoming, this.snapshot(), now,
        (symbol) => !this.store.current.settings.skipOffHours || this.isMarketActive(marketCodeOf(symbol), now),
      )
      this.quotes = quotes
      this.missingQuotes = missing
      const created = signals.map(({ quote, signal }) => ({ ...createAlert(quote, signal), unread: true }))
      if (changed) this.store.update({ trends, samples, alerts: [...created, ...this.store.current.alerts] })
      if (received) this.lastUpdatedAt = now
      this.error = null
      for (const alert of created) this.researchQueue.start(alert)
    } catch (error) {
      this.error = `行情更新失败。${messageOf(error)}`
    }
  }

  private requireStock(symbol: string) {
    if (!this.store.current.stocks.some((item) => item.symbol === symbol)) throw new Error('这只股票已不在自选股中。')
  }

  private emit() {
    if (!this.scheduler.isStopped) this.publish(this.snapshot())
  }
}
