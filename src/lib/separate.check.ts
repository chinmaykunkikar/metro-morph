import { separate, type Run } from './separate.ts'

// Local rather than node:assert, so the file needs no ambient node types and stops
// showing up as a type error in a project that does not depend on them.
const assert = {
  ok(value: unknown, message: string) {
    if (!value) throw new Error(message)
  },
  equal(actual: unknown, expected: unknown, message: string) {
    if (actual !== expected) throw new Error(`${message} (got ${String(actual)}, want ${String(expected)})`)
  },
  same(actual: number[], expected: number[], message: string) {
    if (actual.length !== expected.length || actual.some((value, i) => Math.abs(value - expected[i]) > 1e-9)) {
      throw new Error(`${message} (got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)})`)
    }
  },
  different(actual: number[], expected: number[], message: string) {
    if (actual.length === expected.length && actual.every((value, i) => Math.abs(value - expected[i]) <= 1e-9)) {
      throw new Error(message)
    }
  },
}

const GAP = 14
const CLEARANCE = 9

function angles(points: number[]) {
  const out: number[] = []
  for (let i = 2; i < points.length; i += 2) {
    const dx = points[i] - points[i - 2]
    const dy = points[i + 1] - points[i - 1]
    if (Math.hypot(dx, dy) < 1e-9) continue
    out.push(Number((((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 180).toFixed(4)))
  }
  return out
}

const octilinear = (points: number[]) =>
  angles(points).every((angle) => [0, 45, 90, 135].some((step) => Math.abs(angle - step) < 1e-6))

// Two vertical runs on the same column, overlapping for 300 units.
const senior: Run = { line: 'senior', points: [0, 0, 0, 400] }
const junior: Run = { line: 'junior', points: [0, 50, 0, 350] }

const { runs, moved, stuck } = separate([senior, junior], CLEARANCE, GAP)
assert.equal(moved, 1, `expected one run to move, got ${moved}`)
assert.equal(stuck, 0, `expected nothing stuck, got ${stuck}`)
assert.same(runs[0], senior.points, 'the senior run must not move')

const shifted = runs[1]
assert.different(shifted, junior.points, 'the junior run must have moved')
assert.same(
  [shifted[0], shifted[1]],
  [junior.points[0], junior.points[1]],
  'the first vertex must stay put so the run stays welded to its neighbour',
)
assert.same(
  [shifted[shifted.length - 2], shifted[shifted.length - 1]],
  [junior.points[2], junior.points[3]],
  'the last vertex must stay put',
)
assert.ok(octilinear(shifted), `every segment must stay octilinear, got ${angles(shifted)}`)

const middle = shifted.slice(2, shifted.length - 2)
assert.ok(
  middle.length >= 4 && Math.abs(Math.abs(middle[0]) - GAP) < 1e-9,
  `the middle must step aside by one gap, got x=${middle[0]}`,
)

// A span too short to hold a transition at each end is left alone, not mangled.
const cramped = separate([senior, { line: 'junior', points: [0, 100, 0, 110] }], CLEARANCE, GAP)
assert.equal(cramped.moved, 0, 'expected cramped.moved to be 0')
assert.equal(cramped.stuck, 1, 'expected cramped.stuck to be 1')
assert.same(cramped.runs[1], [0, 100, 0, 110], 'a cramped span must be left untouched')

// Runs of one line may share track: a branch is not a collision.
const branch = separate(
  [{ line: 'same', points: [0, 0, 0, 400] }, { line: 'same', points: [0, 50, 0, 350] }],
  CLEARANCE,
  GAP,
)
assert.equal(branch.moved, 0, 'runs of the same line must not be pulled apart')

// Adjacent spans: a vertical burial running straight into a horizontal one at a
// corner. The vertex-walking version jumped past the second span's start index and
// dropped its displacement silently, and adjacent spans are the normal case because
// a corner is exactly what ends one. The elbow is the shortest run here so that
// seniority makes it the one that moves.
const elbow: Run = { line: 'elbow', points: [0, 60, 0, 400, 340, 400] }
const walls: Run[] = [
  { line: 'wall-v', points: [0, -2000, 0, 400] },
  { line: 'wall-h', points: [0, 400, 2000, 400] },
]
const both = separate([...walls, elbow], CLEARANCE, GAP)
const drawn = both.runs[2]
assert.equal(both.moved, 2, `both spans of the elbow must move, got ${both.moved}`)
assert.same(both.runs[0], walls[0].points, 'the senior walls must not move')
assert.same(both.runs[1], walls[1].points, 'the senior walls must not move')
assert.ok(octilinear(drawn), `elbow must stay octilinear, got ${angles(drawn)}`)
assert.same([drawn[0], drawn[1]], [0, 60], 'elbow start must stay put')
assert.same(
  [drawn[drawn.length - 2], drawn[drawn.length - 1]],
  [340, 400],
  'elbow end must stay put',
)
// The vertical span leaves the x=0 column and the horizontal span leaves y=400.
const interior = Array.from({ length: drawn.length / 2 - 2 }, (_, i) => [drawn[i * 2 + 2], drawn[i * 2 + 3]])
assert.ok(
  interior.some(([x, y]) => Math.abs(x) > 1e-9 && y < 400 - 1e-9),
  `the vertical span must leave the column, got ${JSON.stringify(interior)}`,
)
assert.ok(
  interior.some(([x, y]) => Math.abs(y - 400) > 1e-9 && x > 1e-9),
  `the horizontal span must leave the row, got ${JSON.stringify(interior)}`,
)

// Every run stays a single connected polyline: this is what the reverted per-edge
// version broke, leaving floating stubs with round caps where joins came apart.
for (const points of [runs[1], drawn]) {
  assert.equal(points.length % 2, 0, 'points must be pairs')
  for (let i = 2; i < points.length; i += 2) {
    const step = Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1])
    assert.ok(step > 1e-9, 'consecutive vertices must not coincide')
  }
}

console.log('separate: all checks passed')
