import { expect, test } from 'vitest'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { outdated, worthKeeping } from './history'

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const now = 1000 * DAY
const shapes = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `${i}` }) as ExcalidrawElement)
const keep = (before: number, after: number, savedAgo: number, lastAgo?: number) =>
  worthKeeping(shapes(before), shapes(after), now - savedAgo * MINUTE, lastAgo === undefined ? undefined : now - lastAgo * MINUTE, now)

test('the first version is kept', () => expect(keep(3, 4, 0)).toBe(true))
test('small edits soon after are not', () => expect(keep(3, 4, 1, 5)).toBe(false))
test('one is kept for every ten minutes of drawing', () => expect(keep(3, 4, 0, 10)).toBe(true))
test('one is kept after a break', () => expect(keep(3, 4, 60, 62)).toBe(true))
test('a version is not kept twice', () => expect(keep(3, 4, 60, 60)).toBe(false))
test('one is kept before a big deletion', () => {
  expect(keep(8, 3, 0, 1)).toBe(true)
  expect(keep(2, 0, 0, 1)).toBe(true)
  expect(keep(8, 7, 0, 1)).toBe(false)
})
test('older versions are kept further apart', () => {
  const every10 = Array.from({ length: 40 * 144 }, (_, i) => now - i * 10 * MINUTE)
  const dropped = new Set(outdated(every10, now))
  const kept = every10.filter((at) => !dropped.has(at))
  expect(kept.filter((at) => now - at < 120 * MINUTE)).toHaveLength(12)
  expect(kept.length).toBeLessThan(70)
  expect(now - kept.at(-1)!).toBeLessThanOrEqual(30 * DAY)
  expect(outdated(kept, now)).toEqual([])
})
