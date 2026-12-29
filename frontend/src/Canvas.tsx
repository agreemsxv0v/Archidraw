import { useCallback, useEffect, useEffectEvent, useImperativeHandle, useRef, useState, type DragEvent, type Ref, type TouchEvent } from 'react'
import { Maximize, WandSparkles } from 'lucide-react'
import {
  CaptureUpdateAction, Excalidraw, getCommonBounds, MainMenu, useHandleLibrary, viewportCoordsToSceneCoords,
} from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'
import type { AppState, BinaryFiles, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { Theme } from './App'
import type { Picked } from './flow'
import ArrowStyles, { loadDrawingStyle, saveDrawingStyle } from './ArrowStyles'
import BackgroundPicker from './BackgroundPicker'
import { rejoin, remember, type Known } from './bindings'
import { libraryAdapter, loadPage, savePage, saveThumb, tidy, type PageContent } from './db'
import { focusHelp } from './help'
import { ICON_DRAG_TYPE } from './IconsPanel'
import { readPaths, type SavedPath } from './paths'
import PlayLayer from './PlayLayer'
import { loadLabelFont, makeThumb, NODE, placeImages, placeNode, type IconChoice, type Placed } from './scene'
import { messageOf } from './ui'

export type SaveStatus = { state: 'saved' | 'saving' } | { state: 'failed'; message: string }

export type CanvasHandle = {
  /** Writes any unsaved changes. Rejects if they can't be saved. */
  flush: () => Promise<void>
  /** What is on the page, if some of it isn't stored yet. */
  unsaved: () => PageContent | undefined
  /** Stops saving, because the page has been deleted. */
  discard: () => void
  insertIcon: (choice: IconChoice) => Promise<void>
  insertImages: (files: File[]) => Promise<void>
  /** Adds a ready-made drawing beside what is already there. */
  insertDrawing: (drawing: PageContent) => void
  drawFrame: () => void
}

const SAVE_DELAY = 500
const THUMB_DELAY = 1500

export default function Canvas({ ref, projectId, pageId, theme, playing, full, onFull, onVideo, onStop, onStatus, onThumb }: {
  ref: Ref<CanvasHandle>
  projectId: string
  pageId: string
  theme: Theme
  playing: boolean
  /** Whether it fills the screen. */
  full: boolean
  onFull: () => void
  /** Makes a video of what is lit: a picked path, or everything. */
  onVideo: (pick: Picked | undefined, name: string | undefined) => void
  onStop: () => void
  onStatus: (status: SaveStatus) => void
  onThumb: (pageId: string, thumb: string | undefined) => void
}) {
  const [initial, setInitial] = useState<PageContent>()
  const [drawingStyle] = useState(loadDrawingStyle)
  const [loadError, setLoadError] = useState<string>()
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null)
  const [paths, setPaths] = useState<SavedPath[]>([])
  const wrapper = useRef<HTMLDivElement>(null)
  const boxBefore = useRef<HTMLTextAreaElement | null>(undefined)

  const pending = useRef<PageContent>(undefined)
  const saveTimer = useRef<number>(undefined)
  const thumbTimer = useRef<number>(undefined)
  const thumbSource = useRef<PageContent>(undefined)
  const writing = useRef<Promise<void>>(Promise.resolve())
  const lastSeen = useRef('')
  const joined = useRef<Known>(new Map())
  /** Whether anything changed since the arrows were last looked at. */
  const moved = useRef(false)
  const fitted = useRef(false)
  const discarded = useRef(false)

  useHandleLibrary({ excalidrawAPI: api, adapter: libraryAdapter })

  useEffect(() => {
    let current = true
    loadPage(pageId).then(
      (page) => {
        if (!current) return
        setPaths(readPaths(page.view?.paths))
        setInitial(page)
      },
      (error) => current && setLoadError(messageOf(error)),
    )
    return () => {
      current = false
    }
  }, [pageId])

  const flush = useCallback(() => {
    clearTimeout(saveTimer.current)
    // Saves run one at a time, so an older one can never land last.
    writing.current = writing.current
      .catch(() => {})
      .then(async () => {
        const content = pending.current
        if (!content || discarded.current) return
        try {
          await savePage(projectId, pageId, content)
          if (pending.current === content) {
            pending.current = undefined
            onStatus({ state: 'saved' })
          }
        } catch (error) {
          if (discarded.current) return
          onStatus({ state: 'failed', message: messageOf(error) })
          throw error
        }
      })
    return writing.current
  }, [projectId, pageId, onStatus])

  const refreshThumb = useCallback(async () => {
    clearTimeout(thumbTimer.current)
    const content = thumbSource.current
    if (!content || discarded.current) return
    thumbSource.current = undefined
    try {
      const thumb = await makeThumb(content)
      if (discarded.current) return
      await saveThumb(pageId, thumb)
      onThumb(pageId, thumb)
    } catch (error) {
      console.warn('Could not update the page preview', error)
    }
  }, [pageId, onThumb])

  useEffect(() => {
    const save = () => void flush().catch(() => {})
    const onHide = () => document.visibilityState === 'hidden' && save()
    const onLeave = (event: BeforeUnloadEvent) => {
      if (!pending.current) return
      save()
      event.preventDefault()
    }
    document.addEventListener('visibilitychange', onHide)
    addEventListener('beforeunload', onLeave)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      removeEventListener('beforeunload', onLeave)
      save()
      void refreshThumb()
    }
  }, [flush, refreshThumb])

  /** Brings these into view, clear of the tools above and below. */
  const show = (elements: readonly ExcalidrawElement[], viewportZoomFactor: number) => {
    const box = wrapper.current?.getBoundingClientRect()
    const edge = (selector: string) => wrapper.current?.querySelector(selector)?.getBoundingClientRect()
    const above = edge('.App-toolbar')
    const phone = edge('.App-bottom-bar .App-toolbar-content')
    const below = phone ?? edge('.layer-ui__wrapper__footer-left')
    const canvasOffsets = {
      top: box && above?.height ? above.bottom - box.top + 8 : 0,
      bottom: box && below?.height ? box.bottom - below.top + 8 : 0,
      // Phones have a few buttons down the side.
      right: phone ? 34 : 0,
    }
    api?.scrollToContent(elements, { fitToViewport: true, viewportZoomFactor, canvasOffsets, animate: false })
  }

  // Shows the whole drawing, once the screen has its new size.
  const showAll = useEffectEvent(() => {
    const elements = api?.getSceneElements() ?? []
    if (elements.length) show(elements, 0.93)
  })
  useEffect(() => {
    if (!full || !api) return
    const timer = setTimeout(showAll, 400)
    return () => clearTimeout(timer)
  }, [full, api])

  const saveSoon = (elements: readonly ExcalidrawElement[], state: AppState, files: BinaryFiles, paths: SavedPath[]) => {
    const { scrollX, scrollY, zoom, viewBackgroundColor, gridModeEnabled } = state
    const content = { elements, files, view: { scrollX, scrollY, zoom, viewBackgroundColor, gridModeEnabled, ...(paths.length && { paths }) } }
    pending.current = content
    onStatus({ state: 'saving' })
    clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => void flush().catch(() => {}), SAVE_DELAY)
    return content
  }

  const changePaths = (next: SavedPath[]) => {
    if (!api) return
    setPaths(next)
    saveSoon(api.getSceneElementsIncludingDeleted(), api.getAppState(), api.getFiles(), next)
  }

  const onChange = (elements: readonly ExcalidrawElement[], state: AppState, files: BinaryFiles) => {
    if (!fitted.current && api) {
      fitted.current = true
      // First visit to an imported page: show all of it.
      if (initial?.view?.scrollX === undefined && elements.length) {
        requestAnimationFrame(() =>
          show(elements, 0.93),
        )
      }
    }
    focusHelp(state)
    saveDrawingStyle(state)
    // This runs on every pointer move, so skip anything that isn't a real change.
    const drawing = elements.reduce((sum, el) => sum + el.version, elements.length) + state.viewBackgroundColor + Object.keys(files).length
    const seen = [drawing, state.scrollX, state.scrollY, state.zoom.value, state.gridModeEnabled].join()
    if (drawing !== lastSeen.current.split(',')[0]) moved.current = true
    // Not halfway through a drag.
    if (api && moved.current && state.cursorButton !== 'down') {
      moved.current = false
      const fixed = rejoin(elements, joined.current)
      joined.current = remember(fixed ?? elements)
      // This leads straight back here, with the arrows joined.
      if (fixed) api.updateScene({ elements: fixed, captureUpdate: CaptureUpdateAction.NEVER })
    }
    if (seen === lastSeen.current) return
    const first = !lastSeen.current
    const drawingChanged = lastSeen.current.split(',')[0] !== drawing
    lastSeen.current = seen
    if (first) return

    const content = saveSoon(elements, state, files, paths)
    if (drawingChanged) {
      thumbSource.current = content
      clearTimeout(thumbTimer.current)
      thumbTimer.current = window.setTimeout(refreshThumb, THUMB_DELAY)
    }
  }

  const tidyUp = async () => {
    if (!api) return
    const { arrange } = await import('./arrange')
    const next = arrange(api.getSceneElementsIncludingDeleted())
    if (!next) return api.setToast({ message: 'Connect at least two boxes with arrows first. Then this puts them in order.', duration: 5000 })
    api.updateScene({ elements: next, appState: { selectedElementIds: {}, selectedGroupIds: {} }, captureUpdate: CaptureUpdateAction.IMMEDIATELY })
    show(next.filter((el) => !el.isDeleted), 0.93)
    api.setToast({ message: 'Tidied up. Undo brings the old places back.', closable: true, duration: 6000 })
    wrapper.current?.querySelector<HTMLElement>('.excalidraw-container')?.focus()
  }

  const centre = () => {
    const box = wrapper.current!.getBoundingClientRect()
    return viewportCoordsToSceneCoords(
      { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 },
      api!.getAppState(),
    )
  }

  const insert = ({ elements, files, groupIds }: Placed) => {
    if (!api) return
    api.addFiles(files)
    api.updateScene({
      elements: [...api.getSceneElementsIncludingDeleted(), ...elements],
      appState: {
        selectedElementIds: Object.fromEntries(elements.filter((el) => el.type !== 'text').map((el) => [el.id, true as const])),
        selectedGroupIds: Object.fromEntries(groupIds.map((id) => [id, true])),
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    })
  }

  /** The middle of the view, or the nearest spot beside it with room for a box. */
  const freeSpot = () => {
    const { x, y } = centre()
    // Locked pictures are backgrounds: boxes are meant to sit on them.
    const taken = api!.getSceneElements().filter((el) => !el.locked && el.type !== 'frame')
    const stepX = NODE.width + 60
    const stepY = NODE.height + 60
    for (let row = 0; row < 6; row++) {
      for (const column of [0, 1, -1, 2, -2]) {
        const cx = x + column * stepX
        const cy = y + row * stepY
        const blocked = taken.some(
          (el) =>
            el.x < cx + NODE.width / 2 && el.x + el.width > cx - NODE.width / 2 &&
            el.y < cy + NODE.height / 2 && el.y + el.height > cy - NODE.height / 2,
        )
        if (!blocked) return { x: cx, y: cy }
      }
    }
    return { x, y }
  }

  useImperativeHandle(ref, () => ({
    // The preview goes too, so whatever is shown next is up to date.
    flush: async () => {
      await flush()
      await refreshThumb()
    },
    unsaved: () => pending.current && tidy(pending.current),
    discard: () => {
      discarded.current = true
      pending.current = undefined
    },
    insertIcon: async (choice) => {
      await loadLabelFont()
      if (!api) return
      const { x, y } = freeSpot()
      insert(placeNode(choice, x, y))
    },
    insertImages: async (files) => {
      if (!api) return
      const { x, y } = centre()
      insert(await placeImages(files, x, y))
    },
    insertDrawing: ({ elements, files }) => {
      if (!api) return
      const here = api.getSceneElements()
      const [left, top, right, bottom] = getCommonBounds(elements)
      let { x, y } = centre()
      if (here.length) {
        const taken = getCommonBounds(here)
        x = taken[2] + 120 + (right - left) / 2
        y = (taken[1] + taken[3]) / 2
      }
      const [dx, dy] = [x - (left + right) / 2, y - (top + bottom) / 2]
      const moved = elements.map((el) => ({ ...el, x: el.x + dx, y: el.y + dy }))
      insert({ elements: moved, files: Object.values(files), groupIds: [...new Set(moved.flatMap((el) => el.groupIds))] })
      show(moved, 0.9)
      // So undo works right away. Later, as the closing dialog hands the focus back to its button.
      setTimeout(() => wrapper.current?.querySelector<HTMLElement>('.excalidraw-container')?.focus())
    },
    drawFrame: () => api?.setActiveTool({ type: 'frame' }),
  }))

  const onDrop = (event: DragEvent) => {
    const data = event.dataTransfer.getData(ICON_DRAG_TYPE)
    if (!data || !api) return
    event.preventDefault()
    event.stopPropagation()
    const choice: IconChoice = JSON.parse(data)
    const { x, y } = viewportCoordsToSceneCoords(event, api.getAppState())
    void loadLabelFont().then(() => insert(placeNode(choice, x, y)))
  }

  const textBox = () => wrapper.current?.querySelector<HTMLTextAreaElement>('textarea.excalidraw-wysiwyg')

  /**
   * iPhones only open the keyboard for a box focused as a finger lifts. Excalidraw focuses its text box
   * as the finger lands, so focus it again.
   */
  const openKeyboard = (event: TouchEvent) => {
    const box = textBox()
    // A box that was already open is being left, not opened.
    if (!box || box === boxBefore.current || !(event.target instanceof HTMLCanvasElement)) return
    // Leaving the box normally ends the editing.
    const { onblur } = box
    box.onblur = null
    box.blur()
    box.focus()
    box.onblur = onblur
  }

  if (loadError) return <p className="notice" role="alert">This page couldn't be opened. {loadError}</p>
  if (!initial) return <p className="notice">Opening page…</p>

  return (
    <div
      className={playing ? 'canvas playing' : 'canvas'}
      ref={wrapper}
      onPointerDownCapture={() => (boxBefore.current = textBox())}
      onTouchEndCapture={openKeyboard}
      onDropCapture={onDrop}
      onDragOverCapture={(e) => e.dataTransfer.types.includes(ICON_DRAG_TYPE) && e.preventDefault()}
    >
      <Excalidraw
        excalidrawAPI={setApi}
        initialData={{ elements: initial.elements, files: initial.files, appState: { ...drawingStyle, ...initial.view, paths: undefined } as Partial<AppState> }}
        renderTopRightUI={(isMobile, state) =>
          api && (
            <>
              <ArrowStyles api={api} state={state} compact={isMobile} />
              {!isMobile && (
                <div className="arrow-styles tidy">
                  <button type="button" aria-label="Tidy up" title="Tidy up: put the boxes and arrows in order" onClick={tidyUp}>
                    <WandSparkles size={18} strokeWidth={1.75} />
                  </button>
                </div>
              )}
            </>
          )
        }
        onChange={onChange}
        theme={theme}
        // Nothing can be changed by accident while showing it to someone.
        viewModeEnabled={playing || undefined}
        autoFocus
        handleKeyboardGlobally={false}
        UIOptions={{
          canvasActions: { loadScene: false, saveToActiveFile: false, export: false, saveAsImage: false, toggleTheme: false },
        }}
      >
        <MainMenu>
          <MainMenu.DefaultItems.SearchMenu />
          <MainMenu.Item icon={<WandSparkles />} onSelect={tidyUp}>
            Tidy up
          </MainMenu.Item>
          <MainMenu.DefaultItems.ClearCanvas />
          <MainMenu.DefaultItems.Help />
          {!full && (
            <MainMenu.Item icon={<Maximize />} onSelect={onFull}>
              Full screen
            </MainMenu.Item>
          )}
          <MainMenu.Separator />
          {api && <BackgroundPicker api={api} />}
        </MainMenu>
      </Excalidraw>
      {playing && api && <PlayLayer api={api} paths={paths} onPaths={changePaths} onVideo={onVideo} onStop={onStop} />}
    </div>
  )
}
