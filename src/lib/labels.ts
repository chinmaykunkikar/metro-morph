import type { Station } from './layouts'

export type PlacedLabel = {
  lines: string[]
  x: number
  y: number
  anchor: 'start' | 'end' | 'middle'
}

export type Box = { left: number; right: number; top: number; bottom: number }

export type LabelOptions = {
  fontSize?: number
  offset?: number
  reserved?: Box[]
  // Avoided if any slot can, ignored if none can. Band corridors are soft for a
  // short editorial list and hard for a derived one. Delhi is why: its six famous
  // stations are all in the core, where their own lines radiate through all eight
  // slots, so a plate that names six stations printed two. A name crossing a band
  // still reads, because it is painted with a knockout, and dropping Rajiv Chowk
  // to keep a line unbroken is the wrong trade. Where the list is derived from the
  // topology rather than chosen, dropping is still right.
  soft?: Box[]
  nearFirst?: boolean
}

const FONT_SIZE = 10.5
// Glyph advance plus the 0.07em the labels are tracked by, measured on the plates
// rather than reasoned about: across 36 rendered names the ratio of width to
// characters-times-font-size runs 0.62 to 0.81, mean 0.72. This is the upper bound,
// because the two failure directions are not symmetric. A box narrower than its
// text is a name overlapping another name or losing its last letter to a
// perforation tooth; a box wider than its text is a name that moves to its second
// choice of slot.
//
// It was 0.6, which is roughly the advance of these strings in mixed case. They are
// upper-cased at render, and capitals are wider.
const CHAR_WIDTH = 0.81
const OFFSET = 11
const MAX_CHARS = 26

export const LINE_HEIGHT = 1.12

// The knockout a name is painted with, as a fraction of its font size. Sized to
// bridge a word space rather than to outline a glyph: the halo reaches half its
// width out from each letter, and a space carries its own advance plus tracking on
// both sides plus two side bearings, which is about 0.46em of bare paper. At the 0.3
// this was, a band crossing a name showed through that gap as a stray mark and
// closed the word up: New Delhi printed as NEWDELHI and Hauz Khas as HAUZ;KHAS.
export const KNOCKOUT = 0.55

function wrap(text: string) {
  if (text.length <= MAX_CHARS) return [text]
  const words = text.split(' ')
  if (words.length < 2) return [text]

  let split = 1
  let closest = Infinity
  for (let i = 1; i < words.length; i += 1) {
    const gap = Math.abs(words.slice(0, i).join(' ').length - words.slice(i).join(' ').length)
    if (gap < closest) {
      closest = gap
      split = i
    }
  }
  return [words.slice(0, split).join(' '), words.slice(split).join(' ')]
}

// A second ring of the same eight slots, further out. Eight slots at one distance is
// all the room a sparse network needs, and nowhere near enough in a dense core: on
// Delhi it left Kashmere Gate, the one station where three lines meet, with no way to
// be named at all. Tried only after the near ring has failed, so nothing that fits
// close in moves outward.
const FAR_RING = 1.75

function candidatesFor(fontSize: number, offset: number) {
  const baseline = fontSize * 0.33
  const below = offset + fontSize * 0.6
  const diagonal = offset * 0.75
  return [
    { dx: offset, dy: baseline, anchor: 'start' },
    { dx: -offset, dy: baseline, anchor: 'end' },
    { dx: 0, dy: -offset, anchor: 'middle' },
    { dx: 0, dy: below, anchor: 'middle' },
    { dx: diagonal, dy: -diagonal, anchor: 'start' },
    { dx: -diagonal, dy: -diagonal, anchor: 'end' },
    { dx: diagonal, dy: below, anchor: 'start' },
    { dx: -diagonal, dy: below, anchor: 'end' },
  ] as { dx: number; dy: number; anchor: PlacedLabel['anchor'] }[]
}

function boxFor(lines: string[], x: number, y: number, anchor: PlacedLabel['anchor'], fontSize: number): Box {
  const width = Math.max(...lines.map((line) => line.length)) * fontSize * CHAR_WIDTH
  const left = anchor === 'start' ? x : anchor === 'end' ? x - width : x - width / 2
  const trailing = (lines.length - 1) * fontSize * LINE_HEIGHT
  return { left, right: left + width, top: y - fontSize * 1.05, bottom: y + fontSize * 0.29 + trailing }
}

export function labelBox(label: PlacedLabel, fontSize: number): Box {
  return boxFor(label.lines, label.x, label.y, label.anchor, fontSize)
}

function overlaps(a: Box, b: Box) {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
}

function shared(a: Box, b: Box) {
  const across = Math.min(a.right, b.right) - Math.max(a.left, b.left)
  const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
  return across > 0 && down > 0 ? across * down : 0
}

/**
 * Places in the order given and drops anything that cannot find a free slot,
 * rather than shipping overlapping text. Deciding the order is the caller's job:
 * on a dense network the contested slots are what decides whether the map reads,
 * and only the caller knows which stations have to win them.
 */
export function placeLabels(stations: Station[], frame: number, viewBox: string, options: LabelOptions = {}) {
  const fontSize = options.fontSize ?? FONT_SIZE
  const offset = options.offset ?? OFFSET
  const rings = [candidatesFor(fontSize, offset), candidatesFor(fontSize, offset * FAR_RING)]
  const [boxX, boxY, boxWidth, boxHeight] = viewBox.split(' ').map(Number)

  const taken: Box[] = [...(options.reserved ?? [])]
  const soft = options.soft ?? []
  const placed: PlacedLabel[] = []
  const missing: Station[] = []

  for (const station of stations) {
    if (!station.label) continue
    const lines = wrap(station.label)
    const [x, y] = station.frames[frame]

    // `cost` ranks the slots that clear every hard blocker by how much band they
    // cross, and is only consulted once no slot clears the soft ones too. Taking the
    // first slot that merely fits put Rajiv Chowk's name against a corner of the
    // Pink Line, and the knockout trimmed what was left of the band into something
    // that read as a bracket after the K.
    const seat = (candidates: ReturnType<typeof candidatesFor>, blockers: Box[], cost = false) => {
      let best: { box: Box; label: PlacedLabel } | null = null
      let cheapest = Infinity
      for (const candidate of candidates) {
        const cx = x + candidate.dx
        const cy = y + candidate.dy
        const box = boxFor(lines, cx, cy, candidate.anchor, fontSize)
        const insideFrame =
          box.left >= boxX && box.right <= boxX + boxWidth && box.top >= boxY && box.bottom <= boxY + boxHeight
        if (!insideFrame || blockers.some((other) => overlaps(box, other))) continue
        const spot = { box, label: { lines, x: cx, y: cy, anchor: candidate.anchor } as PlacedLabel }
        if (!cost) return spot
        const crossed = soft.reduce((sum, other) => sum + shared(box, other), 0)
        if (crossed < cheapest) {
          cheapest = crossed
          best = spot
        }
      }
      return best
    }

    // Another name is never overlapped, at either strictness. A slot that clears
    // everything is worth reaching further out for, so both rings are tried clean
    // before either is tried over a band.
    const strict = [...taken, ...soft]
    const crossing = (ring: ReturnType<typeof candidatesFor>) => (soft.length > 0 ? seat(ring, taken, true) : null)
    const spot = options.nearFirst
      ? rings.reduce<ReturnType<typeof seat>>((found, ring) => found ?? seat(ring, strict) ?? crossing(ring), null)
      : (rings.reduce<ReturnType<typeof seat>>((found, ring) => found ?? seat(ring, strict), null) ??
        rings.reduce<ReturnType<typeof seat>>((found, ring) => found ?? crossing(ring), null))
    if (!spot) {
      missing.push(station)
      continue
    }
    taken.push(spot.box)
    placed.push(spot.label)
  }

  return { placed, missing, dropped: missing.length, considered: stations.length }
}
