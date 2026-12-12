import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { Antigravity } from '../src/main/antigravity'
import { MonitorService } from '../src/main/monitorService'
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
  const directory = mkdtempSync(join(tmpdir(), 'sock-monitor-'))
  const store = new Store(join(directory, 'data.json'))
  store.update({ stocks: [{ symbol: 'AAPL', rules: {} }] })
  const market = new XueqiuClient()
  const ai = new Antigravity('', '')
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

test('暂停期间仅更新行情，恢复后立即评估并按新间隔轮询', async ({ monitor }) => {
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
  service.updateRules('AAPL', { dailyThreshold: -5 })
  await first
  expect(store.current.alerts).toEqual([])
  expect(store.current.trends.AAPL.low).toBe(97)
  quotes.mockResolvedValueOnce([{ ...quote, timestamp: quote.timestamp - 1, current: 90 }])
  await service.refresh()
  expect(service.snapshot().quotes.AAPL).toEqual(quote)
  const last = service.refresh()
  service.removeStock('AAPL')
  await last
  expect(service.snapshot()).toMatchObject({ quotes: {}, trends: {}, alerts: [], error: null })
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

test('模拟和手动调研串行执行，失败可重试，进行中不重复提交或通知', async ({ monitor }) => {
  const { service, research, notify, store } = monitor
  service.setPaused(true)
  await service.refresh()
  let rejectFirst!: (error: Error) => void
  research.mockReturnValueOnce(new Promise<AiReport>((_, reject) => { rejectFirst = reject }))
  const id = service.research('AAPL', true)
  service.research('AAPL', false)
  service.retryResearch(id)
  await vi.advanceTimersByTimeAsync(0)
  expect(research).toHaveBeenCalledTimes(1)
  expect(store.current.trends).toEqual({})
  rejectFirst(new Error('离线'))
  await vi.advanceTimersByTimeAsync(0)
  expect(store.current.alerts).toMatchObject([
    { kind: 'manual', report: { status: 'completed' } },
    { id, simulated: true, report: { status: 'failed', error: '离线' } },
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
  let finish!: (report: AiReport) => void
  research.mockReturnValueOnce(new Promise<AiReport>((resolve) => { finish = resolve }))
  service.research('AAPL', true)
  service.research('AAPL', true)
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
  service.research('AAPL', true)
  const second = service.research('AAPL', true)
  vi.spyOn(store, 'update').mockImplementationOnce(() => { throw new Error('磁盘已满') })
  await vi.advanceTimersByTimeAsync(0)
  expect(service.snapshot().error).toBe('调研结果保存失败。磁盘已满')
  expect(store.current.alerts[0]).toMatchObject({ id: second, report: { status: 'completed' } })
})
