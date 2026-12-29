/** Points of a dot grid, in order. Neighbours are one step apart, straight or diagonal. */
export type Trace = [x: number, y: number][]

const TURNS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]]

/** Random numbers that are the same every time for the same seed. */
export function seeded(seed: number) {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}

export const seedOf = (text: string) => [...text].reduce((sum, c) => (Math.imul(sum, 31) + c.charCodeAt(0)) | 0, 7)

/** Lines like those on a circuit board: they join the dots, bend gently, and never touch each other. */
export function layTraces(cols: number, rows: number, count: number, random: () => number, longest = 26): Trace[] {
  const taken = new Set<number>()
  const key = (x: number, y: number) => y * cols + x
  const free = (x: number, y: number) => x >= 0 && y >= 0 && x < cols && y < rows && !taken.has(key(x, y))
  const shortest = Math.min(6, longest)
  const traces: Trace[] = []
  for (let tries = 0; traces.length < count && tries < count * 8; tries++) {
    let x = Math.floor(random() * cols)
    let y = Math.floor(random() * rows)
    if (!free(x, y)) continue
    let way = Math.floor(random() * 4) * 2
    const trace: Trace = [[x, y]]
    const own = [key(x, y)]
    taken.add(own[0])
    const length = shortest + Math.floor(random() * (longest - shortest))
    while (trace.length < length) {
      const bend = random() < 0.22 ? (random() < 0.5 ? 1 : 7) : 0
      const next = [bend, 0, 1, 7].map((turn) => (way + turn) % 8).find((w) => {
        const [dx, dy] = TURNS[w]
        // A diagonal must not slip between two dots of another line.
        return free(x + dx, y + dy) && !(dx && dy && taken.has(key(x + dx, y)) && taken.has(key(x, y + dy)))
      })
      if (next === undefined) break
      way = next
      x += TURNS[way][0]
      y += TURNS[way][1]
      trace.push([x, y])
      own.push(key(x, y))
      taken.add(key(x, y))
    }
    if (trace.length >= shortest) traces.push(trace)
    else for (const cell of own) taken.delete(cell)
  }
  return traces
}

/** The lines, and the rings at their ends, as SVG paths. */
export function drawTraces(traces: Trace[], step: number) {
  const at = ([x, y]: Trace[number]) => `${(x + 0.5) * step} ${(y + 0.5) * step}`
  const ring = (point: Trace[number]) => `M${at(point)}m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0`
  return {
    lines: traces.map((trace) => `M${trace.map(at).join('L')}`).join(''),
    ends: traces.map((trace) => ring(trace[0]) + ring(trace.at(-1)!)).join(''),
  }
}
