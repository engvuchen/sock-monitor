import type { AlertSignal, MonitorSnapshot, StockQuote } from '../shared/types'
import { AlertEngine } from './alertEngine'

export function evaluateQuoteBatch(
  requested: string[],
  incoming: StockQuote[],
  current: MonitorSnapshot,
  now: number,
) {
  const requestedSymbols = new Set(requested)
  const fresh = new Map(incoming.map((quote) => [quote.symbol, quote]))
  const engine = new AlertEngine(current.trends)
  const quotes = { ...current.quotes }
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
    if (current.paused) continue
    const signal = engine.evaluate(quote, { ...current.settings.rules, ...stock.rules }, now)
    if (signal) signals.push({ quote, signal })
  }

  const trends = engine.snapshot()
  const changed = Object.keys(trends).some((symbol) => trends[symbol] !== current.trends[symbol])
  return { quotes, trends, changed, signals, missing, received }
}
