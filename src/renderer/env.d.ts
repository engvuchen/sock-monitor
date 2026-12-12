import 'tdesign-vue-next/global'
import type { StockMonitorApi } from '../shared/types'

declare global {
  interface Window { stockMonitor: StockMonitorApi }
}
