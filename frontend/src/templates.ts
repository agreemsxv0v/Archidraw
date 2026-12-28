// Ready-made pages. Positions are box centres; arrows find the box edges themselves.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { convertToExcalidrawElements, FONT_FAMILY } from '@excalidraw/excalidraw'
import type { ExcalidrawElementSkeleton } from '@excalidraw/excalidraw/data/transform'
import type { Arrowhead } from '@excalidraw/excalidraw/element/types'
import type { NewPage } from './db'
import Glyph from './Glyph'
import { COMPONENTS } from './icons'
import { loadLabelFont, makeThumb, NODE, nodeSkeleton, svgDataUrl, toFile } from './scene'

const INK = '#1b2333'
const BLUE = '#1f4fd8'
const GREEN = '#0b7a5b'
const ORANGE = '#c2540a'

type Box = { x: number; y: number; w: number; h: number }
type ArrowOptions = { label?: string; both?: boolean; dashed?: boolean; heads?: [Arrowhead | null, Arrowhead | null] }

class Sheet {
  private skeletons: ExcalidrawElementSkeleton[] = []
  private files: NewPage['files'] = {}
  private boxes: Record<string, Box> = {}

  /** An icon box. `icon` is a label from the icon list. */
  node(id: string, icon: string, x: number, y: number, label = icon) {
    const component = COMPONENTS.flatMap((g) => g.items).find((c) => c.label === icon)
    if (!component) throw new Error(`Template uses an unknown icon: ${icon}`)
    const svg = renderToStaticMarkup(createElement(Glyph, component)).replace(/(width|height)="22"/g, '$1="96"')
    const file = toFile(svgDataUrl(svg), 'image/svg+xml')
    this.files[file.id] = file
    this.boxes[id] = { x, y, w: NODE.width, h: NODE.height }
    this.skeletons.push(...nodeSkeleton({ id, label, color: component.color, file, cx: x, cy: y }))
    return this
  }

  shape(id: string, type: 'rectangle' | 'ellipse' | 'diamond', x: number, y: number, w: number, h: number, text: string, color = BLUE, fill = '#ffffff') {
    this.boxes[id] = { x, y, w, h }
    this.skeletons.push({
      type, id, x: x - w / 2, y: y - h / 2, width: w, height: h,
      strokeColor: color, backgroundColor: fill, fillStyle: 'solid', strokeWidth: 2, roughness: 0,
      roundness: type === 'rectangle' ? { type: 3 } : null,
      ...(text && { label: { text, fontSize: 16, fontFamily: FONT_FAMILY.Nunito, strokeColor: INK } }),
    })
    return this
  }

  text(x: number, y: number, text: string, fontSize = 16, color = INK) {
    this.skeletons.push({ type: 'text', x, y, text, fontSize, fontFamily: FONT_FAMILY.Nunito, strokeColor: color })
    return this
  }

  /** A database table: a title bar above its columns. */
  table(id: string, x: number, y: number, title: string, columns: string[]) {
    const w = 220
    const h = 44 + columns.length * 24 + 16
    const groupIds = [id]
    const top = y - h / 2
    this.boxes[id] = { x, y, w, h }
    const line = { strokeColor: GREEN, fillStyle: 'solid' as const, strokeWidth: 2, roughness: 0, groupIds }
    this.skeletons.push(
      { type: 'rectangle', id, x: x - w / 2, y: top, width: w, height: h, backgroundColor: '#ffffff', ...line },
      {
        type: 'rectangle', x: x - w / 2, y: top, width: w, height: 40, backgroundColor: '#d9f0e8', ...line,
        label: { text: title, fontSize: 18, fontFamily: FONT_FAMILY.Nunito, strokeColor: INK, groupIds },
      },
      ...columns.map((text, i) => ({
        type: 'text' as const, x: x - w / 2 + 14, y: top + 52 + i * 24, text, fontSize: 16,
        fontFamily: FONT_FAMILY.Nunito, strokeColor: INK, groupIds,
      })),
    )
    return this
  }

  arrow(from: string, to: string, { label, both, dashed, heads }: ArrowOptions = {}) {
    const a = this.boxes[from]
    const b = this.boxes[to]
    const dx = b.x - a.x
    const dy = b.y - a.y
    // Leave through the side that faces the other box.
    const sideways = Math.abs(dx) - (a.w + b.w) / 2 >= Math.abs(dy) - (a.h + b.h) / 2
    const gap = 6
    const start = sideways ? [a.x + Math.sign(dx) * (a.w / 2 + gap), a.y] : [a.x, a.y + Math.sign(dy) * (a.h / 2 + gap)]
    const end = sideways ? [b.x - Math.sign(dx) * (b.w / 2 + gap), b.y] : [b.x, b.y - Math.sign(dy) * (b.h / 2 + gap)]
    const width = end[0] - start[0]
    const height = end[1] - start[1]
    this.skeletons.push({
      type: 'arrow', x: start[0], y: start[1], width, height,
      points: [[0, 0], [width, height]] as never,
      start: { id: from }, end: { id: to },
      startArrowhead: heads ? heads[0] : both ? 'arrow' : null,
      endArrowhead: heads ? heads[1] : 'arrow',
      strokeColor: '#46536b', strokeWidth: 2, roughness: 0, strokeStyle: dashed ? 'dashed' : 'solid',
      ...(label && { label: { text: label, fontSize: 14, fontFamily: FONT_FAMILY.Nunito, strokeColor: INK } }),
    })
    return this
  }

  page(name: string): NewPage {
    return { name, elements: convertToExcalidrawElements(this.skeletons), files: this.files }
  }
}

const TEMPLATES: { name: string; about: string; draw: (sheet: Sheet) => Sheet }[] = [
  {
    name: 'Web app',
    about: 'Browser, API, database and cache',
    draw: (s) =>
      s.node('browser', 'Browser', 0, 0).node('cdn', 'CDN', 0, 220).node('lb', 'Load balancer', 270, 0)
        .node('api', 'Server', 540, 0, 'API server').node('worker', 'Worker', 540, 220)
        .node('db', 'Database', 810, 0).node('cache', 'Cache', 810, -200).node('files', 'File storage', 810, 220)
        .arrow('browser', 'lb').arrow('browser', 'cdn', { dashed: true }).arrow('lb', 'api')
        .arrow('api', 'db', { both: true }).arrow('api', 'cache', { both: true }).arrow('api', 'worker', { dashed: true })
        .arrow('worker', 'files'),
  },
  {
    name: 'Microservices',
    about: 'Gateway, services and their databases',
    draw: (s) =>
      s.node('app', 'Mobile app', 0, -90).node('web', 'Web app', 0, 90).node('gateway', 'API gateway', 270, 0)
        .node('login', 'Login', 270, 200)
        .node('users', 'Service', 560, -200, 'User service').node('orders', 'Service', 560, 0, 'Order service')
        .node('pay', 'Service', 560, 200, 'Payments')
        .node('udb', 'Database', 830, -200, 'Users DB').node('odb', 'Database', 830, 0, 'Orders DB')
        .node('pdb', 'Database', 830, 200, 'Payments DB')
        .arrow('app', 'gateway').arrow('web', 'gateway').arrow('gateway', 'login', { dashed: true })
        .arrow('gateway', 'users').arrow('gateway', 'orders').arrow('gateway', 'pay')
        .arrow('users', 'udb').arrow('orders', 'odb').arrow('pay', 'pdb').arrow('orders', 'pay', { dashed: true }),
  },
  {
    name: 'Data pipeline',
    about: 'Events flowing into a warehouse',
    draw: (s) =>
      s.node('web', 'Web app', 0, -100).node('app', 'Mobile app', 0, 100).node('stream', 'Event stream', 270, 0)
        .node('work', 'Worker', 540, 0, 'Processor').node('lake', 'Object storage', 540, 210, 'Raw data')
        .node('dw', 'Data warehouse', 810, 0).node('bi', 'Metrics', 1080, -100, 'Dashboards').node('ml', 'AI model', 1080, 100)
        .arrow('web', 'stream').arrow('app', 'stream').arrow('stream', 'work').arrow('work', 'lake', { dashed: true })
        .arrow('work', 'dw').arrow('dw', 'bi').arrow('dw', 'ml'),
  },
  {
    name: 'Flowchart',
    about: 'Steps, a decision and two outcomes',
    draw: (s) =>
      s.shape('start', 'ellipse', 0, 0, 150, 64, 'Start', GREEN, '#d9f0e8')
        .shape('form', 'rectangle', 0, 140, 190, 72, 'Enter details')
        .shape('check', 'diamond', 0, 310, 210, 140, 'Valid?', ORANGE, '#fdeadb')
        .shape('error', 'rectangle', 320, 310, 190, 72, 'Show error')
        .shape('save', 'rectangle', 0, 480, 190, 72, 'Save')
        .shape('end', 'ellipse', 0, 620, 150, 64, 'End', GREEN, '#d9f0e8')
        .arrow('start', 'form').arrow('form', 'check').arrow('check', 'save', { label: 'Yes' })
        .arrow('check', 'error', { label: 'No' }).arrow('error', 'form', { dashed: true }).arrow('save', 'end'),
  },
  {
    name: 'ER diagram',
    about: 'Database tables and relationships',
    draw: (s) =>
      s.table('users', 0, 0, 'users', ['id  PK', 'name', 'email', 'created_at'])
        .table('orders', 380, 0, 'orders', ['id  PK', 'user_id  FK', 'status', 'total'])
        .table('items', 380, 280, 'order_items', ['id  PK', 'order_id  FK', 'product_id  FK', 'quantity'])
        .table('products', 0, 280, 'products', ['id  PK', 'name', 'price', 'stock'])
        .arrow('users', 'orders', { heads: ['crowfoot_one', 'crowfoot_many'] })
        .arrow('orders', 'items', { heads: ['crowfoot_one', 'crowfoot_many'] })
        .arrow('products', 'items', { heads: ['crowfoot_one', 'crowfoot_many'] }),
  },
  {
    name: 'Wireframe',
    about: 'A simple web page layout',
    draw: (s) => {
      const grey = '#56617a'
      s.shape('page', 'rectangle', 400, 280, 800, 560, '', grey)
        .shape('nav', 'rectangle', 400, 32, 800, 64, '', grey, '#e4e9f1').text(24, 20, 'Logo', 18)
        .text(560, 21, 'Home     About     Contact')
        .text(48, 120, 'Main headline', 36).text(48, 176, 'One sentence about what this page is for.')
        .shape('cta', 'rectangle', 128, 248, 160, 48, 'Get started', BLUE, '#dfe7fc')
        .shape('hero', 'rectangle', 610, 200, 300, 200, 'Image', grey, '#e4e9f1')
      for (const [i, x] of [160, 400, 640].entries()) s.shape(`card${i}`, 'rectangle', x, 430, 210, 180, `Card ${i + 1}`, grey)
      return s
    },
  },
]

export type Template = { about: string; page: NewPage }

let built: Promise<Template[]> | undefined

/** Every template with its preview. Built once, on first use. */
export function getTemplates() {
  built ??= (async () => {
    await loadLabelFont()
    return Promise.all(
      TEMPLATES.map(async ({ name, about, draw }) => {
        const page = draw(new Sheet()).page(name)
        return { about, page: { ...page, thumb: await makeThumb(page) } }
      }),
    )
  })()
  built.catch(() => (built = undefined))
  return built
}
