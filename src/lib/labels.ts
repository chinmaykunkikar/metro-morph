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
}

const FONT_SIZE = 10.5
const CHAR_WIDTH = 0.53
const OFFSET = 11
const MAX_CHARS = 26

export const LINE_HEIGHT = 1.12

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

/**
 * Mumbai puts 41 interchanges and 20 termini inside a dense core, so labels
 * collide badly if every one is drawn. Place the most important first and drop
 * any that cannot find a free slot, rather than shipping overlapping text.
 */
export function placeLabels(stations: Station[], frame: number, viewBox: string, options: LabelOptions = {}) {
  const fontSize = options.fontSize ?? FONT_SIZE
  const candidates = candidatesFor(fontSize, options.offset ?? OFFSET)
  const [boxX, boxY, boxWidth, boxHeight] = viewBox.split(' ').map(Number)
  const ranked = [...stations]
    .filter((station) => station.interchange || station.degree === 1)
    .sort((a, b) => {
      const weight = (s: Station) => (s.interchange ? 100 : 0) + s.degree
      return weight(b) - weight(a) || a.label.localeCompare(b.label)
    })

  const taken: Box[] = [...(options.reserved ?? [])]
  const placed: PlacedLabel[] = []
  const missing: Station[] = []

  for (const station of ranked) {
    if (!station.label) continue
    const lines = wrap(station.label)
    const [x, y] = station.frames[frame]
    let seated = false

    for (const candidate of candidates) {
      const cx = x + candidate.dx
      const cy = y + candidate.dy
      const box = boxFor(lines, cx, cy, candidate.anchor, fontSize)
      const insideFrame =
        box.left >= boxX && box.right <= boxX + boxWidth && box.top >= boxY && box.bottom <= boxY + boxHeight
      if (!insideFrame || taken.some((other) => overlaps(box, other))) continue
      taken.push(box)
      placed.push({ lines, x: cx, y: cy, anchor: candidate.anchor })
      seated = true
      break
    }
    if (!seated) missing.push(station)
  }

  return { placed, missing, dropped: missing.length, considered: ranked.length }
}
