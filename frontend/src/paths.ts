// Paths someone saved to light up again: they are kept with the page's view settings, so they sync and are shared with it.
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { Picked } from './flow'

export type SavedPath = { id: string; name: string; pick: Picked }

export const MAX_PATHS = 50
export const MAX_PATH_NAME = 60

/** Only what makes sense, as this may come from a file or from someone else. */
export function readPaths(raw: unknown): SavedPath[] {
  if (!Array.isArray(raw)) return []
  const text = (value: unknown) => typeof value === 'string' && value !== ''
  const seen = new Set<string>()
  return raw.flatMap((path) => {
    const { id, name, pick } = path ?? {}
    if (!text(id) || !text(name) || seen.has(id) || !(text(pick?.box) || text(pick?.arrow))) return []
    seen.add(id)
    const clean: Picked = text(pick.arrow) ? { arrow: pick.arrow } : { box: pick.box, ...(text(pick.to) && { to: pick.to }) }
    return [{ id, name: name.slice(0, MAX_PATH_NAME), pick: clean }]
  }).slice(0, MAX_PATHS)
}

const parts = (paths: SavedPath[] | undefined) =>
  JSON.stringify((paths ?? []).map(({ id, name, pick }) => [id, name, 'arrow' in pick ? [pick.arrow] : [pick.box, pick.to ?? '']]))
export const samePaths = (a: SavedPath[] | undefined, b: SavedPath[] | undefined) => parts(a) === parts(b)

/** Those whose boxes are still there. The others come back if the boxes do, such as with undo. */
export function usablePaths(paths: SavedPath[], elements: readonly ExcalidrawElement[]) {
  const here = new Set(elements.filter((el) => !el.isDeleted).map((el) => el.id))
  return paths.filter(({ pick }) => ('arrow' in pick ? here.has(pick.arrow) : here.has(pick.box) && (!pick.to || here.has(pick.to))))
}

/** Moves a path one place among the `shown` ones, past any hidden ones between. */
export function movePath(paths: SavedPath[], shown: SavedPath[], id: string, by: 1 | -1) {
  const other = shown[shown.findIndex((p) => p.id === id) + by]
  const path = paths.find((p) => p.id === id)
  if (!other || !path) return paths
  const rest = paths.filter((p) => p !== path)
  return rest.toSpliced(rest.indexOf(other) + (by > 0 ? 1 : 0), 0, path)
}
