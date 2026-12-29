// Keeps this browser's projects and the cloud's in step. The browser's copy always comes first:
// drawing never waits for the network, and changes are sent when they can be.
import { useSyncExternalStore } from 'react'
import type { BinaryFileData, BinaryFiles } from '@excalidraw/excalidraw/types'
import { api, ApiError, Unreachable, type RemoteProject, type User } from './api'
import { dbPromise, dropUnusedFiles, fileIdsIn, filesOf, keepVersion, loadPage, localChanges, projectLock, type PageContent, type Project, type SyncEntry, wipePages } from './db'
import { cloudFolder, cloudName, cloudPages, matches, planMerge, sameDrawing } from './merge'

export type SyncState = {
  user: User | null
  phase: 'idle' | 'syncing' | 'offline' | 'error'
  message?: string
  /** Open projects that also changed elsewhere. They are combined once closed. */
  waiting: string[]
  /** How many comments each project has. */
  comments: Record<string, number>
  /** Goes up after every sync, when stored projects may have changed. */
  runs: number
}

const USER_KEY = 'archidraw-user'
const EDIT_DELAY = 4000
const RETRY_DELAY = 60_000

function rememberedUser(): User | null {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) ?? 'null')
  } catch {
    return null
  }
}

let state: SyncState = { user: rememberedUser(), phase: 'idle', waiting: [], comments: {}, runs: 0 }
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

function update(change: Partial<SyncState>) {
  if (change.user !== undefined) {
    if (change.user) localStorage.setItem(USER_KEY, JSON.stringify(change.user))
    else localStorage.removeItem(USER_KEY)
  }
  state = { ...state, ...change }
  for (const listener of listeners) listener()
}

export const useSync = () => useSyncExternalStore(subscribe, () => state)

/** Both sides changed. Solved by combining them, which needs the project to be closed. */
class Conflict extends Error {}
/** Someone is logging in or out, so stop what we're doing. */
class Stopped extends Error {}

let stopping = 0
const checkpoint = () => {
  if (stopping) throw new Stopped()
}

const isStatus = (error: unknown, status: number) => error instanceof ApiError && error.status === status

// ---- Remembering what the cloud has

const newEntry = (id: string, userId: string): SyncEntry => ({
  id, userId, version: 0, base: { name: '', pages: [] }, pageVersions: {}, dirtyPages: {}, files: [],
})

const allDirty = (entry: SyncEntry, project: Project): SyncEntry => ({
  ...entry,
  metaDirty: crypto.randomUUID(),
  dirtyPages: Object.fromEntries(project.pages.map((p) => [p.id, crypto.randomUUID()])),
})

async function read(id: string) {
  const tx = (await dbPromise).transaction(['projects', 'sync'])
  const [project, entry] = await Promise.all([tx.objectStore('projects').get(id), tx.objectStore('sync').get(id)])
  return { project, entry }
}

async function changeEntry(id: string, change: (entry: SyncEntry) => void) {
  const tx = (await dbPromise).transaction('sync', 'readwrite')
  const entry = await tx.store.get(id)
  if (entry) {
    change(entry)
    await tx.store.put(entry)
  }
  await tx.done
}

/** Starts keeping track of a project, unless it changed or went away in the meantime. */
async function track(id: string, expected: SyncEntry | undefined, make: (project: Project) => SyncEntry) {
  const tx = (await dbPromise).transaction(['projects', 'sync'], 'readwrite')
  const project = await tx.objectStore('projects').get(id)
  const entry = await tx.objectStore('sync').get(id)
  // A project without pages is still being created.
  if (project?.pages.length && JSON.stringify(entry) === JSON.stringify(expected)) {
    await tx.objectStore('sync').put(make(project))
  }
  await tx.done
}

// ---- Sending

async function uploadFiles(projectId: string, files: BinaryFileData[]) {
  for (const file of files) {
    checkpoint()
    await api.saveFile(projectId, file)
    await changeEntry(projectId, (entry) => {
      if (!entry.files.includes(file.id)) entry.files.push(file.id)
    })
  }
}

async function pushDetails(project: Project, entry: SyncEntry) {
  const token = entry.metaDirty
  const details = { name: cloudName(project.name), folder: cloudFolder(project.folder), pages: cloudPages(project.pages) }
  let saved: RemoteProject
  try {
    saved = await api.saveProject(project.id, { base_version: entry.version, ...details })
  } catch (error) {
    if (!isStatus(error, 409) && !isStatus(error, 404)) throw error
    // Perhaps an earlier try did arrive, and only its answer was lost.
    const remote = await api.getProject(project.id).catch((e) => {
      throw isStatus(e, 404) ? new Conflict() : e
    })
    if (remote.name !== details.name || (remote.folder ?? '') !== details.folder || JSON.stringify(cloudPages(remote.pages)) !== JSON.stringify(details.pages)) throw new Conflict()
    saved = remote
  }
  await changeEntry(project.id, (now) => {
    now.version = saved.version
    now.base = details
    now.pageVersions = Object.fromEntries(details.pages.map((p) => [p.id, now.pageVersions[p.id] ?? 0]))
    if (now.metaDirty === token) delete now.metaDirty
  })
}

async function pushPage(projectId: string, pageId: string, entry: SyncEntry) {
  const token = entry.dirtyPages[pageId]
  const page = await loadPage(pageId)
  await uploadFiles(projectId, Object.values(page.files).filter((f) => !entry.files.includes(f.id)))
  checkpoint()
  let version: number
  try {
    const saved = await api.savePage(projectId, pageId, {
      base_version: entry.pageVersions[pageId] ?? 0,
      elements: page.elements,
      view: page.view ?? null,
    })
    version = saved.version
    await uploadFiles(projectId, saved.missing_files.flatMap((id) => page.files[id] ?? []))
  } catch (error) {
    if (isStatus(error, 404)) throw new Conflict()
    if (!isStatus(error, 409)) throw error
    const remote = await api.getPage(projectId, pageId).catch((e) => {
      throw isStatus(e, 404) ? new Conflict() : e
    })
    if (!sameDrawing(page, { elements: remote.scene.elements, view: remote.scene.view ?? undefined })) throw new Conflict()
    version = remote.version
  }
  await changeEntry(projectId, (now) => {
    now.pageVersions[pageId] = version
    if (now.dirtyPages[pageId] === token) delete now.dirtyPages[pageId]
  })
}

async function push(id: string) {
  let { project, entry } = await read(id)
  if (!project || !entry || entry.deleted) return
  if (entry.metaDirty || !entry.version) {
    await pushDetails(project, entry)
    ;({ project, entry } = await read(id))
    if (!project || !entry || entry.deleted) return
  }
  for (const { id: pageId } of project.pages) {
    checkpoint()
    const { entry: now } = await read(id)
    if (!now || now.deleted) return
    if (now.dirtyPages[pageId]) await pushPage(id, pageId, now)
  }
}

// ---- Receiving

type Fetched = PageContent & { version: number; thumb?: string; missing: string[] }

async function fetchPage(projectId: string, pageId: string, here: BinaryFiles): Promise<Fetched> {
  checkpoint()
  const { version, scene } = await api.getPage(projectId, pageId).catch((e) => {
    throw isStatus(e, 404) ? new Conflict() : e
  })
  const files: BinaryFiles = {}
  const missing: string[] = []
  for (const id of fileIdsIn(scene.elements)) {
    checkpoint()
    try {
      files[id] = here[id] ?? (await api.getFile(projectId, id))
    } catch (error) {
      if (!isStatus(error, 404)) throw error
      missing.push(id)
    }
  }
  const page: PageContent = { elements: scene.elements, view: scene.view ?? undefined, files }
  const thumb = page.elements.length
    ? await import('./scene').then((m) => m.makeThumb(page)).catch(() => undefined)
    : undefined
  return { ...page, version, thumb, missing }
}

/** Runs `work` if no tab has the project open. Kept short, as it stops the project from opening. */
const whileClosed = (id: string, work: () => Promise<boolean>) =>
  navigator.locks.request(projectLock(id), { ifAvailable: true }, async (lock) => !!lock && (await work()))

const isOpen = (id: string) => navigator.locks.request(projectLock(id), { ifAvailable: true }, async (lock) => !lock)

/** Brings in the cloud's changes. Where both sides changed a page, both versions are kept. */
async function receive(id: string, userId: string, project: Project | undefined, entry: SyncEntry | undefined, remote: RemoteProject) {
  const known = entry ?? newEntry(id, userId)
  const plan = planMerge(project, known, remote)
  const fetched = new Map<string, Fetched>()
  const copies = new Map<string, string>()
  for (const pageId of plan.fetch) {
    const here = project?.pages.some((p) => p.id === pageId) ? await loadPage(pageId) : undefined
    const page = await fetchPage(id, pageId, here?.files ?? {})
    fetched.set(pageId, page)
    if (here && known.dirtyPages[pageId] && !sameDrawing(here, page)) copies.set(pageId, crypto.randomUUID())
  }

  return whileClosed(id, async () => {
    const tx = (await dbPromise).transaction(['projects', 'scenes', 'files', 'thumbs', 'sync', 'versions'], 'readwrite')
    const [projects, scenes, files, thumbs, sync] = [
      tx.objectStore('projects'), tx.objectStore('scenes'), tx.objectStore('files'), tx.objectStore('thumbs'), tx.objectStore('sync'),
    ]
    // If anything here changed since we looked, leave it for the next round.
    const unchanged =
      JSON.stringify(await projects.get(id)) === JSON.stringify(project) && JSON.stringify(await sync.get(id)) === JSON.stringify(entry)
    if (!unchanged) {
      await tx.done
      return false
    }

    const pages = []
    const pageVersions: Record<string, number> = {}
    const dirtyPages: Record<string, string> = {}
    const uploaded = new Set(known.files)
    const inCloud = new Set(remote.pages.map((p) => p.id))
    for (const meta of plan.pages) {
      pages.push(meta)
      const page = fetched.get(meta.id)
      if (!page) {
        pageVersions[meta.id] = inCloud.has(meta.id) ? (known.pageVersions[meta.id] ?? 0) : 0
        if (known.dirtyPages[meta.id]) dirtyPages[meta.id] = known.dirtyPages[meta.id]
        continue
      }
      const copyId = copies.get(meta.id)
      if (copyId) {
        pages.push({ id: copyId, name: `${meta.name} (from this device)` })
        dirtyPages[copyId] = crypto.randomUUID()
        const scene = await scenes.get(meta.id)
        if (scene) scenes.put(scene, copyId)
        const thumb = await thumbs.get(meta.id)
        if (thumb) thumbs.put(thumb, copyId)
        for (const file of await files.getAll(filesOf(meta.id))) files.put(file, [copyId, file.id])
      }
      if (project) await keepVersion(tx, project, meta.id)
      scenes.put({ elements: page.elements, view: page.view, savedAt: Date.parse(remote.updated_at) }, meta.id)
      for (const file of Object.values(page.files)) {
        files.put(file, [meta.id, file.id])
        uploaded.add(file.id)
      }
      await dropUnusedFiles(tx, meta.id)
      for (const missing of page.missing) uploaded.delete(missing)
      if (page.thumb) thumbs.put(page.thumb, meta.id)
      else thumbs.delete(meta.id)
      pageVersions[meta.id] = page.version
    }
    const kept = new Set(pages.map((p) => p.id))
    for (const { id: gone } of project?.pages ?? []) {
      if (kept.has(gone)) continue
      if (project) await keepVersion(tx, project, gone)
      scenes.delete(gone)
      thumbs.delete(gone)
      await dropUnusedFiles(tx, gone)
    }

    const changed =
      cloudName(plan.name) !== remote.name ||
      cloudFolder(plan.folder) !== (remote.folder ?? cloudFolder(plan.folder)) ||
      JSON.stringify(cloudPages(pages)) !== JSON.stringify(cloudPages(remote.pages))
    projects.put({
      id,
      name: plan.name,
      folder: plan.folder,
      createdAt: project?.createdAt ?? Date.parse(remote.created_at),
      updatedAt: Math.max(Date.parse(remote.updated_at), changed || Object.keys(dirtyPages).length ? (project?.updatedAt ?? 0) : 0),
      pages,
    })
    sync.put({
      id, userId, version: remote.version, base: { name: remote.name, folder: remote.folder, pages: cloudPages(remote.pages) },
      pageVersions, dirtyPages, files: [...uploaded],
      ...(changed && { metaDirty: crypto.randomUUID() }),
    })
    await tx.done
    return true
  })
}

/** Removes a project that was deleted elsewhere. */
const removeHere = (id: string, project: Project, entry: SyncEntry) =>
  whileClosed(id, async () => {
    const tx = (await dbPromise).transaction(['projects', 'scenes', 'files', 'thumbs', 'sync', 'versions'], 'readwrite')
    const unchanged =
      JSON.stringify(await tx.objectStore('projects').get(id)) === JSON.stringify(project) &&
      JSON.stringify(await tx.objectStore('sync').get(id)) === JSON.stringify(entry)
    if (unchanged) {
      await wipePages(tx, project)
      tx.objectStore('projects').delete(id)
      tx.objectStore('sync').delete(id)
    }
    await tx.done
    return unchanged
  })

// ---- One project at a time

/** Returns whether the project is left waiting to be combined. */
async function syncProject(id: string, userId: string, listed: RemoteProject | undefined): Promise<boolean> {
  let remote = listed
  for (let round = 0; round < 4; round++) {
    checkpoint()
    let { project, entry } = await read(id)
    // Left here by someone else who uses this browser.
    if (entry && entry.userId !== userId) return false

    if (entry?.deleted) {
      if (remote && matches(entry, remote)) {
        await api.deleteProject(id).catch((e) => {
          if (!isStatus(e, 404)) throw e
        })
        remote = undefined
      }
      // If it changed elsewhere since, it comes back instead, so that work isn't lost.
      await (await dbPromise).delete('sync', id)
      entry = undefined
      project = undefined
    }
    if (entry && !project) {
      await (await dbPromise).delete('sync', id)
      entry = undefined
    }
    if (!project && !remote) return false

    if (project && !entry) {
      await track(id, undefined, (p) => allDirty(newEntry(id, userId), p))
      ;({ project, entry } = await read(id))
      if (!project || !entry) return false
    }

    if (project && entry && entry.version && !remote) {
      const changedHere = entry.metaDirty || Object.keys(entry.dirtyPages).length
      if (!changedHere) return !(await removeHere(id, project, entry))
      // Deleted elsewhere, but changed here since: put it back.
      await track(id, entry, (p) => allDirty(newEntry(id, userId), p))
    }

    const open = await isOpen(id)
    if (remote && !(entry && matches(entry, remote)) && !open) {
      if (await receive(id, userId, project, entry, remote)) {
        await push(id)
        return false
      }
    } else {
      try {
        await push(id)
        // Pages changed elsewhere can't be swapped while the project is open.
        const now = await read(id)
        const behind = remote?.pages.some((p) => p.version > (now.entry?.pageVersions[p.id] ?? 0))
        return open && !!remote && (remote.version > (now.entry?.version ?? 0) || !!behind)
      } catch (error) {
        if (!(error instanceof Conflict)) throw error
        if (open) return true
      }
    }
    remote = await api.getProject(id).catch((e) => {
      if (isStatus(e, 404)) return undefined
      throw e
    })
  }
  return true
}

// ---- When to sync

const syncLock = <T>(options: LockOptions, work: (lock: Lock | null) => Promise<T>) =>
  navigator.locks.request('archidraw-sync', options, work)

let timer: number | undefined
let dueAt = Infinity
let running = false
let again = false

/** Syncs after `delay` ms, or sooner if that was already planned. */
export function requestSync(delay = 0) {
  if (!state.user || !navigator.locks) return
  if (running) {
    again = true
    return
  }
  const due = Date.now() + delay
  if (due >= dueAt) return
  clearTimeout(timer)
  dueAt = due
  timer = window.setTimeout(() => {
    dueAt = Infinity
    void run()
  }, delay)
}

async function run() {
  if (running || !state.user) return
  running = true
  let retry = false
  try {
    // One tab at a time. If another is busy, look again shortly, as it may have missed our change.
    await syncLock({ ifAvailable: true }, async (lock) => {
      if (!lock) {
        again = true
        return
      }
      update({ phase: 'syncing', message: undefined })
      // Another tab may have switched accounts, so ask who we are first.
      const user = await api.me()
      checkpoint()
      update({ user })
      const remotes = new Map((await api.listProjects()).map((p) => [p.id, p]))
      update({ comments: Object.fromEntries([...remotes.values()].map((p) => [p.id, p.comments ?? 0])) })
      const db = await dbPromise
      const ids = new Set([...(await db.getAllKeys('projects')), ...(await db.getAllKeys('sync')), ...remotes.keys()])
      const waiting: string[] = []
      let message: string | undefined
      for (const id of ids) {
        try {
          if (await syncProject(id, user.id, remotes.get(id))) waiting.push(id)
        } catch (error) {
          // One project that can't be sent shouldn't hold up the others.
          if (!(error instanceof ApiError) || error.status === 401) {
            if (!(error instanceof Conflict)) throw error
            waiting.push(id)
          } else message ??= error.message
        }
      }
      update({ phase: message ? 'error' : 'idle', message, waiting })
    })
  } catch (error) {
    if (error instanceof Stopped) update({ phase: 'idle' })
    else if (isStatus(error, 401)) update({ user: null, phase: 'idle', waiting: [], message: 'Please log in again.' })
    else {
      if (!(error instanceof Unreachable)) console.warn('Sync failed', error)
      update({ phase: 'offline' })
      retry = true
    }
  } finally {
    running = false
    update({ runs: state.runs + 1 })
    if (retry) requestSync(RETRY_DELAY)
    else if (again) requestSync(EDIT_DELAY)
    again = false
  }
}

async function changeUser(change: () => Promise<User | null>) {
  if (!navigator.locks) throw new Error('This browser is too old to keep projects in an account.')
  stopping++
  try {
    await syncLock({}, async () => {
      const user = await change()
      update({ user, phase: 'idle', message: undefined, waiting: [], comments: {} })
    })
  } finally {
    stopping--
  }
  requestSync()
}

export const login = (email: string, password: string) => changeUser(() => api.login(email, password))
export const signup = (name: string, email: string, password: string) => changeUser(() => api.signup(name, email, password))
export const resetPassword = (token: string, password: string) => changeUser(() => api.reset(token, password))
export const sendConfirmation = async (email?: string) => update({ user: await api.sendConfirmation(email) })
export const logout = () => changeUser(() => api.logout().then(() => null))

/** Projects stay in this browser, as if they had never been in an account. */
export const deleteAccount = (password: string) =>
  changeUser(async () => {
    const userId = state.user?.id
    await api.deleteAccount(password)
    const tx = (await dbPromise).transaction('sync', 'readwrite')
    for (const entry of await tx.store.getAll()) if (entry.userId === userId) tx.store.delete(entry.id)
    await tx.done
    return null
  })

function nextRun() {
  const { runs } = state
  return new Promise<void>((resolve, reject) => {
    const stop = subscribe(() => {
      if (state.runs === runs) return
      stop()
      if (state.phase === 'offline') reject(new Unreachable())
      else resolve()
    })
    requestSync()
  })
}

/** For work on the cloud's copy of a project. If there is none yet, sends it first. */
export async function onceInCloud<T>(work: () => Promise<T>): Promise<T> {
  for (let tries = 0; tries < 3; tries++) {
    try {
      return await work()
    } catch (error) {
      if (!isStatus(error, 404)) throw error
    }
    await nextRun()
  }
  throw new Error(state.message ?? "This project isn't in your account yet. Please try again in a minute.")
}

/** Begins listening for reasons to sync. Returns a function that stops it. */
export function startSync() {
  const onChange = () => requestSync(EDIT_DELAY)
  const onOnline = () => requestSync()
  const onVisible = () => {
    if (document.visibilityState === 'visible') requestSync()
  }
  const onStorage = (event: StorageEvent) => {
    // Logged in or out in another tab.
    if (event.key !== USER_KEY) return
    state = { ...state, user: rememberedUser() }
    update({})
    requestSync()
  }
  localChanges.addEventListener('change', onChange)
  addEventListener('online', onOnline)
  addEventListener('storage', onStorage)
  document.addEventListener('visibilitychange', onVisible)
  requestSync()
  return () => {
    localChanges.removeEventListener('change', onChange)
    removeEventListener('online', onOnline)
    removeEventListener('storage', onStorage)
    document.removeEventListener('visibilitychange', onVisible)
  }
}
