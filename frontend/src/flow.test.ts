import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { expect, test } from 'vitest'
import { pathOf, planFlow, spot } from './flow'

const box = (id: string, x: number, y = 0) => ({ id, type: 'rectangle', x, y, width: 100, height: 60, isDeleted: false }) as unknown as ExcalidrawElement
const arrow = (from?: string, to?: string, more = {}) =>
  ({
    id: `${from}-${to}`, type: 'arrow', x: 0, y: 0, points: [[0, 0], [280, 0]], angle: 0, isDeleted: false, startArrowhead: null, endArrowhead: 'arrow',
    startBinding: from ? { elementId: from } : null, endBinding: to ? { elementId: to } : null, ...more,
  }) as unknown as ExcalidrawElement & { type: 'arrow' }
const order = (elements: ExcalidrawElement[]) => planFlow(elements).glows.toSorted((a, b) => a.at - b.at).map((g) => g.box.id).join('')

test('lights go box by box, whatever order the arrows were drawn in', () => {
  expect(order([box('a', 0), box('b', 1), box('c', 2), arrow('b', 'c'), arrow('a', 'b')])).toBe('abc')
  const [first, second] = planFlow([box('a', 0), box('b', 1), box('c', 2), arrow('a', 'b'), arrow('b', 'c')]).trips
  expect(second.start).toBeGreaterThan(first.start + first.duration)
})

test('the arrowhead decides the direction', () => {
  const turned = { startArrowhead: 'arrow', endArrowhead: null }
  expect(order([box('a', 0), box('b', 1), arrow('a', 'b', turned)])).toBe('ba')
  expect(planFlow([box('a', 0), box('b', 1), arrow('a', 'b', turned)]).trips[0].path[0]).toEqual([280, 0])
})

test('arrows with two heads get an answer', () => {
  const both = { startArrowhead: 'arrow' }
  expect(order([box('a', 0), box('b', 1), arrow('a', 'b', both)])).toBe('aba')
  // Also when the light reaches them from their far end.
  expect(order([box('a', 0), box('b', 1), box('c', 2), arrow('c', 'a', both), arrow('b', 'a')])).toContain('b')
  expect(planFlow([box('a', 0), box('b', 1), box('c', 2), arrow('c', 'a', both), arrow('b', 'a')]).trips).toHaveLength(3)
})

test('circles end, and every arrow gets a light', () => {
  expect(order([box('c', 200), box('a', 0), box('b', 100), arrow('c', 'a'), arrow('b', 'c'), arrow('a', 'b')])).toBe('abca')
  expect(planFlow([box('a', 0), arrow('a', 'a')]).trips).toHaveLength(1)
  expect(planFlow([box('a', 0), box('b', 9), box('x', 0), arrow('a', 'b'), arrow('b', 'a'), arrow('x'), arrow(), arrow(undefined, 'a'), arrow('gone', 'b')]).trips).toHaveLength(6)
})

test('deleted arrows, lines and empty pages give nothing', () => {
  expect(planFlow([]).trips).toEqual([])
  expect(planFlow([box('a', 0), arrow('a', undefined, { isDeleted: true })]).trips).toEqual([])
  expect(planFlow([arrow(undefined, undefined, { points: [[0, 0], [0, 0]] })]).trips).toEqual([])
})

test('paths follow curves and turned arrows', () => {
  const curved = pathOf(arrow('a', 'b', { roundness: { type: 2 }, points: [[0, 0], [100, 100], [200, 0]] }) as never)
  expect(curved.length).toBe(33)
  expect(curved[16]).toEqual([100, 100])
  const turned = pathOf(arrow('a', 'b', { angle: Math.PI / 2, points: [[0, 0], [100, 0]] }) as never)
  expect(turned[0][0]).toBeCloseTo(50)
  expect(turned[0][1]).toBeCloseTo(-50)
  expect(spot({ path: [[0, 0], [10, 0], [10, 10]], reach: [0, 10, 20] }, 15)).toEqual([10, 5])
})
