// Run with electron scripts/icons.cjs after changing assets/icon.svg.
const { app, BrowserWindow } = require('electron')
const { readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

const asset = (extension) => join(__dirname, '../assets/icon.' + extension)
const sizes = [16, 20, 24, 28, 32, 40, 48, 64, 96, 128, 256]

app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false, webPreferences: { partition: 'icons' } })
  await window.loadURL('about:blank')
  const source = readFileSync(asset('svg')).toString('base64')
  const images = await window.webContents.executeJavaScript(`(async () => {
    const image = new Image()
    image.src = 'data:image/svg+xml;base64,${source}'
    await image.decode()
    return [${sizes.join(',')}, 512].map(size => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = size
      canvas.getContext('2d').drawImage(image, 0, 0, size, size)
      return canvas.toDataURL().split(',')[1]
    })
  })()`)
  const pngs = images.map(data => Buffer.from(data, 'base64'))
  writeFileSync(asset('png'), pngs.pop())

  // ICO directory followed by a PNG for each physical icon size.
  const header = Buffer.alloc(6 + sizes.length * 16)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(sizes.length, 4)
  let offset = header.length
  sizes.forEach((size, index) => {
    const entry = 6 + index * 16
    header[entry] = header[entry + 1] = size % 256
    header.writeUInt16LE(1, entry + 4)
    header.writeUInt16LE(32, entry + 6)
    header.writeUInt32LE(pngs[index].length, entry + 8)
    header.writeUInt32LE(offset, entry + 12)
    offset += pngs[index].length
  })
  writeFileSync(asset('ico'), Buffer.concat([header, ...pngs]))
  app.quit()
}).catch(error => {
  console.error(error)
  app.exit(1)
})
