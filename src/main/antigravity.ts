import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { AiReport, AiSettings, AlertEvent, ConnectionResult } from '../shared/types'
import { ALERT_LABELS } from '../shared/types'
import { validateAi } from '../shared/settings'

const SERVICE = '/product.v1.ConversationService/'
const SYSTEM = '你是金融异动研究助手。仅使用公开资料进行研究，区分可核实事实和推测，严禁编造新闻、数据或来源。不要执行交易、修改本地文件或运行命令。直接输出最终的简体中文 Markdown 调研报告，不要先写计划或询问确认。'

export function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

export function buildResearchPrompt(alert: AlertEvent) {
  const { quote, trend } = alert
  const formatPercent = (value: number) => `${value.toFixed(2)}%`
  const direction = alert.kind === 'step_down' ? '股价相对前一锚点继续下探，核查是否为持续下跌或破位，结合成交和市场表现验证。' : ''
  return [
    `请调研 ${quote.name}（${quote.symbol}）的股票异动并用简体中文输出 Markdown 调研报告。`,
    alert.simulated ? '这是模拟异动，行情为测试数据。明确标注模拟，不将这些价格或跌幅描述为实际市场事件。' : '',
    `行情时间 ${new Date(quote.timestamp).toISOString()}。现价 ${quote.current}，昨收 ${quote.lastClose}，较昨收 ${formatPercent(quote.percent)}，日内高低 ${quote.high ?? '未知'} / ${quote.low ?? '未知'}，成交量 ${quote.volume ?? '未知'}，成交额 ${quote.amount ?? '未知'}，市场状态 ${quote.marketStatus || '未知'}。`,
    `触发原因：${ALERT_LABELS[alert.kind]}。相对参考价变化 ${formatPercent(alert.changePercent)}。参考价 ${alert.referencePrice ?? '无'}，阈值 ${alert.threshold === null ? '无' : formatPercent(alert.threshold)}。`,
    trend ? `交易日 ${trend.tradingDay}，截至触发时的日内高低 ${trend.high} / ${trend.low}，下一续跌监测锚点 ${trend.anchor ?? '无'}。` : '',
    direction,
    '先给出简短结论，再核实公司公告、行业与指数表现、宏观和同期事件。逐项给出来源链接及发布时间，区分已确认事实、可能原因和待验证事项。证据不足时写明缺口。',
  ].filter(Boolean).join('\n\n')
}

function localEndpoint(settings: AiSettings) {
  const address = settings.address.trim() || process.env.ANTIGRAVITY_LS_ADDRESS?.trim()
  const token = settings.csrfToken.trim() || process.env.ANTIGRAVITY_CSRF_TOKEN?.trim()
  if (!address) throw new Error('请在设置中填写本地语言服务地址，或设置 ANTIGRAVITY_LS_ADDRESS。')
  if (!token) throw new Error('请在设置中填写 CSRF Token，或设置 ANTIGRAVITY_CSRF_TOKEN 后重启客户端。')
  const source = address.includes('://') ? address : `http://${address}`
  const url = URL.parse(source)
  if (!url || url.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('语言服务地址须为本机 HTTP 地址，例如 127.0.0.1:端口。')
  }
  return { origin: url.origin, token }
}

interface Conversation {
  id?: string
  conversationId?: string
  status?: string
  summary?: string
  markdown?: string
  state?: { runState?: string; summary?: string }
  conversation?: Conversation
}

export class Antigravity {
  constructor(
    private readonly script: string,
    private readonly workDirectory: string,
    private readonly request: typeof fetch = fetch,
  ) {}

  async test(settings: AiSettings): Promise<ConnectionResult> {
    try {
      validateAi(settings)
      if (settings.mode === 'conversation_api') {
        const id = await this.createConversation(settings, 'Sock Monitor 连接测试', '请用一句话回复连接正常。')
        return { ok: true, message: `已连接本地语言服务，测试会话 ID 为 ${id}。` }
      }
      if (settings.backend === 'python_sdk') {
        await this.python(settings, '--check', '')
        return { ok: true, message: 'Python 与 Antigravity SDK 环境检测通过。实际调研使用所配置模型的认证。' }
      }
      await this.cli(settings, '这是连接测试。请只回复“连接正常”。')
      return { ok: true, message: 'agy 已执行测试请求并返回回复。' }
    } catch (error) {
      return { ok: false, message: messageOf(error) }
    }
  }

  async research(alert: AlertEvent, settings: AiSettings): Promise<AiReport> {
    const prompt = buildResearchPrompt(alert)
    if (settings.mode === 'sdk_cli') {
      const markdown = await (settings.backend === 'python_sdk' ? this.python(settings, '--query', prompt) : this.cli(settings, prompt))
      return { status: 'completed', markdown }
    }
    const conversationId = await this.createConversation(settings, `${alert.quote.symbol} ${ALERT_LABELS[alert.kind]}`, prompt)
    const result: AiReport = { status: 'submitted', conversationId }
    if (!settings.getConversation) return result
    try {
      const payload = await this.connect(settings, 'GetConversation', { conversationId })
      const conversation = payload.conversation ?? payload
      const status = conversation.state?.runState ?? conversation.status
      const markdown = conversation.markdown ?? conversation.state?.summary ?? conversation.summary
      return {
        ...result,
        conversationStatus: typeof status === 'string' ? status : undefined,
        markdown: typeof markdown === 'string' ? markdown : undefined,
      }
    } catch (error) {
      return { ...result, error: `会话已创建，但查询状态失败。${messageOf(error)}` }
    }
  }

  private python(settings: AiSettings, action: '--check' | '--query', prompt: string) {
    return this.run(settings.pythonCommand.trim(), ['-X', 'utf8', this.script, action, '--timeout', String(settings.timeoutSeconds)], prompt, settings, this.system(settings))
  }

  private cli(settings: AiSettings, prompt: string) {
    const input = `${this.system(settings)}\n\n${prompt}`
    const inline = settings.cliArgs.some((arg) => arg.includes('{prompt}'))
    const args = settings.cliArgs.map((arg) => arg.replaceAll('{prompt}', input))
    let command = settings.cliCommand.trim()
    if (command.toLowerCase() === 'agy' && process.env.LOCALAPPDATA) {
      const localAgy = join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe')
      if (existsSync(localAgy)) command = localAgy
    }
    return this.run(command, args, inline ? '' : input, settings)
  }

  private system(settings: AiSettings) {
    return [SYSTEM, settings.systemInstruction.trim()].filter(Boolean).join('\n')
  }

  private run(command: string, args: string[], input: string, settings: AiSettings, instruction = '') {
    const env: NodeJS.ProcessEnv = { ...process.env, PYTHONIOENCODING: 'utf-8', SOCK_MONITOR_SYSTEM_INSTRUCTION: instruction }
    delete env.ANTIGRAVITY_CSRF_TOKEN
    delete env.ANTIGRAVITY_LS_ADDRESS
    return new Promise<string>((resolve, reject) => {
      const child = execFile(command, args, {
        cwd: this.workDirectory, env, windowsHide: true, encoding: 'utf8',
        timeout: settings.timeoutSeconds * 1000 + (instruction ? 3000 : 0), maxBuffer: 2 * 1024 * 1024,
      }, (error, stdout, stderr) => {
        if (error) {
          if (error.code === 'ENOENT') reject(new Error(`找不到 ${command}。请安装${instruction ? ' Python' : ' Antigravity CLI'}，并填写可执行文件完整路径或检查 PATH。`))
          else if (error.killed) reject(new Error(`AI 执行超时，请检查服务或调高超时。${stderr.trim().slice(0, 600)}`))
          else reject(new Error(`AI 执行失败。${stderr.trim().slice(0, 1200) || `退出状态 ${error.code ?? error.signal ?? '未知'}。`}`))
        } else if (!stdout.trim()) {
          reject(new Error(`AI 没有返回文本。${stderr.trim().slice(0, 600)}`))
        } else {
          resolve(stdout.trim())
        }
      })
      child.stdin?.on('error', (error: NodeJS.ErrnoException) => {
        if (error.code !== 'EPIPE') reject(new Error(`无法写入 AI 进程输入。${error.message}`))
      })
      child.stdin?.end(input, 'utf8')
    })
  }

  private async createConversation(settings: AiSettings, title: string, prompt: string) {
    const model = settings.model.trim()
    const projectId = settings.projectId.trim()
    const payload = await this.connect(settings, 'CreateConversation', {
      title, tags: ['stock-monitor'],
      prompt: [{ text: `${this.system(settings)}\n\n${prompt}` }],
      ...(model ? { model } : {}),
      ...(projectId ? { projectId } : {}),
    })
    const id = payload.conversationId ?? payload.id ?? payload.conversation?.id ?? payload.conversation?.conversationId
    if (typeof id !== 'string' || !id) throw new Error('语言服务返回成功，但响应缺少会话 ID。请核对接口版本。')
    return id
  }

  private async connect(settings: AiSettings, method: 'CreateConversation' | 'GetConversation', body: object): Promise<Conversation> {
    const { origin, token } = localEndpoint(settings)
    const response = await this.request(`${origin}${SERVICE}${method}`, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(settings.timeoutSeconds * 1000),
      headers: { 'Content-Type': 'application/json', 'Connect-Protocol-Version': '1', 'x-antigravity-csrf-token': token },
      body: JSON.stringify(body),
    }).catch((error: unknown) => {
      if (error instanceof Error && error.name === 'TimeoutError') throw new Error('本地 Antigravity 服务响应超时。')
      throw new Error(`无法连接本地 Antigravity 语言服务 ${origin}。请确认服务已启动且地址正确。`)
    })
    if (!response.ok) {
      await response.body?.cancel()
      const hint = [401, 403].includes(response.status) ? '请确认 CSRF Token 与当前服务一致。' : '请核对服务版本、模型及项目设置。'
      throw new Error(`${method} 失败（HTTP ${response.status}）。${hint}`)
    }
    const payload: unknown = await response.json().catch(() => { throw new Error(`${method} 响应不是有效的 JSON。`) })
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error(`${method} 响应缺少会话数据。`)
    return payload as Conversation
  }
}
