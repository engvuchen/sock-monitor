import type { AiSettings, AlertRules, AppSettings } from './types'

export const DEFAULT_SETTINGS: AppSettings = {
  pollSeconds: 30,
  closeToTray: true,
  startInTray: true,
  trayMode: 'unread',
  traySymbol: '',
  trayTooltip: true,
  trayClick: true,
  trayRows: 5,
  trayAlertsFirst: true,
  notifications: true,
  manualCookie: '',
  rules: { dailyThreshold: -2, stepDown: 2, drawdown: null, cooldownMinutes: 5 },
  ai: {
    mode: 'sdk_cli', cliCommand: 'agy',
    cliArgs: ['--mode', 'auto', '--model', 'gemini-4-hydrogen-low', '--print', '{prompt}'],
    address: '', csrfToken: '', model: '', projectId: '', getConversation: true,
    timeoutSeconds: 120, systemInstruction: '',
  },
}

export function numberInRange(value: number, min: number, max: number, label: string) {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${label}须在 ${min} 到 ${max} 之间。`)
  }
}

export function validateRules(rules: Partial<AlertRules>) {
  if (rules.dailyThreshold !== undefined) {
    numberInRange(Math.abs(rules.dailyThreshold), 0.01, 100, '昨收阈值绝对值（%）')
  }
  if (rules.stepDown !== undefined) numberInRange(rules.stepDown, 0.01, 99.99, '续跌步长（%）')
  if (rules.drawdown != null) numberInRange(rules.drawdown, 0.01, 99.99, '高点回落（%）')
  if (rules.cooldownMinutes !== undefined) numberInRange(rules.cooldownMinutes, 0, 1440, '冷却时间（分钟）')
}

export function validateAi(settings: AiSettings) {
  numberInRange(settings.timeoutSeconds, 5, 900, 'AI 超时（秒）')
  if (settings.mode === 'sdk_cli') {
    if (!settings.cliCommand.trim()) throw new Error('请填写 agy 可执行文件的名称或完整路径。')
    if (!Array.isArray(settings.cliArgs) || settings.cliArgs.some((arg) => typeof arg !== 'string')) {
      throw new Error('CLI 参数须为 JSON 字符串数组。')
    }
  }
}

export function validateSettings(settings: AppSettings) {
  numberInRange(settings.pollSeconds, 5, 3600, '轮询间隔（秒）')
  if (!['unread', 'percent', 'status'].includes(settings.trayMode)) throw new Error('无效的托盘图标模式。')
  numberInRange(settings.trayRows, 1, 8, '面板显示行数')
  if (!Number.isInteger(settings.trayRows)) throw new Error('面板显示行数须为整数。')
  validateRules(settings.rules)
  validateAi(settings.ai)
}
