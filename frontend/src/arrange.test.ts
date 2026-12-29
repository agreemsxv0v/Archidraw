import type { ExcalidrawArrowElement, ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { expect, test } from 'vitest'
import { arrange } from './arrange'

const make = (id: string, x: number, y: number, more = {}) =>
  ({ id, type: 'rectangle', x, y, width: 100, height: 60, angle: 0, groupIds: [], frameId: null, isDeleted: false, locked: false, version: 1, ...more }) as unknown as ExcalidrawElement
const arrow = (from: string | undefined, to: string | undefined, more = {}) =>
  make(`${from}-${to}`, 0, 0, {
    type: 'arrow', points: [[0, 0], [280, 0]], startArrowhead: null, endArrowhead: 'arrow', roundness: null, elbowed: false,
    startBinding: from ? { elementId: from, focus: 0.4, gap: 1 } : null, endBinding: to ? { elementId: to, focus: 0.4, gap: 1 } : null, ...more,
  })
const tidied = (elements: ExcalidrawElement[]) => {
  const result = arrange(elements)!
  return { result, get: (id: string) => result.find((el) => el.id === id)! as ExcalidrawArrowElement }
}
const apart = (a: ExcalidrawElement, b: ExcalidrawElement) =>
  a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y

test('boxes line up in the order of the arrows, without overlapping', () => {
  const messy = [make('c', 40, 10), make('a', 300, 20), make('b', 330, 35), make('d', 10, 0), arrow('a', 'b'), arrow('b', 'c'), arrow('b', 'd')]
  const { result, get } = tidied(messy)
  expect([get('a').x < get('b').x, get('b').x < get('c').x, get('c').x === get('d').x]).toEqual([true, true, true])
  const boxes = result.filter((el) => el.type === 'rectangle')
  for (const a of boxes) for (const b of boxes) if (a !== b) expect(apart(a, b)).toBe(true)
  // The arrow runs from edge to edge.
  const line = get('a-b')
  expect([line.x, line.x + line.points.at(-1)![0]]).toEqual([get('a').x + 106, get('b').x - 6])
  expect(line.startBinding).toEqual({ elementId: 'a', focus: 0, gap: 6 })
  expect(line.version).toBe(2)
  expect(messy[1].x).toBe(300)
})

test('it keeps running down if it ran down', () => {
  const { get } = tidied([make('a', 0, 0), make('b', 30, 400), arrow('a', 'b')])
  expect([get('a').x === get('b').x, get('a').y < get('b').y]).toEqual([true, true])
})

test('nothing to tidy', () => {
  expect(arrange([])).toBeUndefined()
  expect(arrange([make('a', 0, 0), arrow('a', undefined), arrow('a', 'a')])).toBeUndefined()
})

test('an icon, a name and an arrow label go along', () => {
  const all = [
    make('a', 500, 0, { groupIds: ['g'] }), make('icon', 520, 10, { type: 'image', width: 20, height: 20, groupIds: ['g'] }),
    make('name', 510, 40, { type: 'text', containerId: 'a', height: 15, groupIds: ['g'] }), make('b', 0, 0),
    arrow('a', 'b', { boundElements: [{ id: 'label', type: 'text' }] }), make('label', 0, 0, { type: 'text', containerId: 'a-b', width: 40, height: 20 }),
  ]
  const { get } = tidied(all)
  expect([get('icon').x - get('a').x, get('name').y - get('a').y]).toEqual([20, 40])
  const line = get('a-b')
  expect(get('label').x + 20).toBeCloseTo(line.x + line.points[1][0] / 2)
})

test('arrows drawn backwards, with two between the same boxes, and elbows stay joined', () => {
  const back = arrow('b', 'a', { startArrowhead: 'arrow', endArrowhead: null })
  const { get } = tidied([make('a', 0, 0), make('b', 90, 0), back, arrow('a', 'b')])
  expect(get('a').x < get('b').x).toBe(true)
  expect(get('b-a').x).toBeGreaterThan(get('b-a').x + get('b-a').points.at(-1)![0])
  expect(JSON.stringify(get('b-a').points)).not.toBe(JSON.stringify(get('a-b').points))
  const elbow = tidied([make('a', 0, 0), make('b', 200, 0), make('c', 200, 90), arrow('a', 'b', { elbowed: true }), arrow('a', 'c')]).get('a-b')
  expect(elbow.elbowed).toBe(true)
  expect(elbow.points.every((p, i) => !i || p[0] === elbow.points[i - 1][0] || p[1] === elbow.points[i - 1][1])).toBe(true)
  expect(elbow.startBinding).toMatchObject({ fixedPoint: [1.06, 0.5] })
})

test('a box around others is made to fit, and arrows to it work', () => {
  const { get } = tidied([
    make('big', 0, 0, { width: 600, height: 300 }), make('a', 10, 20), make('b', 400, 200), make('out', 900, 100), arrow('a', 'b'), arrow('big', 'out'),
  ])
  for (const id of ['a', 'b']) {
    expect(get(id).x).toBeGreaterThan(get('big').x)
    expect(get(id).y + 60).toBeLessThan(get('big').y + get('big').height)
  }
  expect(apart(get('big'), get('out'))).toBe(true)
})

test('locked things stay, notes follow, titles stay, and boxes without arrows go below', () => {
  const all = [
    make('back', 0, 0, { type: 'image', width: 2000, height: 2000, locked: true }), make('title', 0, -90, { type: 'text', height: 30 }),
    make('a', 700, 0), make('b', 100, 30), make('note', 700, 70, { type: 'text', height: 20 }), make('alone', 400, 10), arrow('a', 'b'),
  ]
  const { get } = tidied(all)
  expect([get('back').x, get('title').y, get('back').version]).toEqual([0, -90, 1])
  expect([get('note').x - get('a').x, get('note').y - get('a').y]).toEqual([0, 70])
  expect(get('alone').y).toBeGreaterThan(Math.max(get('a').y, get('b').y) + 60)
})

test('frames hold their boxes, and circles work', () => {
  const { get, result } = tidied([
    make('f', 0, 0, { type: 'frame', width: 500, height: 200 }), make('a', 10, 10, { frameId: 'f' }), make('b', 300, 10, { frameId: 'f' }), make('c', 700, 0),
    arrow('a', 'b'), arrow('b', 'c'), arrow('c', 'a'),
  ])
  expect(get('b').x + 100).toBeLessThan(get('f').x + get('f').width)
  expect(apart(get('f'), get('c'))).toBe(true)
  expect(result.every((el) => [el.x, el.y, el.width, el.height].every(Number.isFinite))).toBe(true)
})
