import { useEffect, useRef, useState } from 'react'
import { Gauge, Square } from 'lucide-react'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { planFlow, spot, type Flow } from './flow'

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

/** Lights that run along the drawing's arrows. Only drawn on top: the drawing itself doesn't change. */
export default function PlayLayer({ api, onStop }: { api: ExcalidrawImperativeAPI; onStop: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [speed, setSpeed] = useState(1)
  const [empty, setEmpty] = useState(false)
  const pace = useRef(speed)

  useEffect(() => {
    pace.current = speed
  }, [speed])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) onStop()
    }
    addEventListener('keydown', onKeyDown)
    return () => removeEventListener('keydown', onKeyDown)
  }, [onStop])

  useEffect(() => {
    const target = canvas.current!
    const context = target.getContext('2d')!
    let drawn: readonly ExcalidrawElement[] | undefined
    let flow: Flow = { trips: [], glows: [], period: 1 }
    let clock = 0
    let last = performance.now()
    let frame = 0

    const draw = (now: number) => {
      frame = requestAnimationFrame(draw)
      clock += Math.min(0.1, (now - last) / 1000) * pace.current
      last = now

      const elements = api.getSceneElements()
      if (elements !== drawn) {
        drawn = elements
        flow = planFlow(elements)
        setEmpty(!flow.trips.length)
      }

      const ratio = Math.min(2, devicePixelRatio)
      const [width, height] = [target.clientWidth * ratio, target.clientHeight * ratio].map(Math.round)
      if (target.width !== width || target.height !== height) Object.assign(target, { width, height })
      const { scrollX, scrollY, zoom } = api.getAppState()
      const scale = zoom.value * ratio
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
  }, [api])

  return (
    <>
      <canvas ref={canvas} className="play-layer" aria-hidden="true" />
      <div className="play-bar" role="group" aria-label="Play mode">
        {empty && <p role="status">There are no arrows on this page yet. Connect your boxes with arrows to see the flow.</p>}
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
