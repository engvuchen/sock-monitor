import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, Notification, shell, Tray } from 'electron'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { AiSettings, AlertEvent, AlertRules, AppSettings } from '../shared/types'
import { ALERT_LABELS } from '../shared/types'
import { Antigravity, messageOf } from './antigravity'
import { MonitorService } from './monitorService'
import { Store } from './store'
import { XueqiuClient } from './xueqiu'

app.setAppUserModelId('com.sockmonitor.app')

let window: BrowserWindow | null = null
let tray: Tray | null = null
let service: MonitorService | undefined
let quitting = false
let rendererListening = false
let pendingAlert: string | null = null
let trayPaused: boolean | undefined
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
      backgroundColor: '#f3f3f3', icon, autoHideMenuBar: true,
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

function reportToUser(action: () => unknown) {
  try {
    action()
  } catch (error) {
    dialog.showErrorBox('Sock Monitor 操作失败', messageOf(error))
  }
}

function setTrayMenu(monitor: MonitorService, paused: boolean) {
  if (paused === trayPaused) return
  trayPaused = paused
  tray?.setContextMenu(Menu.buildFromTemplate([
    { label: '打开主界面', click: showWindow },
    { type: 'separator' },
    { label: paused ? '恢复监控' : '暂停监控', click: () => reportToUser(() => monitor.setPaused(!paused)) },
    { label: '立即刷新', click: () => void monitor.refresh() },
    { type: 'separator' },
    { label: '退出程序', click: () => app.quit() },
  ]))
}

function notify(alert: AlertEvent) {
  if (!Notification.isSupported()) return
  const notification = new Notification({
    title: `${alert.simulated ? '模拟 · ' : ''}${alert.quote.name} · ${ALERT_LABELS[alert.kind]}`,
    body: `${alert.quote.symbol}  ${alert.changePercent.toFixed(2)}%\n点击查看异动与 AI 调研`, icon,
  })
  notifications.add(notification)
  notification.once('click', () => {
    showWindow()
    if (rendererListening && window) window.webContents.send('monitor:open-alert', alert.id)
    else pendingAlert = alert.id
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
  handle('alert-ready', () => {
    rendererListening = true
    const id = pendingAlert
    pendingAlert = null
    return id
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
  app.on('window-all-closed', () => { if (!quitting && !service?.snapshot().settings.closeToTray) app.quit() })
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
    const ai = new Antigravity(join(resources, 'scripts', 'antigravity_query.py'), researchDirectory)
    const monitor = new MonitorService(store, new XueqiuClient(), ai, (snapshot) => {
      if (window && !window.webContents.isDestroyed()) window.webContents.send('monitor:snapshot-push', snapshot)
      setTrayMenu(monitor, snapshot.paused)
    }, notify)
    service = monitor
    tray = new Tray(nativeImage.createFromPath(icon).resize({ width: 20, height: 20 }))
    tray.setToolTip('Sock Monitor · 股票异动监控')
    tray.on('double-click', showWindow)
    setTrayMenu(monitor, store.current.paused)
    registerIpc(monitor, ai)
    showWindow()
    monitor.start()
  }).catch((error: unknown) => {
    dialog.showErrorBox('Sock Monitor 启动失败', messageOf(error))
    app.quit()
  })
}
