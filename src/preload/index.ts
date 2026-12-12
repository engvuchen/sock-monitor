import { contextBridge, ipcRenderer } from 'electron'
import type { IpcRendererEvent } from 'electron'
import type { Navigation, PanelApi, StockMonitorApi } from '../shared/types'

function subscribe<T>(channel: string, listener: (value: T) => void) {
  const receive = (_event: IpcRendererEvent, value: T) => listener(value)
  ipcRenderer.on(channel, receive)
  return () => { ipcRenderer.removeListener(channel, receive) }
}

const stockMonitor: StockMonitorApi = {
  snapshot: () => ipcRenderer.invoke('monitor:snapshot'),
  addStock: (symbol) => ipcRenderer.invoke('monitor:add', symbol),
  removeStock: (symbol) => ipcRenderer.invoke('monitor:remove', symbol),
  updateRules: (symbol, rules) => ipcRenderer.invoke('monitor:rules', symbol, rules),
  saveSettings: (settings) => ipcRenderer.invoke('monitor:settings', settings),
  setPaused: (paused) => ipcRenderer.invoke('monitor:pause', paused),
  refresh: () => ipcRenderer.invoke('monitor:refresh'),
  research: (symbol, simulated) => ipcRenderer.invoke('monitor:research', symbol, simulated),
  retryResearch: (id) => ipcRenderer.invoke('monitor:retry', id),
  testConnection: (settings) => ipcRenderer.invoke('monitor:test', settings),
  openSource: (url) => ipcRenderer.invoke('monitor:open-source', url),
  onSnapshot: (listener) => subscribe('monitor:snapshot-push', listener),
  markRead: (id) => ipcRenderer.invoke('monitor:read', id),
  onNavigate: (listener) => {
    const unsubscribe = subscribe('monitor:navigate', listener)
    let active = true
    void ipcRenderer.invoke('monitor:navigate-ready').then((target: Navigation | null) => {
      if (active && target) listener(target)
    }).catch((error: unknown) => console.error('无法恢复通知跳转', error))
    return () => { active = false; unsubscribe() }
  },
}

if (location.pathname.endsWith('/panel.html')) {
  const panel: PanelApi = {
    onData: (listener) => subscribe('panel:data', listener),
    open: (target) => ipcRenderer.invoke('panel:open', target),
    hide: () => ipcRenderer.invoke('panel:hide'),
    refresh: () => ipcRenderer.invoke('panel:refresh'),
    setPaused: (paused) => ipcRenderer.invoke('panel:pause', paused),
  }
  contextBridge.exposeInMainWorld('panel', panel)
} else {
  contextBridge.exposeInMainWorld('stockMonitor', stockMonitor)
}
