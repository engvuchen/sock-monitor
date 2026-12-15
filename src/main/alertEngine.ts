import type { AlertRules, AlertSignal, StockQuote, TrendState } from '../shared/types'

const marketDates = {
  CN: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }),
  HK: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Hong_Kong' }),
  US: new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York' }),
}

export function tradingDay(quote: Pick<StockQuote, 'symbol' | 'timestamp'>) {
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

  evaluate(quote: StockQuote, rules: AlertRules, now = Date.now()): AlertSignal | null {
    const day = tradingDay(quote)
    if (day !== tradingDay({ symbol: quote.symbol, timestamp: now })) return null
    const previous = this.states[quote.symbol]
    if (previous && quote.timestamp < previous.lastQuoteAt) return null
    // 旧版没有评估上涨规则，收盘后只补评当天的最后一笔行情一次。
    if (quote.timestamp === previous?.lastQuoteAt && !previous.recheckOnUpgrade) return null
    const sameDay = previous?.tradingDay === day ? previous : undefined
    const high = Math.max(quote.high ?? 0, quote.current, sameDay?.high ?? 0)
    const low = Math.min(quote.low && quote.low > 0 ? quote.low : quote.current, quote.current, sameDay?.low ?? Infinity)
    const anchor = sameDay?.anchor ?? low
    const riseAnchor = sameDay?.riseAnchor ?? high
    const state: TrendState = {
      tradingDay: day, high, low, anchor, riseAnchor,
      lastAlertAt: sameDay?.lastAlertAt ?? null, lastQuoteAt: quote.timestamp,
      dailyDropTriggered: sameDay?.dailyDropTriggered ?? false,
      dailyRiseTriggered: sameDay?.dailyRiseTriggered ?? false,
      drawdownTriggered: sameDay?.drawdownTriggered === true && high <= sameDay.high,
      reboundTriggered: sameDay?.reboundTriggered === true && low >= sameDay.low,
    }
    this.states[quote.symbol] = state
    if (state.lastAlertAt !== null && now - state.lastAlertAt < rules.cooldownMinutes * 60_000) return null

    const { dailyDropThreshold, dailyRiseThreshold, stepDown, stepUp, drawdown, rebound } = rules
    const downChange = anchor > 0 ? percentFrom(quote.current, anchor) : NaN
    const upChange = riseAnchor > 0 ? percentFrom(quote.current, riseAnchor) : NaN
    const drawdownChange = high > 0 ? percentFrom(quote.current, high) : NaN
    const reboundChange = low > 0 ? percentFrom(quote.current, low) : 0
    const dailyDropMet = dailyDropThreshold !== null && !state.dailyDropTriggered && quote.percent <= -dailyDropThreshold + 1e-9
    const dailyRiseMet = dailyRiseThreshold !== null && !state.dailyRiseTriggered && quote.percent >= dailyRiseThreshold - 1e-9
    const stepDownMet = stepDown !== null && downChange <= -stepDown + 1e-9
    const stepUpMet = stepUp !== null && upChange >= stepUp - 1e-9
    const drawdownMet = drawdown !== null && drawdownChange <= -drawdown + 1e-9
    const reboundMet = rebound !== null && reboundChange >= rebound - 1e-9
    let signal: Omit<AlertSignal, 'trend'>
    if (dailyDropMet) {
      state.dailyDropTriggered = true
      signal = { kind: 'daily_threshold', changePercent: quote.percent, threshold: -dailyDropThreshold, referencePrice: quote.lastClose }
    } else if (dailyRiseMet) {
      state.dailyRiseTriggered = true
      signal = { kind: 'daily_threshold', changePercent: quote.percent, threshold: dailyRiseThreshold, referencePrice: quote.lastClose }
    } else if (stepDownMet) {
      signal = { kind: 'step_down', changePercent: downChange, threshold: -stepDown, referencePrice: anchor }
    } else if (stepUpMet) {
      signal = { kind: 'step_up', changePercent: upChange, threshold: stepUp, referencePrice: riseAnchor }
    } else if (drawdownMet && !state.drawdownTriggered) {
      signal = { kind: 'drawdown', changePercent: drawdownChange, threshold: -drawdown, referencePrice: high }
    } else if (reboundMet && !state.reboundTriggered) {
      signal = { kind: 'rebound', changePercent: reboundChange, threshold: rebound, referencePrice: low }
    } else {
      return null
    }
    // 同一笔行情只调研优先级最高的信号，其他已命中的规则同步更新，避免横盘补报。
    if (dailyDropMet || stepDownMet) state.anchor = quote.current
    if (dailyRiseMet || stepUpMet) state.riseAnchor = quote.current
    if (drawdownMet) state.drawdownTriggered = true
    if (reboundMet) state.reboundTriggered = true
    state.lastAlertAt = now
    return { ...signal, trend: state }
  }
}
