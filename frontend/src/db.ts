import { openDB, type DBSchema, type IDBPObjectStore, type IDBPTransaction, type StoreNames } from 'idb'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { AppState, BinaryFileData, BinaryFiles, LibraryItems } from '@excalidraw/excalidraw/types'
import { KEEP_DAYS, outdated, worthKeeping } from './history'
import { samePaths, type SavedPath } from './paths'

export type PageMeta = { id: string; name: string }

export type Project = {
  id: string
  name: string
  folder?: string
  createdAt: number
  updatedAt: number
  pages: PageMeta[]
}

/** The parts of the editor state worth remembering for each page. */
export type View = Partial<
  Pick<AppState, 'scrollX' | 'scrollY' | 'zoom' | 'viewBackgroundColor' | 'gridModeEnabled'> & { paths: SavedPath[] }
>

export type PageContent = {
  elements: readonly ExcalidrawElement[]
  files: BinaryFiles
  view?: View
}

/** A small picture, stored with its natural size so it keeps its shape. */
export type IconImage = { dataURL: string; mimeType: BinaryFileData['mimeType']; width: number; height: number }

export type CustomIcon = { id: string; label: string; image: IconImage }

export type NewPage = PageContent & { name: string; thumb?: string }

/** What this browser and the cloud last agreed on for one project, and what has changed here since. */
export type SyncEntry = {
  id: string
  userId: string
  /** 0 until the project is in the cloud. */
  version: number
  base: { name: string; folder?: string; pages: PageMeta[] }
  pageVersions: Record<string, number>
  /** Set to a new value by every change, so a change made during an upload isn't missed. */
  metaDirty?: string
  dirtyPages: Record<string, string>
  /** Images already uploaded. */
  files: string[]
  deleted?: boolean
}

type Scene = {
  elements: readonly ExcalidrawElement[]
  view?: View
  /** Missing for pages last saved before versions were kept. */
  savedAt?: number
}

/** A page as it was at `at`. Its images stay in the `files` store. */
export type Version = { projectId: string; pageId: string; at: number; name: string; elements: readonly ExcalidrawElement[]; view?: View; thumb?: string }

interface Schema extends DBSchema {
  sync: { key: string; value: SyncEntry }
  projects: { key: string; value: Project }
  scenes: { key: string; value: Scene }
  files: { key: [string, string]; value: BinaryFileData }
  thumbs: { key: string; value: string }
  settings: { key: string; value: LibraryItems | CustomIcon[] }
  versions: { key: [string, number]; value: Version; indexes: { project: string } }
}

export const dbPromise = openDB<Schema>('archidraw', 3, {
  upgrade(db, oldVersion) {
    if (oldVersion < 1) {
      db.createObjectStore('projects', { keyPath: 'id' })
      db.createObjectStore('scenes')
      db.createObjectStore('files')
      db.createObjectStore('thumbs')
      db.createObjectStore('settings')
    }
    if (oldVersion < 2) db.createObjectStore('sync', { keyPath: 'id' })
    if (oldVersion < 3) db.createObjectStore('versions', { keyPath: ['pageId', 'at'] }).createIndex('project', 'projectId')
  },
  blocked: () => alert('Archidraw has been updated. Close its other tabs to continue here.'),
})

/** Fires after a change that the cloud should hear about. */
export const localChanges = new EventTarget()
const announce = () => localChanges.dispatchEvent(new Event('change'))

type SyncStore = IDBPObjectStore<Schema, ArrayLike<StoreNames<Schema>>, 'sync', 'readwrite'>

/** Notes what changed, as part of the same transaction as the change. Does nothing for projects never synced. */
async function mark(store: unknown, projectId: string, change: (entry: SyncEntry) => void) {
  const sync = store as SyncStore
  const entry = await sync.get(projectId)
  if (!entry) return
  change(entry)
  await sync.put(entry)
}

const sameElements = (a: readonly ExcalidrawElement[], b: readonly ExcalidrawElement[]) =>
  a.length === b.length &&
  a.every((el, i) => el.id === b[i].id && el.version === b[i].version && el.versionNonce === b[i].versionNonce)

/** Every file key belonging to one page: [pageId, anything]. */
export const filesOf = (pageId: string) => IDBKeyRange.bound([pageId, ''], [pageId, '\uffff'])

export const fileIdsIn = (elements: readonly ExcalidrawElement[]) =>
  new Set(elements.flatMap((el) => (el.type === 'image' && !el.isDeleted && el.fileId ? [el.fileId as string] : [])))

/** Drops deleted elements, and images that nothing uses any more. */
export function tidy({ elements, files, view }: PageContent): PageContent {
  const used = fileIdsIn(elements)
  return {
    elements: elements.filter((el) => !el.isDeleted),
    files: Object.fromEntries(Object.entries(files).filter(([id]) => used.has(id))),
    view,
  }
}

// ---- Old versions of pages

type Changing = IDBPTransaction<Schema, StoreNames<Schema>[], 'readwrite'>

const versionsOf = (pageId: string) => IDBKeyRange.bound([pageId, 0], [pageId, Infinity])

/** Deletes a page's images that neither the page nor its old versions use. */
export async function dropUnusedFiles(t: unknown, pageId: string) {
  const tx = t as Changing
  const scene = await tx.objectStore('scenes').get(pageId)
  const versions = await tx.objectStore('versions').getAll(versionsOf(pageId))
  const used = new Set([scene, ...versions].flatMap((v) => [...fileIdsIn(v?.elements ?? [])]))
  const files = tx.objectStore('files')
  for (const key of await files.getAllKeys(filesOf(pageId))) if (!used.has(key[1])) files.delete(key)
}

/**
 * Keeps a page's stored drawing as an old version, before it is replaced or deleted.
 * With `next`, only if enough has changed or enough time has passed. Returns whether it did.
 */
export async function keepVersion(t: unknown, project: Project, pageId: string, next?: readonly ExcalidrawElement[]) {
  const tx = t as Changing
  const scene = await tx.objectStore('scenes').get(pageId)
  // A text box that was opened but not typed in is nothing to go back to.
  if (!scene?.elements.some((el) => el.type !== 'text' || el.text.trim())) return false
  const versions = tx.objectStore('versions')
  const now = Date.now()
  const at = scene.savedAt ?? project.updatedAt
  if (next) {
    const last = (await versions.getAllKeys(versionsOf(pageId))).at(-1)?.[1]
    if (!worthKeeping(scene.elements, next, at, last, now)) return false
  }
  versions.put({
    projectId: project.id, pageId, at, elements: scene.elements, view: scene.view,
    name: project.pages.find((p) => p.id === pageId)?.name ?? 'Page',
    thumb: await tx.objectStore('thumbs').get(pageId),
  })

  const keys = await versions.index('project').getAllKeys(project.id)
  for (const page of new Set(keys.map(([id]) => id))) {
    const old = outdated(keys.filter(([id]) => id === page).map(([, time]) => time), now)
    for (const time of old) versions.delete([page, time])
    if (old.length && page !== pageId) await dropUnusedFiles(tx, page)
  }
  return true
}

/** Newest first. Includes those of deleted pages. */
export async function listVersions(projectId: string) {
  const versions = await (await dbPromise).getAllFromIndex('versions', 'project', projectId)
  const oldest = Date.now() - KEEP_DAYS * 24 * 60 * 60_000
  return versions.filter((v) => v.at > oldest).sort((a, b) => b.at - a.at)
}

/** Puts an old version back. What it replaces becomes a version too. A deleted page returns as a new one. */
export async function restoreVersion(projectId: string, { pageId, at }: Version) {
  const tx = (await dbPromise).transaction(['projects', 'scenes', 'files', 'thumbs', 'sync', 'versions'], 'readwrite')
  const project = await tx.objectStore('projects').get(projectId)
  const version = await tx.objectStore('versions').get([pageId, at])
  if (!project || !version) throw new Error('This version is no longer here.')
  const { elements, view, thumb, name } = version
  if (!project.pages.some((p) => p.id === pageId)) {
    const used = fileIdsIn(elements)
    const files = (await tx.objectStore('files').getAll(filesOf(pageId))).filter((f) => used.has(f.id))
    await tx.done
    const next = await addPages(projectId, project.pages.length, [
      { name, elements, view, thumb, files: Object.fromEntries(files.map((f) => [f.id, f])) },
    ])
    return { project: next, pageId: next.pages.at(-1)!.id }
  }
  await keepVersion(tx, project, pageId)
  const next = { ...project, updatedAt: Date.now() }
  tx.objectStore('projects').put(next)
  tx.objectStore('scenes').put({ elements, view, savedAt: next.updatedAt }, pageId)
  if (thumb) tx.objectStore('thumbs').put(thumb, pageId)
  else tx.objectStore('thumbs').delete(pageId)
  await mark(tx.objectStore('sync'), projectId, (entry) => (entry.dirtyPages[pageId] = crypto.randomUUID()))
  await tx.done
  announce()
  return { project: next, pageId }
}

/** Makes room when the browser's storage is full: the current work matters more than old versions. */
async function forgetVersions() {
  const tx = (await dbPromise).transaction(['scenes', 'files', 'versions'], 'readwrite')
  const pages = new Set((await tx.objectStore('versions').getAllKeys()).map(([page]) => page))
  tx.objectStore('versions').clear()
  for (const page of pages) await dropUnusedFiles(tx, page)
  await tx.done
  return pages.size > 0
}

/** Deletes everything belonging to a project's pages, old ones included. */
export async function wipePages(t: unknown, project: Project) {
  const tx = t as Changing
  const old = await tx.objectStore('versions').index('project').getAllKeys(project.id)
  for (const key of old) tx.objectStore('versions').delete(key)
  for (const id of new Set([...project.pages.map((p) => p.id), ...old.map(([page]) => page)])) {
    tx.objectStore('scenes').delete(id)
    tx.objectStore('thumbs').delete(id)
    tx.objectStore('files').delete(filesOf(id))
  }
}

/** Held by the tab that has a project open. */
export const projectLock = (id: string) => `archidraw-${id}`

export async function listProjects() {
  const projects = await (await dbPromise).getAll('projects')
  return projects.sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function getProject(id: string) {
  return (await dbPromise).get('projects', id)
}

export async function createProject(name: string, pages: NewPage[], folder?: string) {
  const now = Date.now()
  const project: Project = { id: crypto.randomUUID(), name, folder, createdAt: now, updatedAt: now, pages: [] }
  await (await dbPromise).add('projects', project)
  try {
    return await addPages(project.id, 0, pages)
  } catch (error) {
    await deleteProject(project.id)
    throw error
  }
}

export async function updateProject(id: string, change: (project: Project) => Project) {
  const tx = (await dbPromise).transaction(['projects', 'sync'], 'readwrite')
  const current = await tx.objectStore('projects').get(id)
  if (!current) throw new Error('This project no longer exists.')
  const next = { ...change(current), updatedAt: Date.now() }
  tx.objectStore('projects').put(next)
  await mark(tx.objectStore('sync'), id, (entry) => (entry.metaDirty = crypto.randomUUID()))
  await tx.done
  announce()
  return next
}

/** Deletes a project, unless a tab has it open. */
export async function deleteClosedProject({ id, name }: Project) {
  if (!navigator.locks) return deleteProject(id)
  await navigator.locks.request(projectLock(id), { ifAvailable: true }, async (lock) => {
    if (!lock) throw new Error(`"${name}" is open in another tab. Close it there, then delete it.`)
    await deleteProject(id)
  })
}

export async function deleteProject(id: string) {
  const tx = (await dbPromise).transaction(['projects', 'scenes', 'files', 'thumbs', 'sync', 'versions'], 'readwrite')
  const project = await tx.objectStore('projects').get(id)
  if (project) await wipePages(tx, project)
  tx.objectStore('projects').delete(id)
  // Remembered until the cloud's copy is gone too.
  await mark(tx.objectStore('sync'), id, (entry) => (entry.deleted = true))
  await tx.done
  announce()
}

/** Adds pages at `index`. All of them are written, or none are. */
export async function addPages(projectId: string, index: number, pages: NewPage[]) {
  const tx = (await dbPromise).transaction(['projects', 'scenes', 'files', 'thumbs', 'sync'], 'readwrite')
  const project = await tx.objectStore('projects').get(projectId)
  if (!project) throw new Error('This project no longer exists.')
  const metas = pages.map((page) => {
    const id = crypto.randomUUID()
    tx.objectStore('scenes').put({ elements: page.elements, view: page.view, savedAt: Date.now() }, id)
    if (page.thumb) tx.objectStore('thumbs').put(page.thumb, id)
    for (const file of Object.values(page.files)) tx.objectStore('files').put(file, [id, file.id])
    return { id, name: page.name }
  })
  const next = { ...project, updatedAt: Date.now(), pages: project.pages.toSpliced(index, 0, ...metas) }
  tx.objectStore('projects').put(next)
  await mark(tx.objectStore('sync'), projectId, (entry) => {
    entry.metaDirty = crypto.randomUUID()
    for (const { id } of metas) entry.dirtyPages[id] = crypto.randomUUID()
  })
  await tx.done
  announce()
  return next
}

export async function deletePage(projectId: string, pageId: string) {
  const tx = (await dbPromise).transaction(['projects', 'scenes', 'files', 'thumbs', 'sync', 'versions'], 'readwrite')
  const project = await tx.objectStore('projects').get(projectId)
  if (!project) throw new Error('This project no longer exists.')
  await keepVersion(tx, project, pageId)
  const next = { ...project, updatedAt: Date.now(), pages: project.pages.filter((p) => p.id !== pageId) }
  tx.objectStore('projects').put(next)
  tx.objectStore('scenes').delete(pageId)
  tx.objectStore('thumbs').delete(pageId)
  await dropUnusedFiles(tx, pageId)
  await mark(tx.objectStore('sync'), projectId, (entry) => {
    entry.metaDirty = crypto.randomUUID()
    delete entry.dirtyPages[pageId]
  })
  await tx.done
  announce()
  return next
}

export async function loadPage(pageId: string): Promise<PageContent> {
  const tx = (await dbPromise).transaction(['scenes', 'files'])
  const [scene, files] = await Promise.all([
    tx.objectStore('scenes').get(pageId),
    tx.objectStore('files').getAll(filesOf(pageId)),
  ])
  const elements = scene?.elements ?? []
  const used = fileIdsIn(elements)
  return {
    elements,
    view: scene?.view,
    files: Object.fromEntries(files.filter((f) => used.has(f.id)).map((f) => [f.id, f])),
  }
}

export async function savePage(projectId: string, pageId: string, content: PageContent) {
  try {
    await writePage(projectId, pageId, content)
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'QuotaExceededError') || !(await forgetVersions())) throw error
    await writePage(projectId, pageId, content)
  }
}

async function writePage(projectId: string, pageId: string, content: PageContent) {
  const tx = (await dbPromise).transaction(['projects', 'scenes', 'files', 'thumbs', 'sync', 'versions'], 'readwrite')
  const project = await tx.objectStore('projects').get(projectId)
  if (!project?.pages.some((p) => p.id === pageId)) throw new Error('This page was deleted, so there is nowhere to save it.')
  const elements = content.elements.filter((el) => !el.isDeleted)
  const before = await tx.objectStore('scenes').get(pageId)
  // Scrolling and zooming are remembered, but aren't an edit.
  const edited =
    !before ||
    !sameElements(before.elements, elements) ||
    !samePaths(before.view?.paths, content.view?.paths) ||
    (before.view && before.view.viewBackgroundColor !== content.view?.viewBackgroundColor)
  const kept = edited && (await keepVersion(tx, project, pageId, elements))
  tx.objectStore('scenes').put({ elements, view: content.view, savedAt: edited ? Date.now() : before.savedAt }, pageId)
  if (edited) {
    tx.objectStore('projects').put({ ...project, updatedAt: Date.now() })
    await mark(tx.objectStore('sync'), projectId, (entry) => (entry.dirtyPages[pageId] = crypto.randomUUID()))
  }

  const files = tx.objectStore('files')
  const used = fileIdsIn(elements)
  const stored = new Set((await files.getAllKeys(filesOf(pageId))).map(([, fileId]) => fileId))
  for (const id of used) if (!stored.has(id) && content.files[id]) files.put(content.files[id], [pageId, id])
  // Images may still be used by old versions, so they are only looked through now and then.
  if (kept) await dropUnusedFiles(tx, pageId)
  await tx.done
  if (edited) announce()
}

export async function saveThumb(pageId: string, thumb: string | undefined) {
  const db = await dbPromise
  if (thumb) await db.put('thumbs', thumb, pageId)
  else await db.delete('thumbs', pageId)
}

export async function loadThumbs(pageIds: string[]): Promise<Record<string, string | undefined>> {
  const store = (await dbPromise).transaction('thumbs').store
  return Object.fromEntries(await Promise.all(pageIds.map(async (id) => [id, await store.get(id)])))
}

export async function listCustomIcons() {
  return ((await (await dbPromise).get('settings', 'icons')) ?? []) as CustomIcon[]
}

export async function changeCustomIcons(edit: (icons: CustomIcon[]) => CustomIcon[]) {
  const tx = (await dbPromise).transaction('settings', 'readwrite')
  const next = edit(((await tx.store.get('icons')) ?? []) as CustomIcon[])
  await tx.store.put(next, 'icons')
  await tx.done
  return next
}

export const libraryAdapter = {
  async load() {
    const libraryItems = (await (await dbPromise).get('settings', 'library')) as LibraryItems | undefined
    return libraryItems ? { libraryItems } : null
  },
  async save({ libraryItems }: { libraryItems: LibraryItems }) {
    await (await dbPromise).put('settings', libraryItems, 'library')
  },
}
