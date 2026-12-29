import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, CopyPlus, Maximize, MessageSquare, Moon, Play, Sun } from 'lucide-react'
import { Excalidraw, restoreElements } from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'
import type { BinaryFiles, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { api, ApiError, type SharedProject } from './api'
import type { Theme } from './App'
import CommentsPanel from './CommentsPanel'
import { createProject, fileIdsIn, type NewPage, type PageContent } from './db'
import { FullScreenBar, useFullScreen } from './FullScreen'
import { focusHelp } from './help'
import PlayLayer from './PlayLayer'
import { makeThumb } from './scene'
import { useSync } from './sync'
import { readPaths } from './paths'
import { messageOf } from './ui'

async function fetchPage(shareId: string, pageId: string): Promise<PageContent> {
  const { scene } = await api.getSharedPage(shareId, pageId)
  const elements = restoreElements(scene.elements, null)
  const files: BinaryFiles = {}
  await Promise.all(
    [...fileIdsIn(elements)].map(async (id) => {
      try {
        files[id] = await api.getSharedFile(shareId, id)
      } catch (error) {
        // An image that hasn't been uploaded yet shouldn't hide the rest.
        if (!(error instanceof ApiError && error.status === 404)) throw error
      }
    }),
  )
  return { elements, files, view: { viewBackgroundColor: scene.view?.viewBackgroundColor, paths: readPaths(scene.view?.paths) } }
}

/** A shared project, seen by someone with its link. */
export default function Viewer({ shareId, onExit, onOpen, theme, onToggleTheme }: {
  shareId: string
  onExit: () => void
  onOpen: (projectId: string) => void
  theme: Theme
  onToggleTheme: () => void
}) {
  const [project, setProject] = useState<SharedProject>()
  const [pageId, setPageId] = useState<string>()
  const [shown, setShown] = useState<{ id: string; content: PageContent }>()
  const [talking, setTalking] = useState(false)
  const { user } = useSync()
  const [playing, setPlaying] = useState(false)
  const stop = useCallback(() => setPlaying(false), [])
  const { full, enter, exit } = useFullScreen()
  const [copying, setCopying] = useState(false)
  const [error, setError] = useState<string>()

  useEffect(() => {
    let current = true
    api.getShared(shareId).then(
      (found) => {
        if (!current) return
        setProject(found)
        setPageId(found.pages[0]?.id)
      },
      (e) => current && setError(messageOf(e)),
    )
    return () => {
      current = false
    }
  }, [shareId])

  useEffect(() => {
    if (!pageId) return
    let current = true
    fetchPage(shareId, pageId).then(
      (content) => current && setShown({ id: pageId, content }),
      (e) => current && setError(messageOf(e)),
    )
    return () => {
      current = false
    }
  }, [shareId, pageId])

  const loadComments = useCallback(() => api.getSharedComments(shareId), [shareId])

  const copy = async () => {
    setCopying(true)
    setError(undefined)
    try {
      const pages: NewPage[] = []
      for (const { id, name } of project!.pages) {
        const content = shown?.id === id ? shown.content : await fetchPage(shareId, id)
        pages.push({ ...content, name, thumb: await makeThumb(content) })
      }
      onOpen((await createProject(project!.name, pages)).id)
    } catch (e) {
      setError(messageOf(e))
      setCopying(false)
    }
  }

  return (
    <div className={full ? 'editor viewer full' : 'editor viewer'}>
      <header className="topbar">
        <button type="button" className="icon-button" aria-label="Go to Archidraw" title="Go to Archidraw" onClick={onExit}>
          <ArrowLeft size={18} />
        </button>
        <strong className="project-name">{project?.name ?? 'Shared project'}</strong>
        <span className="status">View only</span>
        <div className="actions">
          <button type="button" className="icon-button theme" onClick={onToggleTheme} aria-label={theme === 'dark' ? 'Use light theme' : 'Use dark theme'}>
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          {project && (
            <button type="button" className="icon-button" onClick={enter} aria-label="Full screen" title="Full screen">
              <Maximize size={18} />
            </button>
          )}
          {project && (
            <button type="button" className="button" aria-label="Play" title="Show how data flows along the arrows" aria-pressed={playing} onClick={() => setPlaying(!playing)}>
              <Play size={16} /> <span>Play</span>
            </button>
          )}
          {project?.comments && (
            <button type="button" className="button" aria-label="Comments" title="Comments" aria-pressed={talking} onClick={() => setTalking(!talking)}>
              <MessageSquare size={16} /> <span>Comments</span>
            </button>
          )}
          {project && (
            <button type="button" className="button" aria-label="Save a copy" title="Save a copy to your own projects" disabled={copying} onClick={copy}>
              <CopyPlus size={16} /> <span>{copying ? 'Copying…' : 'Save a copy'}</span>
            </button>
          )}
        </div>
      </header>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {project && project.pages.length > 1 && (
        <nav className="page-tabs" aria-label="Pages">
          {project.pages.map(({ id, name }) => (
            <button
              key={id}
              type="button"
              aria-current={id === pageId ? 'page' : undefined}
              onClick={() => {
                setError(undefined)
                setPageId(id)
              }}
            >
              {name}
            </button>
          ))}
        </nav>
      )}
      <div className="workspace">
        <main>
          {shown && shown.id === pageId ? (
            <Picture key={shown.id} content={shown.content} theme={theme} playing={playing} full={full} onStop={stop} />
          ) : (
            !error && (
              <p className="notice" role="status">
                Opening… This can take a minute if the server was asleep.
              </p>
            )
          )}
          {full && project && (
            <FullScreenBar
              page={project.pages.findIndex((p) => p.id === pageId)}
              pages={project.pages.length}
              onPage={(i) => {
                setError(undefined)
                setPageId(project.pages[i].id)
              }}
              playing={playing}
              onPlay={() => setPlaying(!playing)}
              onExit={exit}
            />
          )}
        </main>
        {talking && project && pageId && (
          <aside aria-label="Comments">
            <CommentsPanel
              pages={project.pages}
              pageId={pageId}
              load={loadComments}
              send={(text, name) => api.addSharedComment(shareId, pageId, name, text)}
              visitorName={user?.name ?? ''}
              onSelectPage={setPageId}
            />
          </aside>
        )}
      </div>
    </div>
  )
}

function Picture({ content, theme, playing, full, onStop }: { content: PageContent; theme: Theme; playing: boolean; full: boolean; onStop: () => void }) {
  const [canvas, setCanvas] = useState<ExcalidrawImperativeAPI | null>(null)
  const fitted = useRef(false)
  const showAll = useCallback(() => {
    if (canvas) canvas.scrollToContent(canvas.getSceneElements(), { fitToViewport: true, viewportZoomFactor: 0.9, animate: false })
  }, [canvas])
  // Shows the whole drawing again, once the screen has its new size.
  useEffect(() => {
    if (!fitted.current) return
    const timer = setTimeout(showAll, 400)
    return () => clearTimeout(timer)
  }, [full, showAll])
  if (!content.elements.length) return <p className="notice">This page is empty.</p>
  return (
    <div className="canvas">
      <Excalidraw
        excalidrawAPI={setCanvas}
        initialData={{ elements: content.elements, files: content.files, appState: { viewBackgroundColor: content.view?.viewBackgroundColor } }}
        viewModeEnabled
        theme={theme}
        onChange={(_, state) => {
          focusHelp(state)
          if (fitted.current || !canvas) return
          fitted.current = true
          requestAnimationFrame(showAll)
        }}
      />
      {playing && canvas && <PlayLayer api={canvas} paths={content.view?.paths ?? []} onStop={onStop} />}
    </div>
  )
}
