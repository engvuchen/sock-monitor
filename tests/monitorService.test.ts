import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { Antigravity } from '../src/main/antigravity'
import { MonitorService } from '../src/main/monitorService'
import { badgeBitmap, scheduleMidnight, trayModel } from '../src/main/trayModel'
import { Store } from '../src/main/store'
import { XueqiuClient } from '../src/main/xueqiu'
import type { AiReport, StockQuote } from '../src/shared/types'

const quote: StockQuote = {
  symbol: 'AAPL', name: 'Apple', current: 97, lastClose: 100, percent: -3, change: -3,
  timestamp: Date.parse('2026-12-04T15:00:00Z'), region: 'US', marketStatus: '交易中',
  open: 100, high: 100, low: 97, volume: null, amount: null, turnoverRate: null, amplitude: null,
}

function setup() {
  vi.useFakeTimers()
  vi.setSystemTime(quote.timestamp)
  const directory = mkdtempSync(join(tmpdir(), 'sock-monitor-'))
  const store = new Store(join(directory, 'data.json'))
  store.update({ stocks: [{ symbol: 'AAPL', rules: {} }] })
  const market = new XueqiuClient()
  const ai = new Antigravity('')
  const quotes = vi.spyOn(market, 'quotes').mockResolvedValue([quote])
  const research = vi.spyOn(ai, 'research').mockResolvedValue({ status: 'completed' })
  const notify = vi.fn()
  const publish = vi.fn()
  const service = new MonitorService(store, market, ai, publish, notify)
  return { service, store, quotes, research, notify, publish, directory }
}

const test = it.extend<{ monitor: ReturnType<typeof setup> }>({
  monitor: async ({}, use) => {
    const monitor = setup()
    try {
      await use(monitor)
    } finally {
      monitor.service.stop()
      rmSync(monitor.directory, { recursive: true })
    }
  },
})

afterEach(() => vi.useRealTimers())

test('升级旧 agy 默认配置到 Codex，保留自定义 CLI 参数', ({ monitor }) => {
  const file = join(monitor.directory, 'monitor.json')
  const ai = { mode: 'sdk_cli', cliCommand: 'agy', timeoutSeconds: 120,
    cliArgs: ['--mode', 'auto', '--model', 'gemini-helium-medium', '--print', '{prompt}'] }
  writeFileSync(file, JSON.stringify({ settings: { ai } }))
  expect(new Store(file).current.settings.ai).toMatchObject({ mode: 'codex', timeoutSeconds: 300 })
  ai.cliArgs[3] = 'custom'
  writeFileSync(file, JSON.stringify({ settings: { ai } }))
  expect(new Store(file).current.settings.ai).toMatchObject(ai)
})

test('周末首次收到周五行情记录采样，不写入趋势或发起调研', async ({ monitor }) => {
  const { service, research, notify } = monitor
  vi.setSystemTime(quote.timestamp + 86_400_000)
  await service.refresh()
  expect(service.snapshot()).toMatchObject({ quotes: { AAPL: quote }, trends: {}, alerts: [], missingQuotes: [] })
  expect(service.snapshot().samples.AAPL).toEqual({
    tradingDay: '2026-12-04', points: [{ timestamp: quote.timestamp, price: 97 }],
  })
  expect(research).not.toHaveBeenCalled()
  expect(notify).not.toHaveBeenCalled()
})

test('加载旧版 monitor.json 时按全局和个股阈值方向迁移规则与趋势，仅未告警的行情待补评', ({ monitor }) => {
  const file = join(monitor.directory, 'monitor.json')
  const trend = {
    tradingDay: '2026-12-04', high: 105, low: 97, anchor: 97, lastQuoteAt: quote.timestamp,
    lastAlertAt: quote.timestamp, dailyTriggered: true, drawdownTriggered: false,
  }
  writeFileSync(file, JSON.stringify({
    settings: { rules: { dailyThreshold: -3 } },
    stocks: [{ symbol: 'AAPL', rules: {} }, { symbol: 'MSFT', rules: { dailyThreshold: 4 } }, { symbol: 'TSLA', rules: {} }],
    trends: { AAPL: trend, MSFT: trend, TSLA: { ...trend, dailyTriggered: false, lastAlertAt: null } },
  }))
  const { settings, stocks, trends, samples } = new Store(file).current
  expect(samples).toEqual({})
  expect(settings.rules).toMatchObject({ dailyDropThreshold: 3, dailyRiseThreshold: 2 })
  expect(settings.rules).not.toHaveProperty('dailyThreshold')
  expect(stocks.map((stock) => stock.rules)).toEqual([{}, { dailyRiseThreshold: 4 }, {}])
  expect(trends.AAPL).toMatchObject({
    dailyDropTriggered: true, dailyRiseTriggered: false, riseAnchor: 105, reboundTriggered: false, recheckOnUpgrade: false,
  })
  expect(trends.AAPL).not.toHaveProperty('dailyTriggered')
  expect(trends.MSFT).toMatchObject({ dailyDropTriggered: false, dailyRiseTriggered: true, recheckOnUpgrade: false })
  expect(trends.TSLA).toMatchObject({ dailyDropTriggered: false, dailyRiseTriggered: false, recheckOnUpgrade: true })
})

test('并发刷新共享请求，期间新增自选和修改 Cookie 只补刷一次', async ({ monitor }) => {
  const { service, store, quotes } = monitor
  const first = service.refresh()
  expect(service.refresh()).toBe(first)
  expect(service.snapshot().refreshing).toBe(true)
  service.addStock('MSFT')
  service.saveSettings({ ...store.current.settings, manualCookie: 'new' })
  await first
  await vi.advanceTimersByTimeAsync(0)
  expect(quotes).toHaveBeenCalledTimes(2)
  expect(quotes).toHaveBeenLastCalledWith(['AAPL', 'MSFT'], 'new')
  expect(service.snapshot()).toMatchObject({ refreshing: false, error: expect.stringContaining('MSFT') })
  expect(store.current.alerts).toHaveLength(1)
})

test('暂停时持久化采样，同一时间戳不重复写盘，新交易日重置', async ({ monitor }) => {
  const { service, quotes, store, directory } = monitor
  service.setPaused(true)
  await service.refresh()
  const update = vi.spyOn(store, 'update')
  quotes.mockResolvedValueOnce([{ ...quote, current: 98 }])
  await service.refresh()
  expect(update).not.toHaveBeenCalled()

  const timestamp = quote.timestamp + 60000
  quotes.mockResolvedValueOnce([{ ...quote, timestamp, current: 98 }])
  await service.refresh()
  const samples = service.snapshot().samples
  expect(samples.AAPL.points).toEqual([{ timestamp: quote.timestamp, price: 97 }, { timestamp, price: 98 }])
  expect(new Store(join(directory, 'data.json')).current.samples).toEqual(samples)

  const monday = Date.parse('2026-12-07T15:00:00Z')
  quotes.mockResolvedValueOnce([{ ...quote, timestamp: monday }])
  await service.refresh()
  expect(service.snapshot().samples.AAPL).toEqual({
    tradingDay: '2026-12-07', points: [{ timestamp: monday, price: 97 }],
  })
  expect(samples.AAPL.points).toHaveLength(2)
})

test('重启后旧行情不能回退已存采样，新点只保留最近 240 个', async ({ monitor }) => {
  const { service, quotes, store } = monitor
  const points = Array.from({ length: 240 }, (_, i) => ({ timestamp: quote.timestamp + i, price: 97 }))
  store.update({ paused: true, samples: { AAPL: { tradingDay: '2026-12-04', points } } })
  const update = vi.spyOn(store, 'update')
  quotes.mockResolvedValueOnce([{ ...quote, timestamp: quote.timestamp - 86_400_000 }])
  await service.refresh()
  await service.refresh()
  expect(update).not.toHaveBeenCalled()
  const timestamp = quote.timestamp + 240
  quotes.mockResolvedValueOnce([{ ...quote, timestamp }])
  await service.refresh()
  expect(service.snapshot().samples.AAPL.points).toEqual([...points.slice(1), { timestamp, price: 97 }])
})

test('暂停期间更新行情和采样，恢复后立即评估并按新间隔轮询', async ({ monitor }) => {
  const { service, store, quotes } = monitor
  service.setPaused(true)
  service.start()
  expect(quotes).not.toHaveBeenCalled()
  await service.refresh()
  expect(service.snapshot()).toMatchObject({ quotes: { AAPL: quote }, trends: {}, alerts: [] })
  await vi.advanceTimersByTimeAsync(60000)
  expect(quotes).toHaveBeenCalledTimes(1)
  service.setPaused(false)
  await vi.advanceTimersByTimeAsync(0)
  expect(store.current.alerts).toHaveLength(1)
  service.saveSettings({ ...store.current.settings, pollSeconds: 5 })
  await vi.advanceTimersByTimeAsync(4999)
  expect(quotes).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(1)
  expect(quotes).toHaveBeenCalledTimes(3)
})

test('停止后丢弃在途行情和补刷，不再发布快照', async ({ monitor }) => {
  const { service, publish, quotes } = monitor
  const first = service.refresh()
  service.addStock('MSFT')
  service.stop()
  publish.mockClear()
  await first
  await vi.advanceTimersByTimeAsync(60000)
  expect(quotes).toHaveBeenCalledTimes(1)
  expect(publish).not.toHaveBeenCalled()
  expect(service.snapshot().quotes).toEqual({})
})

test('以响应时的个股规则评估，忽略旧行情及已删除股票', async ({ monitor }) => {
  const { service, quotes, store } = monitor
  const first = service.refresh()
  service.updateRules('AAPL', { dailyDropThreshold: 5, drawdown: null })
  await first
  expect(store.current.alerts).toEqual([])
  expect(store.current.trends.AAPL.low).toBe(97)
  expect(store.current.samples.AAPL.points).toHaveLength(1)
  quotes.mockResolvedValueOnce([{ ...quote, timestamp: quote.timestamp - 1, current: 90 }])
  await service.refresh()
  expect(service.snapshot().quotes.AAPL).toEqual(quote)
  const last = service.refresh()
  service.removeStock('AAPL')
  await last
  expect(service.snapshot()).toMatchObject({ quotes: {}, trends: {}, alerts: [], error: null })
  expect(service.snapshot().samples).toEqual({})
})

test('趋势写入失败后，同一行情仍能再次触发告警', async ({ monitor }) => {
  const { service, store, notify } = monitor
  vi.spyOn(store, 'update').mockImplementationOnce(() => { throw new Error('写入失败') })
  await service.refresh()
  expect(service.snapshot().error).toContain('写入失败')
  expect(notify).not.toHaveBeenCalled()
  await service.refresh()
  expect(notify).toHaveBeenCalledTimes(1)
  expect(store.current.alerts).toHaveLength(1)
  expect(service.snapshot().error).toBeNull()
})

test('没有可用行情时无法手动调研，也不生成记录', ({ monitor }) => {
  const { service, store, research } = monitor
  expect(() => service.research('AAPL')).toThrow('这只股票还没有可用行情，请刷新后再试。')
  expect(store.current.alerts).toEqual([])
  expect(research).not.toHaveBeenCalled()
})

test('实盘预警和手动调研串行执行，失败可重试，进行中不重复提交或通知', async ({ monitor }) => {
  const { service, research, notify, store } = monitor
  let rejectFirst!: (error: Error) => void
  research.mockReturnValueOnce(new Promise<AiReport>((_, reject) => { rejectFirst = reject }))
  await service.refresh()
  const [{ id }] = store.current.alerts
  service.research('AAPL')
  service.retryResearch(id)
  await vi.advanceTimersByTimeAsync(0)
  expect(research).toHaveBeenCalledTimes(1)
  rejectFirst(new Error('离线'))
  await vi.advanceTimersByTimeAsync(0)
  expect(store.current.alerts).toMatchObject([
    { kind: 'manual', report: { status: 'completed' } },
    { id, kind: 'daily_threshold', report: { status: 'failed', error: '离线' } },
  ])
  service.retryResearch(id)
  expect(store.current.alerts[1].report.status).toBe('pending')
  await vi.advanceTimersByTimeAsync(0)
  expect(store.current.alerts[1].report.status).toBe('completed')
  expect(research).toHaveBeenCalledTimes(3)
  expect(notify).toHaveBeenCalledTimes(1)
})

test('停止时不再保存进行中的调研，也不启动排队任务', async ({ monitor }) => {
  const { service, research, store, publish } = monitor
  service.setPaused(true)
  await service.refresh()
  let finish!: (report: AiReport) => void
  research.mockReturnValueOnce(new Promise<AiReport>((resolve) => { finish = resolve }))
  service.research('AAPL')
  service.research('AAPL')
  await vi.advanceTimersByTimeAsync(0)
  service.stop()
  publish.mockClear()
  finish({ status: 'completed' })
  await vi.advanceTimersByTimeAsync(0)
  expect(research).toHaveBeenCalledTimes(1)
  expect(store.current.alerts.map((alert) => alert.report.status)).toEqual(['pending', 'pending'])
  expect(publish).not.toHaveBeenCalled()
})

test('调研结果写入失败时显示错误，后续任务仍能完成', async ({ monitor }) => {
  const { service, store } = monitor
  service.setPaused(true)
  await service.refresh()
  service.research('AAPL')
  const second = service.research('AAPL')
  vi.spyOn(store, 'update').mockImplementationOnce(() => { throw new Error('磁盘已满') })
  await vi.advanceTimersByTimeAsync(0)
  expect(service.snapshot().error).toBe('调研结果保存失败。磁盘已满')
  expect(store.current.alerts[0]).toMatchObject({ id: second, report: { status: 'completed' } })
  service.removeStock('AAPL')
  expect(service.snapshot().error).toBe('调研结果保存失败。磁盘已满')
})

test('已读状态在调研完成后保留，手动调研和旧版模拟记录不计入托盘', async ({ monitor }) => {
  const { service, research, directory } = monitor
  let finish!: (report: AiReport) => void
  research.mockReturnValueOnce(new Promise<AiReport>((resolve) => { finish = resolve }))
  await service.refresh()
  const [alert] = service.snapshot().alerts
  service.research('AAPL')
  const snapshot = service.snapshot()
  const legacy = { ...alert, id: 'legacy', simulated: true }
  const { panel, tooltip, badge } = trayModel({ ...snapshot, alerts: [legacy, ...snapshot.alerts] })
  expect(panel.alerts.map((item) => item.id)).toEqual([alert.id])
  expect(tooltip).toContain('今日异动 1 次 · 未读 1 条')
  expect(badge.text).toBe('1')
  const many = trayModel({ ...service.snapshot(), alerts: Array(12).fill(alert) })
  expect(many.badge.text).toBe('9+')
  expect(many.tooltip).toContain('未读 12 条')
  service.markRead(alert.id)
  finish({ status: 'completed' })
  await vi.advanceTimersByTimeAsync(0)
  expect(trayModel(service.snapshot()).panel.unread).toBe(0)
  expect(new Store(join(directory, 'data.json')).current.alerts.at(-1)).toMatchObject({
    unread: false, report: { status: 'completed' },
  })
})

test('关注股优先、摘要限制三只、暂停和大幅涨跌的图标', async ({ monitor }) => {
  const { service, store } = monitor
  service.setPaused(true)
  await service.refresh()
  store.update({ stocks: ['MSFT', 'TSLA', 'GOOG', 'AAPL'].map((symbol) => ({ symbol, rules: {} })) })
  service.saveSettings({ ...store.current.settings, traySymbol: 'AAPL', trayMode: 'percent' })
  const snapshot = service.snapshot()
  const { panel, tooltip, badge } = trayModel(snapshot)
  expect(panel.rows.map((row) => row.symbol)).toEqual(['AAPL', 'MSFT', 'TSLA', 'GOOG'])
  expect(tooltip.split('\n')[1]).toBe('Apple 97.00 -3.00%')
  expect(tooltip).not.toContain('GOOG')
  expect(badge.text).toBe('3.0')
  for (const [percent, text] of [[2.34, '2.3'], [-10.23, '10'], [102, '99+']] as const) {
    const next = trayModel({ ...snapshot, quotes: { AAPL: { ...quote, percent } } }).badge
    expect(next.text).toBe(text)
    expect(badgeBitmap(next, 16, Buffer.alloc(1024))).toHaveLength(1024)
  }
  service.removeStock('AAPL')
  expect(store.current.settings.traySymbol).toBe('')
  service.saveSettings({ ...store.current.settings, trayTooltip: false, trayMode: 'status' })
  expect(trayModel(service.snapshot())).toMatchObject({ tooltip: '股票监控 · 已暂停', badge: { text: 'II' } })
})

test('托盘按股票区分行情缺失、整批失败和恢复，不展示缓存涨跌幅', async ({ monitor }) => {
  const { service, store, quotes } = monitor
  const apple = { ...quote, percent: 2.3, current: 102.3 }
  const msft = { ...quote, symbol: 'MSFT', name: 'Microsoft', percent: 1 }
  store.update({ stocks: ['MSFT', 'AAPL'].map((symbol) => ({ symbol, rules: {} })) })
  service.saveSettings({ ...store.current.settings, trayMode: 'percent', traySymbol: 'AAPL' })
  quotes.mockResolvedValueOnce([apple, msft]).mockResolvedValueOnce([msft])
  await service.refresh()
  expect(trayModel(service.snapshot()).badge.text).toBe('2.3')
  await service.refresh()
  const partial = trayModel(service.snapshot())
  expect(partial.badge.text).toBe('!')
  expect(partial.tooltip).toContain('Apple 更新失败')
  expect(partial.tooltip).not.toContain('+2.30%')
  expect(partial.panel.rows[0].percent).toBeUndefined()
  expect(partial.panel.rows[1].percent).toBe(1)
  expect(service.snapshot().quotes.AAPL).toEqual(apple)

  quotes.mockResolvedValueOnce([apple]).mockRejectedValueOnce(new Error('断网')).mockResolvedValueOnce([apple, msft])
  await service.refresh()
  expect(trayModel(service.snapshot()).badge.text).toBe('2.3')
  service.setPaused(true)
  await service.refresh()
  expect(trayModel(service.snapshot()).badge.text).toBe('!')
  await service.refresh()
  expect(trayModel(service.snapshot()).badge.text).toBe('2.3')
})

test('暂停跨本地午夜后今日异动清零，保留未读且不请求行情', async ({ monitor }) => {
  const { service, quotes } = monitor
  vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 59, 500))
  quotes.mockResolvedValueOnce([{ ...quote, timestamp: Date.now() }])
  await service.refresh()
  service.setPaused(true)
  let tooltip = trayModel(service.snapshot()).tooltip
  scheduleMidnight(() => { tooltip = trayModel(service.snapshot()).tooltip })
  await vi.advanceTimersByTimeAsync(499)
  expect(tooltip).toContain('今日异动 1 次 · 未读 1 条')
  await vi.advanceTimersByTimeAsync(1)
  expect(tooltip).toContain('今日异动 0 次 · 未读 1 条')
  expect(trayModel(service.snapshot()).panel.alerts).toEqual([])
  expect(service.snapshot().alerts).toHaveLength(1)
  expect(quotes).toHaveBeenCalledTimes(1)
})

test('暂停时删除缺失股立即重算错误，最后一只缺失股移除后恢复正常', async ({ monitor }) => {
  const { service, store, quotes, publish } = monitor
  store.update({ stocks: ['AAPL', 'TSLA', 'MSFT'].map((symbol) => ({ symbol, rules: {} })) })
  service.setPaused(true)
  quotes.mockResolvedValueOnce([{ ...quote, symbol: 'MSFT' }])
  await service.refresh()
  expect(service.snapshot().error).toContain('AAPL、TSLA')
  service.removeStock('TSLA')
  expect(service.snapshot().error).toBe('雪球未返回有效行情：AAPL。请核对代码或稍后刷新。')
  service.removeStock('AAPL')
  expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ missingQuotes: [], error: null }))
  expect(trayModel(service.snapshot()).panel.error).toBeNull()
  expect(quotes).toHaveBeenCalledTimes(1)
})

test('删除股票不把请求失败误报为个股行情缺失', async ({ monitor }) => {
  const { service, store, quotes } = monitor
  store.update({ stocks: ['AAPL', 'MSFT'].map((symbol) => ({ symbol, rules: {} })) })
  quotes.mockRejectedValueOnce(new Error('断网'))
  await service.refresh()
  service.removeStock('AAPL')
  expect(service.snapshot()).toMatchObject({ missingQuotes: ['MSFT'], error: '行情更新失败。断网' })
})

test('盘前只补拉一次，每分钟检查开市，开市后按设置间隔刷新', async ({ monitor }) => {
  const { service, quotes, publish, store } = monitor
  vi.setSystemTime(Date.parse('2026-12-04T14:28:00Z'))
  service.start()
  await vi.advanceTimersByTimeAsync(0)
  expect(service.snapshot()).toMatchObject({ offHours: true, quotes: { AAPL: quote } })
  expect(trayModel(service.snapshot()).panel).toMatchObject({ offHours: true, status: '休市待机' })
  publish.mockClear()
  await vi.advanceTimersByTimeAsync(59_999)
  expect(publish).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(publish).toHaveBeenCalled()
  expect(quotes).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(service.snapshot().offHours).toBe(false)
  expect(quotes).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(store.current.settings.pollSeconds * 1000)
  expect(quotes).toHaveBeenCalledTimes(3)
})

test('多市场只补拉缺报价的休市股，手动刷新拉取全部股票', async ({ monitor }) => {
  const { service, quotes, store } = monitor
  const hk = { ...quote, symbol: '00700', marketStatus: '休市' }
  await service.refresh()
  quotes.mockResolvedValueOnce([quote, hk])
  service.addStock(hk.symbol)
  await vi.advanceTimersByTimeAsync(0)
  expect(quotes).toHaveBeenLastCalledWith(['AAPL', hk.symbol], '')
  expect(service.snapshot().offHours).toBe(false)
  await vi.advanceTimersByTimeAsync(store.current.settings.pollSeconds * 1000)
  expect(quotes).toHaveBeenLastCalledWith(['AAPL'], '')
  expect(service.snapshot()).toMatchObject({ quotes: { '00700': hk }, missingQuotes: [] })
  quotes.mockResolvedValueOnce([quote, hk])
  await service.refresh()
  expect(quotes).toHaveBeenLastCalledWith(['AAPL', hk.symbol], '')
})

test('交易时段同市场全部休市才待机，非休市报价清除标记，跨日自动恢复', async ({ monitor }) => {
  const { service, quotes, store } = monitor
  store.update({ stocks: ['AAPL', 'MSFT'].map(symbol => ({ symbol, rules: {} })) })
  const closed = [{ ...quote, marketStatus: '休市' }, { ...quote, symbol: 'MSFT', marketStatus: ' 休市 ' }]
  quotes.mockResolvedValue(closed)
  await service.refresh()
  expect(service.snapshot().offHours).toBe(true)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(quotes).toHaveBeenCalledTimes(1)
  quotes.mockResolvedValueOnce([quote, closed[1]])
  await service.refresh()
  expect(service.snapshot().offHours).toBe(false)
  await service.refresh()
  expect(service.snapshot().offHours).toBe(true)
  vi.setSystemTime(Date.parse('2026-12-07T15:00:00Z'))
  quotes.mockResolvedValueOnce([quote, closed[1]])
  await vi.advanceTimersByTimeAsync(60_000)
  expect(quotes).toHaveBeenCalledTimes(4)
  expect(service.snapshot().offHours).toBe(false)
})

test('周末恢复监控和变更 Cookie 保持待机，关闭开关立即恢复定时刷新', async ({ monitor }) => {
  const { service, store, quotes } = monitor
  vi.setSystemTime(quote.timestamp + 86_400_000)
  await service.refresh()
  service.setPaused(true)
  expect(service.snapshot().offHours).toBe(false)
  service.setPaused(false)
  await vi.advanceTimersByTimeAsync(0)
  service.saveSettings({ ...store.current.settings, manualCookie: 'new' })
  await vi.advanceTimersByTimeAsync(0)
  expect(quotes).toHaveBeenCalledTimes(1)
  service.saveSettings({ ...store.current.settings, skipOffHours: false })
  await vi.advanceTimersByTimeAsync(0)
  expect(service.snapshot().offHours).toBe(false)
  expect(quotes).toHaveBeenLastCalledWith(['AAPL'], 'new')
  await vi.advanceTimersByTimeAsync(store.current.settings.pollSeconds * 1000)
  expect(quotes).toHaveBeenCalledTimes(3)
})

test('同日休市与混合市场休市股不触发预警，但仍记录采样', async ({ monitor }) => {
  const { service, quotes, research, notify, store } = monitor
  const afterClose = Date.parse('2026-12-04T21:30:00Z')
  vi.setSystemTime(afterClose)
  quotes.mockResolvedValueOnce([{ ...quote, timestamp: afterClose }])
  service.start()
  await vi.advanceTimersByTimeAsync(0)
  expect(service.snapshot()).toMatchObject({ offHours: true, alerts: [], trends: {} })
  expect(service.snapshot().samples.AAPL.points).toHaveLength(1)
  expect(research).not.toHaveBeenCalled()
  expect(notify).not.toHaveBeenCalled()

  // 周一美股开市、港股休市：仅美股触发预警，港股不预警
  const nextOpen = Date.parse('2026-12-07T15:00:00Z')
  vi.setSystemTime(nextOpen)
  const us = { ...quote, timestamp: nextOpen }
  const hk = { ...quote, symbol: '00700', name: '腾讯控股', marketStatus: '已收盘', timestamp: nextOpen }
  store.update({ stocks: [{ symbol: 'AAPL', rules: {} }, { symbol: '00700', rules: {} }] })
  quotes.mockResolvedValueOnce([us, hk])
  await service.refresh()
  expect(store.current.alerts.map((alert) => alert.quote.symbol)).toEqual(['AAPL'])
  expect(service.snapshot().samples['00700'].points).toHaveLength(1)
})

test('自动轮询在途时手动刷新补刷全量，同级强制刷新仍合并', async ({ monitor }) => {
  const { service, quotes, store } = monitor
  const hk = { ...quote, symbol: '00700', name: '腾讯控股', marketStatus: '已收盘' }
  store.update({ stocks: [{ symbol: 'AAPL', rules: {} }, { symbol: '00700', rules: {} }] })
  quotes.mockResolvedValueOnce([quote, hk])
  await service.refresh()

  let finishAuto!: (list: StockQuote[]) => void
  quotes.mockReturnValueOnce(new Promise<StockQuote[]>((resolve) => { finishAuto = resolve }))
    .mockResolvedValueOnce([quote, { ...hk, current: 96, timestamp: hk.timestamp + 1000 }])
  const auto = service.refresh(false)
  const manual = service.refresh()
  expect(service.refresh()).toBe(manual)
  expect(manual).not.toBe(auto)
  finishAuto([quote])
  await manual
  expect(quotes).toHaveBeenCalledTimes(3)
  expect(quotes).toHaveBeenNthCalledWith(2, ['AAPL'], '')
  expect(quotes).toHaveBeenNthCalledWith(3, ['AAPL', '00700'], '')
  expect(service.snapshot().quotes['00700'].current).toBe(96)
})

test('休市期间持续缺失行情时按 60 秒低频重试', async ({ monitor }) => {
  const { service, quotes } = monitor
  vi.setSystemTime(quote.timestamp + 86_400_000)
  quotes.mockResolvedValue([])
  service.start()
  await vi.advanceTimersByTimeAsync(0)
  expect(service.snapshot().offHours).toBe(true)
  expect(quotes).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(59_999)
  expect(quotes).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(1)
  expect(quotes).toHaveBeenCalledTimes(2)
})
