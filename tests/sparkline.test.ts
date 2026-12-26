import { expect, it } from 'vitest'
import { sparkline } from '../src/renderer/sparkline'

const samples = (...prices: number[]) => prices.map((price, timestamp) => ({ price, timestamp }))

it('空数据不绘图，单点居中且不生成路径', () => {
  expect(sparkline([])).toBeNull()
  expect(sparkline(samples(99), 100)).toMatchObject({
    endX: 100, endY: 20, path: '', area: '', direction: 'down', referenceY: null,
  })
})

it('平盘居中，恒定价格偏离昨收时仍按涨跌着色', () => {
  const flat = sparkline(samples(100, 100), 100)!
  expect(flat).toMatchObject({ direction: 'flat', referenceY: null, endY: 20, area: '' })
  expect(flat.path).toMatch(/^M 4 20 C \S+ 20 \S+ 20 196 20$/)
  expect(sparkline(samples(100, 100), 99)?.direction).toBe('up')
  expect(sparkline(samples(100, 100), 101)?.direction).toBe('down')
  for (const price of [10.02, 10.04, 10.18]) {
    const decimalFlat = sparkline(samples(...Array(240).fill(price)), price)!
    expect(decimalFlat).toMatchObject({ direction: 'flat', referenceY: null, endY: 20, area: '' })
    expect(decimalFlat.path).toMatch(/^M 4 20 C \S+ 20 \S+ 20 196 20$/)
  }
})

it('同侧走势按昨收着色，缺少昨收时比较首尾', () => {
  const falling = samples(103, 102, 101)
  const rising = samples(97, 98, 99)
  expect(sparkline(falling, 100)).toMatchObject({ direction: 'up', referenceY: null })
  expect(sparkline(rising, 100)).toMatchObject({ direction: 'down', referenceY: null })
  expect(sparkline(falling)).toMatchObject({ direction: 'down', referenceY: null })
  expect(sparkline(rising)).toMatchObject({ direction: 'up', referenceY: null })
})

it('跨越或触及昨收时保留昨收参考线，填充始终向下闭合，末点方向按昨收计算', () => {
  const points = samples(99, 103, 100)
  const chart = sparkline(points, 100)!
  expect(chart).toMatchObject({ referenceY: 28, direction: 'flat', low: 99, high: 103 })
  expect(chart.area).toBe(`${chart.path} V 40 H 4 Z`)
  expect(sparkline(points, 99)).toMatchObject({ referenceY: 36, direction: 'up', area: `${chart.path} V 40 H 4 Z` })
  expect(sparkline(points, 103)).toMatchObject({ referenceY: 4, direction: 'down', area: `${chart.path} V 40 H 4 Z` })
})

it('三次贝塞尔段切线连续，陡坡、极值与平段相接时均无过冲', () => {
  const prices = [10, 25, 25.1, 26, 26, 11, 10.9, 12]
  const { path } = sparkline(samples(...prices))!
  const [start, ...segments] = path.split(' C ')
  expect(start).toBe('M 4 36')
  expect(segments).toHaveLength(prices.length - 1)
  let previousSlope = 0
  segments.forEach((segment, i) => {
    const [, a, , b, , end] = segment.split(' ').map(Number)
    const from = 4 + (26 - prices[i]) * 2
    expect(end).toBeCloseTo(4 + (26 - prices[i + 1]) * 2)
    if (i > 0) expect(a - from).toBeCloseTo(previousSlope)
    previousSlope = end - b
    for (const control of [a, b]) {
      expect(control).toBeGreaterThanOrEqual(Math.min(from, end))
      expect(control).toBeLessThanOrEqual(Math.max(from, end))
    }
  })
})

it('高密度采样在绘图前分桶平滑至固定点数，锁定首尾并保留原始极值', () => {
  const prices = Array.from({ length: 240 }, (_, i) => 100 + Math.sin(i / 25) * 2 + (i % 2 === 0 ? 0.15 : -0.15))
  prices[0] = 99.5
  prices[120] = 104
  prices[239] = 97
  const chart = sparkline(samples(...prices), 100)!
  const segments = chart.path.split(' C ').slice(1)
  expect(segments).toHaveLength(31)
  expect(chart.low).toBe(97)
  expect(chart.high).toBe(104)
  expect(chart.endY).toBeCloseTo(36)
  expect(chart.direction).toBe('down')
})
