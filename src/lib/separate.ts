export type Run = { line: string; points: number[] }

type Segment = { line: string; ax: number; ay: number; bx: number; by: number }
type Axis = 'h' | 'v'

const TOL = 1e-6
// Slots to try either side before giving up. Three bands out is already further
// than a reader will follow as "the same corridor".
const MAX_SLOTS = 3

function candidates(sides: [number, number][]) {
  const out: [number, number, number][] = []
  for (let step = 1; step <= MAX_SLOTS; step += 1) {
    for (const [nx, ny] of sides) out.push([nx, ny, step])
  }
  return out
}

/**
 * Pulls apart runs that lie on top of each other without sharing any track.
 *
 * BAND_GAP in layouts.ts only separates lines that share an edge. Two lines that
 * are topologically unrelated but were placed in the same grid column are not
 * separated at all, and since each band is drawn over a casing in the panel colour,
 * whichever draws last erases the other outright: on Mumbai the Central Line
 * vanished for its whole approach to Thane, and Line 3 for a fifth of its length
 * under Western.
 *
 * Two things keep this safe, both learned from the version that broke. It runs on
 * runs already joined by chain(), not on separate edges, so no endpoint can stop
 * coinciding with its neighbour's. And a displaced span keeps its own two end
 * vertices exactly where they were, so it stays welded to whatever came before and
 * after; only the middle steps aside, reached by a 45 degree transition at each end.
 */
export function separate(runs: Run[], clearance: number, gap: number) {
  const seniority = runs
    .map((run, index) => ({ run, index }))
    .sort((a, b) => extent(b.run.points) - extent(a.run.points) || a.run.line.localeCompare(b.run.line))

  const result = runs.map((run) => run.points)
  const placed: Segment[] = []
  let moved = 0
  let stuck = 0

  for (const { run, index } of seniority) {
    const shifted = displace(run, placed, clearance, gap)
    result[index] = shifted.points
    moved += shifted.moved
    stuck += shifted.stuck
    placed.push(...segments(run.line, shifted.points))
  }
  return { runs: result, moved, stuck }
}

function extent(points: number[]) {
  let total = 0
  for (let i = 2; i < points.length; i += 2) {
    total += Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1])
  }
  return total
}

function segments(line: string, points: number[]): Segment[] {
  const out: Segment[] = []
  for (let i = 2; i < points.length; i += 2) {
    out.push({ line, ax: points[i - 2], ay: points[i - 1], bx: points[i], by: points[i + 1] })
  }
  return out
}

function axisOf(segment: Segment): Axis | null {
  const dx = Math.abs(segment.bx - segment.ax)
  const dy = Math.abs(segment.by - segment.ay)
  if (dx > TOL && dy <= TOL) return 'h'
  if (dy > TOL && dx <= TOL) return 'v'
  return null
}

// Two runs collide when they are near enough to merge into one band, not only when
// they are exactly collinear. Testing for exact collinearity was the reason this
// missed most of what it was written for: a band is nine to thirteen layout units
// wide, so runs a couple of units apart read as one line and passed the test.
function overlapping(a: Segment, b: Segment, clearance: number) {
  const axis = axisOf(a)
  if (!axis || axis !== axisOf(b)) return false
  const [across, along] = axis === 'h' ? (['ay', 'ax'] as const) : (['ax', 'ay'] as const)
  if (Math.abs(a[across] - b[across]) >= clearance) return false
  const other = along === 'ax' ? ('bx' as const) : ('by' as const)
  const lowA = Math.min(a[along], a[other])
  const highA = Math.max(a[along], a[other])
  const lowB = Math.min(b[along], b[other])
  const highB = Math.max(b[along], b[other])
  return Math.min(highA, highB) - Math.max(lowA, lowB) > TOL
}

/**
 * Maximal groups of consecutive segments that are buried, share an axis and run
 * the same way. A corner or a reversal ends a group: a span is displaced as one
 * straight piece, so it may not contain a bend.
 */
function spans(run: Run, placed: Segment[], clearance: number) {
  const own = segments(run.line, run.points)
  const groups: { from: number; to: number; axis: Axis }[] = []

  own.forEach((segment, index) => {
    const axis = axisOf(segment)
    if (!axis) return
    const buried = placed.some((other) => other.line !== run.line && overlapping(segment, other, clearance))
    if (!buried) return

    const last = groups[groups.length - 1]
    const forward = Math.sign(axis === 'h' ? segment.bx - segment.ax : segment.by - segment.ay)
    const previous =
      last && last.to === index - 1 && last.axis === axis
        ? Math.sign(axis === 'h' ? own[index - 1].bx - own[index - 1].ax : own[index - 1].by - own[index - 1].ay)
        : 0
    if (last && last.to === index - 1 && last.axis === axis && previous === forward) last.to = index
    else groups.push({ from: index, to: index, axis })
  })
  return groups
}

function displace(run: Run, placed: Segment[], clearance: number, gap: number) {
  const groups = spans(run, placed, clearance)
  if (groups.length === 0) return { points: run.points, moved: 0, stuck: 0 }

  const at = (index: number) => [run.points[index * 2], run.points[index * 2 + 1]] as const
  const shifts = new Map<number, { side: [number, number]; reach: number; axis: Axis }>()
  let stuck = 0

  for (const group of groups) {
    const [startX, startY] = at(group.from)
    const [endX, endY] = at(group.to + 1)
    const length = Math.hypot(endX - startX, endY - startY)
    const sides: [number, number][] = group.axis === 'h' ? [[0, 1], [0, -1]] : [[1, 0], [-1, 0]]

    // Nearest free slot on either side, not merely the adjacent one. Where three
    // lines share a corridor the two neighbouring slots are already taken, which
    // is why Line 3 stayed buried between Harbour and Western through Bandra: one
    // gap out in both directions is another line's band.
    //
    // The transition runs as far along the span as it steps across it, so it stays
    // at 45 degrees whatever the offset, which means a span must be twice the offset
    // long to hold one at each end. A short span narrows the offset to fit instead of
    // giving up: demanding the full width left Bengaluru's approach to Majestic
    // buried for 32 units because it wanted 39. Narrowing stops at the band width,
    // below which the two would still read as one line and the kink buys nothing.
    const slot = candidates(sides)
      .map(([nx, ny, step]) => ({ nx, ny, reach: Math.min(gap * step, length / 2) }))
      .find(
        ({ nx, ny, reach }) =>
          reach >= clearance &&
          !placed.some(
            (other) =>
              other.line !== run.line &&
              overlapping(
                {
                  line: run.line,
                  ax: startX + nx * reach,
                  ay: startY + ny * reach,
                  bx: endX + nx * reach,
                  by: endY + ny * reach,
                },
                other,
                clearance,
              ),
          ),
      )
    if (!slot) {
      stuck += 1
      continue
    }
    shifts.set(group.from, { side: [slot.nx, slot.ny], reach: slot.reach, axis: group.axis })
  }

  if (shifts.size === 0) return { points: run.points, moved: 0, stuck }

  const out: number[] = []
  const push = (x: number, y: number) => out.push(x, y)
  // Walked by segment, not by vertex. Walking vertices and jumping to the far end
  // of a displaced span stepped over the start of the next one, and adjacent spans
  // are the normal case because a corner ends a span: every second displacement was
  // computed and then silently dropped.
  const startAt = new Map(groups.filter((group) => shifts.has(group.from)).map((group) => [group.from, group]))
  const total = run.points.length / 2 - 1

  push(...at(0))
  let segment = 0

  while (segment < total) {
    const group = startAt.get(segment)
    if (!group) {
      push(...at(segment + 1))
      segment += 1
      continue
    }
    const shift = shifts.get(group.from)!

    const [startX, startY] = at(group.from)
    const [endX, endY] = at(group.to + 1)
    const [nx, ny] = shift.side
    const { reach } = shift
    const ux = Math.sign(endX - startX)
    const uy = Math.sign(endY - startY)

    // Both end vertices stay put, so the run is still welded to its neighbours;
    // between them it steps aside and back at 45 degrees. The start vertex was
    // already emitted as the previous segment's end, so only three points are added.
    push(startX + ux * reach + nx * reach, startY + uy * reach + ny * reach)
    push(endX - ux * reach + nx * reach, endY - uy * reach + ny * reach)
    push(endX, endY)
    segment = group.to + 1
  }

  return { points: out, moved: shifts.size, stuck }
}
