// Works out how a project here and its copy in the cloud fit together. No storage or network here.
import type { RemoteProject } from './api'
import type { PageContent, PageMeta, Project, SyncEntry } from './db'
import { samePaths } from './paths'

/** Names as the server accepts them. */
export const cloudName = (name: string) => [...name.replaceAll('\0', '').trim()].slice(0, 120).join('').trim() || 'Untitled'

export const cloudFolder = (folder: string | undefined) => [...(folder ?? '').replaceAll('\0', '').trim()].slice(0, 60).join('').trim()

export const cloudPages = (pages: PageMeta[]) => pages.map(({ id, name }) => ({ id, name: cloudName(name) }))

/** Whether two versions of a page show the same thing. Where it is scrolled to doesn't count. */
export const sameDrawing = (a: Pick<PageContent, 'elements' | 'view'>, b: Pick<PageContent, 'elements' | 'view'>) =>
  (a.view?.viewBackgroundColor ?? null) === (b.view?.viewBackgroundColor ?? null) &&
  samePaths(a.view?.paths, b.view?.paths) &&
  JSON.stringify(a.elements) === JSON.stringify(b.elements)

export const matches = (entry: SyncEntry, remote: RemoteProject) =>
  entry.version === remote.version && remote.pages.every((p) => p.version === (entry.pageVersions[p.id] ?? 0))

export type Plan = {
  name: string
  folder?: string
  pages: PageMeta[]
  /** Pages whose drawing has to come from the cloud. */
  fetch: string[]
}

/** `entry` says what both sides last agreed on, so it shows which side changed something. */
export function planMerge(project: Project | undefined, entry: SyncEntry, remote: RemoteProject, restoreAll = false): Plan {
  const mine = new Map(project?.pages.map((p) => [p.id, p]))
  const base = new Map(entry.base.pages.map((p) => [p.id, p]))
  // A name changed here wins; otherwise the cloud's is newer.
  const pick = (here: string | undefined, before: string | undefined, there: string) =>
    here !== undefined && cloudName(here) !== before ? here : there

  const fetch: string[] = []
  const shared: PageMeta[] = []
  for (const { id, name, version } of remote.pages) {
    const known = entry.pageVersions[id] ?? 0
    const deletedHere = !mine.has(id) && base.has(id)
    // Deleting a page here doesn't delete work done on it elsewhere since.
    if (deletedHere && version === known && !restoreAll) continue
    if (!mine.has(id) || version !== known) fetch.push(id)
    shared.push({ id, name: pick(mine.get(id)?.name, base.get(id)?.name, name) })
  }

  // Pages only here: new ones, and ones deleted elsewhere that have changes here.
  const inCloud = new Set(remote.pages.map((p) => p.id))
  const extra = new Set(
    project?.pages.filter((p) => !inCloud.has(p.id) && (!base.has(p.id) || entry.dirtyPages[p.id])).map((p) => p.id),
  )

  let pages: PageMeta[]
  if (project && remote.version === entry.version) {
    // Only this side touched the page list, so its order stands.
    const byId = new Map(shared.map((p) => [p.id, p]))
    pages = project.pages.flatMap((p) => byId.get(p.id) ?? (extra.has(p.id) ? [p] : []))
    pages.push(...shared.filter((p) => !mine.has(p.id)))
  } else {
    pages = [...shared]
    let previous = -1
    for (const page of project?.pages ?? []) {
      if (extra.has(page.id)) pages.splice(previous + 1, 0, page)
      const at = pages.findIndex((p) => p.id === page.id)
      if (at >= 0) previous = at
    }
  }
  // Each side deleted what the other kept. A project needs a page, so bring them back.
  if (!pages.length && !restoreAll) return planMerge(project, entry, remote, true)
  // Missing from the cloud while its server is older than this app.
  const folderThere = remote.folder ?? entry.base.folder ?? ''
  const folderHere = cloudFolder(project?.folder)
  const folder = project && folderHere !== (entry.base.folder ?? '') ? folderHere : folderThere
  return { folder: folder || undefined, name: pick(project?.name, entry.base.name, remote.name), pages, fetch }
}
