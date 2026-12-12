import type { AlertRules, AlertSignal, StockQuote, TrendState } from '../shared/types'

const marketDates = {
  CN: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }),
  HK: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Hong_Kong' }),
  US: new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York' }),
}

export function tradingDay(quote: StockQuote) {
  const market = /^(SH|SZ|BJ)\d{6}$/.test(quote.symbol) ? 'CN' : /^\d{5}$/.test(quote.symbol) ? 'HK' : 'US'
  return marketDates[market].format(quote.timestamp)
}

function percentFrom(price: number, reference: number) {
  return (price / reference - 1) * 100
}

export class AlertEngine {
  private readonly states: Record<string, TrendState>

  constructor(states: Record<string, TrendState> = {}) {
    this.states = { ...states }
  }

  snapshot() {
    return { ...this.states }
  }

  remove(symbol: string) {
    delete this.states[symbol]
  }

  evaluate(quote: StockQuote, rules: AlertRules, now = Date.now()): AlertSignal | null {
    const day = tradingDay(quote)
    const previous = this.states[quote.symbol]
    if (previous && quote.timestamp <= previous.lastQuoteAt) return null
    const sameDay = previous?.tradingDay === day ? previous : undefined
    const high = Math.max(quote.high ?? 0, quote.current, sameDay?.high ?? 0)
    const low = Math.min(quote.low && quote.low > 0 ? quote.low : quote.current, quote.current, sameDay?.low ?? Infinity)
    const state: TrendState = {
      tradingDay: day, high, low, anchor: sameDay?.anchor ?? low,
      lastAlertAt: sameDay?.lastAlertAt ?? null, lastQuoteAt: quote.timestamp,
      dailyTriggered: sameDay?.dailyTriggered ?? false,
      drawdownTriggered: sameDay?.drawdownTriggered === true && high <= sameDay.high,
    }
    this.states[quote.symbol] = state
    if (state.lastAlertAt !== null && now - state.lastAlertAt < rules.cooldownMinutes * 60_000) return null

    const anchor = state.anchor ?? low
    const step = percentFrom(quote.current, anchor)
    const drawdown = percentFrom(quote.current, high)
    const thresholdHit = rules.dailyThreshold < 0 ? quote.percent <= rules.dailyThreshold : quote.percent >= rules.dailyThreshold
    let signal: Omit<AlertSignal, 'trend'>
    if (!state.dailyTriggered && thresholdHit) {
      state.dailyTriggered = true
      if (rules.dailyThreshold < 0) state.anchor = quote.current
      signal = { kind: 'daily_threshold', changePercent: quote.percent, threshold: rules.dailyThreshold, referencePrice: quote.lastClose }
    } else if (step <= -rules.stepDown + 1e-9) {
      state.anchor = quote.current
      signal = { kind: 'step_down', changePercent: step, threshold: -rules.stepDown, referencePrice: anchor }
    } else if (rules.drawdown !== null && !state.drawdownTriggered && drawdown <= -rules.drawdown + 1e-9) {
      state.drawdownTriggered = true
      signal = { kind: 'drawdown', changePercent: drawdown, threshold: -rules.drawdown, referencePrice: high }
    } else {
      return null
    }
    state.lastAlertAt = now
    return { ...signal, trend: state }
  }
}
