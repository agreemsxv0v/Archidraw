// Keeps arrows joined to their boxes. After moving many things at once, Excalidraw joins their arrows anew,
// and then often picks the icon inside a box, or nothing at all.
import type { ExcalidrawArrowElement, ExcalidrawElement } from '@excalidraw/excalidraw/element/types'

type Binding = NonNullable<ExcalidrawArrowElement['startBinding']>
type End = 'startBinding' | 'endBinding'
/** What each arrow end was joined to, and where it was from there. */
export type Known = Map<string, { binding: Binding; dx: number; dy: number }>

const ENDS: End[] = ['startBinding', 'endBinding']
const BOXES = new Set(['rectangle', 'ellipse', 'diamond', 'image', 'embeddable', 'iframe'])
/** An end this far from where it was hasn't been moved on purpose. */
const STILL = 8

const tipOf = (arrow: ExcalidrawArrowElement, end: End) => {
  const [x, y] = arrow.points[end === 'startBinding' ? 0 : arrow.points.length - 1]
  if (!arrow.angle) return [arrow.x + x, arrow.y + y]
  const [xs, ys] = [0, 1].map((k) => arrow.points.map((p) => p[k]))
  const [cx, cy] = [xs, ys].map((all) => (Math.min(...all) + Math.max(...all)) / 2)
  const [sin, cos] = [Math.sin(arrow.angle), Math.cos(arrow.angle)]
  return [arrow.x + cx + (x - cx) * cos - (y - cy) * sin, arrow.y + cy + (x - cx) * sin + (y - cy) * cos]
}

/** The box that an icon or a name is drawn in, or the element itself. */
function boxAround(element: ExcalidrawElement, elements: Iterable<ExcalidrawElement>) {
  const group = element.groupIds?.[0]
  if (!group || (element.type !== 'image' && element.type !== 'text')) return element
  for (const el of elements) {
    if (el.groupIds?.[0] !== group || el === element || !['rectangle', 'ellipse', 'diamond'].includes(el.type) || el.isDeleted) continue
    const inside = element.x >= el.x - 1 && element.y >= el.y - 1 && element.x + element.width <= el.x + el.width + 1 && element.y + element.height <= el.y + el.height + 1
    if (inside) return el
  }
  return element
}

/** The box that a loose arrow end touches. */
export function touchedBox(arrow: ExcalidrawArrowElement, end: End, elements: Map<string, ExcalidrawElement>, reach = 16) {
  const [x, y] = tipOf(arrow, end)
  let best: { el: ExcalidrawElement; off: number } | undefined
  for (const el of elements.values()) {
    if (!BOXES.has(el.type) || el.locked || el.isDeleted) continue
    const [dx, dy] = [Math.max(el.x - x, x - el.x - el.width), Math.max(el.y - y, y - el.y - el.height)]
    // Inside a box only counts near its edge, as big boxes hold other things.
    const off = dx <= 0 && dy <= 0 ? -Math.max(dx, dy) : Math.hypot(Math.max(0, dx), Math.max(0, dy))
    if (off <= reach && off < (best?.off ?? Infinity)) best = { el, off }
  }
  return best && boxAround(best.el, elements.values())
}

export function remember(elements: readonly ExcalidrawElement[]): Known {
  const known: Known = new Map()
  const byId = new Map(elements.map((el) => [el.id, el]))
  for (const el of elements) {
    if (el.type !== 'arrow' || el.isDeleted) continue
    for (const end of ENDS) {
      const binding = (el as ExcalidrawArrowElement)[end]
      const box = binding && byId.get(binding.elementId)
      if (!box || box.isDeleted) continue
      const [x, y] = tipOf(el as ExcalidrawArrowElement, end)
      known.set(`${el.id} ${end}`, { binding, dx: x - box.x, dy: y - box.y })
    }
  }
  return known
}

/** The same drawing with its arrows joined as they should be, or nothing if they already are. */
export function rejoin(elements: readonly ExcalidrawElement[], known: Known): ExcalidrawElement[] | undefined {
  const byId = new Map(elements.map((el) => [el.id, el]))
  const changed = new Map<string, ExcalidrawElement>()
  const change = (id: string, update: object) => {
    const el = changed.get(id) ?? byId.get(id)!
    changed.set(id, { ...el, ...update, version: byId.get(id)!.version + 1, versionNonce: Math.floor(Math.random() * 2 ** 31) } as ExcalidrawElement)
  }
  const join = (arrow: ExcalidrawElement, end: End, binding: Binding, from: string | undefined) => {
    change(arrow.id, { [end]: binding })
    const now = (id: string) => (changed.get(id) ?? byId.get(id))?.boundElements ?? []
    const other = (changed.get(arrow.id) as ExcalidrawArrowElement)[end === 'startBinding' ? 'endBinding' : 'startBinding']
    if (from && byId.has(from) && other?.elementId !== from) change(from, { boundElements: now(from).filter((b) => b.id !== arrow.id) })
    if (!now(binding.elementId).some((b) => b.id === arrow.id)) change(binding.elementId, { boundElements: [...now(binding.elementId), { id: arrow.id, type: 'arrow' }] })
  }
  for (const el of elements) {
    if (el.type !== 'arrow' || el.isDeleted) continue
    const arrow = el as ExcalidrawArrowElement
    for (const end of ENDS) {
      const binding = arrow[end]
      const before = known.get(`${el.id} ${end}`)
      if (before && before.binding.elementId !== binding?.elementId) {
        const box = byId.get(before.binding.elementId)
        const [x, y] = tipOf(arrow, end)
        if (box && !box.isDeleted && Math.hypot(x - box.x - before.dx, y - box.y - before.dy) <= STILL) {
          join(el, end, before.binding, binding?.elementId)
          continue
        }
      }
      const target = binding && byId.get(binding.elementId)
      const box = target && !target.isDeleted && boxAround(target, elements)
      if (box && box !== target) join(el, end, { ...binding, elementId: box.id, focus: 0 }, target.id)
    }
  }
  return changed.size ? elements.map((el) => changed.get(el.id) ?? el) : undefined
}
