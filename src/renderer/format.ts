import type { AlertEvent } from '../shared/types'

const priceFormat = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 3 })
export const displayNumber = (value: number | null | undefined) => value == null ? '—' : priceFormat.format(value)
export const displayChange = (value: number) => `${value > 0 ? '+' : ''}${displayNumber(value)}`
export const displayPercent = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(2)}%`
export const displayTime = (value: number) => new Date(value).toLocaleString('zh-CN', { hour12: false })
export const moveClass = (value: number) => value < 0 ? 'down' : value > 0 ? 'up' : 'flat'
export const moveTheme = (value: number) => value < 0 ? 'success' : value > 0 ? 'danger' : 'default'
export const isLiveAlert = (alert: AlertEvent) => !alert.simulated && alert.kind !== 'manual'

const weekdays = ['日', '一', '二', '三', '四', '五', '六']

export function displayReportTime(value: number, now = Date.now()): string {
  const today = new Date(now)
  const monday = today.getDate() - (today.getDay() + 6) % 7
  const start = new Date(today.getFullYear(), today.getMonth(), monday)
  const end = new Date(today.getFullYear(), today.getMonth(), monday + 7)
  if (value < start.getTime() || value >= end.getTime()) return displayTime(value)

  const date = new Date(value)
  const day = date.getDate() === today.getDate() ? '今天' : `周${weekdays[date.getDay()]}`
  return `${day} ${date.toTimeString().slice(0, 8)}`
}

export function reportStockOptions(alerts: AlertEvent[]) {
  const stocks = new Map<string, string>()
  for (const { quote: { symbol, name } } of alerts) {
    if (!stocks.has(symbol)) stocks.set(symbol, name)
  }
  return Array.from(stocks, ([value, name]) => ({ value, label: `${name} · ${value}` }))
}

export function filterReports(alerts: AlertEvent[], filter: 'all' | 'live' | 'manual', symbol?: string) {
  if (filter === 'all' && !symbol) return alerts
  return alerts.filter((item) => {
    if (symbol && item.quote.symbol !== symbol) return false
    if (filter === 'live') return isLiveAlert(item)
    return filter === 'all' || item.kind === 'manual'
  })
}

const mainlandMarkets = { SH: '沪', SZ: '深', BJ: '京' } as const

export function marketOf(symbol: string) {
  const market = /^(SH|SZ|BJ)\d{6}$/.exec(symbol)?.[1]
  if (market === 'SH' || market === 'SZ' || market === 'BJ') return mainlandMarkets[market]
  return /^\d{5}$/.test(symbol) ? '港' : '美'
}

export function errorText(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  return message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
}
