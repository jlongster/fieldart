import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const port = process.env.PORT ? Number.parseInt(process.env.PORT, 10) : 44100

export default defineConfig({
  plugins: [react()],
  server: { port },
  preview: { port },
})
