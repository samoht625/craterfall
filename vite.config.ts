import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: { outDir: 'dist/client', emptyOutDir: true },
  server: {
    proxy: {
      '/health': 'http://127.0.0.1:4141',
      '/privacy': 'http://127.0.0.1:4141',
      '/support': 'http://127.0.0.1:4141',
      '/ws': { target: 'ws://127.0.0.1:4141', ws: true },
    },
  },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 20000 },
})
