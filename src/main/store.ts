import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import type { AlertEvent, AlertRules, AppSettings, StockConfig, StockSamples, TrendState } from '../shared/types'
import { DEFAULT_SETTINGS, validateSettings } from '../shared/settings'

interface StoredData {
  settings: AppSettings
  stocks: StockConfig[]
  alerts: AlertEvent[]
  trends: Record<string, TrendState>
  samples: Record<string, StockSamples>
  paused: boolean
}

type SavedRules = Partial<AlertRules> & { dailyThreshold?: number }

function migrateRules({ dailyThreshold = 0, ...rules }: SavedRules) {
  if (dailyThreshold < 0 && rules.dailyDropThreshold === undefined) rules.dailyDropThreshold = -dailyThreshold
  if (dailyThreshold > 0 && rules.dailyRiseThreshold === undefined) rules.dailyRiseThreshold = dailyThreshold
  return rules
}

export class Store {
  private data: StoredData

  constructor(private readonly file: string) {
    let saved: Partial<StoredData> = {}
    try {
      saved = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as Partial<StoredData>
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    const settings = {
      ...DEFAULT_SETTINGS, ...saved.settings,
      rules: { ...DEFAULT_SETTINGS.rules, ...migrateRules(saved.settings?.rules ?? {}) },
      ai: { ...DEFAULT_SETTINGS.ai, ...saved.settings?.ai },
    }
    // 仅迁移旧版随附的 agy 配置，用户改过的模型、参数和超时保持原样。
    const { ai } = settings
    if (ai.mode === 'sdk_cli' && ai.cliCommand === 'agy' && ai.timeoutSeconds === 120 &&
      JSON.stringify(ai.cliArgs) === '["--mode","auto","--model","gemini-helium-medium","--print","{prompt}"]') {
      ai.mode = DEFAULT_SETTINGS.ai.mode
      ai.cliArgs = DEFAULT_SETTINGS.ai.cliArgs
      ai.timeoutSeconds = DEFAULT_SETTINGS.ai.timeoutSeconds
    }
    validateSettings(settings)
    this.data = { stocks: [], alerts: [], trends: {}, samples: {}, paused: false, ...saved, settings }
    for (const stock of this.data.stocks) {
      const oldRules: SavedRules = stock.rules
      stock.rules = migrateRules(oldRules)
      const trend = this.data.trends[stock.symbol]
      if (!trend || !('dailyTriggered' in trend)) continue
      const { dailyTriggered, ...rest } = trend
      const threshold = oldRules.dailyThreshold ?? (saved.settings?.rules as SavedRules)?.dailyThreshold ?? -2
      this.data.trends[stock.symbol] = {
        ...rest, riseAnchor: trend.high,
        dailyDropTriggered: Boolean(dailyTriggered) && threshold < 0,
        dailyRiseTriggered: Boolean(dailyTriggered) && threshold > 0,
        reboundTriggered: false, recheckOnUpgrade: trend.lastAlertAt === null,
      }
    }
    if (this.data.alerts.some((alert) => alert.report.status === 'pending')) {
      this.update({ alerts: this.data.alerts.map((alert) => alert.report.status === 'pending' ? {
        ...alert, report: { status: 'failed', error: '上次退出程序时调研尚未完成。可从自选股页面重新发起调研。' },
      } : alert) })
    }
  }

  get current() { return this.data }

  update(patch: Partial<StoredData>) {
    const next = { ...this.data, ...patch }
    const temporary = `${this.file}.tmp`
    try {
      writeFileSync(temporary, JSON.stringify(next, null, 2), { encoding: 'utf8', flush: true, mode: 0o600 })
      renameSync(temporary, this.file)
    } catch (error) {
      rmSync(temporary, { force: true })
      throw error
    }
    this.data = next
  }
}
