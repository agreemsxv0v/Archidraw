import { useRef, useState, type PointerEvent } from 'react'
import { Cpu, Database, DatabaseZap, Globe, Server } from 'lucide-react'

const WIDTH = 600
const HEIGHT = 420
const BOX = { width: 124, height: 88 }

const NODES = [
  { id: 'browser', label: 'Browser', icon: Globe, color: '#4f7cff', x: 82, y: 210 },
  { id: 'api', label: 'API server', icon: Server, color: '#e0711f', x: 300, y: 210 },
  { id: 'cache', label: 'Cache', icon: DatabaseZap, color: '#19a67d', x: 500, y: 68 },
  { id: 'db', label: 'Database', icon: Database, color: '#19a67d', x: 518, y: 210 },
  { id: 'worker', label: 'Worker', icon: Cpu, color: '#e0711f', x: 500, y: 352 },
]
const ARROWS = [
  ['browser', 'api'],
  ['api', 'cache'],
  ['api', 'db'],
  ['api', 'worker'],
]

type Point = { x: number; y: number }

/** A curve between the sides of two boxes that face each other. */
function curve(a: Point, b: Point) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const gap = 7
  if (Math.abs(dx) - BOX.width >= Math.abs(dy) - BOX.height) {
    const side = Math.sign(dx) * (BOX.width / 2 + gap)
    const middle = (a.x + b.x) / 2
    return `M${a.x + side} ${a.y}C${middle} ${a.y} ${middle} ${b.y} ${b.x - side} ${b.y}`
  }
  const side = Math.sign(dy) * (BOX.height / 2 + gap)
  const middle = (a.y + b.y) / 2
  return `M${a.x} ${a.y + side}C${a.x} ${middle} ${b.x} ${middle} ${b.x} ${b.y - side}`
}

const clamp = (value: number, edge: number, size: number) => Math.min(size - edge, Math.max(edge, value))

/** A small working diagram: its boxes can be dragged, and the arrows follow. Only for show. */
export default function Hero() {
  const [places, setPlaces] = useState<Record<string, Point>>(() => Object.fromEntries(NODES.map(({ id, x, y }) => [id, { x, y }])))
  const svg = useRef<SVGSVGElement>(null)
  const drag = useRef<{ id: string; dx: number; dy: number }>(undefined)

  const locate = (event: PointerEvent) => new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse())

  const grab = (id: string) => (event: PointerEvent<SVGGElement>) => {
    const at = locate(event)
    drag.current = { id, dx: places[id].x - at.x, dy: places[id].y - at.y }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const move = (event: PointerEvent) => {
    if (!drag.current) return
    const { id, dx, dy } = drag.current
    const at = locate(event)
    const place = { x: clamp(at.x + dx, BOX.width / 2 + 4, WIDTH), y: clamp(at.y + dy, BOX.height / 2 + 4, HEIGHT) }
    setPlaces((now) => ({ ...now, [id]: place }))
  }
  const drop = () => {
    drag.current = undefined
  }

  return (
    <svg ref={svg} className="hero" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true">
      <defs>
        <marker id="hero-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M1 1l7 4-7 4" fill="none" stroke="context-stroke" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </marker>
      </defs>
      {ARROWS.map(([from, to], i) => {
        const path = curve(places[from], places[to])
        return (
          <g key={to} className="hero-arrow" style={{ animationDelay: `${450 + i * 120}ms` }}>
            <path d={path} markerEnd="url(#hero-head)" />
            <circle r="4.5" style={{ offsetPath: `path("${path}")`, animationDelay: `${1000 + i * 650}ms` }} />
          </g>
        )
      })}
      {NODES.map(({ id, label, icon: Icon, color }, i) => (
        <g
          key={id}
          transform={`translate(${places[id].x} ${places[id].y})`}
          onPointerDown={grab(id)}
          onPointerMove={move}
          onPointerUp={drop}
          onPointerCancel={drop}
        >
          <g className="hero-node" style={{ animationDelay: `${i * 90}ms` }}>
            <rect x={-BOX.width / 2} y={-BOX.height / 2} {...BOX} rx="14" stroke={color} />
            <Icon x={-13} y={-30} width={26} height={26} color={color} strokeWidth={1.75} />
            <text y="26" textAnchor="middle">
              {label}
            </text>
          </g>
        </g>
      ))}
    </svg>
  )
}
