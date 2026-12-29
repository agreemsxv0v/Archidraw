// "Tidy up": gives the boxes of a page neat places, and lays its arrows between them again.
import dagre from '@dagrejs/dagre'
import type { ExcalidrawArrowElement, ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { belongings, linksOf, pathOf, present, type Point } from './flow'

type Box = { left: number; top: number; right: number; bottom: number }
/** Things that move as one: a box with its icon and name, or a group. */
type Unit = { id: string; parts: ExcalidrawElement[]; box: Box; linked: boolean }

const GAP = 6
const PADDING = 30
const BOXES = new Set(['rectangle', 'ellipse', 'diamond', 'image', 'embeddable', 'iframe'])

function boundsOf(elements: readonly ExcalidrawElement[]): Box {
  const boxes = elements.map(({ x, y, width, height, angle }) => {
    const [sin, cos] = [Math.abs(Math.sin(angle || 0)), Math.abs(Math.cos(angle || 0))]
    const [w, h] = [(width * cos + height * sin) / 2, (width * sin + height * cos) / 2]
    const [cx, cy] = [x + width / 2, y + height / 2]
    return { left: cx - w, top: cy - h, right: cx + w, bottom: cy + h }
  })
  return {
    left: Math.min(...boxes.map((b) => b.left)), top: Math.min(...boxes.map((b) => b.top)),
    right: Math.max(...boxes.map((b) => b.right)), bottom: Math.max(...boxes.map((b) => b.bottom)),
  }
}

const middle = (b: Box) => ({ x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 })
const area = (b: Box) => (b.right - b.left) * (b.bottom - b.top)
const holds = (outer: Box, inner: Box) => {
  const { x, y } = middle(inner)
  return x > outer.left && x < outer.right && y > outer.top && y < outer.bottom && area(outer) > area(inner) * 1.5
}
const distance = (a: Box, b: Box) =>
  Math.hypot(Math.max(0, a.left - b.right, b.left - a.right), Math.max(0, a.top - b.bottom, b.top - a.bottom))

/** Whether the straight line from `a` to `b` runs over a box. */
function crosses([ax, ay]: Point, [bx, by]: Point, box: Box) {
  const steps = 80
  for (let i = 1; i < steps; i++) {
    const [x, y] = [ax + ((bx - ax) * i) / steps, ay + ((by - ay) * i) / steps]
    if (x > box.left - 8 && x < box.right + 8 && y > box.top - 8 && y < box.bottom + 8) return true
  }
  return false
}

/** The same page, tidied, or nothing if it has no boxes joined by arrows. Locked things stay as they are. */
export function arrange(elements: readonly ExcalidrawElement[]): ExcalidrawElement[] | undefined {
  const here = present(elements)
  const links = linksOf(here)
  const linkedIds = new Set(links.flatMap((link) => [link.from, link.to]).filter((id) => id !== undefined))
  const movable = [...here.values()].filter((el) => !el.locked)

  // ---- What moves together
  const taken = new Set<string>()
  const units: Unit[] = []
  const add = (id: string, parts: ExcalidrawElement[]) => {
    const free = parts.filter((el) => !taken.has(el.id) && el.type !== 'arrow')
    if (!free.length) return
    for (const el of free) taken.add(el.id)
    units.push({ id, parts: free, box: boundsOf(free), linked: linkedIds.has(id) })
  }
  for (const id of linkedIds) if (!here.get(id)!.locked) add(id, [here.get(id)!, ...belongings(here, links, id)])
  const loose: ExcalidrawElement[] = []
  for (const el of movable) {
    if (taken.has(el.id) || el.type === 'arrow') continue
    if (el.type === 'text' && el.containerId) continue // Goes with its box or arrow.
    const group = el.groupIds.at(-1)
    if (group) add(group, movable.filter((other) => other.groupIds.at(-1) === group).flatMap((other) => [other, ...belongings(here, links, other.id)]))
    else if (BOXES.has(el.type) || el.type === 'frame' || el.type === 'magicframe') add(el.id, [el, ...belongings(here, links, el.id)])
    else loose.push(el)
  }

  // ---- Boxes around other boxes
  const parent = new Map<Unit, Unit>()
  for (const unit of units) {
    const frame = unit.parts[0].frameId
    const around = units.filter((other) => other !== unit && (frame ? other.id === frame : BOXES.has(other.parts[0].type) && holds(other.box, unit.box)))
    const smallest = around.sort((a, b) => area(a.box) - area(b.box))[0]
    if (smallest) parent.set(unit, smallest)
  }
  const children = (unit: Unit) => units.filter((other) => parent.get(other) === unit)
  const holders = new Set(parent.values())
  const inside = (unit: Unit | undefined, outer: Unit): boolean => !!unit && (unit === outer || inside(parent.get(unit), outer))

  const unitOf = new Map(units.flatMap((unit) => unit.parts.map((el) => [el.id, unit] as const)))
  /** The layout can't join arrows to a box around others, so its first linked box stands in for it. */
  const standIn = (unit: Unit): Unit => {
    const within = children(unit)
    return within.length ? standIn(within.find((u) => u.linked) ?? within[0]) : unit
  }
  const joined = links.flatMap((link) => {
    const [from, to] = [link.from && unitOf.get(link.from), link.to && unitOf.get(link.to)]
    if (!from || !to || inside(from, to) || inside(to, from)) return []
    return [{ link, from: standIn(from), to: standIn(to) }]
  })
  if (!joined.length) return undefined

  // ---- New places
  // It keeps running the way it mostly runs now.
  const across = joined.reduce((sum, { from, to }) => {
    const [a, b] = [middle(from.box), middle(to.box)]
    return sum + Math.abs(b.x - a.x) - Math.abs(b.y - a.y)
  }, 0) >= 0
  const labelOf = (id: string) => movable.find((el) => el.type === 'text' && el.containerId === id)
  const graph = new dagre.graphlib.Graph({ compound: true, multigraph: true })
  graph.setGraph({ rankdir: across ? 'LR' : 'TB', nodesep: 60, ranksep: 110, edgesep: 30 })
  const inLayout = new Set<Unit>()
  const include = (unit: Unit | undefined) => {
    for (let u = unit; u; u = parent.get(u)) inLayout.add(u)
  }
  for (const { from, to } of joined) [from, to].forEach(include)
  // What shares a box with something in the layout goes along.
  for (const unit of units) if (parent.has(unit) && inLayout.has(parent.get(unit)!)) include(unit)
  for (const unit of units) {
    if (!inLayout.has(unit)) continue
    graph.setNode(unit.id, { width: unit.box.right - unit.box.left, height: unit.box.bottom - unit.box.top })
  }
  for (const unit of inLayout) if (parent.has(unit)) graph.setParent(unit.id, parent.get(unit)!.id)
  for (const { link, from, to } of joined) {
    const label = labelOf(link.id)
    graph.setEdge(from.id, to.id, label ? { width: label.width + 16, height: label.height + 8, labelpos: 'c' } : {}, link.id)
  }
  dagre.layout(graph)

  const before = boundsOf([...inLayout].flatMap((unit) => unit.parts))
  const places = new Map<Unit, Box>()
  /** Children first, as a box around others gets the size they need. */
  const place = (unit: Unit): Box => {
    const known = places.get(unit)
    if (known) return known
    const within = children(unit).map(place)
    const node = graph.node(unit.id) as { x: number; y: number; width: number; height: number }
    const [w, h] = [unit.box.right - unit.box.left, unit.box.bottom - unit.box.top]
    const box = within.length
      ? {
          left: Math.min(...within.map((b) => b.left)) - PADDING, top: Math.min(...within.map((b) => b.top)) - PADDING - 14,
          right: Math.max(...within.map((b) => b.right)) + PADDING, bottom: Math.max(...within.map((b) => b.bottom)) + PADDING,
        }
      : { left: node.x - w / 2, top: node.y - h / 2, right: node.x + w / 2, bottom: node.y + h / 2 }
    places.set(unit, box)
    return box
  }
  for (const unit of inLayout) place(unit)

  // The top left corner stays where it was.
  const corner = { left: Math.min(...[...places.values()].map((b) => b.left)), top: Math.min(...[...places.values()].map((b) => b.top)) }
  const [dx, dy] = [before.left - corner.left, before.top - corner.top]
  const shift = (b: Box, x: number, y: number) => ({ left: b.left + x, top: b.top + y, right: b.right + x, bottom: b.bottom + y })
  for (const [unit, box] of places) places.set(unit, shift(box, dx, dy))
  const after = {
    ...before,
    right: Math.max(...[...places.values()].map((b) => b.right)), bottom: Math.max(...[...places.values()].map((b) => b.bottom)),
  }

  // Boxes without arrows go in rows underneath.
  const spare = units.filter((unit) => !inLayout.has(unit) && !parent.has(unit))
  let [x, y, row] = [after.left, after.bottom + 100, 0]
  const put = (unit: Unit, dx: number, dy: number) => {
    places.set(unit, shift(unit.box, dx, dy))
    for (const child of children(unit)) put(child, dx, dy)
  }
  for (const unit of spare) {
    const [w, h] = [unit.box.right - unit.box.left, unit.box.bottom - unit.box.top]
    if (x > after.left && x + w > Math.max(after.right, after.left + 900)) [x, y, row] = [after.left, y + row + 60, 0]
    put(unit, x - unit.box.left, y - unit.box.top)
    ;[x, row] = [x + w + 60, Math.max(row, h)]
  }

  // ---- The moved elements
  const changed = new Map<string, ExcalidrawElement>()
  const change = (el: ExcalidrawElement, update: Record<string, unknown>) =>
    changed.set(el.id, {
      ...el, ...update, version: el.version + 1, versionNonce: Math.floor(Math.random() * 2 ** 31), updated: Date.now(),
    } as ExcalidrawElement)
  for (const [unit, box] of places) {
    const resized = holders.has(unit) && inLayout.has(unit)
    unit.parts.forEach((el, i) => {
      const [mx, my] = [box.left - unit.box.left, box.top - unit.box.top]
      if (resized && !i) change(el, { x: box.left, y: box.top, width: box.right - box.left, height: box.bottom - box.top })
      // A name in the middle of a box stays in its middle.
      else if (resized && el.type === 'text' && el.containerId && el.textAlign === 'center') change(el, { x: middle(box).x - el.width / 2, y: el.y + my })
      else change(el, { x: el.x + mx, y: el.y + my })
    })
  }
  // Notes and lines follow the box they are next to. Titles above everything stay.
  for (const el of loose) {
    const own = boundsOf([el])
    if (own.bottom <= before.top) continue
    const [near] = [...places.keys()].filter((unit) => !holders.has(unit)).sort((a, b) => distance(own, a.box) - distance(own, b.box))
    if (!near || distance(own, near.box) > 160) continue
    const to = places.get(near)!
    change(el, { x: el.x + to.left - near.box.left, y: el.y + to.top - near.box.top })
  }

  // ---- The arrows
  const now = (id: string) => changed.get(id) ?? here.get(id)!
  const pairs = new Map<string, number>()
  const pair = ({ from, to }: { from: Unit; to: Unit }) => [from.id, to.id].sort().join()
  for (const link of joined) pairs.set(pair(link), (pairs.get(pair(link)) ?? 0) + 1)
  const obstacles = [...places].filter(([unit]) => !holders.has(unit))
  const moveLabel = (arrow: ExcalidrawArrowElement) => {
    const label = labelOf(arrow.id)
    if (!label) return
    const path = pathOf(arrow)
    const corners = arrow.points.length
    // Where Excalidraw puts it: on the middle corner, or half way along the middle piece.
    const curved = path.length > corners
    const spot = corners % 2 ? path[((corners - 1) / 2) * (curved ? 16 : 1)]
      : curved ? path[(corners / 2 - 1) * 16 + 8]
        : [0, 1].map((k) => (path[corners / 2 - 1][k] + path[corners / 2][k]) / 2)
    change(label, { x: spot[0] - label.width / 2, y: spot[1] - label.height / 2 })
  }
  const redraw = (el: ExcalidrawArrowElement, points: Point[], update: Record<string, unknown>) => {
    const [[sx, sy]] = points
    const local = points.map(([px, py]) => [px - sx, py - sy])
    const size = (k: 0 | 1) => Math.max(...local.map((p) => p[k])) - Math.min(...local.map((p) => p[k]))
    change(el, { x: sx, y: sy, points: local, width: size(0), height: size(1), angle: 0, ...update })
    moveLabel(changed.get(el.id) as ExcalidrawArrowElement)
  }

  for (const link of links) {
    const el = here.get(link.id) as ExcalidrawArrowElement
    if (el.locked) continue
    const edge = joined.find((e) => e.link === link)
    const [from, to] = [link.from ? unitOf.get(link.from) : undefined, link.to ? unitOf.get(link.to) : undefined]
    if (!edge) {
      // One end is free, or both are in the same box: it goes along with the box.
      const unit = [from, to].find((u) => u && places.has(u) && !holders.has(u)) ?? from ?? to
      const place = unit && places.get(unit)
      if (!place) continue
      const [mx, my] = [place.left - unit.box.left, place.top - unit.box.top]
      change(el, { x: el.x + mx, y: el.y + my })
      const label = labelOf(el.id)
      if (label) change(label, { x: label.x + mx, y: label.y + my })
      continue
    }
    const [a, b] = [boundsOf([now(link.from!)]), boundsOf([now(link.to!)])]
    const route = (graph.edge(edge.from.id, edge.to.id, link.id).points as { x: number; y: number }[])
      .slice(1, -1).map((p): Point => [p.x + dx, p.y + dy])
    /** The middle of the side that faces the next point. */
    const side = (box: Box, [nx, ny]: Point): Point => {
      const { x, y } = middle(box)
      if (across) return [nx > x ? box.right + GAP : box.left - GAP, y]
      return [x, ny > y ? box.bottom + GAP : box.top - GAP]
    }
    const centre = (box: Box): Point => [middle(box).x, middle(box).y]
    const straight: Point[] = [side(a, centre(b)), side(b, centre(a))]
    const blocked = pairs.get(pair(edge))! > 1 || obstacles.some(([unit, box]) => unit !== edge.from && unit !== edge.to && crosses(straight[0], straight[1], box))
    let points: Point[] = blocked && route.length ? [side(a, route[0]), ...route, side(b, route.at(-1)!)] : straight
    const elbowed = el.elbowed && points.length === 2
    if (elbowed) {
      const [[ax, ay], [bx, by]] = points
      const bend = across ? [(ax + bx) / 2, 0] : [0, (ay + by) / 2]
      const flat = Math.abs(across ? ay - by : ax - bx) < 1
      if (!flat) points = [points[0], across ? [bend[0], ay] : [ax, bend[1]], across ? [bend[0], by] : [bx, bend[1]], points[1]]
    }
    // The arrowhead may be at the start of the arrow as it was drawn.
    const turned = !!el.startArrowhead && !el.endArrowhead
    if (turned) points.reverse()
    const binding = (elementId: string, box: Box, [px, py]: Point) =>
      ({
        elementId, focus: 0, gap: GAP,
        ...(elbowed && { fixedPoint: [(px - box.left) / (box.right - box.left), (py - box.top) / (box.bottom - box.top)] }),
      })
    const [first, last] = turned ? [b, a] : [a, b]
    const [firstId, lastId] = turned ? [link.to!, link.from!] : [link.from!, link.to!]
    redraw(el, points, {
      startBinding: binding(firstId, first, points[0]), endBinding: binding(lastId, last, points.at(-1)!),
      elbowed, ...(el.elbowed && { fixedSegments: null }),
      roundness: points.length > 2 && !elbowed ? { type: 2 } : el.elbowed ? null : el.roundness,
    })
    // Boxes know their arrows too, which may be missing for one that had come loose.
    for (const id of [firstId, lastId]) {
      const box = now(id)
      if (!box.boundElements?.some((bound) => bound.id === el.id)) change(box, { boundElements: [...(box.boundElements ?? []), { id: el.id, type: 'arrow' }], version: box.version - 1 })
    }
  }
  return elements.map((el) => changed.get(el.id) ?? el)
}
