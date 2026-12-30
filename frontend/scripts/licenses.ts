import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'

const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`

// Packages that come without their licence file. These are from their repositories.
const COPYRIGHT: [RegExp, string][] = [
  [/^@excalidraw\/excalidraw$/, 'Copyright (c) 2020 Excalidraw'],
  [/^@radix-ui\//, 'Copyright (c) 2022 WorkOS'],
]

function describe(folder: string) {
  const { name, version, license, author, homepage, repository } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'))
  const texts = readdirSync(folder)
    .filter((file) => /^(licen[cs]e|copying|notice)/i.test(file) && !/\.(js|ts|json)$/.test(file))
    .map((file) => readFileSync(join(folder, file), 'utf8').trim())
  if (!texts.length) {
    const holder = COPYRIGHT.find(([pattern]) => pattern.test(name))?.[1] ?? `Copyright (c) ${author?.name ?? author ?? `the authors of ${name}`}`
    texts.push(`${holder}\n\n${license === 'MIT' ? MIT : `Licence: ${license ?? 'see its website'}`}`)
  }
  const site = homepage ?? repository?.url ?? repository
  return { title: `${name} ${version}`, body: [license && `Licence: ${license}`, site, '', ...texts].filter((line) => line !== undefined).join('\n') }
}

/** Writes licenses.txt, with the notes that the packages inside the app ask to be kept with it. */
export function licenses(): Plugin {
  return {
    name: 'licenses',
    apply: 'build',
    generateBundle(_, bundle) {
      // The font of our titles comes in through a style sheet, which isn't listed below.
      const folders = new Set(['node_modules/@fontsource/chakra-petch'])
      for (const item of Object.values(bundle)) {
        if (item.type !== 'chunk') continue
        for (const id of item.moduleIds) {
          const folder = /^\0?(.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+)[\\/]/.exec(id)?.[1]
          if (folder && existsSync(join(folder, 'package.json'))) folders.add(folder)
        }
      }
      const parts = new Map([...folders].map(describe).map(({ title, body }) => [title, body]))
      if (![...parts.keys()].some((title) => title.startsWith('@excalidraw/excalidraw '))) this.error('Excalidraw is missing from licenses.txt')
      const line = '='.repeat(72)
      const list = [...parts].sort(([a], [b]) => a.localeCompare(b)).map(([title, body]) => `${line}\n${title}\n${body}\n`)
      this.emitFile({
        type: 'asset',
        fileName: 'licenses.txt',
        source: `Archidraw is built with the open source software below.\n\n${list.join('\n')}`,
      })
    },
  }
}
