import type { Rectangle } from 'electron'
import type { AppSettings, MonitorSnapshot } from '../shared/types'
import { displayNumber, displayPercent, isLiveAlert } from '../renderer/format'
import { trayColors } from './trayColors'

const time = (ms: number) => new Date(ms).toTimeString().slice(0, 8)

export function scheduleMidnight(callback: () => void) {
  const now = new Date()
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  return setTimeout(callback, midnight.getTime() - now.getTime())
}

export function trayModel(snapshot: MonitorSnapshot, now = new Date()) {
  const { stocks, quotes, settings, paused, offHours, refreshing, lastUpdatedAt, error } = snapshot
  const live = snapshot.alerts.filter(isLiveAlert)
  const unread = live.filter((item) => item.unread).length
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const today = live.filter((item) => item.createdAt >= midnight)
  const missing = new Set(snapshot.missingQuotes)
  const rows = stocks.map(({ symbol }) => {
    const failed = missing.has(symbol)
    const quote = failed ? undefined : quotes[symbol]
    return { symbol, failed, name: quotes[symbol]?.name ?? symbol, price: displayNumber(quote?.current), percent: quote?.percent }
  })
  const index = rows.findIndex((row) => row.symbol === settings.traySymbol)
  if (index > 0) rows.unshift(...rows.splice(index, 1))
  const status = paused ? '已暂停' : error ? '异常' : offHours ? '休市待机' : '运行中'
  const updated = lastUpdatedAt ? time(lastUpdatedAt) : '等待刷新'
  const alerts = today.slice(0, 2).map(({ id, quote, createdAt, kind, unread }) => ({
    id, name: quote.name, time: time(createdAt).slice(0, 5), kind, unread,
  }))
  const title = '股票监控 · ' + status
  const tooltip = settings.trayTooltip ? [
    title,
    ...rows.slice(0, 3).map(({ name, price, percent, failed }) =>
      [name.slice(0, 8), failed ? '更新失败' : percent == null ? '等待行情' : price + ' ' + displayPercent(percent)].join(' ')),
    '今日异动 ' + today.length + ' 次 · 未读 ' + unread + ' 条',
    lastUpdatedAt ? '更新于 ' + updated : updated,
  ].join('\n').slice(0, 127) : title
  const panel = {
    rows, alerts, status, paused, offHours, refreshing, updated, unread, error,
    visibleRows: settings.trayRows, alertsFirst: settings.trayAlertsFirst,
  }
  const badge = settings.trayMode === 'percent' && rows[0]?.failed
    ? { color: trayColors.error, text: '!' }
    : badgeFor(settings.trayMode, unread, rows[0]?.percent, paused, error)
  return { panel, tooltip, badge }
}

function badgeFor(mode: AppSettings['trayMode'], unread: number, percent: number | undefined, paused: boolean, error: string | null) {
  if (mode === 'percent' && percent != null) {
    const value = Math.abs(percent)
    return {
      color: percent > 0 ? trayColors.error : percent < 0 ? trayColors.success : trayColors.neutral,
      text: value >= 99.5 ? '99+' : value < 9.95 ? value.toFixed(1) : value.toFixed(),
    }
  }
  if (mode === 'unread' && unread) return { color: trayColors.error, text: unread > 9 ? '9+' : String(unread) }
  return paused ? { color: trayColors.warning, text: 'II' } : error ? { color: trayColors.error, text: '!' } : { color: trayColors.brand, text: '' }
}

// 100% 缩放使用 3×5 字形，125% 缩放使用 5×7，所有笔画对齐物理像素。
const glyphs: Record<string, number[]> = {
  0: [7,5,5,5,7], 1: [2,6,2,2,7], 2: [7,1,7,4,7], 3: [7,1,7,1,7], 4: [5,5,7,1,1],
  5: [7,4,7,1,7], 6: [7,4,7,5,7], 7: [7,1,2,2,2], 8: [7,5,7,5,7], 9: [7,5,7,1,7],
  '.': [0,0,0,0,1], '+': [0,2,7,2,0], I: [1,1,1,1,1], '!': [1,1,1,0,1],
}

const largeGlyphs: Record<string, number[]> = {
  0: [14,17,17,17,17,17,14], 1: [4,12,4,4,4,4,14], 2: [14,17,1,2,4,8,31],
  3: [30,1,1,14,1,1,30], 4: [2,6,10,18,31,2,2], 5: [31,16,16,30,1,1,30],
  6: [14,16,16,30,17,17,14], 7: [31,1,2,4,8,8,8], 8: [14,17,17,14,17,17,14],
  9: [14,17,17,15,1,1,14], '.': [0,0,0,0,0,0,1], '+': [0,4,4,31,4,4,0],
  I: [1,1,1,1,1,1,1], '!': [1,1,1,1,1,0,1],
}

export function badgeBitmap({ text, color }: { text: string; color: number }, size: number, logo: Buffer) {
  if (!text) return logo
  const pixels = Buffer.from(logo)
  const put = (x: number, y: number, rgb: number) => pixels.writeUInt32LE(0xff000000 + rgb, (y * size + x) * 4)

  // 整倍绘制每个字形，避免非整数拉伸造成数字笔画粗细不一。
  const large = size >= 20 && size < 24
  const unit = Math.max(1, Math.floor(size / 12))
  const font = large ? largeGlyphs : glyphs
  const columns = large ? 5 : 3
  const gap = Math.max(1, Math.floor(size / 14))
  const height = (large ? 7 : 5) * unit
  const widths = [...text].map((char) => '.I!'.includes(char) ? 1 : columns)
  const ink = widths.reduce((sum, width) => sum + width * unit + gap, -gap)
  const width = Math.max(height, ink) + 2 * gap
  const left = size - width
  const top = size - height - 2 * gap
  for (let y = top; y < size; y++) {
    for (let x = left; x < size; x++) {
      if (Math.min(x - left, size - 1 - x) + Math.min(y - top, size - 1 - y) >= gap) put(x, y, color)
    }
  }
  let start = left + Math.floor((width - ink) / 2)
  widths.forEach((w, i) => {
    const rows = font[text[i]]
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < w * unit; x++) {
        if (rows[Math.floor(y / unit)] & (1 << (w - 1 - Math.floor(x / unit)))) put(start + x, top + gap + y, trayColors.text)
      }
    }
    start += w * unit + gap
  })
  return pixels
}

export function panelBounds(anchor: Rectangle, area: Rectangle, contentHeight: number) {
  const width = Math.min(340, area.width)
  const height = Math.min(contentHeight, area.height)
  const x = anchor.x + Math.round((anchor.width - width) / 2)
  const y = anchor.y - height >= area.y ? anchor.y - height : anchor.y + anchor.height
  return {
    width, height,
    x: Math.max(area.x, Math.min(x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(y, area.y + area.height - height)),
  }
}
