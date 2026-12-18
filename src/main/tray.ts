import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, powerMonitor, screen, Tray } from 'electron'
import type { MonitorSnapshot, Navigation, PanelData } from '../shared/types'
import { messageOf } from './antigravity'
import type { MonitorService } from './monitorService'
import { badgeBitmap, panelBounds, scheduleMidnight, trayModel } from './trayModel'

export function createTray(monitor: MonitorService, icon: string, pageUrl: string, preload: string, open: (target?: Navigation) => void) {
  const logo = nativeImage.createFromPath(icon)
  const tray = new Tray(logo)
  let base: Buffer = Buffer.alloc(0)
  let panel: BrowserWindow | undefined
  let ready = false
  let wanted = false
  let suppressClickAt = 0
  let idle: NodeJS.Timeout | undefined
  let click: NodeJS.Timeout | undefined
  let lastBadge = ''
  let badge: ReturnType<typeof trayModel>['badge']

  function redraw() {
    const bounds = tray.getBounds()
    const display = bounds.width ? screen.getDisplayNearestPoint(bounds) : screen.getPrimaryDisplay()
    const size = Math.round(16 * display.scaleFactor)
    const key = size + ':' + badge.color + ':' + badge.text
    if (key === lastBadge) return
    if (base.length !== size * size * 4) {
      base = logo.resize({ width: size, height: size, quality: 'best' }).toBitmap()
    }
    tray.setImage(nativeImage.createFromBitmap(badgeBitmap(badge, size, base), { width: size, height: size }))
    lastBadge = key
  }

  screen.on('display-metrics-changed', redraw)
  screen.on('display-removed', redraw)

  let lastMenu = ''

  function hide() {
    wanted = false
    if (!panel) return
    panel.hide()
    clearTimeout(idle)
    idle = setTimeout(() => panel?.destroy(), 300_000)
  }

  function show(data: PanelData) {
    if (!panel || !ready || !wanted) return
    const bounds = tray.getBounds()
    const anchor = bounds.width ? bounds : { ...screen.getCursorScreenPoint(), width: 0, height: 0 }
    const { workArea } = screen.getDisplayNearestPoint(anchor)
    // 与 Panel.vue 的 --sm-panel-* 同步：外边距 8×2 + 顶栏 48 + 统计 36 + 两区上下间距 4×4 + 异动标题 32 + 底栏 44 = 192。
    const height = 192 + Math.max(1, Math.min(data.rows.length, data.visibleRows)) * 56
      + Math.max(1, data.alerts.length) * 36 + (data.error ? 28 : 0)
    panel.setBounds(panelBounds(anchor, workArea, height))
    panel.webContents.send('panel:data', data)
    if (!panel.isVisible()) panel.show()
  }

  function showPanel() {
    clearTimeout(idle)
    wanted = true
    if (panel) return show(trayModel(monitor.snapshot()).panel)
    const created = new BrowserWindow({
      width: 340, height: 400, show: false, frame: false, transparent: true, resizable: false,
      skipTaskbar: true, alwaysOnTop: true, hasShadow: false,
      webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: true },
    })
    panel = created
    created.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    created.webContents.on('will-navigate', (event) => event.preventDefault())
    created.on('blur', () => {
      if (wanted) {
        suppressClickAt = Date.now()
        hide()
      }
    })
    created.on('closed', () => {
      panel = undefined
      ready = wanted = false
      clearTimeout(idle)
    })
    created.webContents.on('did-finish-load', () => {
      ready = true
      show(trayModel(monitor.snapshot()).panel)
    })
    void created.loadURL(pageUrl).catch((error: unknown) => {
      if (created.isDestroyed()) return
      created.destroy()
      dialog.showErrorBox('迷你行情面板加载失败', messageOf(error))
    })
  }

  function handle<Args extends unknown[]>(name: string, action: (...args: Args) => unknown) {
    ipcMain.handle('panel:' + name, (event, ...args: Args) => {
      if (event.sender !== panel?.webContents || event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== pageUrl) {
        throw new Error('拒绝未知窗口访问迷你面板。')
      }
      return action(...args)
    })
  }
  handle('pause', (paused: boolean) => {
    if (typeof paused !== 'boolean') throw new Error('无效的监控状态。')
    monitor.setPaused(paused)
  })
  handle('refresh', () => monitor.refresh())
  handle('hide', hide)
  handle('open', (target?: Navigation) => {
    if (target && !(target.page === 'stocks' && typeof target.symbol === 'string')
      && !(target.page === 'alerts' && (target.id === undefined || typeof target.id === 'string'))) {
      throw new Error('无效的面板跳转。')
    }
    hide()
    open(target)
  })

  tray.on('click', () => {
    clearTimeout(click)
    // Windows 可能先触发面板失焦，再送达同一次托盘点击。
    if (wanted || Date.now() - suppressClickAt < 200) return hide()
    click = setTimeout(() => monitor.snapshot().settings.trayClick ? showPanel() : open(), 250)
  })
  tray.on('double-click', () => {
    clearTimeout(click)
    suppressClickAt = Date.now()
    hide()
    open()
  })
  tray.on('right-click', () => { clearTimeout(click); hide() })

  function update(snapshot: MonitorSnapshot) {
    const model = trayModel(snapshot)
    tray.setToolTip(model.tooltip)
    badge = model.badge
    redraw()
    const data = model.panel
    show(data)
    const { paused, unread } = data
    const menuKey = paused + ':' + unread
    if (lastMenu === menuKey) return
    lastMenu = menuKey
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: '打开主界面', click: () => open() },
      { label: '迷你行情面板', click: showPanel },
      { type: 'separator' },
      { label: '立即刷新', click: () => void monitor.refresh() },
      { label: paused ? '恢复监控' : '暂停监控', click: () => {
        try {
          monitor.setPaused(!paused)
        } catch (error) {
          dialog.showErrorBox('Sock Monitor 操作失败', messageOf(error))
        }
      } },
      { label: '异动与调研 (' + unread + ')', click: () => open({ page: 'alerts', id: monitor.snapshot().alerts.find((item) => item.unread)?.id }) },
      { type: 'separator' },
      { label: '系统设置', click: () => open({ page: 'settings' }) },
      { label: '退出程序', click: () => app.quit() },
    ]))
  }

  // 午夜和系统唤醒时只重算本地摘要，不触发行情轮询。
  let midnight: NodeJS.Timeout
  function refreshDay() {
    clearTimeout(midnight)
    update(monitor.snapshot())
    midnight = scheduleMidnight(refreshDay)
  }
  refreshDay()
  powerMonitor.on('resume', refreshDay)
  return {
    update,
    destroy() {
      clearTimeout(midnight)
      powerMonitor.off('resume', refreshDay)
      screen.off('display-metrics-changed', redraw)
      screen.off('display-removed', redraw)
      clearTimeout(click)
      clearTimeout(idle)
      panel?.destroy()
      tray.destroy()
    },
  }
}
