import { describe, expect, it, vi } from 'vitest'
import { normalizeSymbol, parseQuoteResponse, XueqiuClient } from '../src/main/xueqiu'

const fixture = {
  error_code: 0,
  data: { items: [{
    quote: { symbol: 'SH601138', name: '工业富联', current: 49, percent: -2, chg: -1, open: 50, last_close: 50, high: 50.5, low: 48.9, volume: 30000, amount: 1500000, turnover_rate: 1, amplitude: 3.2, timestamp: 1796353800000 },
    market: { status: '交易中', region: 'CN' },
  }] },
}

describe('雪球行情', () => {
  it.each([
    ['601138', 'SH601138'], ['000001', 'SZ000001'], ['300750', 'SZ300750'], ['00700', '00700'],
    ['hk700', '00700'], [' aapl ', 'AAPL'], ['sh601138', 'SH601138'], ['SZ000001', 'SZ000001'],
    ['BRK.B', 'BRK.B'], ['920001', 'BJ920001'],
  ])('规范化 %s', (input, output) => expect(normalizeSymbol(input)).toBe(output))

  it('拒绝无效代码', () => expect(() => normalizeSymbol('60000,00001')).toThrow('股票代码格式无效'))

  it('解析行情字段并跳过缺少有效价格的标的', () => {
    const payload = { data: { items: [...fixture.data.items, { quote: { ...fixture.data.items[0].quote, current: null } }] } }
    expect(parseQuoteResponse(payload)).toEqual([expect.objectContaining({
      symbol: 'SH601138', current: 49, change: -1, percent: -2, lastClose: 50, volume: 30000,
      marketStatus: '交易中', region: 'CN', turnoverRate: 1, timestamp: 1796353800000,
    })])
  })

  it.each([400, 401, 403, 200])('鉴权错误（HTTP %d）只刷新一次 Cookie', async (status) => {
    const fake = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(status === 200 ? Response.json({ error_code: 400, error_description: 'expired' }) : new Response(null, { status }))
      .mockResolvedValueOnce(new Response(null, { headers: [['Set-Cookie', 'xq_a_token=test; Path=/'], ['Set-Cookie', 'device=test; Secure']] }))
      .mockResolvedValueOnce(Response.json(fixture))
    const client = new XueqiuClient(fake)
    expect(await client.quotes(['SH601138', 'SZ000001'], 'manual=test')).toHaveLength(1)
    expect(fake).toHaveBeenCalledTimes(3)
    expect(fake.mock.calls[0][1]?.headers).toMatchObject({ Cookie: 'manual=test' })
    expect(fake.mock.calls[1][0]).toBe('https://xueqiu.com/')
    expect(fake.mock.calls[2][0]).toBe('https://stock.xueqiu.com/v5/stock/batch/quote.json?symbol=SH601138,SZ000001')
    expect(fake.mock.calls[2][1]?.headers).toMatchObject({ Cookie: 'xq_a_token=test; device=test', Referer: 'https://xueqiu.com/' })
  })
})
