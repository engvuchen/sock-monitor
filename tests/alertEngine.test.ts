import { describe, expect, it } from 'vitest'
import { AlertEngine } from '../src/main/alertEngine'
import type { AlertRules, StockQuote } from '../src/shared/types'

const first = Date.parse('2026-12-04T01:30:00Z')
const rules: AlertRules = { dailyThreshold: -2, stepDown: 2, drawdown: null, cooldownMinutes: 0 }

function quote(current: number, timestamp: number, patch: Partial<StockQuote> = {}): StockQuote {
  return {
    symbol: 'SH601138', name: '工业富联', current, timestamp, percent: current - 100, change: current - 100,
    lastClose: 100, open: 100, high: 100, low: current, volume: null, amount: null, turnoverRate: null,
    amplitude: null, marketStatus: '交易中', region: 'CN', ...patch,
  }
}

describe('AlertEngine', () => {
  it('首次命中昨收阈值，之后以触发价为锚点续跌', () => {
    const engine = new AlertEngine()
    expect(engine.evaluate(quote(99, first), rules)).toBeNull()
    expect(engine.evaluate(quote(98, first + 1), rules)).toMatchObject({ kind: 'daily_threshold', referencePrice: 100, trend: { anchor: 98 } })
    expect(engine.evaluate(quote(97, first + 2), rules)).toBeNull()
    expect(engine.evaluate(quote(96.04, first + 3), rules)).toMatchObject({ kind: 'step_down', referencePrice: 98, trend: { anchor: 96.04 } })
    expect(engine.evaluate(quote(94, first + 4), rules)).toMatchObject({ kind: 'step_down', referencePrice: 96.04 })
  })

  it('在未命中昨收阈值时也能从已记录的阶段低点续跌', () => {
    const engine = new AlertEngine()
    const custom = { ...rules, dailyThreshold: -10 }
    expect(engine.evaluate(quote(100, first, { low: 99 }), custom)).toBeNull()
    expect(engine.evaluate(quote(97.02, first + 1), custom)).toMatchObject({ kind: 'step_down', referencePrice: 99 })
  })

  it('同一日内高点只回落告警一次，创新高后重新布防', () => {
    const engine = new AlertEngine()
    const custom = { ...rules, drawdown: 2.5, stepDown: 25 }
    expect(engine.evaluate(quote(104, first, { high: 104 }), custom)).toBeNull()
    expect(engine.evaluate(quote(101.4, first + 1, { high: 104 }), custom)).toMatchObject({ kind: 'drawdown', referencePrice: 104 })
    expect(engine.evaluate(quote(101, first + 2, { high: 104 }), custom)).toBeNull()
    expect(engine.evaluate(quote(102, first + 3, { high: 105 }), custom)).toMatchObject({ kind: 'drawdown', referencePrice: 105 })
  })

  it('冷却期间保留锚点，期满且行情仍下探时再次告警', () => {
    const engine = new AlertEngine()
    const custom = { ...rules, cooldownMinutes: 5 }
    engine.evaluate(quote(98, first), custom, first)
    expect(engine.evaluate(quote(95, first + 60_000), custom, first + 60_000)).toBeNull()
    expect(engine.snapshot().SH601138).toMatchObject({ anchor: 98, low: 95 })
    expect(engine.evaluate(quote(95, first + 300_000), custom, first + 300_000)).toMatchObject({ kind: 'step_down' })
  })

  it('按市场时区跨交易日重置冷却和高低点，并跳过重复或较旧行情', () => {
    const engine = new AlertEngine()
    const custom = { ...rules, cooldownMinutes: 1440 }
    const before = Date.parse('2026-12-07T04:59:00Z')
    const after = Date.parse('2026-12-07T05:01:00Z')
    expect(engine.evaluate(quote(98, before, { symbol: 'AAPL', high: 110 }), custom, before)?.trend?.tradingDay).toBe('2026-12-06')
    expect(engine.evaluate(quote(97, after, { symbol: 'AAPL', high: 99 }), custom, after)).toMatchObject({ kind: 'daily_threshold', trend: { tradingDay: '2026-12-07', high: 99, low: 97 } })
    expect(engine.evaluate(quote(80, after, { symbol: 'AAPL' }), custom)).toBeNull()
    expect(engine.evaluate(quote(80, before, { symbol: 'AAPL' }), custom)).toBeNull()
    expect(engine.snapshot().AAPL.anchor).toBe(97)
  })
})
