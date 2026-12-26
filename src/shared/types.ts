export interface AlertRules {
  dailyDropThreshold: number | null
  dailyRiseThreshold: number | null
  stepDown: number | null
  stepUp: number | null
  drawdown: number | null
  rebound: number | null
  cooldownMinutes: number
}

export interface StockConfig {
  symbol: string
  rules: Partial<AlertRules>
}

export interface PriceSample {
  timestamp: number
  price: number
}

export interface StockSamples {
  tradingDay: string
  points: PriceSample[]
}

export interface StockQuote {
  symbol: string
  name: string
  current: number
  percent: number
  change: number
  open: number | null
  lastClose: number
  high: number | null
  low: number | null
  volume: number | null
  amount: number | null
  turnoverRate: number | null
  amplitude: number | null
  timestamp: number
  marketStatus: string
  region: string
}

export interface TrendState {
  tradingDay: string
  high: number
  low: number
  anchor: number | null
  riseAnchor: number | null
  lastAlertAt: number | null
  lastDropAlertAt?: number | null
  lastRiseAlertAt?: number | null
  lastQuoteAt: number
  dailyDropTriggered: boolean
  dailyRiseTriggered: boolean
  drawdownTriggered: boolean
  reboundTriggered: boolean
  recheckOnUpgrade?: boolean
}

export type AlertKind = 'daily_threshold' | 'step_down' | 'step_up' | 'drawdown' | 'rebound' | 'manual'

export interface AlertSignal {
  kind: AlertKind
  changePercent: number
  threshold: number | null
  referencePrice: number | null
  trend: TrendState | null
}

export interface AlertEvent extends AlertSignal {
  id: string
  createdAt: number
  quote: StockQuote
  unread?: boolean
  simulated?: boolean // 仅旧版模拟记录使用
  report: AiReport
}

export interface AiReport {
  status: 'pending' | 'completed' | 'submitted' | 'failed'
  markdown?: string
  error?: string
  conversationId?: string
  conversationStatus?: string
}

export interface AiSettings {
  mode: 'codex' | 'sdk_cli' | 'conversation_api'
  cliCommand: string
  cliArgs: string[]
  address: string
  csrfToken: string
  model: string
  projectId: string
  getConversation: boolean
  timeoutSeconds: number
  systemInstruction: string
}

export interface AppSettings {
  pollSeconds: number
  skipOffHours: boolean
  closeToTray: boolean
  startInTray: boolean
  trayMode: 'unread' | 'percent' | 'status'
  traySymbol: string
  trayTooltip: boolean
  trayClick: boolean
  trayRows: number
  trayAlertsFirst: boolean
  notifications: boolean
  manualCookie: string
  rules: AlertRules
  ai: AiSettings
}

export interface MonitorSnapshot {
  stocks: StockConfig[]
  quotes: Record<string, StockQuote>
  missingQuotes: string[]
  trends: Record<string, TrendState>
  samples: Record<string, StockSamples>
  alerts: AlertEvent[]
  settings: AppSettings
  paused: boolean
  offHours: boolean
  refreshing: boolean
  lastUpdatedAt: number | null
  error: string | null
}

export interface ConnectionResult {
  ok: boolean
  message: string
}

export type Navigation = { page: 'settings' } | { page: 'stocks'; symbol: string } | { page: 'alerts'; id?: string }

export type PanelData = ReturnType<typeof import('../main/trayModel').trayModel>['panel']
export interface PanelApi {
  onData(listener: (data: PanelData) => void): () => void
  open(target?: Navigation): Promise<void>
  refresh(): Promise<void>
  setPaused(paused: boolean): Promise<void>
  hide(): Promise<void>
}

export interface StockMonitorApi {
  snapshot(): Promise<MonitorSnapshot>
  addStock(symbol: string): Promise<void>
  removeStock(symbol: string): Promise<void>
  updateRules(symbol: string, rules: Partial<AlertRules>): Promise<void>
  saveSettings(settings: AppSettings): Promise<void>
  setPaused(paused: boolean): Promise<void>
  refresh(): Promise<void>
  research(symbol: string): Promise<string>
  retryResearch(id: string): Promise<void>
  testConnection(settings: AiSettings): Promise<ConnectionResult>
  openSource(url: string): Promise<void>
  onSnapshot(listener: (snapshot: MonitorSnapshot) => void): () => void
  markRead(id: string): Promise<void>
  onNavigate(listener: (target: Navigation | null) => void): () => void
}

export const ALERT_LABELS: Record<AlertKind, string> = {
  daily_threshold: '昨收涨跌阈值',
  step_down: '持续下探',
  step_up: '持续拉升',
  drawdown: '日内高点回落',
  rebound: '低点反弹',
  manual: '手动调研',
}
