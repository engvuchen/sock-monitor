import type { AlertEvent } from '../shared/types'

const priceFormat = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 3 })
export const displayNumber = (value: number | null | undefined) => value == null ? '—' : priceFormat.format(value)
export const displayChange = (value: number) => `${value > 0 ? '+' : ''}${displayNumber(value)}`
export const displayPercent = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(2)}%`
export const displayTime = (value: number) => new Date(value).toLocaleString('zh-CN', { hour12: false })
export const moveClass = (value: number) => value < 0 ? 'down' : value > 0 ? 'up' : 'flat'
export const moveTheme = (value: number) => value < 0 ? 'success' : value > 0 ? 'danger' : 'default'
export const isLiveAlert = (alert: AlertEvent) => !alert.simulated && alert.kind !== 'manual'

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
