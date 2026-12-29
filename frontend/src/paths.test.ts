import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { expect, test } from 'vitest'
import { sameDrawing } from './merge'
import { movePath, readPaths, samePaths, usablePaths, type SavedPath } from './paths'

const path = (id: string, box = 'a', to?: string): SavedPath => ({ id, name: `Path ${id}`, pick: { box, ...(to && { to }) } })

test('damaged paths are left out', () => {
  expect(readPaths(undefined)).toEqual([])
  expect(readPaths([null, 5, {}, { id: 'x', name: 'X' }, { id: 'x', name: '', pick: { box: 'a' } }, { id: 'x', name: 'X', pick: { box: 7 } }])).toEqual([])
  expect(readPaths([path('1'), path('1'), { ...path('2', 'a', 'b'), extra: 1 }, { id: '3', name: 'n'.repeat(99), pick: { arrow: 'z', box: 'a' } }])).toEqual([
    path('1'), path('2', 'a', 'b'), { id: '3', name: 'n'.repeat(60), pick: { arrow: 'z' } },
  ])
  expect(readPaths(Array.from({ length: 80 }, (_, i) => path(String(i))))).toHaveLength(50)
})

test('changed paths count as a change of the page', () => {
  expect(samePaths(undefined, [])).toBe(true)
  expect(samePaths([path('1')], [{ pick: { box: 'a' }, name: 'Path 1', id: '1' }])).toBe(true)
  expect(samePaths([path('1')], [{ ...path('1'), name: 'New' }])).toBe(false)
  expect(sameDrawing({ elements: [], view: {} }, { elements: [], view: { paths: [path('1')] } })).toBe(false)
  expect(sameDrawing({ elements: [], view: { scrollX: 1 } }, { elements: [], view: undefined })).toBe(true)
})

test('paths of deleted boxes are hidden', () => {
  const elements = [{ id: 'a' }, { id: 'b', isDeleted: true }] as ExcalidrawElement[]
  expect(usablePaths([path('1'), path('2', 'a', 'b'), path('3', 'b')], elements).map((p) => p.id)).toEqual(['1'])
})

test('paths move past hidden ones', () => {
  const [a, b, c] = [path('1'), path('2'), path('3')]
  const ids = (paths: SavedPath[]) => paths.map((p) => p.id).join('')
  expect(ids(movePath([a, b, c], [a, c], '1', 1))).toBe('231')
  expect(ids(movePath([a, b, c], [a, c], '3', -1))).toBe('312')
  expect(ids(movePath([a, b, c], [a, c], '3', 1))).toBe('123')
})
