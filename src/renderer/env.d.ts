import 'tdesign-vue-next/global'
import type { PanelApi, StockMonitorApi } from '../shared/types'

declare global {
  interface Window { panel: PanelApi; stockMonitor: StockMonitorApi }
}
