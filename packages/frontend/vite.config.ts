import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const port = process.env.PORT ? Number.parseInt(process.env.PORT, 10) : 5176

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { dedupe: ['react', 'react-dom'] },
  optimizeDeps: { include: ['react', 'react-dom', 'streamdown'] },
  server: {
    allowedHosts: ['jamesbox.exe.xyz'],
    port,
    proxy: {
      '/api': { target: 'http://localhost:8787', ws: true },
      '/health': { target: 'http://localhost:8787' },
      '/mcp': { target: 'http://localhost:8787' },
    },
  },
  preview: { port },
})
