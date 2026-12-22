import { afterEach, describe, expect, it, vi } from 'vitest'
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { Antigravity, buildResearchPrompt } from '../src/main/antigravity'
import { DEFAULT_SETTINGS } from '../src/shared/settings'
import type { AlertEvent } from '../src/shared/types'

vi.mock('node:child_process', () => ({ execFile: vi.fn() }))

const settings = { ...DEFAULT_SETTINGS.ai, mode: 'conversation_api' as const, model: 'test-model', projectId: 'test-project' }
const timestamp = Date.parse('2026-12-04T02:30:00Z')
const noComparison = async () => ''
const alert: AlertEvent = {
  id: 'test', kind: 'step_down', changePercent: -2, threshold: -2, referencePrice: 98,
  createdAt: timestamp, report: { status: 'pending' },
  trend: { tradingDay: '2026-12-04', high: 100, low: 96, anchor: 96.04, lastAlertAt: timestamp, lastQuoteAt: timestamp, riseAnchor: 100, dailyDropTriggered: true, dailyRiseTriggered: false, reboundTriggered: false, drawdownTriggered: false },
  quote: { timestamp, name: '工业富联', symbol: 'SH601138', current: 96.04, lastClose: 100, percent: -3.96, change: -3.96, open: 100, low: 96, high: 100, volume: 1000, amount: 97000, turnoverRate: 1, amplitude: 4, marketStatus: '交易中', region: 'CN' },
}

afterEach(() => vi.unstubAllEnvs())

describe('Antigravity', () => {
  it.for(['npm', 'npm-separate-node', 'exe', 'desktop'] as const)('按 npm、独立程序、桌面版顺序选择 Codex（%s）', async (mode, { onTestFinished }) => {
    const local = mkdtempSync(join(tmpdir(), 'sock-codex-'))
    onTestFinished(() => rmSync(local, { recursive: true }))
    const bin = join(local, 'OpenAI', 'Codex', 'bin')
    for (const version of ['old', 'current', 'tools']) mkdirSync(join(bin, version), { recursive: true })
    const old = join(bin, 'old', 'codex.exe')
    const current = join(bin, 'current', 'codex.exe')
    writeFileSync(old, '')
    utimesSync(old, 1, 1)
    writeFileSync(current, '')
    vi.stubEnv('LOCALAPPDATA', local)
    const npm = join(local, 'npm prefix')
    const entryDir = join(npm, 'node_modules', '@openai', 'codex', 'bin')
    mkdirSync(entryDir, { recursive: true })
    const entry = join(entryDir, 'codex.js')
    const node = join(local, 'node.exe')
    writeFileSync(node, '')
    writeFileSync(join(npm, 'codex.cmd'), '')
    const useNpm = mode.startsWith('npm')
    if (useNpm) writeFileSync(entry, '')
    if (mode === 'npm') writeFileSync(join(npm, 'node.exe'), '')
    vi.stubEnv('PATH', [join(bin, mode === 'desktop' ? 'tools' : 'old'), local, npm].join(delimiter))
    const end = vi.fn()
    vi.mocked(execFile).mockImplementationOnce((_file, _args, _options, callback) => {
      callback!(null, '调研结果', '')
      return { stdin: { on: vi.fn(), end } } as unknown as ReturnType<typeof execFile>
    })
    const ai = new Antigravity('.', fetch, noComparison)
    expect(await ai.research(alert, DEFAULT_SETTINGS.ai)).toEqual({ status: 'completed', markdown: '调研结果' })
    const commands = { npm: join(npm, 'node.exe'), 'npm-separate-node': node, exe: old, desktop: current }
    expect(execFile).toHaveBeenLastCalledWith(commands[mode], [
      ...(useNpm ? [entry] : []),
      '--search', 'exec', '--ephemeral', '--ignore-user-config', '--skip-git-repo-check',
      '--sandbox', 'read-only', '--model', 'gpt-6.3-astra', '-c', 'model_reasoning_effort=medium', '-',
    ], expect.objectContaining({ timeout: 300000 }), expect.any(Function))
    expect(end).toHaveBeenCalledWith(expect.stringContaining('SH601138'), 'utf8')
  })

  it('报告 Prompt 包含市场快照、锚点和趋势上下文', () => {
    const prompt = buildResearchPrompt(alert)
    for (const text of ['SH601138', '2026-12-04T02:30:00.000Z', '持续下探', '参考价 98', '锚点 96.04', '较昨收 -3.96%', '相对参考价变化 -2.00%', '来源链接', '以行情时间为截止点', '无法联网']) expect(prompt).toContain(text)
  })

  it('旧版模拟记录重新调研时只解释测试数据，不要求检索实际公告', () => {
    const prompt = buildResearchPrompt({ ...alert, simulated: true })
    expect(prompt).toContain('【模拟异动】')
    expect(prompt).toContain('仅用测试数据')
    expect(prompt).not.toContain('主动联网')
  })

  it('手动调研不描述阈值触发', () => {
    const prompt = buildResearchPrompt({ ...alert, kind: 'manual', threshold: null })
    expect(prompt).toContain('手动调研')
    expect(prompt).not.toContain('触发参考价')
    expect(prompt).not.toContain('阈值')
  })

  it('昨收涨跌和日内回撤使用各自的比较基准', () => {
    expect(buildResearchPrompt({ ...alert, kind: 'daily_threshold' })).toContain('以昨收为基准')
    expect(buildResearchPrompt({ ...alert, kind: 'rebound' })).toContain('核查新增利好消息')
    expect(buildResearchPrompt({ ...alert, kind: 'step_up' })).toContain('续涨锚点')
    expect(buildResearchPrompt({ ...alert, kind: 'drawdown' })).toContain('以日内高点为参考价')
  })

  it('环境变量作为默认值，显式设置覆盖，并最多查询一次会话', async () => {
    vi.stubEnv('ANTIGRAVITY_LS_ADDRESS', '127.0.0.1:9200')
    vi.stubEnv('ANTIGRAVITY_CSRF_TOKEN', 'test-env-token')
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ conversationId: 'test-conversation' }))
      .mockResolvedValueOnce(Response.json({ conversation: { status: 'RUNNING', summary: '正在核查' } }))
    const ai = new Antigravity('.', fetcher, async () => '同行分时样本')
    const result = await ai.research(alert, { ...settings, address: 'http://127.0.0.1:9300' })
    expect(result).toEqual({ status: 'submitted', conversationId: 'test-conversation', conversationStatus: 'RUNNING', markdown: '正在核查' })
    const [url, init] = fetcher.mock.calls[0]
    expect(url).toBe('http://127.0.0.1:9300/product.v1.ConversationService/CreateConversation')
    expect(init).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'application/json', 'Connect-Protocol-Version': '1', 'x-antigravity-csrf-token': 'test-env-token' } })
    expect(JSON.parse(init?.body as string)).toEqual({ title: 'SH601138 持续下探', projectId: 'test-project', model: 'test-model', tags: ['stock-monitor'], prompt: [{ text: expect.stringContaining('工业富联') }] })
    expect(fetcher.mock.calls[1][0]).toBe('http://127.0.0.1:9300/product.v1.ConversationService/GetConversation')
    expect(init?.body).toContain('同行分时样本')
    expect(init?.body).toContain('上一交易日收盘')
    expect(init?.body).toContain('券商研报')
    expect(JSON.parse(fetcher.mock.calls[1][1]?.body as string)).toEqual({ conversationId: 'test-conversation' })
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('缺少 Token 时给出配置提示且不发起请求', async () => {
    vi.stubEnv('ANTIGRAVITY_CSRF_TOKEN', '')
    const fetcher = vi.fn<typeof fetch>()
    const ai = new Antigravity('.', fetcher)
    await expect(ai.test({ ...settings, address: 'localhost:9200' })).resolves.toMatchObject({ ok: false, message: expect.stringContaining('ANTIGRAVITY_CSRF_TOKEN') })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('使用手动 Token，HTTP 403 给出中文提示', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 403 }))
    const ai = new Antigravity('.', fetcher)
    await expect(ai.test({ ...settings, address: 'localhost:9200', csrfToken: 'test-local' })).resolves.toMatchObject({ ok: false, message: expect.stringContaining('请确认 CSRF Token') })
    expect(fetcher.mock.calls[0][1]?.headers).toMatchObject({ 'x-antigravity-csrf-token': 'test-local' })
  })

  it('支持标准 state.runState / state.summary 响应并在未填模型时省略 model 字段', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ conversation: { id: 'conv-state' } }))
      .mockResolvedValueOnce(Response.json({ id: 'conv-state', state: { runState: 'RUN_STATE_RUNNING', summary: '算力板块共振下探' } }))
    const ai = new Antigravity('.', fetcher, noComparison)
    const result = await ai.research(alert, { ...settings, address: '127.0.0.1:9200', csrfToken: 'test-token', model: '', projectId: '' })
    expect(result).toEqual({ status: 'submitted', conversationId: 'conv-state', conversationStatus: 'RUN_STATE_RUNNING', markdown: '算力板块共振下探' })
    const body = JSON.parse(fetcher.mock.calls[0][1]?.body as string) as Record<string, unknown>
    expect(body).not.toHaveProperty('model')
    expect(body).not.toHaveProperty('projectId')
  })

  it('查询失败后仍保留已创建会话的 ID', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ id: 'test-conversation' })).mockRejectedValueOnce(new Error('connection closed'))
    const compare = vi.fn(noComparison)
    const ai = new Antigravity('.', fetcher, compare)
    await expect(ai.research({ ...alert, simulated: true }, { ...settings, address: 'localhost:9200', csrfToken: 'test-token' })).resolves.toMatchObject({
      status: 'submitted', conversationId: 'test-conversation', error: expect.stringContaining('会话已创建'),
    })
    expect(compare).not.toHaveBeenCalled()
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
})
