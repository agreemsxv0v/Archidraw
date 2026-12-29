import { expect, test } from 'vitest'
import { drawTraces, layTraces, seeded, seedOf } from './circuit'

const lay = (seed: number) => layTraces(50, 30, 20, seeded(seed))

test('lines stay on the grid, move one dot at a time and never share a dot', () => {
  for (let seed = 0; seed < 50; seed++) {
    const traces = lay(seed)
    expect(traces.length).toBeGreaterThan(8)
    const dots = traces.flat().map(String)
    expect(new Set(dots).size).toBe(dots.length)
    for (const trace of traces) {
      expect(trace.length).toBeGreaterThanOrEqual(6)
      trace.forEach(([x, y], i) => {
        expect(x >= 0 && x < 50 && y >= 0 && y < 30).toBe(true)
        if (i) expect(Math.max(Math.abs(x - trace[i - 1][0]), Math.abs(y - trace[i - 1][1]))).toBe(1)
      })
    }
  }
})

test('the same project always gets the same pattern', () => {
  expect(lay(seedOf('a'))).toEqual(lay(seedOf('a')))
  expect(lay(seedOf('a'))).not.toEqual(lay(seedOf('b')))
})

test('a tiny space gives no lines instead of hanging', () => {
  expect(layTraces(1, 1, 5, seeded(1))).toEqual([])
  expect(drawTraces([], 24)).toEqual({ lines: '', ends: '' })
})
