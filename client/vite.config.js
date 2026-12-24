import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const clientRoot = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(clientRoot, '..')

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, repoRoot, ['VITE_', 'API_PROXY_TARGET'])

  return {
    root: clientRoot,
    envDir: repoRoot,
    envPrefix: 'VITE_',
    plugins: [react(), tailwindcss()],
    server: {
      port: 5173,
      strictPort: true,
      allowedHosts: ['.vercel.run'],
      proxy: {
        '/api': {
          target: env.API_PROXY_TARGET || 'http://localhost:5000',
          changeOrigin: true,
        },
        '/ws': {
          target: env.API_PROXY_TARGET || 'http://localhost:5000',
          changeOrigin: true,
          ws: true,
        },
      },
    },
    preview: {
      allowedHosts: ['.vercel.run'],
    },
  }
})
