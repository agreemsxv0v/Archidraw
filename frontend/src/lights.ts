// Draws the lights of Play mode, and the veil over what isn't lit. For the screen and for videos.
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { spot, type Flow, type Focus, type Point } from './flow'

/** How long a light's tail is, and how long a box glows, in seconds. */
const TAIL = 0.28
const GLOW = 0.7

/** Traces a box's outline, a little outside it. */
function outline(context: CanvasRenderingContext2D, { type, x, y, width, height, angle }: ExcalidrawElement, gap: number) {
  const [w, h] = [width / 2 + gap, height / 2 + gap]
  context.translate(x + width / 2, y + height / 2)
  context.rotate(angle)
  context.beginPath()
  if (type === 'ellipse') context.ellipse(0, 0, w, h, 0, 0, 7)
  else if (type === 'diamond') {
    context.moveTo(0, -h)
    context.lineTo(w, 0)
    context.lineTo(0, h)
    context.lineTo(-w, 0)
    context.closePath()
  } else if (context.roundRect) context.roundRect(-w, -h, w * 2, h * 2, Math.min(24, w / 2, h / 2))
  // Older iPhones.
  else context.rect(-w, -h, w * 2, h * 2)
}

function trace(context: CanvasRenderingContext2D, path: Point[]) {
  context.beginPath()
  path.forEach(([x, y], i) => (i ? context.lineTo(x, y) : context.moveTo(x, y)))
}

/** Covers the drawing with a veil of its own background, with holes where the lit part is. */
export function fade(target: HTMLCanvasElement, focus: Focus | undefined, color: string, scale: number, scrollX: number, scrollY: number, width: number, height: number) {
  // Setting the size also wipes it.
  Object.assign(target, { width, height })
  if (!focus) return
  const context = target.getContext('2d')!
  context.globalAlpha = 0.82
  context.fillStyle = color === 'transparent' ? '#ffffff' : color
  context.fillRect(0, 0, width, height)
  context.globalAlpha = 1
  context.globalCompositeOperation = 'destination-out'
  context.lineCap = context.lineJoin = 'round'
  context.lineWidth = 18
  const toScene = () => context.setTransform(scale, 0, 0, scale, scrollX * scale, scrollY * scale)
  for (const path of focus.paths) {
    toScene()
    trace(context, path)
    context.stroke()
  }
  for (const shape of focus.shapes) {
    toScene()
    outline(context, shape, 3)
    context.fill()
  }
}

/**
 * Draws the lights as they are `clock` seconds after the start, in the context's own colour.
 * `toScene` makes the context draw in the drawing's own units, of which one is `zoom` steps on screen.
 */
export function drawLights(context: CanvasRenderingContext2D, flow: Flow, clock: number, zoom: number, toScene: () => void) {
  context.lineCap = 'round'
  // Lights stay visible when zoomed out, and modest when zoomed in.
  const size = Math.min(5, Math.max(2.6, 4.5 * zoom)) / zoom

  /** How long ago this happened, once for each round it is still visible in. */
  const ages = (at: number, visible: number) => {
    const list = []
    for (let age = (clock - at) % flow.period; age <= visible && age <= clock - at; age += flow.period) if (age >= 0) list.push(age)
    return list
  }

  if (flow.focus) {
    // The picked thread itself stays lit, between the lights too.
    toScene()
    context.globalAlpha = 0.5
    context.lineWidth = size * 0.55
    for (const path of flow.focus.paths) {
      trace(context, path)
      context.stroke()
    }
    // The line doesn't cross out the texts on it.
    for (const label of flow.focus.labels) {
      toScene()
      outline(context, label, 3)
      context.globalAlpha = 1
      context.globalCompositeOperation = 'destination-out'
      context.fill()
      context.globalCompositeOperation = 'source-over'
    }
    for (const box of flow.focus.picked) {
      toScene()
      outline(context, box, 4 / Math.max(1, zoom))
      context.globalAlpha = 0.9
      context.lineWidth = size * 0.6
      context.stroke()
    }
  }

  for (const { box, at } of flow.glows) {
    for (const age of ages(at, GLOW)) {
      const part = age / GLOW
      toScene()
      outline(context, box, (3 + part * 7) / Math.max(1, zoom))
      context.globalAlpha = (1 - part) ** 2 * 0.22
      context.lineWidth = size * 2.6
      context.stroke()
      context.globalAlpha = (1 - part) ** 2 * 0.9
      context.lineWidth = size * 0.5
      context.stroke()
    }
  }

  toScene()
  for (const trip of flow.trips) {
    const length = trip.reach.at(-1)!
    for (const age of ages(trip.start, trip.duration + TAIL)) {
      const at = (time: number) => spot(trip, Math.min(1, Math.max(0, time / trip.duration)) * length)
      const steps = 14
      let from = at(age - TAIL)
      for (let i = 1; i <= steps; i++) {
        const to = at(age - TAIL + (TAIL * i) / steps)
        context.globalAlpha = (i / steps) ** 2 * 0.9
        context.lineWidth = size * (0.4 + (0.6 * i) / steps)
        context.beginPath()
        context.moveTo(...from)
        context.lineTo(...to)
        context.stroke()
        from = to
      }
      if (age > trip.duration) continue
      for (const [radius, alpha] of [[3, 0.14], [1.9, 0.28], [1, 1]]) {
        context.globalAlpha = alpha
        context.beginPath()
        context.arc(...from, size * radius, 0, 7)
        context.fill()
      }
    }
  }
}
