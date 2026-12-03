import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'node:path'

export default defineConfig(({ mode }) => ({
  base: '/tools/',
  plugins: [vue()],
  resolve: { alias: { '@': resolve(process.cwd(), './src') } },
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    proxy: {
      '/tools/api': { target: 'http://127.0.0.1:8888', changeOrigin: true },
      '/tools-hub/api': { target: 'http://127.0.0.1:8888', changeOrigin: true },
    },
  },
  build: { outDir: 'dist', sourcemap: mode !== 'production' },
}))
