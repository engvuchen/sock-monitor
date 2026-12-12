import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import type { AlertEvent, AppSettings, StockConfig, TrendState } from '../shared/types'
import { DEFAULT_SETTINGS, validateSettings } from '../shared/settings'

interface StoredData {
  settings: AppSettings
  stocks: StockConfig[]
  alerts: AlertEvent[]
  trends: Record<string, TrendState>
  paused: boolean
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
      rules: { ...DEFAULT_SETTINGS.rules, ...saved.settings?.rules },
      ai: { ...DEFAULT_SETTINGS.ai, ...saved.settings?.ai },
    }
    validateSettings(settings)
    this.data = { stocks: [], alerts: [], trends: {}, paused: false, ...saved, settings }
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
