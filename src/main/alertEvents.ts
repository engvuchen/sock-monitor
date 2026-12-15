import { randomUUID } from 'node:crypto'
import type { AlertEvent, AlertSignal, StockQuote } from '../shared/types'

export function createAlert(quote: StockQuote, signal: AlertSignal): AlertEvent {
  return { ...signal, id: randomUUID(), createdAt: Date.now(), quote, report: { status: 'pending' } }
}
