import { randomUUID } from 'node:crypto'
import type { AlertEvent, AlertRules, AlertSignal, StockQuote } from '../shared/types'
import { AlertEngine } from './alertEngine'

export function createAlert(quote: StockQuote, signal: AlertSignal, simulated: boolean): AlertEvent {
  return { ...signal, id: randomUUID(), createdAt: Date.now(), quote, simulated, report: { status: 'pending' } }
}

export function simulateAlert(symbol: string, quote: StockQuote | undefined, rules: AlertRules) {
  const time = Date.now()
  const baseline = quote?.lastClose ?? 100
  const threshold = rules.dailyDropThreshold === null ? rules.dailyRiseThreshold : -rules.dailyDropThreshold
  if (threshold === null) throw new Error('请先启用昨收下跌或上涨阈值后再模拟。')
  const current = baseline * (1 + threshold / 100)
  const sample: StockQuote = {
    symbol, name: quote?.name ?? symbol, current, lastClose: baseline, percent: threshold,
    change: current - baseline, timestamp: time, region: quote?.region ?? '', marketStatus: '模拟',
    open: baseline, high: Math.max(current, baseline), low: Math.min(current, baseline),
    volume: null, amount: null, turnoverRate: null, amplitude: Math.abs(threshold),
  }
  const signal = new AlertEngine().evaluate(sample, rules, time)
  if (!signal) throw new Error('模拟行情未达到配置阈值。')
  return createAlert(sample, signal, true)
}
