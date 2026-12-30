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
| `src/sheet.ts` | The boxes, tables and arrows that templates and text diagrams are made of |
| `src/Backdrop.tsx`, `src/circuit.ts` | The home page's background of lines and signals, and the pattern of empty projects |
| `src/Thumb.tsx` | Small pictures of pages, turned dark in the dark theme |
| `src/outline.ts`, `src/diagram.ts`, `src/TextDialog.tsx` | Diagrams from text: reading it, laying it out, and the window to write it in |
| `src/BackgroundPicker.tsx` | The page background colours in the canvas menu |
| `src/FullScreen.tsx` | Full screen, and the small bar shown in it |
| `src/PlayLayer.tsx`, `src/flow.ts` | Play mode: lights along the arrows, the order they go in, and picking one path to light |
| `src/paths.ts` | Saved paths: they are kept in the page's view settings |
| `src/lights.ts`, `src/video.ts` | Drawing the lights, on screen and as an MP4 video |
| `src/bindings.ts` | Keeps arrows joined to their boxes when many things move at once |
| `src/arrange.ts` | Tidy up: new places for the boxes and arrows of a page |
| `src/ArrowStyles.tsx` | Arrow style buttons, and remembering the last drawing style |
| `src/icons.ts` | The architecture icon list: add new icons here |
| `src/db.ts` | Storage in the browser (IndexedDB) |
| `src/api.ts` | Requests to the backend |
| `src/sync.ts` | Keeps projects here and in the account in step |
| `src/merge.ts` | Rules for combining changes from two devices |
| `src/history.ts`, `src/HistoryPanel.tsx` | Which old versions of a page to keep, and going back to them |
| `src/Account.tsx` | Log in, sign up, sync status and deleting the account |
| `src/ShareDialog.tsx` | Making and stopping view-only links |
| `src/Viewer.tsx` | What people with such a link see |
| `src/CommentsPanel.tsx` | Comments, for the owner and for visitors |
| `src/ErrorBoundary.tsx` | What is shown after a crash |
| `src/report.ts` | Reports of what broke, without anything private |
| `scripts/licenses.ts` | Writes `licenses.txt`, the licence notes of the packages inside the app |
| `scripts/wording.ts` | Puts our own wording in Excalidraw's menus |
| `scripts/copy-assets.mjs` | Copies fonts and PDF data into `public/vendor` before dev and build |
| `scripts/offline.ts`, `scripts/sw.js` | Keeps the app in the browser, so it opens without internet |

Projects are always saved in the browser first. When logged in, they are also copied to the account. If a page changes on two devices at once, both versions are kept. Export > Project file makes a separate backup.

The build also makes the app work without internet: `sw.js` keeps the files that drawing needs. There is no `sw.js` with `npm run dev`; to try it, use `npm run build` and `npm run preview`.

Online, `/api` must reach the backend from the same address as the site, because the login cookie belongs to that address.
