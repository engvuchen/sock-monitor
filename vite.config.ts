import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  plugins: [
    vue(),
    {
      name: 'dev-csp',
      apply: 'serve',
      transformIndexHtml(html) {
        return html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\s*/i, '')
      },
    },
  ],
  build: {
    outDir: 'dist/renderer',
    rollupOptions: {
      input: ['index.html', 'panel.html'],
      output: {
        manualChunks(id) {
          if (/\/node_modules\/(?:vue|@vue|lodash-es)\//.test(id)) return 'vendor'
        },
      },
    },
  },
})
