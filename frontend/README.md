# Archidraw frontend

React + TypeScript app for drawing architecture diagrams and marking up images and PDFs, organised in pages.

## Run it

    npm install
    npm run dev

Then open http://localhost:5173. Drawing works without the backend; to log in and sync, also run [the backend](../backend/README.md) on port 8001. `npm test` runs the tests. `npm run build` writes a static site to `dist/`, which any static host can serve from the root of a domain.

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
| `src/api.ts` | Requests to the backend |
| `src/sync.ts` | Keeps projects here and in the account in step |
| `src/merge.ts` | Rules for combining changes from two devices |
| `src/Account.tsx` | Log in, sign up and sync status |
| `src/ErrorBoundary.tsx` | What is shown after a crash |
| `scripts/copy-assets.mjs` | Copies fonts and PDF data into `public/vendor` before dev and build |

Projects are always saved in the browser first. When logged in, they are also copied to the account. If a page changes on two devices at once, both versions are kept. Export > Project file makes a separate backup.

Online, `/api` must reach the backend from the same address as the site, because the login cookie belongs to that address.
