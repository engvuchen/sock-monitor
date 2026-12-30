import { describe, expect, it } from 'vitest'
import { displayReportTime, displayTime, filterReports, reportStockOptions } from '../src/renderer/format'
import type { AlertEvent } from '../src/shared/types'

describe('displayReportTime', () => {
  const monday = new Date(2025, 11, 29).getTime()
  const sunday = new Date(2026, 0, 4, 12).getTime()
  const nextMonday = new Date(2026, 0, 5).getTime()

  it('跨年时包含本周一零点', () => {
    expect(displayReportTime(monday, sunday)).toBe('周一 00:00:00')
  })

  it('当天显示今天，周日最后一毫秒仍在本周，到周一即显示完整日期', () => {
    const thursday = new Date(2026, 0, 1, 12).getTime()
    expect(displayReportTime(new Date(2026, 0, 4, 0, 0, 0).getTime(), sunday)).toBe('今天 00:00:00')
    expect(displayReportTime(nextMonday - 1, sunday)).toBe('今天 23:59:59')
    expect(displayReportTime(nextMonday - 1, thursday)).toBe('周日 23:59:59')
    expect(displayReportTime(nextMonday - 1000, nextMonday)).toBe(displayTime(nextMonday - 1000))
  })

  it('上周日和下周一零点均显示完整日期', () => {
    const thursday = new Date(2026, 0, 1, 12).getTime()
    for (const value of [monday - 1000, nextMonday]) {
      expect(displayReportTime(value, thursday)).toBe(displayTime(value))
    }
  })

  it('本周内晚于当前时间的记录也显示星期，时分秒补零', () => {
    expect(displayReportTime(new Date(2026, 0, 4, 9, 5, 3).getTime(), monday)).toBe('周日 09:05:03')
  })
})

describe('时间线筛选', () => {
  const live: AlertEvent = {
    id: 'live', createdAt: 3, kind: 'step_up', changePercent: 2, threshold: 2,
    referencePrice: 10, trend: null, report: { status: 'completed' },
    quote: {
      symbol: 'SZ000001', name: '平安银行', current: 10.2, percent: 2, change: 0.2,
      open: 10, lastClose: 10, high: 10.2, low: 10, volume: null, amount: null,
      turnoverRate: null, amplitude: null, timestamp: 3, marketStatus: '交易中', region: 'CN',
    },
  }
  const other = { ...live, id: 'other', createdAt: 2, quote: { ...live.quote, symbol: 'SH600000', name: '浦发银行' } }
  const manual: AlertEvent = { ...live, id: 'manual', createdAt: 1, kind: 'manual', quote: { ...live.quote, name: '旧名称' } }
  const alerts = [live, other, manual]

  it('按代码去重并保留最近一次出现的顺序和名称', () => {
    expect(reportStockOptions(alerts)).toEqual([
      { value: 'SZ000001', label: '平安银行 · SZ000001' },
      { value: 'SH600000', label: '浦发银行 · SH600000' },
    ])
  })

  it('按股票和类型取交集，清空股票后保留类型', () => {
    expect(filterReports(alerts, 'all', 'SZ000001')).toEqual([live, manual])
    expect(filterReports(alerts, 'live', 'SZ000001')).toEqual([live])
    expect(filterReports(alerts, 'manual', 'SH600000')).toEqual([])
    expect(filterReports(alerts, 'manual', '')).toEqual([manual])
    expect(filterReports(alerts, 'all', '')).toEqual(alerts)
  })
})
