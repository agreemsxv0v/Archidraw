// Draws an outline: works out where everything goes, then makes the boxes and arrows.
import dagre from '@dagrejs/dagre'
import type { NewPage } from './db'
import { onPhone } from './motion'
import { readOutline, type Outline } from './outline'
import { loadLabelFont, makeThumb, NODE } from './scene'
import { Sheet } from './sheet'

type Point = { x: number; y: number }

/** Whether the straight line from `a` to `b` runs over a box centred on `c`. */
function crosses(a: Point, b: Point, c: Point) {
  const steps = 60
  for (let i = 1; i < steps; i++) {
    const x = a.x + ((b.x - a.x) * i) / steps
    const y = a.y + ((b.y - a.y) * i) / steps
    if (Math.abs(x - c.x) < NODE.width / 2 + 8 && Math.abs(y - c.y) < NODE.height / 2 + 8) return true
  }
  return false
}

export function drawOutline({ boxes, arrows }: Outline, down: boolean): NewPage {
  const graph = new dagre.graphlib.Graph()
  graph.setGraph({ rankdir: down ? 'TB' : 'LR', nodesep: 60, ranksep: 110, edgesep: 30 })
  for (const { id } of boxes) graph.setNode(id, { ...NODE })
  for (const { from, to, label } of arrows) {
    graph.setEdge(from, to, label ? { width: Math.min(200, label.length * 8 + 16), height: 24, labelpos: 'c' } : {})
  }
  dagre.layout(graph)

  const sheet = new Sheet()
  // Boxes are grouped by their id, so those of two diagrams on one page must differ.
  const ids = new Map(boxes.map(({ id }) => [id, crypto.randomUUID() as string]))
  const at = (id: string): Point => graph.node(id) as Point
  for (const { id, label, icon } of boxes) sheet.node(ids.get(id)!, icon, at(id).x, at(id).y, label)
  for (const { from, to, ...options } of arrows) {
    const blocked = boxes.some(({ id }) => id !== from && id !== to && crosses(at(from), at(to), at(id)))
    const via = blocked ? (graph.edge(from, to).points as Point[]).slice(1, -1) : []
    sheet.arrow(ids.get(from)!, ids.get(to)!, { ...options, via, along: down ? 'y' : 'x' })
  }
  return sheet.page('Page 1')
}

/** The page for some text, or nothing if there is nothing to draw. */
export async function drawText(text: string, wanted: boolean | undefined) {
  const outline = readOutline(text)
  if (!outline.boxes.length) return undefined
  await loadLabelFont()
  const down = wanted ?? outline.down ?? onPhone()
  const page = drawOutline(outline, down)
  return { down, page: { ...page, thumb: await makeThumb(page) }, preview: await makeThumb(page, 1100) }
}
