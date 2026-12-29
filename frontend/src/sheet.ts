// Boxes and arrows drawn by the app itself. Positions are box centres; arrows find the box edges themselves.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { convertToExcalidrawElements, FONT_FAMILY } from '@excalidraw/excalidraw'
import type { ExcalidrawElementSkeleton } from '@excalidraw/excalidraw/data/transform'
import type { Arrowhead } from '@excalidraw/excalidraw/element/types'
import type { NewPage } from './db'
import Glyph from './Glyph'
import { COMPONENTS } from './icons'
import { NODE, nodeSkeleton, svgDataUrl, toFile } from './scene'

const INK = '#1b2333'
export const BLUE = '#1f4fd8'
export const GREEN = '#0b7a5b'
export const ORANGE = '#c2540a'

type Box = { x: number; y: number; w: number; h: number }
type Point = { x: number; y: number }
type ArrowOptions = { /** Points to pass through, to get around other boxes. */ via?: Point[]; /** Which sides to use, instead of the nearest. */ along?: 'x' | 'y'; label?: string; both?: boolean; dashed?: boolean; heads?: [Arrowhead | null, Arrowhead | null] }

/** Puts boxes and arrows together into a page. */
export class Sheet {
  private skeletons: ExcalidrawElementSkeleton[] = []
  private files: NewPage['files'] = {}
  private boxes: Record<string, Box> = {}
  private upright: boolean

  /** `upright` turns icon diagrams that run left to right into ones that run down, for phones. */
  constructor(upright = false) {
    this.upright = upright
  }

  /** An icon box. `icon` is a label from the icon list. */
  node(id: string, icon: string, x: number, y: number, label = icon) {
    if (this.upright) [x, y] = [y * 0.9, x * 0.54]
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

  arrow(from: string, to: string, { label, both, dashed, heads, via = [], along }: ArrowOptions = {}) {
    const a = this.boxes[from]
    const b = this.boxes[to]
    /** Where to leave a box: the middle of the side that faces `next`. */
    const edge = (box: Box, next: Point & Partial<Box>): Point => {
      const dx = next.x - box.x
      const dy = next.y - box.y
      const sideways = along ? along === 'x' : Math.abs(dx) - (box.w + (next.w ?? 0)) / 2 >= Math.abs(dy) - (box.h + (next.h ?? 0)) / 2
      const gap = 6
      return sideways ? { x: box.x + Math.sign(dx) * (box.w / 2 + gap), y: box.y } : { x: box.x, y: box.y + Math.sign(dy) * (box.h / 2 + gap) }
    }
    const start = edge(a, via[0] ?? b)
    const points = [start, ...via, edge(b, via.at(-1) ?? a)].map(({ x, y }) => [x - start.x, y - start.y])
    // Rows are close together, so a word on an arrow straight down would hide it.
    const beside = this.upright && !via.length && !points[1][0]
    if (label && beside) this.text(start.x + 10, start.y + points[1][1] / 2 - 9, label, 14)
    const size = (axis: 0 | 1) => Math.max(...points.map((p) => p[axis])) - Math.min(...points.map((p) => p[axis]))
    this.skeletons.push({
      type: 'arrow', x: start.x, y: start.y, width: size(0), height: size(1),
      points: points as never,
      ...(via.length && { roundness: { type: 2 } }),
      start: { id: from }, end: { id: to },
      startArrowhead: heads ? heads[0] : both ? 'arrow' : null,
      endArrowhead: heads ? heads[1] : 'arrow',
      strokeColor: '#46536b', strokeWidth: 2, roughness: 0, strokeStyle: dashed ? 'dashed' : 'solid',
      ...(label && !beside && { label: { text: label, fontSize: 14, fontFamily: FONT_FAMILY.Nunito, strokeColor: INK } }),
    })
    return this
  }

  page(name: string): NewPage {
    return { name, elements: convertToExcalidrawElements(this.skeletons), files: this.files }
  }
}
