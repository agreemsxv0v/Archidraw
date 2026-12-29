import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'

// What drawing needs. Other parts, such as PDF import, are kept once they have been used.
const PARTS = ['src/main.tsx', 'index.html', 'src/Editor.tsx', 'src/scene.ts', 'src/templates.ts', 'src/diagram.ts']
// Small helpers Excalidraw loads while drawing, opening files and exporting.
const HELPERS = /^(file-open|file-save|directory-open|roundRect|image-blob-reduce|pica|subset-worker|subset-shared|percentages|en-)/
const FONTS = ['Excalifont', 'Nunito', 'Assistant']

/** Writes sw.js, with the list of files to keep in the browser. */
export function offline(): Plugin {
  return {
    name: 'offline',
    apply: 'build',
    writeBundle: {
      order: 'post',
      sequential: true,
      handler({ dir }, bundle) {
        const files = new Set(['/', '/favicon.svg', '/manifest.webmanifest'])
        const add = (name: string) => {
          const item = bundle[name]
          if (item?.type !== 'chunk' || files.has(`/${name}`)) return
          files.add(`/${name}`)
          for (const css of item.viteMetadata?.importedCss ?? []) files.add(`/${css}`)
          item.imports.forEach(add)
        }
        const found = new Set<string>()
        for (const item of Object.values(bundle)) {
          if (item.type !== 'chunk') {
            // The fonts of Excalidraw's menus and of our titles.
            if (/(Assistant|chakra-petch)-.*\.woff2$/.test(item.fileName)) files.add(`/${item.fileName}`)
            continue
          }
          const part = PARTS.find((path) => item.facadeModuleId?.replaceAll('\\', '/').endsWith(`/${path}`))
          if (part) found.add(part)
          if (part || item.isEntry || HELPERS.test(item.name)) add(item.fileName)
        }
        for (const part of PARTS.slice(2)) if (!found.has(part)) this.error(`${part} has no file of its own to keep for offline use`)
        for (const font of FONTS) {
          const folder = `vendor/excalidraw/fonts/${font}`
          for (const name of readdirSync(join(dir!, folder))) files.add(`/${folder}/${name}`)
        }
        const list = JSON.stringify([...files].sort())
        const worker = readFileSync('scripts/sw.js', 'utf8')
        const version = createHash('sha256').update(worker).update(list).update(readFileSync(join(dir!, 'index.html'))).digest('hex').slice(0, 12)
        writeFileSync(join(dir!, 'sw.js'), worker.replace("-__VERSION__'", `-${version}'`).replace('= __FILES__', `= ${list}`))
      },
    },
  }
}
