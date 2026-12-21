interface Session {
  date: string
  data: string[]
}

function point(session: Session, minute: string) {
  // 腾讯五日分时每行依次为北京时间、价格、累计手数、累计成交额（元）。
  const row = session.data.find(line => line.startsWith(minute + ' '))
  if (!row) return
  const [, price, lots, amount] = row.split(' ').map(Number)
  if (price > 0 && lots >= 0 && amount >= 0) return { price, lots, amount }
}

export async function marketContext(quote: { symbol: string, timestamp: number, lastClose: number }, request = fetch) {
  if (!/^(SH|SZ)\d{6}$/.test(quote.symbol)) return ''
  const local = new Date(quote.timestamp + 8 * 3600_000).toISOString()
  const date = local.slice(0, 10).replaceAll('-', '')
  const minute = local.slice(11, 16).replace(':', '')
  const signal = AbortSignal.timeout(4500)
  const industry = 'https://emweb.securities.eastmoney.com/PC_HSF10/IndustryAnalysis/PageAjax?code=' + quote.symbol

  async function peers() {
    if (!/^(SH6|SZ[03])/.test(quote.symbol)) return []
    const response = await request(industry, { signal })
    const { gsgm_yysr } = await response.json() as { gsgm_yysr: { CORRE_SECUCODE: string }[] }
    return gsgm_yysr.map(item => item.CORRE_SECUCODE.replace(/^(\d{6})\.(SH|SZ)$/, '$2$1'))
      .filter(code => /^(SH|SZ)\d{6}$/.test(code) && code !== quote.symbol).slice(0, 3)
  }

  async function describe(symbol: string) {
    const code = symbol.toLowerCase()
    const url = 'https://web.ifzq.gtimg.cn/appstock/app/day/query?code=' + code
    const response = await request(url, { signal })
    const payload = await response.json() as { data: Record<string, { data: Session[], qt: Record<string, string[]> }> }
    const series = payload.data[code]
    const index = series.data.findIndex(day => day.date === date)
    if (index < 0) return ''
    const current = point(series.data[index], minute)
    if (!current) return ''
    const source = `[${symbol}](${url})`
    // 重试历史预警时不能用最新交易日的昨收或后续交易日的成交量。
    const previous = series.data.slice(index + 1)
    if (symbol !== quote.symbol) {
      const close = previous[0] && point(previous[0], '1500')
      if (!close) return ''
      return `${series.qt[code][1]} ${source} 较前交易日收盘 ${((current.price / close.price - 1) * 100).toFixed(2)}%`
    }
    const samples = previous.flatMap(day => point(day, minute) ?? [])
    const total = samples.reduce((sum, p) => sum + p.lots, 0)
    const volume = total > 0 ? `，累计量为此前${samples.length}个可比交易日同时点均量的${(current.lots * samples.length / total).toFixed(2)}倍` : ''
    return `${source} 较昨收 ${((current.price / quote.lastClose - 1) * 100).toFixed(2)}%，累计成交额${(current.amount / 1e8).toFixed(2)}亿元${volume}`
  }

  // 分项降级，行业接口或单只股票缺失时仍保留其他可用数据。
  const read = (symbol: string) => describe(symbol).catch(() => '')
  const [stock, benchmark, others] = await Promise.all([
    read(quote.symbol), read('SH000300'),
    peers().then(codes => Promise.all(codes.map(read))).catch(() => []),
  ])
  const rows = [stock, benchmark, ...others].filter(Boolean)
  if (!rows.length) return ''
  const selection = others.some(Boolean) ? `，同行取自[东方财富行业营收对比](${industry})` : ''
  return `腾讯分时（北京时间 ${local.slice(0, 10)} ${local.slice(11, 16)}${selection}）：\n${rows.join('\n')}`
}
