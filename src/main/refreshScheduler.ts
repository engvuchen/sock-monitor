export class RefreshScheduler {
  private timer?: ReturnType<typeof setTimeout>
  private active?: Promise<void>
  private activeForce = false
  private queued?: { force: boolean; promise: Promise<void> }
  private stopped = false

  constructor(
    private readonly poll: (force: boolean) => Promise<void>,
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
    if (delay !== null) this.timer = setTimeout(() => void this.refresh(false), delay)
  }

  // 配置变化需要用新参数再请求一次，普通手动刷新只需等待当前请求。
  requestFreshData() {
    if (this.active) this.enqueue(false)
    else void this.refresh(false)
  }

  refresh(force: boolean): Promise<void> {
    if (this.stopped) return Promise.resolve()
    if (this.active) {
      // 自动轮询只拉取开市市场；期间收到手动强制刷新需补刷一次全量。
      return force && !this.activeForce ? this.enqueue(true) : this.active
    }
    clearTimeout(this.timer)
    this.activeForce = force
    const run = this.poll(force).finally(() => {
      this.active = undefined
      this.activeForce = false
      this.onChange()
      if (!this.queued) this.schedule()
    })
    this.active = run
    this.onChange()
    return run
  }

  private enqueue(force: boolean): Promise<void> {
    if (this.queued) {
      if (force) this.queued.force = true
      return this.queued.promise
    }
    const queued = {
      force,
      promise: this.active!.then(() => {
        const next = this.queued
        this.queued = undefined
        if (!next || this.stopped) return
        return this.refresh(next.force)
      }),
    }
    this.queued = queued
    return queued.promise
  }
}
