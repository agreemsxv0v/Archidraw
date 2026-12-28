import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // The backend. `npm run preview` uses this too.
    proxy: { '/api': process.env.API_URL ?? 'http://127.0.0.1:8001' },
  },
})
