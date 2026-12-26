import { expect, it } from 'vitest'
import { isHolidayMarketStatus, isMarketOpen, marketCodeOf, marketDateOf } from '../src/shared/marketHours'

it('按代码格式识别市场，其他代码归入美股', () => {
  expect(['SH600000', 'SZ000001', 'BJ920001', '00700', 'AAPL', 'SH12345', '123456'].map(marketCodeOf))
    .toEqual(['CN', 'CN', 'CN', 'HK', 'US', 'US', 'US'])
})

it('按各市场当地日期跨年', () => {
  const now = Date.parse('2026-12-31T16:00:00Z')
  expect(marketDateOf('CN', now)).toBe('2027-01-01')
  expect(marketDateOf('HK', now)).toBe('2027-01-01')
  expect(marketDateOf('US', now)).toBe('2026-12-31')
})

it.each([
  ['CN', '2026-12-04', '+08:00', '09:15', '11:31'],
  ['CN', '2026-12-04', '+08:00', '13:00', '15:01'],
  ['HK', '2026-12-04', '+08:00', '09:00', '12:01'],
  ['HK', '2026-12-04', '+08:00', '13:00', '16:10'],
  ['US', '2026-12-04', '-05:00', '09:30', '16:01'],
  ['US', '2026-07-06', '-04:00', '09:30', '16:01'],
] as const)('%s %s %s 交易时段 %s 至 %s 包含首尾分钟', (market, day, zone, start, end) => {
  const open = Date.parse(day + 'T' + start + zone)
  const close = Date.parse(day + 'T' + end + zone) + 60_000
  expect(isMarketOpen(market, open - 1)).toBe(false)
  expect(isMarketOpen(market, open)).toBe(true)
  expect(isMarketOpen(market, close - 1)).toBe(true)
  expect(isMarketOpen(market, close)).toBe(false)
})

it.each(['CN', 'HK', 'US'] as const)('%s 周末闭市', (market) => {
  const offset = market === 'US' ? '-05:00' : '+08:00'
  for (const day of ['05', '06']) {
    expect(isMarketOpen(market, Date.parse('2026-12-' + day + 'T10:00' + offset))).toBe(false)
  }
})

it('只将去掉首尾空白后的休市识别为假日', () => {
  expect(isHolidayMarketStatus(' 休市 ')).toBe(true)
  for (const status of ['', '已收盘', '午间休市', '交易中']) expect(isHolidayMarketStatus(status)).toBe(false)
})
