import type { AlertSignal, MonitorSnapshot, StockQuote } from '../shared/types'
import { AlertEngine, tradingDay } from './alertEngine'

const MAX_PRICE_SAMPLES = 240

export function evaluateQuoteBatch(
  requested: string[],
  incoming: StockQuote[],
  current: MonitorSnapshot,
  now: number,
  canAlert: (symbol: string) => boolean = () => true,
) {
  const requestedSymbols = new Set(requested)
  const fresh = new Map(incoming.map((quote) => [quote.symbol, quote]))
  const engine = new AlertEngine(current.trends)
  const quotes = { ...current.quotes }
  const samples = { ...current.samples }
  const signals: { quote: StockQuote, signal: AlertSignal }[] = []
  const missing: string[] = []
  let received = false

  // 请求期间可能增删自选股，只对仍在列表中的已请求股票报告缺失。
  for (const stock of current.stocks) {
    const { symbol } = stock
    const quote = fresh.get(symbol)
    if (!quote || quotes[symbol]?.timestamp > quote.timestamp) {
      if (requestedSymbols.has(symbol)) missing.push(symbol)
      continue
    }
    received = true
    quotes[symbol] = quote

    // 采样跟随行情交易日，独立于预警暂停状态和本机日期。
    const day = tradingDay(quote)
    const existing = samples[symbol]
    const point = { timestamp: quote.timestamp, price: quote.current }
    if (!existing || day > existing.tradingDay) {
      samples[symbol] = { tradingDay: day, points: [point] }
    } else if (day === existing.tradingDay && quote.timestamp > existing.points[existing.points.length - 1].timestamp) {
      samples[symbol] = { tradingDay: day, points: [...existing.points, point].slice(-MAX_PRICE_SAMPLES) }
    }

    if (current.paused || !canAlert(symbol)) continue
    const signal = engine.evaluate(quote, { ...current.settings.rules, ...stock.rules }, now)
    if (signal) signals.push({ quote, signal })
  }

  const trends = engine.snapshot()
  const changed = current.stocks.some(({ symbol }) =>
    trends[symbol] !== current.trends[symbol] || samples[symbol] !== current.samples[symbol])
  return { quotes, trends, samples, changed, signals, missing, received }
}
