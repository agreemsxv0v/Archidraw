// Works out how lights run through a drawing: from the first boxes, along the arrows, box by box.
import type { ExcalidrawArrowElement, ExcalidrawElement } from '@excalidraw/excalidraw/element/types'

export type Point = [x: number, y: number]
/** One light's trip along one arrow. Times are in seconds from the start of a round. */
export type Trip = { path: Point[]; /** How far along the path each point is. */ reach: number[]; start: number; duration: number }
export type Flow = {
  trips: Trip[]
  /** When a light arrives at, or sets out from, a box. */
  glows: { box: ExcalidrawElement; at: number }[]
  /** A new round starts this often, even while the last one is still on its way. */
  period: number
}

/** In the drawing's own units, a second. */
const SPEED = 280
/** How long a light rests in a box. */
const REST = 0.18

const between = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

/** The arrow's line as it is drawn, as many short straight pieces. */
export function pathOf(arrow: ExcalidrawArrowElement): Point[] {
  const corners = arrow.points.map(([x, y]) => [arrow.x + x, arrow.y + y] as Point)
  let path = corners
  if (arrow.roundness && !arrow.elbowed && corners.length > 2) {
    // The same curve as Excalidraw's: each piece leans towards the corners around it.
    path = [corners[0]]
    for (let i = 0; i < corners.length - 1; i++) {
      const [a, b] = [corners[i], corners[i + 1]]
      const before = corners[i - 1] ?? a
      const after = corners[i + 2] ?? b
      for (let step = 1; step <= 16; step++) {
        const t = step / 16
        const u = 1 - t
        path.push([0, 1].map((k) => {
          const leave = a[k] + (b[k] - before[k]) / 6
          const arrive = b[k] - (after[k] - a[k]) / 6
          return u ** 3 * a[k] + 3 * u * u * t * leave + 3 * u * t * t * arrive + t ** 3 * b[k]
        }) as Point)
      }
    }
  }
  if (!arrow.angle) return path
  const middle = [0, 1].map((k) => (Math.min(...path.map((p) => p[k])) + Math.max(...path.map((p) => p[k]))) / 2)
  const [sin, cos] = [Math.sin(arrow.angle), Math.cos(arrow.angle)]
  return path.map(([x, y]) => {
    const [dx, dy] = [x - middle[0], y - middle[1]]
    return [middle[0] + dx * cos - dy * sin, middle[1] + dx * sin + dy * cos]
  })
}

/** The spot this far along a path. */
export function spot({ path, reach }: Pick<Trip, 'path' | 'reach'>, distance: number): Point {
  const next = reach.findIndex((r) => r >= distance)
  if (next === 0) return path[0]
  if (next < 0) return path.at(-1)!
  const part = (distance - reach[next - 1]) / (reach[next] - reach[next - 1])
  return [0, 1].map((k) => path[next - 1][k] + (path[next][k] - path[next - 1][k]) * part) as Point
}

export function planFlow(elements: readonly ExcalidrawElement[]): Flow {
  const boxes = new Map(elements.filter((el) => !el.isDeleted).map((el) => [el.id, el]))
  const trips: Trip[] = []
  const glows: Flow['glows'] = []

  type Link = { path: Point[]; from?: string; to?: string; both: boolean; sent?: boolean }
  const links: Link[] = []
  for (const el of boxes.values()) {
    if (el.type !== 'arrow' || el.points.length < 2) continue
    const path = pathOf(el as ExcalidrawArrowElement)
    const end = (id?: string) => (id && boxes.has(id) ? id : undefined)
    const link = { path, from: end(el.startBinding?.elementId), to: end(el.endBinding?.elementId), both: !!el.startArrowhead && !!el.endArrowhead }
    // The arrowhead says which way it points, not the way it was drawn.
    links.push(el.startArrowhead && !el.endArrowhead ? { path: [...path].reverse(), from: link.to, to: link.from, both: false } : link)
  }

  const send = (path: Point[], start: number) => {
    let sum = 0
    const reach = path.map(([x, y], i) => (sum += i ? Math.hypot(x - path[i - 1][0], y - path[i - 1][1]) : 0))
    const duration = between(sum / SPEED, 0.45, 2)
    if (sum) trips.push({ path, reach, start, duration })
    return start + duration
  }

  const touching = new Map<string, Link[]>()
  for (const link of links) {
    for (const id of new Set([link.from, link.to])) {
      if (id) touching.set(id, [...(touching.get(id) ?? []), link])
    }
  }
  const waiting = new Map<string, number>()
  const visited = new Set<string>()
  const arrive = (id: string | undefined, at: number) => {
    if (!id) return
    glows.push({ box: boxes.get(id)!, at })
    if (!visited.has(id)) waiting.set(id, Math.min(at, waiting.get(id) ?? Infinity))
  }
  const follow = (link: Link, back: boolean, at: number) => {
    link.sent = true
    const path = back ? [...link.path].reverse() : link.path
    const there = send(path, at)
    arrive(back ? link.from : link.to, there)
    if (!link.both) return
    // An answer comes back the same way.
    const home = send([...path].reverse(), there + REST)
    const id = back ? link.to : link.from
    if (id) glows.push({ box: boxes.get(id)!, at: home })
  }
  const run = () => {
    while (waiting.size) {
      const [id, at] = [...waiting].reduce((first, next) => (next[1] < first[1] ? next : first))
      waiting.delete(id)
      visited.add(id)
      for (const link of touching.get(id)!) {
        if (link.sent) continue
        if (link.from === id) follow(link, false, at + REST)
        else if (link.both) follow(link, true, at + REST)
      }
    }
  }

  // Arrows that come from nowhere, and boxes nothing points at, go first.
  for (const link of links) if (!link.from && !(link.both && link.to)) follow(link, false, 0)
  const pointedAt = new Set(links.map((link) => link.to))
  for (const id of touching.keys()) if (!pointedAt.has(id)) arrive(id, 0)
  run()
  // What is left goes round in circles, so it starts at its top left box.
  for (const link of links) {
    if (link.sent) continue
    const left = links.filter((l) => !l.sent).flatMap((l) => (l.from ? [l.from] : l.to ? [l.to] : []))
    const place = (id: string) => boxes.get(id)!.x + boxes.get(id)!.y
    arrive(left.reduce((first, id) => (place(id) < place(first) ? id : first)), 0)
    run()
  }

  const total = Math.max(0, ...trips.map((trip) => trip.start + trip.duration))
  return { trips, glows, period: between(total * 0.4, 2.2, 4) }
}
