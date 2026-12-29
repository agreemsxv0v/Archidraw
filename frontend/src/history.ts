// Which old versions of a page to keep.
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
/** At most one version for each stretch of drawing this long. */
const STRETCH = 10 * MINUTE
export const KEEP_DAYS = 30

type Drawing = readonly ExcalidrawElement[]

/**
 * Whether to keep the version saved at `savedAt`, now that `after` replaces it.
 * `last` is when the newest version already kept was saved.
 */
export function worthKeeping(before: Drawing, after: Drawing, savedAt: number, last: number | undefined, now: number) {
  if (last === undefined) return true
  if (savedAt === last) return false
  const remaining = new Set(after.map((el) => el.id))
  const removed = before.filter((el) => !remaining.has(el.id)).length
  return savedAt - last >= STRETCH || now - savedAt >= STRETCH || removed >= 5 || removed === before.length
}

/** Older versions are kept further apart: all for two hours, one an hour for a day, then one a day. */
export function outdated(times: number[], now: number) {
  const taken = new Set<string>()
  return [...times]
    .sort((a, b) => b - a)
    .filter((at) => {
      const age = now - at
      if (age < 2 * HOUR) return false
      if (age > KEEP_DAYS * DAY) return true
      const span = age < DAY ? HOUR : DAY
      const slot = `${span}:${Math.floor(at / span)}`
      if (taken.has(slot)) return true
      taken.add(slot)
      return false
    })
}
