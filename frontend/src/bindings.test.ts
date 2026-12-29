import type { ExcalidrawArrowElement, ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { expect, test } from 'vitest'
import { rejoin, remember, touchedBox } from './bindings'

const make = (id: string, x: number, more = {}) =>
  ({ id, type: 'rectangle', x, y: 0, width: 100, height: 60, angle: 0, groupIds: [], boundElements: [{ id: 'ab', type: 'arrow' }], isDeleted: false, locked: false, version: 1, ...more }) as unknown as ExcalidrawElement
const arrow = (from?: string, to?: string, more = {}) =>
  make('ab', 106, {
    type: 'arrow', y: 30, points: [[0, 0], [188, 0]], boundElements: null,
    startBinding: from ? { elementId: from, focus: 0.1, gap: 6 } : null, endBinding: to ? { elementId: to, focus: 0.2, gap: 6 } : null, ...more,
  })
const ends = (elements: ExcalidrawElement[] | undefined) => {
  const el = elements?.find((e) => e.id === 'ab') as ExcalidrawArrowElement
  return [el?.startBinding?.elementId, el?.endBinding?.elementId]
}
const start = [make('a', 0), make('b', 300), arrow('a', 'b')]
const known = remember(start)

test('nothing changes while arrows are joined', () => expect(rejoin(start, known)).toBeUndefined())

test('boxes and arrows that moved together stay joined', () => {
  const moved = [make('a', 50, { boundElements: [] }), make('b', 350, { boundElements: [] }), arrow(undefined, undefined, { x: 157 })]
  const fixed = rejoin(moved, known)
  expect(ends(fixed)).toEqual(['a', 'b'])
  expect(fixed!.map((el) => el.boundElements)).toEqual([[{ id: 'ab', type: 'arrow' }], [{ id: 'ab', type: 'arrow' }], null])
  expect(rejoin(fixed!, remember(fixed!))).toBeUndefined()
})

test('an end that was pulled away, or whose box is gone, stays loose', () => {
  expect(rejoin([make('a', 0), make('b', 300), arrow('a', undefined, { points: [[0, 0], [140, 0]] })], known)).toBeUndefined()
  expect(rejoin([make('a', 0), make('b', 300, { isDeleted: true }), arrow('a')], known)).toBeUndefined()
})

test('an arrow joined to an icon joins the box around it', () => {
  const group = { groupIds: ['g'] }
  const elements = [make('a', 0), make('b', 300, { ...group, boundElements: [] }), make('icon', 330, { ...group, type: 'image', y: 10, width: 40, height: 30 }), arrow('a', 'icon')]
  const fixed = rejoin(elements, new Map())
  expect(ends(fixed)).toEqual(['a', 'b'])
  expect(fixed!.find((el) => el.id === 'icon')!.boundElements).toEqual([])
  // A picture by itself is fine to join.
  expect(rejoin([make('a', 0), make('icon', 300, { type: 'image' }), arrow('a', 'icon')], new Map())).toBeUndefined()
})

test('loose ends find the box they touch', () => {
  const touch = (x: number, more = {}) => touchedBox(arrow(undefined, undefined, { x }) as ExcalidrawArrowElement, 'endBinding', new Map([['b', make('b', 300, more)]]))?.id
  expect([touch(106), touch(60), touch(106, { locked: true }), touch(160)]).toEqual(['b', undefined, undefined, undefined])
})
