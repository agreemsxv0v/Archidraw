import { useCallback, useEffect, useState, type PointerEvent } from 'react'
import { Folder, FolderOpen, LayoutTemplate, Moon, MoreHorizontal, Plus, Search, Sun } from 'lucide-react'
import AccountButton, { EmailNotices } from './Account'
import type { Theme } from './App'
import { Backdrop, Pattern } from './Backdrop'
import { createProject, deleteClosedProject, listProjects, loadThumbs, updateProject, type NewPage, type Project } from './db'
import FolderDialog from './FolderDialog'
import Hero from './Hero'
import { newComments } from './seen'
import { requestSync, useSync } from './sync'
import TemplateDialog from './TemplateDialog'
import TextDialog from './TextDialog'
import Thumb from './Thumb'
import { Menu, messageOf, NameInput, pickFiles } from './ui'

/** With fewer projects than this, all of them are in view anyway. */
const MANY = 5
const OPEN_FOLDER = 'archidraw-folder'

const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

function ago(time: number) {
  const minutes = Math.round((time - Date.now()) / 60_000)
  if (minutes >= 0) return 'just now'
  if (minutes > -60) return relative.format(minutes, 'minute')
  if (minutes > -24 * 60) return relative.format(Math.round(minutes / 60), 'hour')
  if (minutes > -7 * 24 * 60) return relative.format(Math.round(minutes / 60 / 24), 'day')
  return day.format(time)
}

/** Tells each card where the pointer is, for the light on its edge and its tilt. */
function light({ currentTarget, clientX, clientY, pointerType }: PointerEvent<HTMLUListElement>) {
  if (pointerType === 'touch') return
  const cards = [...currentTarget.children] as HTMLElement[]
  const boxes = cards.map((card) => card.getBoundingClientRect())
  cards.forEach(({ style }, i) => {
    const x = clientX - boxes[i].left
    const y = clientY - boxes[i].top
    style.setProperty('--x', `${x}px`)
    style.setProperty('--y', `${y}px`)
    const part = (at: number, size: number) => Math.min(1, Math.max(0, at / size)) - 0.5
    style.setProperty('--tilt-x', `${-6 * part(y, boxes[i].height)}deg`)
    style.setProperty('--tilt-y', `${7 * part(x, boxes[i].width)}deg`)
  })
}

export default function Dashboard({ onOpen, theme, onToggleTheme }: { onOpen: (id: string) => void; theme: Theme; onToggleTheme: () => void }) {
  const [projects, setProjects] = useState<Project[]>()
  const [thumbs, setThumbs] = useState<Record<string, string | undefined>>({})
  const [renaming, setRenaming] = useState<string>()
  const [choosing, setChoosing] = useState(false)
  const [query, setQuery] = useState('')
  const [wantedFolder, setFolder] = useState(() => sessionStorage.getItem(OPEN_FOLDER) ?? '')
  // A project to move, or the open folder to rename.
  const [filing, setFiling] = useState<Project | 'rename'>()
  const [writing, setWriting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  const sync = useSync()

  const refresh = useCallback(async () => {
    const list = await listProjects()
    setThumbs(await loadThumbs(list.flatMap((p) => (p.pages[0] ? [p.pages[0].id] : []))))
    setProjects(list)
  }, [])

  const attempt = async (work: () => Promise<void>) => {
    setError(undefined)
    setBusy(true)
    try {
      await work()
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    refresh().catch((e) => {
      setProjects([])
      setError(`Your projects couldn't be loaded. ${messageOf(e)}`)
    })
  }, [refresh, sync.runs])

  useEffect(() => requestSync(), [])

  const folders = [...new Set(projects?.flatMap((p) => p.folder || []))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
  // It is gone once its last project leaves.
  const folder = folders.includes(wantedFolder) ? wantedFolder : ''
  const openFolder = (name: string) => {
    sessionStorage.setItem(OPEN_FOLDER, name)
    setFolder(name)
  }
  const needle = query.trim().toLowerCase()
  const shown = projects?.filter(
    (p) => (!folder || p.folder === folder) && [p.name, p.folder ?? '', ...p.pages.map((page) => page.name)].some((text) => text.toLowerCase().includes(needle)),
  )

  const move = (which: Project[], to: string) =>
    attempt(async () => {
      for (const { id } of which) await updateProject(id, (p) => ({ ...p, folder: to || undefined }))
      await refresh()
    })

  const create = (name = 'Untitled project', page: NewPage = { name: 'Page 1', elements: [], files: {} }) =>
    attempt(async () => {
      const project = await createProject(name, [page], folder || undefined)
      // Asks the browser not to clear our data when the disk runs low.
      navigator.storage?.persist?.().catch(() => {})
      onOpen(project.id)
    })

  const openFile = () =>
    attempt(async () => {
      const [file] = await pickFiles('.archidraw', false)
      if (!file) return
      const { readProjectFile } = await import('./scene')
      const { name, pages } = await readProjectFile(file)
      onOpen((await createProject(name, pages, folder || undefined)).id)
    })

  return (
    <div className="dashboard">
      <Backdrop />
      <header>
        <h1>
          <img src="/favicon.svg" alt="" width="32" height="32" /> Archidraw
        </h1>
        <div className="actions">
          <button type="button" className="button primary" onClick={() => create()} disabled={busy}>
            <Plus size={16} /> New project
          </button>
          <button type="button" className="button" onClick={() => setChoosing(true)} disabled={busy}>
            <LayoutTemplate size={16} /> Use a template
          </button>
          <button type="button" className="button" onClick={openFile} disabled={busy}>
            <FolderOpen size={16} /> Open project file
          </button>
          <span className="divider" />
          <div className="account">
            <button type="button" className="icon-button" onClick={onToggleTheme} aria-label={theme === 'dark' ? 'Use light theme' : 'Use dark theme'}>
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <AccountButton />
          </div>
        </div>
      </header>

      {filing && (
        <FolderDialog
          title={filing === 'rename' ? 'Rename folder' : 'Move to a folder'}
          action={filing === 'rename' ? 'Rename' : 'Move'}
          value={filing === 'rename' ? folder : ''}
          folders={filing === 'rename' ? [] : folders.filter((name) => name !== filing.folder)}
          onClose={() => setFiling(undefined)}
          onDone={(name) => {
            setFiling(undefined)
            if (filing !== 'rename') return void move([filing], name)
            openFolder(name)
            void move(projects!.filter((p) => p.folder === folder), name)
          }}
        />
      )}
      {writing && (
        <TextDialog
          action="Create project"
          onClose={() => setWriting(false)}
          onDone={(page) => {
            setWriting(false)
            create('Untitled project', page)
          }}
        />
      )}
      {choosing && (
        <TemplateDialog
          onClose={() => setChoosing(false)}
          onText={() => {
            setChoosing(false)
            setWriting(true)
          }}
          onPick={(page) => {
            setChoosing(false)
            create(page.name, page)
          }}
        />
      )}

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <EmailNotices />
      {sync.user && sync.phase === 'error' && (
        <p className="error" role="alert">
          Some changes aren't in the cloud yet. {sync.message}
        </p>
      )}

      <main>
        {projects?.length === 0 && (
          <div className="empty">
            <div className="empty-text">
              <h2>Draw your first diagram</h2>
              <p>Start blank or from a template, or bring in images and PDFs and draw on top of them.</p>
              <div className="empty-actions">
                <button type="button" className="button primary large" onClick={() => create()} disabled={busy}>
                  <Plus size={18} /> New project
                </button>
                <button type="button" className="button large" onClick={() => setChoosing(true)} disabled={busy}>
                  <LayoutTemplate size={18} /> Browse templates
                </button>
              </div>
            </div>
            <Hero />
          </div>
        )}
        {!!projects?.length && (
          <>
            <div className="list-head">
              <h2 className="list-title">
                {folder || 'Your projects'} <span>{shown!.length}</span>
              </h2>
              {folder && <button type="button" className="link" onClick={() => setFiling('rename')}>Rename folder</button>}
              {(projects.length >= MANY || query) && (
                <label className="search">
                  <Search size={15} aria-hidden="true" />
                  <input type="search" placeholder="Search projects and pages" aria-label="Search projects" value={query} onChange={(e) => setQuery(e.target.value)} />
                </label>
              )}
            </div>
            {folders.length > 0 && (
              <nav className="folders" aria-label="Folders">
                {['', ...folders].map((name) => (
                  <button key={name} type="button" aria-current={name === folder ? 'true' : undefined} onClick={() => openFolder(name)}>
                    {name && <Folder size={15} aria-hidden="true" />} <span>{name || 'All projects'}</span>
                  </button>
                ))}
              </nav>
            )}
            {!shown!.length && <p className="hint">No projects match "{query.trim()}"{folder && ` in ${folder}`}.</p>}
            <ul className="projects" onPointerMove={light}>
              {shown!.map((project, i) => {
                const unread = newComments(project.id, sync.comments[project.id])
                const thumb = project.pages[0] && thumbs[project.pages[0].id]
                return (
                  <li key={project.id} style={{ animationDelay: `${Math.min(i, 12) * 45}ms` }}>
                    <button
                      type="button"
                      className="cover"
                      onClick={(e) => {
                        // Lets the card grow into the editor.
                        e.currentTarget.style.viewTransitionName = 'stage'
                        onOpen(project.id)
                      }}
                      aria-label={`Open ${project.name}`}
                    >
                      {thumb ? <Thumb src={thumb} /> : <Pattern id={project.id} />}
                    </button>
                    <div className="caption">
                      <div>
                        {renaming === project.id ? (
                          <NameInput
                            value={project.name}
                            label="Project name"
                            onDone={(name) => {
                              setRenaming(undefined)
                              if (name)
                                attempt(async () => {
                                  await updateProject(project.id, (p) => ({ ...p, name }))
                                  await refresh()
                                })
                            }}
                          />
                        ) : (
                          <strong title={project.name}>{project.name}</strong>
                        )}
                        <small title={`Edited ${when.format(project.updatedAt)}`}>
                          {project.pages.length} {project.pages.length === 1 ? 'page' : 'pages'}, edited {ago(project.updatedAt)}
                          {!folder && project.folder && ` · ${project.folder}`}
                        </small>
                        {unread > 0 && <span className="badge">{unread === 1 ? '1 new comment' : `${unread} new comments`}</span>}
                      </div>
                      <Menu
                        label={`Actions for ${project.name}`}
                        className="icon-button"
                        items={[
                          { label: 'Rename', run: () => setRenaming(project.id) },
                          { label: 'Move to a folder', run: () => setFiling(project) },
                          ...(project.folder ? [{ label: `Take out of ${project.folder}`, run: () => void move([project], '') }] : []),
                          {
                            label: 'Delete',
                            danger: true,
                            run: () => {
                              if (confirm(`Delete "${project.name}" and all its pages? This can't be undone.`)) {
                                attempt(async () => {
                                  await deleteClosedProject(project)
                                  await refresh()
                                })
                              }
                            },
                          },
                        ]}
                      >
                        <MoreHorizontal size={18} />
                      </Menu>
                    </div>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </main>
      <footer>
        {sync.user
          ? 'Projects are saved in this browser and in your account.'
          : 'Projects are saved in this browser only. Log in to keep them in your account, or export a project file to back one up.'}
      </footer>
    </div>
  )
}
