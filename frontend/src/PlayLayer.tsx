import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Bookmark, ChevronLeft, ChevronRight, Clapperboard, Gauge, MoreHorizontal, Square, Waypoints } from 'lucide-react'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { pickAt, planFlow, type Flow, type Focus, type Picked } from './flow'
import { drawLights, fade } from './lights'
import { prefersStill } from './motion'
import { MAX_PATH_NAME, MAX_PATHS, movePath, usablePaths, type SavedPath } from './paths'
import { Menu } from './ui'

const SPEEDS = [1, 2, 0.5]

function describe({ kind, names: [a, b], missed }: Focus) {
  if (missed) return `No arrows lead between those two boxes, so this starts at “${a}”.`
  if (kind === 'route') return `“${a}” → “${b}”`
  if (kind === 'into') return `All that leads to “${a}”. Pick another box for one path.`
  if (kind === 'arrow') return 'This arrow, and everything after it.'
  return `All that follows “${a}”. Pick another box for one path.`
}

/** A name to start from. */
const suggest = ({ kind, names: [a, b] }: Focus) =>
  (kind === 'route' ? `${a} → ${b}` : kind === 'into' ? `To ${a}` : kind === 'arrow' && b ? `${a} → ${b}` : `From ${a ?? 'an arrow'}`).slice(0, MAX_PATH_NAME)

/** Lights that run along the drawing's arrows. Only drawn on top: the drawing itself doesn't change. */
export default function PlayLayer({ api, paths, onPaths, onVideo, onStop }: {
  api: ExcalidrawImperativeAPI
  paths: SavedPath[]
  /** Missing where paths can only be looked at. */
  onPaths?: (paths: SavedPath[]) => void
  onVideo?: (pick: Picked | undefined, name: string | undefined) => void
  onStop: () => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [speed, setSpeed] = useState(1)
  const [empty, setEmpty] = useState(false)
  const pace = useRef(speed)
  const dim = useRef<HTMLCanvasElement>(null)
  const [pick, setPick] = useState<Picked>()
  const [focus, setFocus] = useState<Focus>()
  const [elements, setElements] = useState<readonly ExcalidrawElement[]>([])
  const [naming, setNaming] = useState<'new' | 'old'>()
  const saved = useMemo(() => usablePaths(paths, elements), [paths, elements])
  // A saved path is showing while its own pick is the one that is lit.
  const at = pick ? saved.findIndex((path) => path.pick === pick) : -1
  const current = saved[at]
  /** Where the page was before the first saved path moved it. */
  const home = useRef<Pick<AppState, 'scrollX' | 'scrollY' | 'zoom'>>(undefined)

  const goHome = useCallback(() => {
    if (home.current) api.updateScene({ appState: home.current })
    home.current = undefined
  }, [api])
  useEffect(() => goHome, [goHome])

  const lightAll = useCallback(() => {
    setPick(undefined)
    setNaming(undefined)
    goHome()
  }, [goHome])

  const show = useCallback(
    (path: SavedPath) => {
      const { scrollX, scrollY, zoom } = api.getAppState()
      home.current ??= { scrollX, scrollY, zoom }
      setPick(path.pick)
      setNaming(undefined)
      const shapes = planFlow(api.getSceneElements(), path.pick).focus?.shapes
      if (!shapes?.length) return
      api.scrollToContent(shapes, {
        fitToViewport: true, viewportZoomFactor: 0.8, maxZoom: 1.6, canvasOffsets: { bottom: 90 }, animate: !prefersStill(), duration: 500,
      })
    },
    [api],
  )

  // Like slides. Remote controls for presentations send the Page keys.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const step = { ArrowRight: 1, PageDown: 1, ArrowLeft: -1, PageUp: -1 }[event.key]
      if (!step || !saved.length || event.target instanceof HTMLInputElement || document.querySelector('dialog[open]')) return
      event.preventDefault()
      event.stopPropagation()
      const next = saved[at + step]
      if (next) show(next)
    }
    addEventListener('keydown', onKeyDown, true)
    return () => removeEventListener('keydown', onKeyDown, true)
  }, [saved, at, show])

  const save = (typed: string) => {
    const name = typed.trim().slice(0, MAX_PATH_NAME)
    setNaming(undefined)
    if (!onPaths || !focus || !pick) return
    if (naming === 'old') {
      if (name && current) onPaths(paths.map((path) => (path === current ? { ...path, name } : path)))
      return
    }
    // Without a way between two boxes, what is lit starts at the second one.
    const kept: Picked = focus.missed && 'box' in pick && pick.to ? { box: pick.to } : pick
    onPaths([...paths, { id: crypto.randomUUID(), name: name || suggest(focus), pick: kept }])
    setPick(kept)
  }

  useEffect(() => {
    pace.current = speed
  }, [speed])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return
      if (pick) lightAll()
      else onStop()
    }
    addEventListener('keydown', onKeyDown)
    return () => removeEventListener('keydown', onKeyDown)
  }, [onStop, pick, lightAll])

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
      setNaming(undefined)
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
        setElements(elements)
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
      drawLights(context, flow, clock, zoom.value, toScene)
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
        {!empty && !naming && (
          <p role="status" key={focus ? 'focus' : 'hint'} className={current ? 'thread name' : focus ? 'thread' : 'thread hint'}>
            {current ? current.name : focus ? describe(focus) : saved.length ? 'Press › to show the saved paths, or pick a box or an arrow.' : 'Pick a box or an arrow to light only its path.'}
          </p>
        )}
        {naming && focus && (
          <form
            className="name-path"
            onSubmit={(e) => {
              e.preventDefault()
              save(new FormData(e.currentTarget).get('name') as string)
            }}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.key === 'Escape') setNaming(undefined)
            }}
          >
            <input
              name="name" className="name-input" aria-label="Name of the path" autoComplete="off" autoFocus maxLength={MAX_PATH_NAME}
              defaultValue={naming === 'old' ? current?.name : suggest(focus)} onFocus={(e) => e.target.select()}
            />
            <button type="submit" className="button primary">Save</button>
          </form>
        )}
        {saved.length > 0 && !naming && (
          <div className="steps" role="group" aria-label="Saved paths">
            <button type="button" className="icon-button" aria-label="Previous path" title="Previous path (←)" disabled={at <= 0} onClick={() => show(saved[at - 1])}>
              <ChevronLeft size={18} />
            </button>
            <span>{current ? at + 1 : '–'} / {saved.length}</span>
            <button type="button" className="icon-button" aria-label="Next path" title="Next path (→)" disabled={at >= saved.length - 1} onClick={() => show(saved[at + 1])}>
              <ChevronRight size={18} />
            </button>
            {current && onPaths && (
              <Menu
                label={`Actions for ${current.name}`}
                className="icon-button"
                items={[
                  { label: 'Rename', run: () => setNaming('old') },
                  { label: 'Move earlier', disabled: at === 0, run: () => onPaths(movePath(paths, saved, current.id, -1)) },
                  { label: 'Move later', disabled: at === saved.length - 1, run: () => onPaths(movePath(paths, saved, current.id, 1)) },
                  {
                    label: 'Delete', danger: true,
                    run: () => {
                      if (!confirm(`Delete the saved path "${current.name}"? The drawing stays as it is.`)) return
                      onPaths(paths.filter((path) => path !== current))
                      lightAll()
                    },
                  },
                ]}
              >
                <MoreHorizontal size={16} />
              </Menu>
            )}
          </div>
        )}
        {focus && !current && !naming && onPaths && paths.length < MAX_PATHS && (
          <button type="button" className="button" aria-label="Save path" title="Keep this path, to show it again" onClick={() => setNaming('new')}>
            <Bookmark size={16} /> <span>Save path</span>
          </button>
        )}
        {focus && !naming && (
          <button type="button" className="button" aria-label="Light all" title="Light all" onClick={lightAll}>
            <Waypoints size={16} /> <span>Light all</span>
          </button>
        )}
        {!empty && !naming && onVideo && (
          <button type="button" className="button" aria-label="Video" title="Download what is lit as a video" onClick={() => onVideo(pick, current?.name)}>
            <Clapperboard size={16} /> <span>Video</span>
          </button>
        )}
        <button type="button" className="button stop" onClick={onStop}>
          <Square size={15} /> Stop
        </button>
        {!empty && !naming && (
          <button type="button" className="button" title="Change the speed" onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])}>
            <Gauge size={16} /> {{ 0.5: 'Slow', 1: 'Normal', 2: 'Fast' }[speed]}
          </button>
        )}
      </div>
    </>
  )
}
