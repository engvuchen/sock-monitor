import type { AiReport, AiSettings, AlertEvent } from '../shared/types'
import { Antigravity, messageOf } from './antigravity'
import type { Store } from './store'

export class ResearchQueue {
  private tail = Promise.resolve()
  private stopped = false

  constructor(
    private readonly store: Store,
    private readonly ai: Antigravity,
    private readonly notify: (alert: AlertEvent) => void,
    private readonly onChange: (error?: string) => void,
  ) {}

  stop() {
    this.stopped = true
  }

  start(alert: AlertEvent) {
    if (this.store.current.settings.notifications && alert.kind !== 'manual') this.notify(alert)
    this.enqueue(alert)
  }

  retry(id: string) {
    const existing = this.store.current.alerts.find((item) => item.id === id)
    if (!existing) throw new Error('找不到对应的异动记录。')
    if (existing.report.status === 'pending') return
    const pending = { ...existing, report: { status: 'pending' as const } }
    this.save(pending)
    this.onChange()
    this.enqueue(pending)
  }

  private enqueue(alert: AlertEvent) {
    const { ai } = this.store.current.settings
    this.tail = this.tail.then(() => this.run(alert, ai))
  }

  private async run(alert: AlertEvent, settings: AiSettings) {
    if (this.stopped) return
    const report: AiReport = await this.ai.research(alert, settings).catch((error: unknown) => ({
      status: 'failed' as const, error: messageOf(error),
    }))
    if (this.stopped) return
    try {
      this.save({ ...alert, report })
    } catch (error) {
      this.onChange(`调研结果保存失败。${messageOf(error)}`)
      return
    }
    this.onChange()
  }

  private save(alert: AlertEvent) {
    this.store.update({ alerts: this.store.current.alerts.map((item) => item.id === alert.id ? { ...item, report: alert.report } : item) })
  }
}
