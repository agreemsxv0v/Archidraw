import { CaptureUpdateAction, newElementWith } from '@excalidraw/excalidraw'
import type { ExcalidrawArrowElement } from '@excalidraw/excalidraw/element/types'
import type { AppState, ExcalidrawImperativeAPI, UIAppState } from '@excalidraw/excalidraw/types'

const STORAGE_KEY = 'archidraw-drawing-style'

type DrawingStyle = Partial<AppState>

/** Colours, line styles, arrowheads and fonts last used, kept across pages and reloads. */
export function loadDrawingStyle(): DrawingStyle {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    return Object.fromEntries(Object.entries(saved).filter(([key]) => key.startsWith('currentItem')))
  } catch {
    return {}
  }
}

let lastSaved = ''
export function saveDrawingStyle(state: AppState) {
  const style = JSON.stringify(Object.fromEntries(Object.entries(state).filter(([key]) => key.startsWith('currentItem'))))
  if (style === lastSaved) return
  lastSaved = style
  try {
    localStorage.setItem(STORAGE_KEY, style)
  } catch {
    // Only a convenience: drawing works the same without it.
  }
}

const LINES = {
  double: 'M7 7l-4 5 4 5M17 7l4 5-4 5M3 12h18',
  dashed: 'M3 12h3M9 12h3M15 12h6M17 7l4 5-4 5',
  elbow: 'M3 18h9V7h9M17 3l4 4-4 4',
}

/** Toggles that change the selected arrows, or set up the arrow tool if none are selected. */
export default function ArrowStyles({ api, state, compact }: {
  api: ExcalidrawImperativeAPI
  state: UIAppState
  /** Little room, so only shown while working with arrows. */
  compact: boolean
}) {
  const selected = api
    .getSceneElements()
    .filter((el) => el.type === 'arrow' && !el.locked && state.selectedElementIds[el.id]) as ExcalidrawArrowElement[]

  if (compact && !selected.length && state.activeTool.type !== 'arrow') return null

  const isDouble = selected.length ? selected.every((el) => el.startArrowhead && el.endArrowhead) : !!state.currentItemStartArrowhead
  const isDashed = selected.length ? selected.every((el) => el.strokeStyle === 'dashed') : state.currentItemStrokeStyle === 'dashed'
  // Only Excalidraw's own panel can reroute an existing arrow, so this one is always about new arrows.
  const isElbow = state.currentItemArrowType === 'elbow'

  const apply = (
    style: Partial<Pick<AppState, 'currentItemStartArrowhead' | 'currentItemEndArrowhead' | 'currentItemStrokeStyle'>>,
    change: (arrow: ExcalidrawArrowElement) => ExcalidrawArrowElement,
  ) => {
    const ids = new Set(selected.map((el) => el.id))
    api.updateScene({
      appState: style as AppState,
      ...(ids.size && {
        elements: api.getSceneElementsIncludingDeleted().map((el) => (el.type === 'arrow' && ids.has(el.id) ? change(el as ExcalidrawArrowElement) : el)),
      }),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    })
    if (!ids.size) api.setActiveTool({ type: 'arrow' })
  }

  const buttons = [
    {
      name: 'Double-headed arrow',
      icon: LINES.double,
      on: isDouble,
      run: () => {
        const head = isDouble ? null : ('arrow' as const)
        apply({ currentItemStartArrowhead: head, currentItemEndArrowhead: 'arrow' }, (el) =>
          newElementWith(el, { startArrowhead: head, endArrowhead: el.endArrowhead ?? 'arrow' }),
        )
      },
    },
    {
      name: 'Dashed arrow',
      icon: LINES.dashed,
      on: isDashed,
      run: () => {
        const strokeStyle = isDashed ? ('solid' as const) : ('dashed' as const)
        apply({ currentItemStrokeStyle: strokeStyle }, (el) => newElementWith(el, { strokeStyle }))
      },
    },
    {
      name: 'Elbow arrow',
      hint: 'Elbow arrow, for new arrows',
      icon: LINES.elbow,
      on: isElbow,
      run: () => {
        api.updateScene({
          appState: { currentItemArrowType: isElbow ? 'round' : 'elbow', selectedElementIds: {} } as Partial<AppState> as AppState,
        })
        api.setActiveTool({ type: 'arrow' })
      },
    },
  ]

  return (
    <div className="arrow-styles" role="group" aria-label="Arrow styles">
      {buttons.map(({ name, hint, icon, on, run }) => (
        <button
          key={name}
          type="button"
          aria-label={name}
          aria-pressed={on}
          title={hint ?? name}
          onClick={run}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={icon} />
          </svg>
        </button>
      ))}
    </div>
  )
}
