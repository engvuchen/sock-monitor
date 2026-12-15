import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AlertEngine } from '../src/main/alertEngine'
import { DEFAULT_SETTINGS } from '../src/shared/settings'
import type { AlertRules, StockQuote } from '../src/shared/types'

const first = Date.parse('2026-12-04T01:30:00Z')
const rules: AlertRules = { dailyDropThreshold: 2, dailyRiseThreshold: null, stepUp: null, rebound: null, stepDown: 2, drawdown: null, cooldownMinutes: 0 }

function quote(current: number, timestamp: number, patch: Partial<StockQuote> = {}): StockQuote {
  return {
    symbol: 'SH601138', name: '工业富联', current, timestamp, percent: current - 100, change: current - 100,
    lastClose: 100, open: 100, high: 100, low: current, volume: null, amount: null, turnoverRate: null,
    amplitude: null, marketStatus: '交易中', region: 'CN', ...patch,
  }
}

describe('AlertEngine', () => {
  beforeEach(() => { vi.useFakeTimers({ now: first }) })
  afterEach(() => { vi.useRealTimers() })

  it('同一时刻按市场当地日期过滤，上海和香港已跨日，纽约仍在当日', () => {
    const engine = new AlertEngine()
    const time = Date.parse('2026-12-04T15:59:00Z')
    const now = time + 120_000
    for (const symbol of ['SH601138', '00700']) {
      expect(engine.evaluate(quote(98, time, { symbol }), rules, now)).toBeNull()
    }
    expect(engine.snapshot()).toEqual({})
    expect(engine.evaluate(quote(98, time, { symbol: 'AAPL' }), rules, now)?.kind).toBe('daily_threshold')
    expect(engine.evaluate(quote(98, now), rules, now)?.kind).toBe('daily_threshold')
  })

  it.each([
    { price: 98, high: 100, low: 95 },
    { price: 102, high: 105, low: 100 },
    { price: 100, high: 105, low: 95 },
  ])('同一行情同时命中多项规则，冷却结束后横盘不补报 $price', ({ price, high, low }) => {
    const engine = new AlertEngine()
    const custom = { ...DEFAULT_SETTINGS.rules, drawdown: 2 }
    const tick = quote(price, first, { high, low })
    expect(engine.evaluate(tick, custom, first)?.kind).toBe(price === 100 ? 'drawdown' : 'daily_threshold')
    const end = first + 300_000
    expect(engine.evaluate({ ...tick, timestamp: end }, custom, end)).toBeNull()
    expect(engine.evaluate(quote(price, end + 1, { high, low: low - 1 }), custom, end + 1)?.kind).toBe('rebound')
  })

  it('低开后同时满足昨收下跌和续涨，横盘不补发，继续上涨一个步长可再报', () => {
    const engine = new AlertEngine()
    const custom = { ...DEFAULT_SETTINGS.rules, cooldownMinutes: 5 }
    engine.evaluate(quote(95, first, { high: 95 }), { ...custom, dailyDropThreshold: null }, first)
    const tick = quote(98, first + 1, { high: 98, low: 95 })
    expect(engine.evaluate(tick, custom, first + 1)?.kind).toBe('daily_threshold')
    const end = first + 300_001
    expect(engine.evaluate({ ...tick, timestamp: end }, custom, end)).toBeNull()
    expect(engine.evaluate(quote(100, end + 1, { low: 95 }), custom, end + 1)?.kind).toBe('step_up')
  })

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
    const custom = { ...rules, dailyDropThreshold: 10 }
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

  it('同一交易日昨收下跌和上涨阈值各触发一次', () => {
    const engine = new AlertEngine()
    const custom = { ...rules, dailyRiseThreshold: 2, stepDown: null }
    expect(engine.evaluate(quote(98, first), custom)).toMatchObject({ kind: 'daily_threshold', threshold: -2 })
    expect(engine.evaluate(quote(102, first + 1), custom)).toMatchObject({ kind: 'daily_threshold', threshold: 2 })
    expect(engine.evaluate(quote(97, first + 2), custom)).toBeNull()
    expect(engine.evaluate(quote(103, first + 3), custom)).toBeNull()
  })

  it('续涨从首次记录的高点起算，命中昨收上涨阈值后改用触发价', () => {
    const engine = new AlertEngine()
    const custom = { ...rules, dailyRiseThreshold: 5, stepUp: 2 }
    expect(engine.evaluate(quote(100, first, { high: 101 }), custom)).toBeNull()
    expect(engine.evaluate(quote(103.02, first + 1), custom)).toMatchObject({ kind: 'step_up', referencePrice: 101 })
    expect(engine.evaluate(quote(105, first + 2), custom)).toMatchObject({ kind: 'daily_threshold', trend: { riseAnchor: 105 } })
    expect(engine.evaluate(quote(107.1, first + 3), custom)).toMatchObject({ kind: 'step_up', referencePrice: 105, trend: { riseAnchor: 107.1 } })
  })

  it('同一日内低点只反弹告警一次，创新低后重新布防', () => {
    const engine = new AlertEngine()
    const custom = { ...rules, dailyDropThreshold: null, stepDown: null, rebound: 2 }
    expect(engine.evaluate(quote(95, first), custom)).toBeNull()
    expect(engine.evaluate(quote(96.9, first + 1), custom)).toMatchObject({ kind: 'rebound', referencePrice: 95 })
    expect(engine.evaluate(quote(97, first + 2), custom)).toBeNull()
    expect(engine.evaluate(quote(96, first + 3, { low: 94 }), custom)).toMatchObject({ kind: 'rebound', referencePrice: 94 })
  })

  it('默认昨收上涨告警后冷却期满横盘不再报反弹，创新低后可再报', () => {
    const engine = new AlertEngine()
    const custom = DEFAULT_SETTINGS.rules
    const end = first + custom.cooldownMinutes * 60_000
    expect(engine.evaluate(quote(100, first), custom, first)).toBeNull()
    expect(engine.evaluate(quote(102, first + 1), custom, first + 1)).toMatchObject({ kind: 'daily_threshold' })
    expect(engine.evaluate(quote(102, end + 1), custom, end + 1)).toBeNull()
    expect(engine.evaluate(quote(99, end + 2), custom, end + 2)).toBeNull()
    expect(engine.evaluate(quote(100.98, end + 3), custom, end + 3)).toMatchObject({ kind: 'rebound', referencePrice: 99 })
  })

  it('昨收下跌告警后冷却期满横盘不再报回落，创新高后可再报', () => {
    const engine = new AlertEngine()
    const custom = { ...rules, drawdown: 2, cooldownMinutes: 5 }
    const end = first + 300_000
    expect(engine.evaluate(quote(100, first), custom, first)).toBeNull()
    expect(engine.evaluate(quote(98, first + 1), custom, first + 1)).toMatchObject({ kind: 'daily_threshold' })
    expect(engine.evaluate(quote(98, end + 1), custom, end + 1)).toBeNull()
    expect(engine.evaluate(quote(101, end + 2), custom, end + 2)).toBeNull()
    expect(engine.evaluate(quote(98.98, end + 3), custom, end + 3)).toMatchObject({ kind: 'drawdown', referencePrice: 101 })
  })

  it.each([[102, 'step_up'], [98, 'step_down']] as const)('%s 元触发 %s 后横盘不重复报同向预警', (price, kind) => {
    const engine = new AlertEngine()
    const custom = { ...rules, dailyDropThreshold: null, stepUp: 2, drawdown: 2, rebound: 2 }
    engine.evaluate(quote(100, first), custom)
    expect(engine.evaluate(quote(price, first + 1), custom)?.kind).toBe(kind)
    expect(engine.evaluate(quote(price, first + 2), custom)).toBeNull()
  })

  it('关闭全部规则后大幅涨跌均不告警', () => {
    const engine = new AlertEngine()
    const custom = { ...rules, dailyDropThreshold: null, stepDown: null }
    for (const [index, price] of [100, 90, 110].entries()) {
      expect(engine.evaluate(quote(price, first + index), custom)).toBeNull()
    }
  })

  it('升级后同一时间戳仅在当天补评一次，跨交易日不补评', () => {
    const previous = new AlertEngine()
    const last = quote(102, first)
    previous.evaluate(last, rules, first)
    const states = { SH601138: { ...previous.snapshot().SH601138, recheckOnUpgrade: true } }
    const custom = { ...rules, dailyRiseThreshold: 2 }
    const engine = new AlertEngine(states)
    expect(engine.evaluate(last, custom, first)).toMatchObject({ kind: 'daily_threshold' })
    expect(engine.snapshot().SH601138.recheckOnUpgrade).toBeFalsy()
    expect(engine.evaluate(last, custom, first + 1)).toBeNull()
    expect(new AlertEngine(states).evaluate(last, custom, first + 86_400_000)).toBeNull()
  })

  it('按市场时区跨交易日重置冷却和高低点，并跳过重复或较旧行情', () => {
    const engine = new AlertEngine()
    const custom = { ...rules, cooldownMinutes: 1440 }
    const before = Date.parse('2026-12-07T04:59:00Z')
    const after = Date.parse('2026-12-07T05:01:00Z')
    expect(engine.evaluate(quote(98, before, { symbol: 'AAPL', high: 110 }), custom, before)?.trend?.tradingDay).toBe('2026-12-06')
    expect(engine.evaluate(quote(97, after, { symbol: 'AAPL', high: 99 }), custom, after)).toMatchObject({ kind: 'daily_threshold', trend: { tradingDay: '2026-12-07', high: 99, low: 97 } })
    expect(engine.evaluate(quote(80, after, { symbol: 'AAPL' }), custom, after)).toBeNull()
    expect(engine.evaluate(quote(80, before, { symbol: 'AAPL' }), custom, after)).toBeNull()
    expect(engine.snapshot().AAPL.anchor).toBe(97)
  })
})
