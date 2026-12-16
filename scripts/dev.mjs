import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import * as esbuild from 'esbuild'
import { createServer } from 'vite'

const require = createRequire(import.meta.url)
const electronPath = require('electron')

let electronProcess = null
let restarting = false
let closing = false

const vite = await createServer({
  server: { host: '127.0.0.1', port: 5173, strictPort: false },
})
await vite.listen()

const address = vite.httpServer?.address()
const port = typeof address === 'object' && address ? address.port : 5173
const devUrl = `http://127.0.0.1:${port}/`
console.log(`[dev] Vite HMR listening on ${devUrl}`)

async function launchElectron() {
  if (closing) return
  if (electronProcess) {
    restarting = true
    const prev = electronProcess
    await new Promise((resolve) => {
      prev.once('exit', resolve)
      prev.kill()
    })
  }
  if (closing) return
  const child = spawn(String(electronPath), ['.'], {
    stdio: 'inherit',
    env: { ...process.env, ELECTRON_RENDERER_URL: devUrl },
  })
  electronProcess = child
  child.on('exit', () => {
    if (electronProcess === child) electronProcess = null
    if (restarting) {
      restarting = false
      return
    }
    if (!closing) void shutdown()
  })
}

const buildContext = await esbuild.context({
  entryPoints: ['src/main/index.ts', 'src/preload/index.ts'],
  bundle: true,
  platform: 'node',
  loader: { '.css': 'text' },
  target: 'node22',
  format: 'cjs',
  external: ['electron'],
  entryNames: '[dir]',
  outExtension: { '.js': '.cjs' },
  outdir: 'dist/electron',
  plugins: [
    {
      name: 'restart-electron',
      setup(build) {
        build.onEnd((result) => {
          if (result.errors.length === 0) {
            console.log('[dev] Main/preload built, launching Electron...')
            launchElectron()
          }
        })
      },
    },
  ],
})

await buildContext.watch()

async function shutdown() {
  if (closing) return
  closing = true
  electronProcess?.kill()
  await buildContext.dispose()
  await vite.close()
  process.exit(0)
}

process.on('SIGINT', () => void shutdown())
process.on('SIGTERM', () => void shutdown())
