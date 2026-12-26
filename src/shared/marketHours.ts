export type MarketCode = 'CN' | 'HK' | 'US'

const marketZones = {
  CN: 'Asia/Shanghai',
  HK: 'Asia/Hong_Kong',
  US: 'America/New_York',
}

const marketDates = {
  CN: new Intl.DateTimeFormat('sv-SE', { timeZone: marketZones.CN }),
  HK: new Intl.DateTimeFormat('sv-SE', { timeZone: marketZones.HK }),
  US: new Intl.DateTimeFormat('sv-SE', { timeZone: marketZones.US }),
}

function marketClock(timeZone: string) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  })
}

const marketClocks = {
  CN: marketClock(marketZones.CN),
  HK: marketClock(marketZones.HK),
  US: marketClock(marketZones.US),
}

const tradingHours: Record<MarketCode, [number, number][]> = {
  CN: [[915, 1131], [1300, 1501]],
  HK: [[900, 1201], [1300, 1610]],
  US: [[930, 1601]],
}

export function marketCodeOf(symbol: string): MarketCode {
  if (/^(SH|SZ|BJ)\d{6}$/.test(symbol)) return 'CN'
  if (/^\d{5}$/.test(symbol)) return 'HK'
  return 'US'
}

export function marketDateOf(market: MarketCode, timestamp: number): string {
  return marketDates[market].format(timestamp)
}

export function isMarketOpen(market: MarketCode, now = Date.now()): boolean {
  const parts = marketClocks[market].formatToParts(now)
  const weekday = parts.find((part) => part.type === 'weekday')?.value
  if (weekday === 'Sat' || weekday === 'Sun') return false
  const hour = Number(parts.find((part) => part.type === 'hour')?.value)
  const minute = Number(parts.find((part) => part.type === 'minute')?.value)
  const time = hour * 100 + minute
  return tradingHours[market].some(([start, end]) => time >= start && time <= end)
}

export function isHolidayMarketStatus(status: string): boolean {
  return status.trim() === '休市'
}
