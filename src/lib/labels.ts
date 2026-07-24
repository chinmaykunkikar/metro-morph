import type { Station } from './layouts'

export type PlacedLabel = {
  text: string
  x: number
  y: number
  anchor: 'start' | 'end' | 'middle'
}

type Box = { left: number; right: number; top: number; bottom: number }

const FONT_SIZE = 10.5
const CHAR_WIDTH = 0.53
const LINE_HEIGHT = 11
const OFFSET = 11

const CANDIDATES: { dx: number; dy: number; anchor: PlacedLabel['anchor'] }[] = [
  { dx: OFFSET, dy: 3.5, anchor: 'start' },
  { dx: -OFFSET, dy: 3.5, anchor: 'end' },
  { dx: 0, dy: -OFFSET, anchor: 'middle' },
  { dx: 0, dy: OFFSET + 6, anchor: 'middle' },
]

function boxFor(text: string, x: number, y: number, anchor: PlacedLabel['anchor']): Box {
  const width = text.length * FONT_SIZE * CHAR_WIDTH
  const left = anchor === 'start' ? x : anchor === 'end' ? x - width : x - width / 2
  return { left, right: left + width, top: y - LINE_HEIGHT, bottom: y + 3 }
}

function overlaps(a: Box, b: Box) {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
}

/**
 * Mumbai puts 41 interchanges and 20 termini inside a dense core, so labels
 * collide badly if every one is drawn. Place the most important first and drop
 * any that cannot find a free slot, rather than shipping overlapping text.
 */
export function placeLabels(stations: Station[], frame: number, viewBox: string) {
  const [boxX, boxY, boxWidth, boxHeight] = viewBox.split(' ').map(Number)
  const ranked = [...stations]
    .filter((station) => station.interchange || station.degree === 1)
    .sort((a, b) => {
      const weight = (s: Station) => (s.interchange ? 100 : 0) + s.degree
      return weight(b) - weight(a) || a.label.localeCompare(b.label)
    })

  const taken: Box[] = []
  const placed: PlacedLabel[] = []
  let dropped = 0

  for (const station of ranked) {
    if (!station.label) continue
    const [x, y] = station.frames[frame]
    let seated = false

    for (const candidate of CANDIDATES) {
      const cx = x + candidate.dx
      const cy = y + candidate.dy
      const box = boxFor(station.label, cx, cy, candidate.anchor)
      const insideFrame =
        box.left >= boxX && box.right <= boxX + boxWidth && box.top >= boxY && box.bottom <= boxY + boxHeight
      if (!insideFrame || taken.some((other) => overlaps(box, other))) continue
      taken.push(box)
      placed.push({ text: station.label, x: cx, y: cy, anchor: candidate.anchor })
      seated = true
      break
    }
    if (!seated) dropped += 1
  }

  return { placed, dropped, considered: ranked.length }
}
