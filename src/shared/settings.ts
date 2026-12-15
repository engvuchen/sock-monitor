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
  rules: { dailyDropThreshold: 2, dailyRiseThreshold: 2, stepDown: 2, stepUp: 2, drawdown: null, rebound: 2, cooldownMinutes: 5 },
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

export const RULE_FIELDS = [
  { key: 'dailyDropThreshold', label: '昨收下跌阈值（%）', min: 0.01, max: 100 },
  { key: 'dailyRiseThreshold', label: '昨收上涨阈值（%）', min: 0.01, max: 100 },
  { key: 'stepDown', label: '续跌步长（%）', min: 0.01, max: 99.99 },
  { key: 'stepUp', label: '续涨步长（%）', min: 0.01, max: 99.99 },
  { key: 'drawdown', label: '日内高点回落（%）', min: 0.01, max: 99.99 },
  { key: 'rebound', label: '日内低点反弹（%）', min: 0.01, max: 100 },
] as const
export const COOLDOWN = { label: '冷却时间（分钟）', min: 0, max: 1440 } as const

export function validateRules(rules: Partial<AlertRules>) {
  for (const { key, min, max, label } of RULE_FIELDS) {
    const value = rules[key]
    if (value != null) numberInRange(value, min, max, label)
  }
  if (rules.cooldownMinutes !== undefined) {
    numberInRange(rules.cooldownMinutes, COOLDOWN.min, COOLDOWN.max, COOLDOWN.label)
  }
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
