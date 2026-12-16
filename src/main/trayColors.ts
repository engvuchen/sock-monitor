import styles from 'tdesign-vue-next/es/style/index.css?raw'

// 系统托盘可独立于窗口启动。位图使用 TDesign 亮色板，与应用图标一样保持固定配色。
const light = styles.match(/:root\[theme-mode=['"]light['"]\]\s*\{([^}]+)\}/)![1]
const tokens = new Map(Array.from(light.matchAll(/(--td-[\w-]+):\s*([^;]+);/g), m => [m[1], m[2]]))

function rgb(token: string): number {
  const value = tokens.get(token)
  const alias = value?.match(/^var\((--td-[\w-]+)\)$/)
  if (alias) return rgb(alias[1])
  if (!value || !/^#([\da-f]{3}|[\da-f]{6})$/i.test(value)) throw new Error(`无效的 TDesign 托盘颜色：${token}`)
  const hex = value.slice(1)
  return parseInt(hex.length === 3 ? hex.replace(/./g, '$&$&') : hex, 16)
}

export const trayColors = {
  error: rgb('--td-error-color'),
  success: rgb('--td-success-color'),
  neutral: rgb('--td-gray-color-9'),
  warning: rgb('--td-warning-color'),
  brand: rgb('--td-brand-color'),
  text: rgb('--td-text-color-anti'),
}
