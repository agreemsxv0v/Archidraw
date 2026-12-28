# Archidraw frontend

React + TypeScript app for drawing architecture diagrams and marking up images and PDFs, organised in pages.

## Run it

    npm install
    npm run dev

Then open http://localhost:5173. `npm run build` writes a static site to `dist/`, which any static host can serve from the root of a domain.

## Where things are

| File | Purpose |
|---|---|
| `src/Dashboard.tsx` | Project list |
| `src/Editor.tsx` | Top bar, panels, import/export actions |
| `src/Canvas.tsx` | Excalidraw canvas, autosave, inserting icons and images |
| `src/scene.ts` | Image/PDF import and PNG/SVG/PDF/project export |
| `src/templates.ts` | Ready-made pages: add new templates here |
| `src/ArrowStyles.tsx` | Arrow style buttons, and remembering the last drawing style |
| `src/icons.ts` | The architecture icon list: add new icons here |
| `src/db.ts` | Storage in the browser (IndexedDB) |
| `scripts/copy-assets.mjs` | Copies fonts and PDF data into `public/vendor` before dev and build |

Projects are stored only in the browser they were made in. Use Export > Project file for backups.
