import { useEffect, useMemo, useRef, useState } from 'react'
import { drawTraces, layTraces, seeded, seedOf } from './circuit'
import { prefersStill } from './motion'

/** Matches the dots in index.css. */
const STEP = 24
const SPEED = 170
const TAIL = 84

type Pulse = { trace: number; from: number; way: 1 | -1; gone: number; color: string; box?: [number, number, number, number] }

const Lines = ({ lines, ends }: { lines: string; ends: string }) => (
  <svg>
    <path d={lines} />
    <path className="ends" d={ends} />
  </svg>
)

/** The home page's background: dots joined by faint lines, with signals running along them. */
export function Backdrop() {
  const root = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState(() => ({ width: Math.max(innerWidth, screen.width), height: Math.max(innerHeight, screen.height) }))

  const traces = useMemo(() => {
    const cols = Math.ceil(size.width / STEP)
    const rows = Math.ceil(size.height / STEP)
    return layTraces(cols, rows, Math.round((cols * rows) / 60), seeded(11))
  }, [size])
  const drawing = useMemo(() => drawTraces(traces, STEP), [traces])

  useEffect(() => {
    // Only for a larger screen: phones resize the page all the time while scrolling.
    const onResize = () =>
      setSize((now) => (innerWidth > now.width || innerHeight > now.height ? { width: Math.max(innerWidth, now.width), height: Math.max(innerHeight, now.height) } : now))
    addEventListener('resize', onResize)
    return () => removeEventListener('resize', onResize)
  }, [])

  useEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context || !traces.length || prefersStill()) return
    const ratio = Math.min(2, devicePixelRatio)
    canvas.current!.width = size.width * ratio
    canvas.current!.height = size.height * ratio
    context.scale(ratio, ratio)
    context.lineCap = 'round'

    const points = traces.map((trace) => trace.map(([x, y]) => [(x + 0.5) * STEP, (y + 0.5) * STEP]))
    // How far along its line each dot is.
    const reach = points.map((line) => {
      let sum = 0
      return line.map(([x, y], i) => (sum += i ? Math.hypot(x - line[i - 1][0], y - line[i - 1][1]) : 0))
    })
    const dots = new Map<string, readonly [number, number]>(traces.flatMap((trace, t) => trace.map(([x, y], i) => [`${x} ${y}`, [t, i] as const] as const)))
    const few = matchMedia('(hover: hover)').matches ? 5 : 3

    let pulses: Pulse[] = []
    let wait = 0.4
    let last = performance.now()
    let frame = 0

    const send = (trace: number, from: number, way: 1 | -1, name: string) =>
      pulses.push({ trace, from, way, gone: 0, color: getComputedStyle(document.documentElement).getPropertyValue(name) })

    const place = (trace: number, distance: number) => {
      const line = points[trace]
      const next = reach[trace].findIndex((r) => r >= distance)
      if (next <= 0) return line[0]
      const part = (distance - reach[trace][next - 1]) / (reach[trace][next] - reach[trace][next - 1])
      return [0, 1].map((axis) => line[next - 1][axis] + (line[next][axis] - line[next - 1][axis]) * part)
    }

    const draw = (now: number) => {
      const passed = Math.min(0.05, (now - last) / 1000)
      last = now
      for (const { box } of pulses) if (box) context.clearRect(...box)
      if ((wait -= passed) <= 0) {
        wait = 0.35 + Math.random() * 0.6
        // Lines that are out of view get none.
        const seen = points.flatMap((line, t) => (line.some(([x, y]) => x < innerWidth && y < innerHeight) ? [t] : []))
        const trace = seen[Math.floor(Math.random() * seen.length)]
        const way = Math.random() < 0.5 ? 1 : -1
        if (pulses.length < few) send(trace, way > 0 ? 0 : reach[trace].at(-1)!, way, '--spark')
      }
      pulses = pulses.filter((pulse) => {
        const end = pulse.way > 0 ? reach[pulse.trace].at(-1)! - pulse.from : pulse.from
        pulse.gone += SPEED * passed
        const tail = Math.max(0, pulse.gone - TAIL)
        if (tail >= end) return false
        const head = Math.min(end, pulse.gone)
        const steps = Math.max(1, Math.ceil((head - tail) / 6))
        const path = Array.from({ length: steps + 1 }, (_, i) => place(pulse.trace, pulse.from + pulse.way * (tail + ((head - tail) * i) / steps)))
        context.strokeStyle = context.fillStyle = pulse.color
        context.lineWidth = 1.8
        for (let i = 1; i < path.length; i++) {
          context.globalAlpha = (i / steps) ** 2 * 0.9
          context.beginPath()
          context.moveTo(path[i - 1][0], path[i - 1][1])
          context.lineTo(path[i][0], path[i][1])
          context.stroke()
        }
        const [x, y] = path.at(-1)!
        for (const [radius, alpha] of [[7, 0.16], [4, 0.3], [2.2, 1]]) {
          context.globalAlpha = alpha * Math.min(1, (end + TAIL - pulse.gone) / TAIL)
          context.beginPath()
          context.arc(x, y, radius, 0, 7)
          context.fill()
        }
        const xs = path.map((p) => p[0])
        const ys = path.map((p) => p[1])
        const [left, top] = [Math.min(...xs) - 9, Math.min(...ys) - 9]
        pulse.box = [left, top, Math.max(...xs) + 9 - left, Math.max(...ys) + 9 - top]
        return true
      })
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)

    let moved = 0
    let over = ''
    let sent = 0
    const follow = ({ clientX, clientY, pointerType }: PointerEvent) => {
      if (pointerType === 'touch') return
      cancelAnimationFrame(moved)
      moved = requestAnimationFrame((now) => {
        root.current?.style.setProperty('--x', `${clientX}px`)
        root.current?.style.setProperty('--y', `${clientY}px`)
        const dot = `${Math.floor(clientX / STEP)} ${Math.floor(clientY / STEP)}`
        if (dot === over) return
        over = dot
        const hit = dots.get(dot)
        if (!hit || now - sent < 140 || pulses.length > 16) return
        sent = now
        const [trace, i] = hit
        send(trace, reach[trace][i], 1, '--accent')
        send(trace, reach[trace][i], -1, '--accent')
      })
    }
    addEventListener('pointermove', follow, { passive: true })
    return () => {
      removeEventListener('pointermove', follow)
      cancelAnimationFrame(frame)
      cancelAnimationFrame(moved)
    }
  }, [traces, size])

  return (
    <div className="grid" ref={root} aria-hidden="true">
      <Lines {...drawing} />
      <div className="lit">
        <Lines {...drawing} />
      </div>
      <canvas ref={canvas} style={{ width: size.width, height: size.height }} />
    </div>
  )
}

/** Stands in for the picture of an empty project. Each project has its own. */
export function Pattern({ id }: { id: string }) {
  const { lines, ends } = useMemo(() => drawTraces(layTraces(20, 12, 7, seeded(seedOf(id)), 14), 16), [id])
  return (
    <svg className="pattern" viewBox="0 0 320 192" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <path d={lines} />
      <path className="ends" d={ends} />
    </svg>
  )
}
