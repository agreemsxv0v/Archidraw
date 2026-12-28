// Copies fonts and PDF data out of node_modules so the app serves them itself
// instead of fetching them from a third-party CDN.
import { cpSync, rmSync } from 'node:fs'

const out = 'public/vendor'
rmSync(out, { recursive: true, force: true })
cpSync('node_modules/@excalidraw/excalidraw/dist/prod/fonts', `${out}/excalidraw/fonts`, { recursive: true })
for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  cpSync(`node_modules/pdfjs-dist/${dir}`, `${out}/pdfjs/${dir}`, { recursive: true })
}
