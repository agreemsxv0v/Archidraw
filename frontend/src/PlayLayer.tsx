import { useEffect, useRef, useState } from 'react'
import { Gauge, Square, Waypoints } from 'lucide-react'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { pickAt, planFlow, spot, type Flow, type Focus, type Picked } from './flow'

const SPEEDS = [1, 2, 0.5]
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

function trace(context: CanvasRenderingContext2D, path: Flow['trips'][number]['path']) {
  context.beginPath()
  path.forEach(([x, y], i) => (i ? context.lineTo(x, y) : context.moveTo(x, y)))
}

/** Covers the drawing with a veil of its own background, with holes where the lit part is. */
function fade(target: HTMLCanvasElement, focus: Focus | undefined, color: string, scale: number, scrollX: number, scrollY: number, width: number, height: number) {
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

function describe({ kind, names: [a, b], missed }: Focus) {
  if (missed) return `No arrows lead between those two boxes, so this starts at “${a}”.`
  if (kind === 'route') return `“${a}” → “${b}”`
  if (kind === 'into') return `All that leads to “${a}”. Pick another box for one path.`
  if (kind === 'arrow') return 'This arrow, and everything after it.'
  return `All that follows “${a}”. Pick another box for one path.`
}

/** Lights that run along the drawing's arrows. Only drawn on top: the drawing itself doesn't change. */
export default function PlayLayer({ api, onStop }: { api: ExcalidrawImperativeAPI; onStop: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [speed, setSpeed] = useState(1)
  const [empty, setEmpty] = useState(false)
  const pace = useRef(speed)
  const dim = useRef<HTMLCanvasElement>(null)
  const [pick, setPick] = useState<Picked>()
  const [focus, setFocus] = useState<Focus>()

  useEffect(() => {
    pace.current = speed
  }, [speed])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return
      if (pick) setPick(undefined)
      else onStop()
    }
    addEventListener('keydown', onKeyDown)
    return () => removeEventListener('keydown', onKeyDown)
  }, [onStop, pick])

  // A click picks what to light. A drag moves the page, as always.
  useEffect(() => {
    const area = canvas.current!.parentElement!
    let down: PointerEvent | undefined
    const onDown = (event: PointerEvent) => {
      down = event.isPrimary && !event.button && event.target instanceof HTMLCanvasElement ? event : undefined
    }
    const onUp = (event: PointerEvent) => {
      const start = down
      if (!event.isPrimary) return
      down = undefined
      if (!start || Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > 8) return
      const { left, top } = canvas.current!.getBoundingClientRect()
      const { scrollX, scrollY, zoom } = api.getAppState()
      const at: [number, number] = [(event.clientX - left) / zoom.value - scrollX, (event.clientY - top) / zoom.value - scrollY]
      const hit = pickAt(api.getSceneElements(), at, (event.pointerType === 'touch' ? 16 : 8) / zoom.value)
      setPick((now) => {
        if (!hit || !('box' in hit) || !now || !('box' in now)) return hit
        // After a way between two boxes, the next box starts afresh.
        if (now.to) return hit
        return hit.box === now.box ? undefined : { box: now.box, to: hit.box }
      })
    }
    // A second finger means zooming, not picking.
    const onMore = (event: PointerEvent) => {
      if (!event.isPrimary) down = undefined
    }
    area.addEventListener('pointerdown', onDown, true)
    addEventListener('pointerdown', onMore, true)
    addEventListener('pointerup', onUp, true)
    return () => {
      area.removeEventListener('pointerdown', onDown, true)
      removeEventListener('pointerdown', onMore, true)
      removeEventListener('pointerup', onUp, true)
    }
  }, [api])

  useEffect(() => {
    const target = canvas.current!
    const context = target.getContext('2d')!
    let drawn: readonly ExcalidrawElement[] | undefined
    let flow: Flow = { trips: [], glows: [], period: 1 }
    let clock = 0
    let last = performance.now()
    let frame = 0
    let dimmed = ''

    const draw = (now: number) => {
      frame = requestAnimationFrame(draw)
      clock += Math.min(0.1, (now - last) / 1000) * pace.current
      last = now

      const elements = api.getSceneElements()
      if (elements !== drawn) {
        drawn = elements
        flow = planFlow(elements, pick)
        dimmed = ''
        setEmpty(!flow.trips.length && !flow.focus)
        setFocus(flow.focus)
      }

      const ratio = Math.min(2, devicePixelRatio)
      const [width, height] = [target.clientWidth * ratio, target.clientHeight * ratio].map(Math.round)
      if (target.width !== width || target.height !== height) Object.assign(target, { width, height })
      const { scrollX, scrollY, zoom, viewBackgroundColor } = api.getAppState()
      const scale = zoom.value * ratio
      const view = [width, height, scale, scrollX, scrollY, viewBackgroundColor].join()
      if (view !== dimmed) {
        dimmed = view
        fade(dim.current!, flow.focus, viewBackgroundColor, scale, scrollX, scrollY, width, height)
      }
      const toScene = () => context.setTransform(scale, 0, 0, scale, scrollX * scale, scrollY * scale)
      context.setTransform(1, 0, 0, 1, 0, 0)
      context.clearRect(0, 0, width, height)
      context.strokeStyle = context.fillStyle = getComputedStyle(target).color
      context.lineCap = 'round'
      // Lights stay visible when zoomed out, and modest when zoomed in.
      const size = Math.min(5, Math.max(2.6, 4.5 * zoom.value)) / zoom.value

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
          outline(context, box, 4 / Math.max(1, zoom.value))
          context.globalAlpha = 0.9
          context.lineWidth = size * 0.6
          context.stroke()
        }
      }

      for (const { box, at } of flow.glows) {
        for (const age of ages(at, GLOW)) {
          const part = age / GLOW
          toScene()
          outline(context, box, (3 + part * 7) / Math.max(1, zoom.value))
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
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [api, pick])

  return (
    <>
      <canvas ref={dim} className="play-dim" aria-hidden="true" />
      <canvas ref={canvas} className="play-layer" aria-hidden="true" />
      <div className="play-bar" role="group" aria-label="Play mode">
        {empty && <p role="status">There are no arrows on this page yet. Connect your boxes with arrows to see the flow.</p>}
        {!empty && <p role="status" key={focus ? 'focus' : 'hint'} className={focus ? 'thread' : 'thread hint'}>{focus ? describe(focus) : 'Pick a box or an arrow to light only its path.'}</p>}
        {focus && (
          <button type="button" className="button" onClick={() => setPick(undefined)}>
            <Waypoints size={16} /> Light all
          </button>
        )}
        <button type="button" className="button stop" onClick={onStop}>
          <Square size={15} /> Stop
        </button>
        {!empty && (
          <button type="button" className="button" title="Change the speed" onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])}>
            <Gauge size={16} /> {{ 0.5: 'Slow', 1: 'Normal', 2: 'Fast' }[speed]}
          </button>
        )}
      </div>
    </>
  )
}
