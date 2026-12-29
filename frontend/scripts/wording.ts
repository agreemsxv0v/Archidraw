import type { Plugin } from 'vite'

// Excalidraw is the drawing engine. These are the places where its menus and messages talk about itself.
const WORDS: [RegExp, string][] = [
  [/Mermaid to Excalidraw/g, 'Mermaid to diagram'],
  [/The other types will be rendered as image in Excalidraw\./g, 'Other types are added as a picture.'],
  [/"Excalidraw Library"/g, '"Added libraries"'],
  [/, or install a library from the public repository, below\./g, '.'],
  // The file you get when saving your library. It can be opened again whatever it is called.
  [/name:\s*"library",\s*extension:\s*"excalidrawlib"/g, 'name: "archidraw-library", extension: "json"'],
  [/Excalidraw library file/g, 'Archidraw library'],
  // Shown in the Brave browser, with links to Excalidraw's help pages and chat.
  [/ You can follow <link>these steps<\/link> on how to do so\./g, ''],
  [/please open an <issueLink>issue<\/issueLink> on our GitHub, or write us on <discordLink>Discord<\/discordLink>/g, 'please try another browser.'],
]

/** Puts our own wording in Excalidraw's menus. */
export function wording(): Plugin {
  const found = new Set<RegExp>()
  return {
    name: 'wording',
    transform(code, id) {
      if (!/@excalidraw[\\/]excalidraw[\\/]dist[\\/](dev|prod)[\\/][^\\/]+\.js/.test(id)) return
      let changed = code
      for (const [old, ours] of WORDS) {
        const next = changed.replace(old, ours)
        if (next !== changed) found.add(old)
        changed = next
      }
      if (changed !== code) return { code: changed, map: null }
    },
    generateBundle() {
      // An update of Excalidraw may word things differently.
      const missing = WORDS.filter(([old]) => !found.has(old))
      if (missing.length) this.error(`Excalidraw no longer says: ${missing.map(([old]) => old.source).join(' | ')}`)
    },
  }
}
