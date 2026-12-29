// Works out how lights run through a drawing: from the first boxes, along the arrows, box by box.
import type { ExcalidrawArrowElement, ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { touchedBox } from './bindings'

export type Point = [x: number, y: number]
/** One light's trip along one arrow. Times are in seconds from the start of a round. */
export type Trip = { path: Point[]; /** How far along the path each point is. */ reach: number[]; start: number; duration: number }
export type Flow = {
  trips: Trip[]
  /** When a light arrives at, or sets out from, a box. */
  glows: { box: ExcalidrawElement; at: number }[]
  /** A new round starts this often, even while the last one is still on its way. */
  period: number
  focus?: Focus
}
/** What to light: all that follows a box, the way between two boxes, or an arrow and all that follows it. */
export type Picked = { box: string; to?: string } | { arrow: string }
/** The part of the drawing that is lit, when it isn't all of it. */
export type Focus = {
  /** 'into' is for a box that nothing leaves: it shows what leads there instead. */
  kind: 'from' | 'into' | 'route' | 'arrow'
  names: string[]
  /** There was no way between the two boxes, so this starts at the second one. */
  missed: boolean
  picked: ExcalidrawElement[]
  /** The lit boxes and arrow labels, with the icons and names that belong to them. */
  shapes: ExcalidrawElement[]
  /** The texts on lit arrows, also among the shapes. */
  labels: ExcalidrawElement[]
  paths: Point[][]
}
export type Link = { id: string; path: Point[]; from?: string; to?: string; both: boolean; sent?: boolean }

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

export const present = (elements: readonly ExcalidrawElement[]) => new Map(elements.filter((el) => !el.isDeleted).map((el) => [el.id, el]))

export function linksOf(boxes: Map<string, ExcalidrawElement>): Link[] {
  const links: Link[] = []
  for (const el of boxes.values()) {
    if (el.type !== 'arrow' || el.points.length < 2) continue
    const path = pathOf(el as ExcalidrawArrowElement)
    const arrow = el as ExcalidrawArrowElement
    // An end that came loose still counts while it touches a box.
    const end = (which: 'startBinding' | 'endBinding') => {
      const id = arrow[which]?.elementId
      return id && boxes.has(id) ? id : touchedBox(arrow, which, boxes)?.id
    }
    const link = { id: el.id, path, from: end('startBinding'), to: end('endBinding'), both: !!el.startArrowhead && !!el.endArrowhead }
    // The arrowhead says which way it points, not the way it was drawn.
    links.push(el.startArrowhead && !el.endArrowhead ? { ...link, path: [...path].reverse(), from: link.to, to: link.from } : link)
  }
  return links
}

/** Every link that can be reached from a box, each with the box it was reached from. */
function follows(links: Link[], start: string, eitherWay = false) {
  const reached = new Map<string, { link: Link; from: string } | undefined>([[start, undefined]])
  const used = new Set<Link>()
  // Boxes added on the way are visited too.
  for (const [id] of reached) {
    for (const link of links) {
      const next = link.from === id ? link.to : eitherWay && link.both && link.to === id ? link.from : undefined
      if (link.from === id || next) used.add(link)
      if (next && !reached.has(next)) reached.set(next, { link, from: id })
    }
  }
  return { reached, used }
}

/** The shortest way between two boxes. */
function route(links: Link[], start: string, end: string, eitherWay: boolean): Link[] | undefined {
  const { reached } = follows(links, start, eitherWay)
  if (!reached.has(end)) return
  const way: Link[] = []
  for (let step = reached.get(end); step; step = reached.get(step.from)) way.unshift(step.link)
  return way
}

/** A box's icon and texts: what is bound to it, or grouped with it alone. */
export function belongings(boxes: Map<string, ExcalidrawElement>, links: Link[], id: string) {
  const group = boxes.get(id)!.groupIds?.[0]
  const mates = [...boxes.values()].filter((el) => group && el.groupIds?.[0] === group && el.type !== 'arrow')
  const linked = new Set(links.flatMap((link) => [link.from, link.to]))
  const alone = mates.every((el) => el.id === id || !linked.has(el.id))
  return [...boxes.values()].filter((el) => el.id !== id && ((el.type === 'text' && el.containerId === id) || (alone && mates.includes(el))))
}

/** Keeps the links that were picked, and says where their light starts. */
function focusOn(boxes: Map<string, ExcalidrawElement>, all: Link[], pick: Picked) {
  let links: Link[]
  let start: string | undefined
  let first: Link | undefined
  let missed = false
  let kind: Focus['kind']
  let ids: string[]
  if ('arrow' in pick) {
    first = all.find((link) => link.id === pick.arrow)
    if (!first) return
    kind = 'arrow'
    links = [first, ...(first.to ? [...follows(all, first.to).used].filter((link) => link !== first) : [])]
    ids = [first.from, first.to].filter((id) => id !== undefined)
  } else {
    if (!boxes.has(pick.box)) return
    start = pick.box
    let way: Link[] | undefined
    if (pick.to && boxes.has(pick.to)) {
      // The way the arrows point first. Then also back along arrows with two heads, or from the other box.
      for (const eitherWay of [false, true]) {
        for (const [a, b] of [[pick.box, pick.to], [pick.to, pick.box]]) {
          if (way) continue
          way = route(all, a, b, eitherWay)
          if (way) start = a
        }
      }
      missed = !way
    }
    if (way) {
      kind = 'route'
      links = way
      ids = [start, start === pick.box ? pick.to! : pick.box]
    } else {
      if (missed) start = pick.to!
      ids = [start]
      kind = 'from'
      links = [...follows(all, start).used]
      if (!links.length) {
        kind = 'into'
        const turned = all.map((link) => ({ ...link, from: link.to, to: link.from }))
        const used = new Set([...follows(turned, start).used].map((link) => link.id))
        links = all.filter((link) => used.has(link.id))
        start = undefined
      }
    }
  }

  const name = (id: string) => {
    const texts = [boxes.get(id)!, ...belongings(boxes, all, id)].flatMap((el) => (el.type === 'text' ? [el.originalText ?? el.text] : []))
    return texts.join(' ').replace(/\s+/g, ' ').trim() || 'this box'
  }
  const lit = new Set([...ids, ...links.flatMap((link) => [link.from, link.to])].filter((id) => id !== undefined))
  const labels = [...boxes.values()].filter((el) => el.type === 'text' && links.some((link) => link.id === el.containerId))
  const focus: Focus = {
    kind, missed, names: ids.map(name),
    picked: kind === 'arrow' ? [] : ids.map((id) => boxes.get(id)!),
    shapes: [...[...lit].flatMap((id) => [boxes.get(id)!, ...belongings(boxes, all, id)]), ...labels],
    labels,
    paths: links.map((link) => link.path),
  }
  return { links, start, first, focus }
}

/** What someone pointed at: a box that has arrows, or an arrow. `slack` is how far off they may be. */
export function pickAt(elements: readonly ExcalidrawElement[], [x, y]: Point, slack: number): { box: string } | { arrow: string } | undefined {
  const boxes = present(elements)
  const links = linksOf(boxes)
  /** How far outside an element the point is: 0 or less is inside. */
  const outside = (el: ExcalidrawElement, [px, py]: Point = [x, y]) => {
    const [dx, dy] = [px - el.x - el.width / 2, py - el.y - el.height / 2]
    const [sin, cos] = [Math.sin(-(el.angle || 0)), Math.cos(-(el.angle || 0))]
    return Math.max(Math.abs(dx * cos - dy * sin) - el.width / 2, Math.abs(dx * sin + dy * cos) - el.height / 2)
  }
  const linked = [...new Set(links.flatMap((link) => [link.from, link.to]))].filter((id) => id !== undefined).map((id) => {
    const el = boxes.get(id)!
    return { id, el, off: Math.min(...[el, ...belongings(boxes, links, id)].map((part) => outside(part))) }
  })
  const hit = linked.filter((box) => box.off <= 0).sort((a, b) => a.el.width * a.el.height - b.el.width * b.el.height)[0]
  // Arrows inside a big box that holds others can still be picked.
  const holds = hit && linked.some(({ id, el }) => id !== hit.id && outside(hit.el, [el.x + el.width / 2, el.y + el.height / 2]) <= 0)
  if (hit && !holds) return { box: hit.id }

  let nearest: { arrow: string; off: number } | undefined
  for (const { id, path } of links) {
    const label = [...boxes.values()].find((el) => el.type === 'text' && el.containerId === id)
    let off = label && outside(label) <= 0 ? 0 : Infinity
    for (let i = 1; i < path.length; i++) {
      const [[ax, ay], [bx, by]] = [path[i - 1], path[i]]
      const long = (bx - ax) ** 2 + (by - ay) ** 2
      const part = long ? between(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / long, 0, 1) : 0
      off = Math.min(off, Math.hypot(x - ax - part * (bx - ax), y - ay - part * (by - ay)))
    }
    if (off <= slack && off < (nearest?.off ?? Infinity)) nearest = { arrow: id, off }
  }
  if (nearest) return { arrow: nearest.arrow }
  const near = hit ?? linked.filter((box) => box.off <= slack).sort((a, b) => a.off - b.off)[0]
  return near && { box: near.id }
}

export function planFlow(elements: readonly ExcalidrawElement[], pick?: Picked): Flow {
  const boxes = present(elements)
  const trips: Trip[] = []
  const glows: Flow['glows'] = []

  const all = linksOf(boxes)
  const picked = pick && focusOn(boxes, all, pick)
  const links = picked?.links ?? all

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

  if (picked?.first) {
    if (picked.first.from) glows.push({ box: boxes.get(picked.first.from)!, at: 0 })
    follow(picked.first, false, picked.first.from ? REST : 0)
  }
  // An arrow without a box at its end leads nowhere.
  if (picked?.start && touching.has(picked.start)) arrive(picked.start, 0)
  run()
  // Arrows that come from nowhere, and boxes nothing points at, go first.
  for (const link of links) if (!link.sent && !link.from && !(link.both && link.to)) follow(link, false, 0)
  const pointedAt = new Set(links.map((link) => link.to))
  for (const id of touching.keys()) if (!pointedAt.has(id) && !visited.has(id)) arrive(id, 0)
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
  // One thread is easier to follow when each round ends before the next begins.
  return { trips, glows, period: picked ? Math.max(1.6, total + 0.5) : between(total * 0.4, 2.2, 4), focus: picked?.focus }
}
