import { contextBridge, ipcRenderer } from 'electron'
import type { IpcRendererEvent } from 'electron'
import type { StockMonitorApi } from '../shared/types'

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
  onOpenAlert: (listener) => {
    const unsubscribe = subscribe('monitor:open-alert', listener)
    let active = true
    void ipcRenderer.invoke('monitor:alert-ready').then((id: string | null) => {
      if (active && id) listener(id)
    }).catch((error: unknown) => console.error('无法恢复通知跳转', error))
    return () => { active = false; unsubscribe() }
  },
}

contextBridge.exposeInMainWorld('stockMonitor', stockMonitor)
