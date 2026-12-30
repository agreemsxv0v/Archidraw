import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { licenses } from './scripts/licenses.ts'
import { offline } from './scripts/offline.ts'
import { wording } from './scripts/wording.ts'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), wording(), licenses(), offline()],
  // `npm run dev` prepares packages separately.
  optimizeDeps: { rolldownOptions: { plugins: [{ name: 'wording', transform: wording().transform }] } },
  // Says in error reports which version broke. Vercel sets this.
  define: { __BUILD__: JSON.stringify((process.env.VERCEL_GIT_COMMIT_SHA ?? 'local').slice(0, 7)) },
  server: {
    // The backend. `npm run preview` uses this too.
    proxy: { '/api': process.env.API_URL ?? 'http://127.0.0.1:8001' },
  },
})
