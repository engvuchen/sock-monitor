import type { StockQuote } from '../shared/types'

const HOME = 'https://xueqiu.com/'
const QUOTES = 'https://stock.xueqiu.com/v5/stock/batch/quote.json'
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

export function normalizeSymbol(input: string): string {
  const value = input.trim().toUpperCase()
  if (/^(SH|SZ|BJ)\d{6}$/.test(value)) return value
  if (/^HK\d{1,5}$/.test(value)) return value.slice(2).padStart(5, '0')
  if (/^\d{6}$/.test(value)) {
    if (/^(920|4|8)/.test(value)) return `BJ${value}`
    if (/^(6|5|9)/.test(value)) return `SH${value}`
    if (/^(0|1|2|3)/.test(value)) return `SZ${value}`
  }
  if (/^\d{1,5}$/.test(value)) return value.padStart(5, '0')
  if (/^[A-Z]{1,6}(?:[.-][A-Z]{1,2})?$/.test(value)) return value.replace('-', '.')
  throw new Error('股票代码格式无效，请输入如 601138、SH601138、00700 或 AAPL。')
}

class XueqiuError extends Error {}

function record(data: unknown): Record<string, unknown> | undefined {
  return data !== null && typeof data === 'object' ? data as Record<string, unknown> : undefined
}

function numeric(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export function parseQuoteResponse(payload: unknown): StockQuote[] {
  const result = record(payload)
  if (result?.error_code != null && String(result.error_code) !== '0') {
    throw new XueqiuError(`雪球接口错误（${result.error_code}）${typeof result.error_description === 'string' ? `，${result.error_description}` : '。'}`)
  }
  const items = record(result?.data)?.items
  if (!Array.isArray(items)) throw new Error('雪球行情响应缺少 data.items。')
  return items.flatMap((item: unknown) => {
    const entry = record(item)
    const quote = record(entry?.quote)
    const market = record(entry?.market)
    if (!quote || typeof quote.symbol !== 'string' || typeof quote.name !== 'string') return []
    const current = numeric(quote.current)
    const lastClose = numeric(quote.last_close)
    const timestamp = numeric(quote.timestamp)
    if (current === null || current <= 0 || lastClose === null || lastClose <= 0 || timestamp === null || timestamp <= 0 || timestamp > 8.64e15) return []
    return [{
      symbol: quote.symbol.toUpperCase(), name: quote.name, current, lastClose, timestamp,
      percent: numeric(quote.percent) ?? (current / lastClose - 1) * 100,
      change: numeric(quote.chg) ?? current - lastClose,
      open: numeric(quote.open), high: numeric(quote.high), low: numeric(quote.low),
      volume: numeric(quote.volume), amount: numeric(quote.amount),
      turnoverRate: numeric(quote.turnover_rate), amplitude: numeric(quote.amplitude),
      marketStatus: typeof market?.status === 'string' ? market.status : '',
      region: typeof market?.region === 'string' ? market.region : '',
    }]
  })
}

export class XueqiuClient {
  private cookie = ''

  constructor(private readonly request: typeof fetch = fetch) {}

  async quotes(symbols: string[], manualCookie: string): Promise<StockQuote[]> {
    if (!symbols.length) return []
    try {
      return await this.fetchBatches(symbols, manualCookie.trim() || this.cookie || await this.refreshCookie())
    } catch (error) {
      if (!(error instanceof XueqiuError)) throw error
      return this.fetchBatches(symbols, await this.refreshCookie())
    }
  }

  private async refreshCookie() {
    const response = await this.request(HOME, {
      headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(15_000),
    })
    const cookie = response.headers.getSetCookie().map((line) => line.split(';', 1)[0]).filter(Boolean).join('; ')
    await response.body?.cancel()
    if (!response.ok || !cookie) {
      throw new Error(`无法从雪球首页获取 Cookie（HTTP ${response.status}）。请检查网络，或在设置中填写有效 Cookie。`)
    }
    this.cookie = cookie
    return cookie
  }

  private async fetchBatches(symbols: string[], cookie: string) {
    const quotes: StockQuote[] = []
    for (let start = 0; start < symbols.length; start += 50) {
      const batch = symbols.slice(start, start + 50)
      const response = await this.request(`${QUOTES}?symbol=${batch.join(',')}`, {
        headers: { 'User-Agent': USER_AGENT, Cookie: cookie, Referer: HOME },
        signal: AbortSignal.timeout(15_000), redirect: 'error',
      })
      if (!response.ok) {
        await response.body?.cancel()
        const message = `雪球行情请求失败（HTTP ${response.status}）。`
        if ([400, 401, 403].includes(response.status)) throw new XueqiuError(message)
        throw new Error(message)
      }
      quotes.push(...parseQuoteResponse(await response.json()).filter((quote) => batch.includes(quote.symbol)))
    }
    return quotes
  }
}
