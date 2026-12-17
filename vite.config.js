import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import fs from 'fs'
import { fileURLToPath } from 'url'

const __dirname = fileURLToPath(new URL('.', import.meta.url))

// A política de conteúdo (public/_headers) precisa do endereço da API: entra no build, a partir
// do VITE_API_URL, para trocar de domínio sem quebrar o site.
const cspApi = () => {
  let env = {}
  return {
    name: 'rf-csp-api',
    apply: 'build',
    configResolved(c) { env = { ...loadEnv(c.mode, c.root, 'VITE_'), ...Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith('VITE_'))) } },
    closeBundle() {
      const file = path.resolve(__dirname, 'dist/_headers')
      if (!fs.existsSync(file)) return
      const origins = new Set()
      for (const url of [env.VITE_API_URL, env.VITE_SOCKET_URL, env.VITE_SUPABASE_URL]) {
        if (!url) continue
        const { origin } = new URL(url)
        origins.add(origin).add(origin.replace(/^http/, 'ws'))
      }
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('__API__', [...origins].join(' ')))
    },
  }
}

export default defineConfig({
  plugins: [react(), cspApi()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return
          if (/[\\/]node_modules[\\/](react|react-dom|react-router|react-router-dom|@remix-run[\\/]router|scheduler)[\\/]/.test(id)) return 'vendor'
          if (/[\\/]node_modules[\\/](reactflow|@reactflow)[\\/]/.test(id)) return 'reactflow'
          if (/[\\/]node_modules[\\/](recharts|d3-|victory-|internmap)[\\/]/.test(id)) return 'charts'
        },
      },
    },
    chunkSizeWarningLimit: 1000,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@components': path.resolve(__dirname, './src/components'),
      '@pages': path.resolve(__dirname, './src/pages'),
      '@context': path.resolve(__dirname, './src/context'),
      '@constants': path.resolve(__dirname, './src/constants'),
      '@lib': path.resolve(__dirname, './src/lib'),
      '@services': path.resolve(__dirname, './src/services'),
      '@hooks': path.resolve(__dirname, './src/hooks'),
      '@utils': path.resolve(__dirname, './src/utils'),
    },
  },
  server: {
    port: 3001,
    open: true,
    headers: {
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'X-XSS-Protection': '1; mode=block',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    },
    proxy: {
      // Backend proxy do RiseFlow (esconde a apikey da Evolution). Roda em :3333.
      '/api': {
        target: 'http://localhost:3333',
        changeOrigin: true,
      },
    },
  },
})
