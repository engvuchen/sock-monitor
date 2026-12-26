import type { PriceSample } from '../shared/types'
import { moveClass } from './format'

const width = 200
const height = 40
const inset = 4
const maxRenderedPoints = 32
export const sparklineViewBox = `0 0 ${width} ${height}`

function resample(prices: number[]) {
  if (prices.length <= maxRenderedPoints) return prices
  // 锁定首尾真实价格，中间采样等距分桶取均值，滤除 10 秒级盘口毛刺。
  const middle = prices.slice(1, -1)
  const buckets = maxRenderedPoints - 2
  const result = [prices[0]]
  for (let i = 0; i < buckets; i++) {
    const start = Math.floor(i * middle.length / buckets)
    const end = Math.floor((i + 1) * middle.length / buckets)
    let sum = 0
    for (let j = start; j < end; j++) sum += middle[j]
    result.push(sum / (end - start))
  }
  result.push(prices[prices.length - 1])
  return result
}

function monotonePath(ys: number[]) {
  // 等距采样，以一个采样间隔为横轴单位计算切线。
  const step = (width - 2 * inset) / (ys.length - 1)
  const slopes = ys.slice(1).map((y, i) => y - ys[i])
  const tangents = ys.map((_, i) => {
    if (i === 0) return slopes[0]
    if (i === slopes.length) return slopes[i - 1]
    const left = slopes[i - 1]
    const right = slopes[i]
    return left * right <= 0 ? 0 : (left + right) / 2
  })

  // Fritsch-Carlson 限幅，平段和极值处的切线已置零。
  slopes.forEach((slope, i) => {
    if (slope === 0) return
    const radius = Math.hypot(tangents[i] / slope, tangents[i + 1] / slope)
    if (radius > 3) {
      tangents[i] *= 3 / radius
      tangents[i + 1] *= 3 / radius
    }
  })

  let path = `M ${inset} ${ys[0]}`
  for (let i = 1; i < ys.length; i++) {
    const x = inset + i * step
    path += ` C ${x - 2 * step / 3} ${ys[i - 1] + tangents[i - 1] / 3}`
      + ` ${x - step / 3} ${ys[i] - tangents[i] / 3} ${x} ${ys[i]}`
  }
  return path
}

export function sparkline(points: PriceSample[], lastClose?: number) {
  if (!points.length) return null
  const prices = points.map(({ price }) => price)
  const low = Math.min(...prices)
  const high = Math.max(...prices)
  // 原始价格完全横盘时跳过分桶求均值，避免浮点累加误差被纵轴放大。
  const plotted = high === low ? prices.slice(0, 2) : resample(prices)
  const plotLow = Math.min(...plotted)
  const plotHigh = Math.max(...plotted)
  const y = (price: number) => plotHigh === plotLow ? height / 2
    : inset + (plotHigh - price) / (plotHigh - plotLow) * (height - 2 * inset)
  const last = plotted[plotted.length - 1]
  const direction = moveClass(last - (lastClose ?? plotted[0]))
  const referenceY = lastClose !== undefined && plotHigh > plotLow && plotLow <= lastClose && lastClose <= plotHigh
    ? y(lastClose) : null
  const path = plotted.length > 1 ? monotonePath(plotted.map(y)) : ''
  const endX = plotted.length === 1 ? width / 2 : width - inset
  const baseline = referenceY ?? height
  return {
    low, high, path, direction, referenceY,
    split: referenceY === null ? null : referenceY / height,
    endX, endY: y(last),
    area: path && (plotHigh !== plotLow || direction !== 'flat') ? `${path} V ${baseline} H ${inset} Z` : '',
  }
}
