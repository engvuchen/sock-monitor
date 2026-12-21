import { expect, it, vi } from 'vitest'
import { marketContext } from '../src/main/marketContext'

const quote = { symbol: 'SH601138', timestamp: Date.parse('2026-12-21T02:01:11Z'), lastClose: 38.38 }

it('对齐北京时间、同行与沪深300，历史重试排除后续交易日和分钟', async () => {
  const request = vi.fn<typeof fetch>(async url => {
    const code = new URL(url as string).searchParams.get('code')!
    if (code === 'SH601138') return Response.json({ gsgm_yysr: [
      { CORRE_SECUCODE: '601138.SH' }, { CORRE_SECUCODE: '002475.SZ' },
    ] })
    return Response.json({ data: { [code]: {
      qt: { [code]: ['1', code === 'sh000300' ? '沪深300' : '立讯精密'] },
      data: [
        { date: '20261222', data: ['1001 88 5000 0'] },
        { date: '20261221', data: ['1001 39.09 150 1083982571', '1002 99 999 0'] },
        { date: '20261218', data: ['1001 20 200 0', '1500 39 300 0'] },
        { date: '20261217', data: ['1001 20 400 0'] },
      ],
    } } })
  })
  const result = await marketContext(quote, request)
  for (const value of ['2026-12-21 10:01', '1.85%', '10.84亿元', '0.50倍', '沪深300', '立讯精密', '0.23%']) {
    expect(result).toContain(value)
  }
  expect(request).toHaveBeenCalledTimes(4)
})

it('缺少同行、历史样本或准确分钟时不编造对比，接口故障不阻断调研', async () => {
  const request = vi.fn<typeof fetch>(async url => {
    if (!(url as string).endsWith('sh601138')) throw new Error('offline')
    return Response.json({ data: { sh601138: { data: [{ date: '20261221', data: ['1001 39.09 150 1083982571'] }] } } })
  })
  expect(await marketContext({ ...quote, symbol: 'AAPL' }, request)).toBe('')
  expect(request).not.toHaveBeenCalled()
  const result = await marketContext(quote, request)
  expect(result).toContain('1.85%')
  expect(result).not.toContain('倍')
  expect(await marketContext({ ...quote, timestamp: quote.timestamp - 60000 }, request)).toBe('')
})
