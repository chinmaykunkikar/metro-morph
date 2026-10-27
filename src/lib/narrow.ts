import { buildCity } from './layouts'
import { buildStamp, bandCorridors, curated, MAJOR_LABELS } from './stamp'
import { placeLabels, labelBox, type Box, type PlacedLabel } from './labels'

const NARROW_TYPE = 1.7
const LABEL_ROOM = 4

export type NarrowLabels = {
  fontSize: number
  frames: PlacedLabel[][]
  bounds: Box
}

export function narrowLabels(city: string): NarrowLabels {
  const map = buildCity(city)
  const art = buildStamp(city)
  const named = curated(map, city)
  const fontSize = art.labelSize * NARROW_TYPE
  const type = { fontSize, offset: fontSize + art.ringRadius, nearFirst: true }
  const [x, y, width, height] = map.viewBox.split(' ').map(Number)
  const room = fontSize * LABEL_ROOM
  const viewBox = [x - room, y - room, width + room * 2, height + room * 2].join(' ')
  const marked = art.ringRadius + art.glyphStroke * 1.4
  const boxes = (labels: PlacedLabel[]): Box[] => labels.map((label) => labelBox(label, fontSize))

  const frames = map.layouts.map((_, index) => {
    const glyphs: Box[] = map.stations
      .filter((station) => station.interchange || station.degree === 1)
      .map((station) => {
        const [cx, cy] = station.frames[index]
        return { left: cx - marked, right: cx + marked, top: cy - marked, bottom: cy + marked }
      })
    const soft = bandCorridors(map, index, art.casingWidth / 2)
    const majors = placeLabels(named.slice(0, MAJOR_LABELS), index, viewBox, { ...type, reserved: glyphs, soft })
    const rest = placeLabels(named.slice(MAJOR_LABELS), index, viewBox, {
      ...type,
      reserved: [...boxes(majors.placed), ...glyphs],
      soft,
    })
    const retry = placeLabels([...majors.missing, ...rest.missing], index, viewBox, {
      ...type,
      reserved: [...boxes(majors.placed), ...boxes(rest.placed), ...glyphs],
      soft,
    })
    return [...majors.placed, ...rest.placed, ...retry.placed]
  })

  const bounds = boxes(frames.flat()).reduce(
    (acc, box) => ({
      left: Math.min(acc.left, box.left),
      right: Math.max(acc.right, box.right),
      top: Math.min(acc.top, box.top),
      bottom: Math.max(acc.bottom, box.bottom),
    }),
    { left: x, right: x + width, top: y, bottom: y + height },
  )

  return { fontSize, frames, bounds }
}
