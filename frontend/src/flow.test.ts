import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { expect, test } from 'vitest'
import { pathOf, pickAt, planFlow, spot } from './flow'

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

const graph = [box('a', 0), box('b', 300), box('c', 600), box('d', 300, 300), box('e', 600, 300), arrow('a', 'b'), arrow('b', 'c'), arrow('a', 'd'), arrow('d', 'e', { startArrowhead: 'arrow' })]
const lit = (...args: Parameters<typeof planFlow>) => {
  const { focus, trips } = planFlow(...args)
  return [focus?.kind, focus?.shapes.map((el) => el.id).sort().join(''), trips.length, focus?.missed]
}

test('a picked box lights only what follows it', () => {
  expect(lit(graph, { box: 'b' })).toEqual(['from', 'bc', 1, false])
  expect(lit(graph, { box: 'a' })).toEqual(['from', 'abcde', 5, false])
  // Nothing leaves this one, so it shows what leads there.
  expect(lit(graph, { box: 'c' })).toEqual(['into', 'abc', 2, false])
  expect(planFlow(graph).focus).toBeUndefined()
  expect(planFlow(graph, { box: 'gone' }).trips).toHaveLength(5)
})

test('two picked boxes light only the way between them', () => {
  expect(lit(graph, { box: 'a', to: 'c' })).toEqual(['route', 'abc', 2, false])
  expect(lit(graph, { box: 'c', to: 'a' })).toEqual(['route', 'abc', 2, false])
  expect(lit([...graph, arrow('a', 'c')], { box: 'a', to: 'c' })).toEqual(['route', 'ac', 1, false])
  expect(lit(graph, { box: 'c', to: 'd' })).toEqual(['from', 'de', 2, true])
  // Back along an arrow with two heads.
  expect(lit([...graph, box('f', 0, 600), arrow('d', 'f')], { box: 'e', to: 'f' })).toEqual(['route', 'def', 3, false])
})

test('a picked arrow lights itself and what follows, and circles end', () => {
  expect(lit(graph, { arrow: 'a-b' })).toEqual(['arrow', 'abc', 2, false])
  const circle = [box('a', 0), box('b', 1), box('c', 2), arrow('a', 'b'), arrow('b', 'c'), arrow('c', 'a')]
  expect(lit(circle, { arrow: 'b-c' })).toEqual(['arrow', 'abc', 3, false])
  expect(planFlow(circle, { box: 'b' }).glows.toSorted((a, b) => a.at - b.at).map((g) => g.box.id).join('')).toBe('bcab')
  expect(planFlow([box('a', 0), arrow('a')], { box: 'a' }).trips).toHaveLength(1)
})

test('icons and names go with their box', () => {
  const grouped = [{ ...box('a', 0), groupIds: ['g'] }, { ...box('icon', 0, 70), type: 'image', groupIds: ['g'] }, { ...box('t', 0, 140), type: 'text', text: 'API\nserver', groupIds: ['g'] }] as unknown as ExcalidrawElement[]
  const all = [...grouped, box('b', 300), arrow('a', 'b')]
  expect(planFlow(all, { box: 'a' }).focus).toMatchObject({ names: ['API server'], shapes: [{ id: 'a' }, { id: 'icon' }, { id: 't' }, { id: 'b' }] })
  expect(pickAt(all, [50, 160], 5)).toEqual({ box: 'a' })
})

test('pointing finds boxes, arrows, or nothing', () => {
  const drawing = [box('a', 0), box('b', 280), box('lonely', 0, 500), arrow('a', 'b')]
  expect(pickAt(drawing, [50, 30], 5)).toEqual({ box: 'a' })
  expect(pickAt(drawing, [200, 3], 5)).toEqual({ arrow: 'a-b' })
  expect(pickAt(drawing, [330, 64], 5)).toEqual({ box: 'b' })
  expect(pickAt(drawing, [200, 200], 5)).toBeUndefined()
  expect(pickAt(drawing, [50, 520], 5)).toBeUndefined()
  // Inside a big box around them all.
  const around = { ...box('big', -50, -50), width: 900, height: 900 } as ExcalidrawElement
  const inside = [around, ...drawing, arrow('big')]
  expect(pickAt(inside, [200, 3], 5)).toEqual({ arrow: 'a-b' })
  expect(pickAt(inside, [50, 30], 5)).toEqual({ box: 'a' })
  expect(pickAt(inside, [200, 300], 5)).toEqual({ box: 'big' })
})
