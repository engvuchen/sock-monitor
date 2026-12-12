import { expect, it } from 'vitest'
import { badgeBitmap, panelBounds } from '../src/main/trayModel'
import { DEFAULT_SETTINGS, validateSettings } from '../src/shared/settings'

it('面板适配副屏负坐标、不同任务栏位置与工作区上限', () => {
  const area = { x: -1280, y: 40, width: 1280, height: 760 }
  const anchor = { x: -30, y: 800, width: 24, height: 24 }
  expect(panelBounds(anchor, area, 600)).toEqual({ x: -340, y: 200, width: 340, height: 600 })
  expect(panelBounds({ ...anchor, y: 10 }, area, 300)).toMatchObject({ x: -340, y: 40, height: 300 })
  expect(panelBounds({ ...anchor, x: -1300 }, area, 300).x).toBe(-1280)
  expect(panelBounds(anchor, { ...area, height: 400 }, 500)).toMatchObject({ y: 40, height: 400 })
})

it('拒绝无效行数', () => {
  for (const trayRows of [0, 2.5, 9, NaN]) {
    expect(() => validateSettings({ ...DEFAULT_SETTINGS, trayRows })).toThrow('面板显示行数')
  }
})

it.each([16, 20, 24, 28, 32, 40, 48])('%i 像素角标保留上方行情折线，状态可区分', (size) => {
  const base = Buffer.alloc(size * size * 4, 0x55)
  const render = (text: string) => badgeBitmap({ color: 0xdc3545, text }, size, base)
  const logo = render('')
  const images = ['', 'II', '!', '3', '9+', '99+', '2.3'].map((text) => {
    const pixels = render(text)
    expect(pixels.length).toBe(size * size * 4)
    const end = Math.floor(size * 0.45) * size * 4
    expect(pixels.subarray(0, end).equals(logo.subarray(0, end))).toBe(true)
    return pixels.toString('hex')
  })
  expect(logo.equals(Buffer.alloc(logo.length, 0x55))).toBe(true)
  expect(new Set(images).size).toBe(images.length)
})
