import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { ArrowLeft, Download, FileStack, History, ImagePlus, Maximize, MessageSquare, Moon, PanelLeft, Play, Share2, Shapes, Sun } from 'lucide-react'
import { api, ApiError } from './api'
import type { Theme } from './App'
import Canvas, { type CanvasHandle, type SaveStatus } from './Canvas'
import { addPages, deletePage, getProject, loadPage, loadThumbs, projectLock, restoreVersion, saveThumb, updateProject, type NewPage, type Project, type Version } from './db'
import { SyncStatus } from './Account'
import CommentsPanel from './CommentsPanel'
import { FullScreenBar, useFullScreen } from './FullScreen'
import HistoryPanel from './HistoryPanel'
import IconsPanel from './IconsPanel'
import PagesPanel from './PagesPanel'
import ShareDialog from './ShareDialog'
import TemplateDialog from './TemplateDialog'
import TextDialog from './TextDialog'
import { exportPagePdf, exportPdf, exportPng, exportProjectFile, exportSvg, filesToPages, makeThumb, type ReadPage } from './scene'
import { markSeen, newComments } from './seen'
import { onceInCloud, useSync } from './sync'
import { Menu, messageOf, NameInput, pickFiles } from './ui'
import type { Shot } from './video'

const IMAGES = 'image/png,image/jpeg,image/svg+xml,image/webp,image/gif,image/bmp,image/avif'

export type EditorHandle = {
  /** Saves first. If that fails, asks whether to leave anyway. */
  canLeave: () => Promise<boolean>
}

type Panel = 'pages' | 'icons' | 'history' | 'comments'
const PANEL_NAMES: Record<Panel, string> = { pages: 'Pages', icons: 'Icons', history: 'History', comments: 'Comments' }

type Props = { ref: Ref<EditorHandle>; projectId: string; onExit: () => void; theme: Theme; onToggleTheme: () => void }

/**
 * Two tabs editing one project would overwrite each other's work, so only one
 * holds it at a time. A waiting tab opens the project once the other closes it.
 */
export default function Editor(props: Props) {
  const { projectId, onExit } = props
  const [project, setProject] = useState<Project>()
  const [notice, setNotice] = useState('Opening project…')

  useEffect(() => {
    const abort = new AbortController()
    let release = () => {}
    const waiting = setTimeout(
      () => setNotice('This project is open in another tab. Close it there to continue here.'),
      1000,
    )
    const load = async () => {
      clearTimeout(waiting)
      try {
        const found = await getProject(projectId)
        if (abort.signal.aborted) return
        if (found) setProject(found)
        else setNotice("This project isn't in this browser. It may have been deleted, or made on another device.")
      } catch (error) {
        setNotice(`This project couldn't be opened. ${messageOf(error)}`)
      }
      await new Promise<void>((resolve) => {
        release = resolve
        if (abort.signal.aborted) resolve()
      })
    }
    if (navigator.locks) {
      navigator.locks.request(projectLock(projectId), { signal: abort.signal }, load).catch((error) => {
        if (!abort.signal.aborted) setNotice(messageOf(error))
      })
    } else void load()
    return () => {
      clearTimeout(waiting)
      abort.abort()
      release()
    }
  }, [projectId])

  if (project) return <Workspace {...props} initialProject={project} />
  return (
    <div className="notice">
      <p>{notice}</p>
      <button type="button" className="button" onClick={onExit}>Back to projects</button>
    </div>
  )
}

function Workspace({ ref, initialProject, onExit, theme, onToggleTheme }: Props & { initialProject: Project }) {
  const [project, setProject] = useState(initialProject)
  const [activeId, setActiveId] = useState(initialProject.pages[0].id)
  const [thumbs, setThumbs] = useState<Record<string, string | undefined>>({})
  const [panel, setPanel] = useState<Panel | null>(() => (innerWidth < 760 || innerHeight < 500 ? null : 'pages'))
  const [status, setStatus] = useState<SaveStatus>({ state: 'saved' })
  // Goes up when the open page has to be read again.
  const [reload, setReload] = useState(0)
  const [renaming, setRenaming] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const [writing, setWriting] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [progress, setProgress] = useState<string>()
  const [error, setError] = useState<string>()
  const { user, comments: counts } = useSync()
  const canvas = useRef<CanvasHandle>(null)
  const active = project.pages.find((p) => p.id === activeId) ?? project.pages[0]

  useEffect(() => {
    document.title = `${project.name} - Archidraw`
    return () => {
      document.title = 'Archidraw'
    }
  }, [project.name])

  useEffect(() => {
    // Previews made since then are newer, so they win.
    loadThumbs(initialProject.pages.map((p) => p.id)).then((loaded) => setThumbs((now) => ({ ...loaded, ...now })), console.warn)
  }, [initialProject])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        canvas.current?.flush().catch(() => {})
      }
    }
    addEventListener('keydown', onKeyDown, true)
    return () => removeEventListener('keydown', onKeyDown, true)
  }, [])

  const { full, enter, exit } = useFullScreen()
  const stop = useCallback(() => setPlaying(false), [])
  const onThumb = useCallback((id: string, thumb: string | undefined) => setThumbs((t) => ({ ...t, [id]: thumb })), [])

  const attempt = async (work: () => Promise<void>) => {
    setError(undefined)
    try {
      await work()
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setProgress(undefined)
    }
  }

  /** Runs `work` once the open page is safely stored. */
  const afterSave = (work: () => Promise<void> | void) =>
    attempt(async () => {
      await canvas.current?.flush()
      await work()
    })

  /** Exports still work when saving doesn't, as they may be the only way to keep the changes. */
  const exportWith = (work: (readPage: ReadPage) => Promise<void>) =>
    attempt(async () => {
      await canvas.current?.flush().catch(() => {})
      await work(async (id) => (id === active.id && canvas.current?.unsaved()) || loadPage(id))
    })

  const filming = useRef(false)
  /** `shots` missing means the whole page and all its saved paths. */
  const makeVideo = (shots?: Shot[]) => {
    if (filming.current) return
    filming.current = true
    const { name, id } = active
    void exportWith(async (read) => {
      const { allShots, exportVideo } = await import('./video')
      const page = await read(id)
      const title = shots?.length === 1 && shots[0].name
      await exportVideo(page, shots ?? allShots(page), theme === 'dark', `${project.name} - ${title || name}`, setProgress)
    }).finally(() => (filming.current = false))
  }

  const canLeave = async () => {
    try {
      await canvas.current?.flush()
      return true
    } catch (e) {
      return confirm(`Your latest changes aren't saved. ${messageOf(e)}\n\nLeave and lose them? To keep them, cancel and use Export > Project file.`)
    }
  }
  useImperativeHandle(ref, () => ({ canLeave }))

  const insertPages = async (index: number, pages: NewPage[]) => {
    const next = await addPages(project.id, index, pages)
    const added = next.pages.slice(index, index + pages.length)
    setThumbs((t) => ({ ...t, ...Object.fromEntries(added.map((meta, i) => [meta.id, pages[i].thumb])) }))
    setProject(next)
    setActiveId(added[0].id)
  }
  const afterActive = () => project.pages.indexOf(active) + 1

  const importPages = () =>
    attempt(async () => {
      const files = await pickFiles(`${IMAGES},application/pdf`, true)
      if (!files.length) return
      await canvas.current?.flush()
      const pages = await filesToPages(files, setProgress)
      await insertPages(afterActive(), pages)
      setPanel((p) => p && 'pages')
    })

  const importOnPage = () =>
    attempt(async () => {
      const files = await pickFiles(IMAGES, true)
      if (files.length) await canvas.current?.insertImages(files)
    })

  const movePage = (id: string, to: number) =>
    attempt(async () => {
      setProject(
        await updateProject(project.id, (p) => {
          const page = p.pages.find((x) => x.id === id)
          if (!page) return p
          return { ...p, pages: p.pages.filter((x) => x.id !== id).toSpliced(to, 0, page) }
        }),
      )
    })

  const removePage = (id: string) => {
    const index = project.pages.findIndex((p) => p.id === id)
    if (!confirm(`Delete "${project.pages[index].name}"? You can bring it back from History for 30 days.`)) return
    attempt(async () => {
      const next = await deletePage(project.id, id)
      if (id === active.id) {
        canvas.current?.discard()
        setStatus({ state: 'saved' })
        setActiveId(next.pages[Math.min(index, next.pages.length - 1)].id)
      }
      setProject(next)
    })
  }

  const duplicatePage = (id: string) =>
    afterSave(async () => {
      const index = project.pages.findIndex((p) => p.id === id)
      const content = await loadPage(id)
      await insertPages(index + 1, [{ ...content, name: `${project.pages[index].name} copy`, thumb: thumbs[id] }])
    })

  const loadComments = useCallback(
    () =>
      api.getComments(project.id).catch((e) => {
        // Not in the account yet, so nobody can have seen it.
        if (e instanceof ApiError && e.status === 404) return []
        throw e
      }),
    [project.id],
  )
  const onComments = useCallback((count: number) => markSeen(project.id, count), [project.id])
  const unread = panel === 'comments' ? 0 : newComments(project.id, counts[project.id])

  const restore = (version: Version) =>
    afterSave(async () => {
      const { project: next, pageId } = await restoreVersion(project.id, version)
      const thumb = await makeThumb(await loadPage(pageId)).catch(() => version.thumb)
      await saveThumb(pageId, thumb)
      setThumbs((t) => ({ ...t, [pageId]: thumb }))
      setProject(next)
      setActiveId(pageId)
      setReload((n) => n + 1)
    })

  const togglePanel = (name: Panel) => setPanel((p) => (p === name ? null : name))
  const pageFileName = `${project.name} - ${active.name}`

  return (
    <div className={full ? 'editor full' : 'editor'}>
      <header className="topbar">
        <button type="button" className="icon-button" aria-label="Back to projects" title="Back to projects" onClick={async () => (await canLeave()) && onExit()}>
          <ArrowLeft size={18} />
        </button>
        {renaming ? (
          <NameInput
            value={project.name}
            label="Project name"
            onDone={(name) => {
              setRenaming(false)
              if (name) attempt(async () => setProject(await updateProject(project.id, (p) => ({ ...p, name }))))
            }}
          />
        ) : (
          <button type="button" className="project-name" title="Rename project" onClick={() => setRenaming(true)}>
            {project.name}
          </button>
        )}
        <span className={`status ${status.state}`} role="status" title={status.state === 'failed' ? status.message : 'Saved in this browser'}>
          {{ saved: 'Saved', saving: 'Saving…', failed: 'Not saved' }[status.state]}
        </span>
        <SyncStatus projectId={project.id} />
        <div className="actions">
          <button type="button" className="icon-button theme" onClick={onToggleTheme} aria-label={theme === 'dark' ? 'Use light theme' : 'Use dark theme'}>
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <button type="button" className="icon-button go-full" onClick={enter} aria-label="Full screen" title="Full screen">
            <Maximize size={18} />
          </button>
          <button type="button" className="button" aria-label="Play" title="Show how data flows along your arrows" aria-pressed={playing} onClick={() => setPlaying(!playing)}>
            <Play size={16} /> <span>Play</span>
          </button>
          <button type="button" className="button" aria-label="Share" title="Share a view-only link" onClick={() => afterSave(() => setSharing(true))}>
            <Share2 size={16} /> <span>Share</span>
          </button>
          <Menu
            label="Import"
            className="button"
            items={[
              { label: 'Images or PDF as new pages', hint: 'One page per image or PDF page', run: importPages },
              { label: 'Images onto this page', hint: 'You can also paste or drop them', run: importOnPage },
            ]}
          >
            <ImagePlus size={16} /> <span>Import</span>
          </Menu>
          <Menu
            label="Export"
            className="button primary"
            items={[
              { label: 'This page as PNG', run: () => exportWith(async (read) => exportPng(await read(active.id), pageFileName)) },
              { label: 'This page as SVG', run: () => exportWith(async (read) => exportSvg(await read(active.id), pageFileName)) },
              { label: 'This page as PDF', run: () => exportWith(async (read) => exportPagePdf(await read(active.id), pageFileName, setProgress)) },
              { label: 'This page as video', hint: 'Moving lights, and your saved paths', run: () => makeVideo() },
              { label: 'All pages as PDF', run: () => exportWith((read) => exportPdf(project, read, setProgress)) },
              { label: 'Project file', hint: 'Editable backup you can open again', run: () => exportWith((read) => exportProjectFile(project, read)) },
            ]}
          >
            <Download size={16} /> <span>Export</span>
          </Menu>
        </div>
      </header>

      {(error || status.state === 'failed') && (
        <p className="error" role="alert">
          {error ?? (status.state === 'failed' && `Your latest changes aren't saved. ${status.message}`)}
          {error && <button type="button" onClick={() => setError(undefined)}>Dismiss</button>}
        </p>
      )}

      {sharing && <ShareDialog projectId={project.id} onClose={() => setSharing(false)} />}
      {writing && (
        <TextDialog
          action="Add to this page"
          onClose={() => setWriting(false)}
          onDone={(page) => {
            setWriting(false)
            canvas.current?.insertDrawing(page)
          }}
        />
      )}
      {choosing && (
        <TemplateDialog
          onClose={() => setChoosing(false)}
          onPick={(page) => {
            setChoosing(false)
            afterSave(() => insertPages(afterActive(), [page]))
          }}
        />
      )}

      <div className="workspace">
        <nav className="rail" aria-label="Panels">
          <button type="button" aria-pressed={panel === 'pages'} onClick={() => togglePanel('pages')}>
            <FileStack size={20} /> Pages
          </button>
          <button type="button" aria-pressed={panel === 'icons'} onClick={() => togglePanel('icons')}>
            <Shapes size={20} /> Icons
          </button>
          <button type="button" aria-pressed={panel === 'history'} onClick={() => togglePanel('history')}>
            <History size={20} /> History
          </button>
          <button type="button" aria-pressed={panel === 'comments'} aria-label={unread ? `Comments, ${unread} new` : 'Comments'} onClick={() => togglePanel('comments')}>
            <MessageSquare size={20} /> Comments
            {unread > 0 && <span className="dot" />}
          </button>
          {panel && (
            <button type="button" className="collapse" onClick={() => setPanel(null)}>
              <PanelLeft size={20} /> Hide
            </button>
          )}
        </nav>
        {panel && (
          <aside aria-label={PANEL_NAMES[panel]}>
            {panel === 'history' && <HistoryPanel project={project} pageId={active.id} onRestore={restore} />}
            {panel === 'comments' &&
              (user ? (
                <CommentsPanel
                  pages={project.pages}
                  pageId={active.id}
                  load={loadComments}
                  send={(text) => onceInCloud(() => api.addComment(project.id, active.id, text))}
                  remove={(id) => api.deleteComment(project.id, id)}
                  onLoaded={onComments}
                  onSelectPage={(id) => id !== active.id && project.pages.some((p) => p.id === id) && afterSave(() => setActiveId(id))}
                />
              ) : (
                <div className="panel-body">
                  <p className="hint">Log in from the home page, then use Share to let people comment on this project.</p>
                </div>
              ))}
            {panel === 'pages' && (
              <PagesPanel
                pages={project.pages}
                activeId={active.id}
                thumbs={thumbs}
                onSelect={(id) => id !== active.id && afterSave(() => setActiveId(id))}
                onAdd={() => afterSave(() => insertPages(afterActive(), [{ name: `Page ${project.pages.length + 1}`, elements: [], files: {} }]))}
                onAddTemplate={() => setChoosing(true)}
                onText={() => setWriting(true)}
                onRename={(id, name) =>
                  attempt(async () =>
                    setProject(
                      await updateProject(project.id, (p) => ({
                        ...p,
                        pages: p.pages.map((x) => (x.id === id ? { ...x, name } : x)),
                      })),
                    ),
                  )
                }
                onDuplicate={duplicatePage}
                onMove={movePage}
                onDelete={removePage}
              />
            )}
            {panel === 'icons' && (
              <IconsPanel onInsert={(choice) => attempt(async () => canvas.current?.insertIcon(choice))} onDrawFrame={() => canvas.current?.drawFrame()} />
            )}
          </aside>
        )}
        <main>
          <Canvas key={`${active.id} ${reload}`} ref={canvas} projectId={project.id} pageId={active.id} theme={theme} playing={playing} full={full} onFull={enter} onVideo={(pick, name) => makeVideo([{ pick, name }])} onStop={stop} onStatus={setStatus} onThumb={onThumb} />
          {full && (
            <FullScreenBar
              page={project.pages.indexOf(active)}
              pages={project.pages.length}
              onPage={(i) => afterSave(() => setActiveId(project.pages[i].id))}
              playing={playing}
              onPlay={() => setPlaying(!playing)}
              onExit={exit}
            />
          )}
          {progress && <div className="progress" role="status">{progress}</div>}
        </main>
      </div>
    </div>
  )
}
