import { app, BrowserWindow, dialog, ipcMain, Notification, shell } from 'electron'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { AiSettings, AlertEvent, AlertRules, AppSettings, Navigation } from '../shared/types'
import { ALERT_LABELS } from '../shared/types'
import { Antigravity, messageOf } from './antigravity'
import { MonitorService } from './monitorService'
import { createTray } from './tray'
import { Store } from './store'
import { XueqiuClient } from './xueqiu'

app.setAppUserModelId('com.sockmonitor.app')

let window: BrowserWindow | null = null
let tray: ReturnType<typeof createTray> | undefined
let service: MonitorService | undefined
let quitting = false
let rendererListening = false
let pendingTarget: Navigation | null = null
const notifications = new Set<Notification>()
const page = join(__dirname, '../renderer/index.html')
const pageUrl = pathToFileURL(page).href
const devUrl = !app.isPackaged && process.env.ELECTRON_RENDERER_URL ? URL.parse(process.env.ELECTRON_RENDERER_URL) : null
const rendererDevUrl = devUrl && devUrl.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(devUrl.hostname) ? devUrl : null
const resources = app.isPackaged ? process.resourcesPath : app.getAppPath()
const icon = join(resources, 'assets', 'icon.png')

function showWindow() {
  if (!window) {
    const created = new BrowserWindow({
      width: 1340, height: 850, minWidth: 920, minHeight: 640, show: false,
      backgroundColor: '#f4f7fb', icon, autoHideMenuBar: true,
      webPreferences: { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
    })
    window = created
    created.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    created.webContents.on('will-navigate', (event) => event.preventDefault())
    created.webContents.on('did-start-loading', () => { rendererListening = false })
    created.on('close', (event) => {
      if (!quitting && service?.snapshot().settings.closeToTray) {
        event.preventDefault()
        created.hide()
      }
    })
    created.on('closed', () => {
      window = null
      rendererListening = false
      if (!quitting) app.quit()
    })
    created.once('ready-to-show', () => {
      created.show()
      created.focus()
    })
    const loadPage = rendererDevUrl ? created.loadURL(rendererDevUrl.href) : created.loadFile(page)
    void loadPage.catch((error: unknown) => {
      dialog.showErrorBox('无法打开 Sock Monitor', messageOf(error))
      app.quit()
    })
    return
  }
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
}

function openWindow(target?: Navigation) {
  showWindow()
  if (!target) return
  if (rendererListening && window) window.webContents.send('monitor:navigate', target)
  else pendingTarget = target
}

function notify(alert: AlertEvent) {
  if (!Notification.isSupported()) return
  const notification = new Notification({
    title: `${alert.simulated ? '模拟 · ' : ''}${alert.quote.name} · ${ALERT_LABELS[alert.kind]}`,
    body: `${alert.quote.symbol}  ${alert.changePercent.toFixed(2)}%\n点击查看异动与 AI 调研`, icon,
  })
  notifications.add(notification)
  notification.once('click', () => {
    openWindow({ page: 'alerts', id: alert.id })
    notifications.delete(notification)
  })
  notification.once('close', () => { notifications.delete(notification) })
  notification.once('failed', (_event, error) => {
    console.error('Windows 通知发送失败', error)
    notifications.delete(notification)
  })
  notification.show()
}

function registerIpc(monitor: MonitorService, ai: Antigravity) {
  function handle<Args extends unknown[], Result>(channel: string, handler: (...args: Args) => Result) {
    ipcMain.handle(`monitor:${channel}`, (event, ...args: Args) => {
      const frameUrl = event.senderFrame?.url ?? ''
      const allowedUrl = rendererDevUrl ? frameUrl.startsWith(`${rendererDevUrl.origin}/`) : frameUrl === pageUrl
      if (event.sender !== window?.webContents || event.senderFrame !== event.sender.mainFrame || !allowedUrl) {
        throw new Error('拒绝未知窗口访问监控服务。')
      }
      return handler(...args)
    })
  }
  handle('snapshot', () => monitor.snapshot())
  handle('add', (symbol: string) => monitor.addStock(symbol))
  handle('remove', (symbol: string) => monitor.removeStock(symbol))
  handle('rules', (symbol: string, rules: Partial<AlertRules>) => monitor.updateRules(symbol, rules))
  handle('settings', (settings: AppSettings) => monitor.saveSettings(settings))
  handle('pause', (paused: boolean) => monitor.setPaused(paused))
  handle('refresh', () => monitor.refresh())
  handle('research', (symbol: string, simulated: boolean) => monitor.research(symbol, simulated))
  handle('retry', (id: string) => monitor.retryResearch(id))
  handle('test', (settings: AiSettings) => ai.test(settings))
  handle('read', (id: string) => monitor.markRead(id))
  handle('navigate-ready', () => {
    rendererListening = true
    const target = pendingTarget
    pendingTarget = null
    return target
  })
  handle('open-source', (source: string) => {
    const url = URL.parse(source)
    if (!url || !['http:', 'https:'].includes(url.protocol)) throw new Error('仅支持打开 HTTP 或 HTTPS 来源链接。')
    return shell.openExternal(url.href)
  })
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => { if (app.isReady() && service) showWindow() })
  app.on('activate', () => { if (service) showWindow() })
  app.on('window-all-closed', () => { /* 托盘模式下允许所有窗口关闭。 */ })
  app.on('before-quit', () => {
    quitting = true
    service?.stop()
    tray?.destroy()
  })
  void app.whenReady().then(() => {
    const userData = app.getPath('userData')
    const researchDirectory = join(userData, 'research')
    mkdirSync(researchDirectory, { recursive: true })
    const store = new Store(join(userData, 'monitor.json'))
    const ai = new Antigravity(researchDirectory)
    const monitor = new MonitorService(store, new XueqiuClient(), ai, (snapshot) => {
      if (window && !window.webContents.isDestroyed()) window.webContents.send('monitor:snapshot-push', snapshot)
      tray?.update(snapshot)
    }, notify)
    service = monitor
    registerIpc(monitor, ai)
    const panelUrl = new URL('panel.html', rendererDevUrl ?? pageUrl).href
    tray = createTray(monitor, icon, panelUrl, join(__dirname, 'preload.cjs'), openWindow)
    if (!store.current.settings.startInTray || !store.current.stocks.length) showWindow()
    monitor.start()
  }).catch((error: unknown) => {
    dialog.showErrorBox('Sock Monitor 启动失败', messageOf(error))
    app.quit()
  })
}
