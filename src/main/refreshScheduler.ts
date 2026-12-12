export class RefreshScheduler {
  private timer?: ReturnType<typeof setTimeout>
  private active?: Promise<void>
  private queued = false
  private stopped = false

  constructor(
    private readonly poll: () => Promise<void>,
    private readonly delayMs: () => number | null,
    private readonly onChange: () => void,
  ) {}

  get refreshing() { return Boolean(this.active) }
  get isStopped() { return this.stopped }

  stop() {
    this.stopped = true
    clearTimeout(this.timer)
  }

  schedule() {
    clearTimeout(this.timer)
    if (this.stopped || this.active) return
    const delay = this.delayMs()
    if (delay !== null) this.timer = setTimeout(() => void this.refresh(), delay)
  }

  // 配置变化需要用新参数再请求一次，普通手动刷新只需等待当前请求。
  requestFreshData() {
    if (this.active) this.queued = true
    else void this.refresh()
  }

  refresh(): Promise<void> {
    if (this.active) return this.active
    if (this.stopped) return Promise.resolve()
    clearTimeout(this.timer)
    this.active = this.poll().finally(() => {
      this.active = undefined
      this.onChange()
      if (this.queued) {
        this.queued = false
        void this.refresh()
      } else {
        this.schedule()
      }
    })
    this.onChange()
    return this.active
  }
}
