import { GRIDS, buildCity, pick, type CityMap } from './layouts'
import { placeLabels, labelBox, type Box, type PlacedLabel } from './labels'
import { CITIES } from './cities'

const OCTILINEAR = GRIDS.indexOf('octilinear') + 1

const PAPER_LONG = 1000
const PAPER_RATIO = 1.35
const GUTTER_X = 300
const GUTTER_Y = 130
const PERF_RADIUS = 13
const PERF_PITCH = 34
const INSET_X = 70
const INSET_TOP = 60
const INSET_BOTTOM = 68
const CAPTION_BAND = 72
const BAND_WIDTH = 19
const LABEL_SIZE = 19
const RING_RADIUS = 14
const DOT_RADIUS = 8
const GLYPH_STROKE = 3.6
const SIMPLIFY_EPSILON = 2
const DENOMINATION = '₹5'
const ISSUED = '2026'
const GROUND_SHADE = '#171018'

export type StampArt = {
  slug: string
  name: string
  network: string
  ground: string
  paper: { width: number; height: number }
  field: { width: number; height: number; x: number; y: number }
  perforation: string
  transform: string
  bands: { d: string; color: string; status: string }[]
  stations: { kind: 'interchange' | 'terminus'; x: number; y: number }[]
  labels: PlacedLabel[]
  bandWidth: number
  labelSize: number
  ringRadius: number
  dotRadius: number
  glyphStroke: number
  stationCount: number
  lineCount: number
  denomination: string
  issued: string
  coordinates: string
}

type GraphFile = { features: { geometry: { type: string; coordinates: number[] } }[] }

const graphFiles = import.meta.glob<GraphFile>('../../data/out/*-graph.json', { eager: true })

function bites(length: number, pitch: number) {
  const count = Math.max(4, Math.round(length / pitch))
  const step = length / count
  return Array.from({ length: count }, (_, i) => (i + 0.5) * step)
}

const fixed = (value: number) => value.toFixed(1)

export function perforation(width: number, height: number, radius: number, pitch: number) {
  const across = bites(width, pitch)
  const down = bites(height, pitch)
  const arc = (x: number, y: number) => `A${radius} ${radius} 0 0 0 ${fixed(x)} ${fixed(y)}`

  let d = 'M0 0'
  for (const c of across) d += `L${fixed(c - radius)} 0${arc(c + radius, 0)}`
  d += `L${width} 0`
  for (const c of down) d += `L${width} ${fixed(c - radius)}${arc(width, c + radius)}`
  d += `L${width} ${height}`
  for (const c of [...across].reverse()) d += `L${fixed(c + radius)} ${height}${arc(c - radius, height)}`
  d += `L0 ${height}`
  for (const c of [...down].reverse()) d += `L0 ${fixed(c + radius)}${arc(0, c - radius)}`
  return `${d}Z`
}

function perpendicular(points: number[], index: number, start: number, end: number) {
  const ax = points[start * 2]
  const ay = points[start * 2 + 1]
  const dx = points[end * 2] - ax
  const dy = points[end * 2 + 1] - ay
  const span = Math.hypot(dx, dy)
  const x = points[index * 2] - ax
  const y = points[index * 2 + 1] - ay
  if (span === 0) return Math.hypot(x, y)
  return Math.abs(dy * x - dx * y) / span
}

// The octilinear solver emits micro-zigzags along runs that should be dead
// straight. At an 11px band they are invisible; at 19 they pinch the band and
// jog it sideways where two edges meet. Collapsing near-collinear samples also
// snaps consecutive edges back onto their shared station point.
function simplify(points: number[], epsilon: number) {
  const count = points.length / 2
  if (count < 3) return points

  const keep = new Uint8Array(count)
  keep[0] = 1
  keep[count - 1] = 1
  const stack: [number, number][] = [[0, count - 1]]

  while (stack.length > 0) {
    const [start, end] = stack.pop()!
    let worst = 0
    let index = -1
    for (let i = start + 1; i < end; i += 1) {
      const distance = perpendicular(points, i, start, end)
      if (distance > worst) {
        worst = distance
        index = i
      }
    }
    if (index > 0 && worst > epsilon) {
      keep[index] = 1
      stack.push([start, index], [index, end])
    }
  }

  const out: number[] = []
  for (let i = 0; i < count; i += 1) {
    if (keep[i]) out.push(points[i * 2], points[i * 2 + 1])
  }
  return out
}

function toPath(flat: number[]) {
  let d = `M${fixed(flat[0])} ${fixed(flat[1])}`
  for (let i = 2; i < flat.length; i += 2) d += `L${fixed(flat[i])} ${fixed(flat[i + 1])}`
  return d
}

function frameBounds(map: CityMap, frame: number, margin: number) {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const visit = (x: number, y: number) => {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }

  for (const ribbon of map.ribbons) {
    const points = ribbon.frames[frame]
    for (let i = 0; i < points.length; i += 2) visit(points[i], points[i + 1])
  }
  for (const station of map.stations) visit(station.frames[frame][0], station.frames[frame][1])

  return {
    x: minX - margin,
    y: minY - margin,
    width: maxX - minX + margin * 2,
    height: maxY - minY + margin * 2,
  }
}

function bandCorridors(map: CityMap, frame: number, halfWidth: number): Box[] {
  const boxes: Box[] = []
  for (const ribbon of map.ribbons) {
    const points = ribbon.frames[frame]
    for (let i = 0; i + 3 < points.length; i += 2) {
      boxes.push({
        left: Math.min(points[i], points[i + 2]) - halfWidth,
        right: Math.max(points[i], points[i + 2]) + halfWidth,
        top: Math.min(points[i + 1], points[i + 3]) - halfWidth,
        bottom: Math.max(points[i + 1], points[i + 3]) + halfWidth,
      })
    }
  }
  return boxes
}

function degreesMinutes(value: number, positive: string, negative: string) {
  const hemisphere = value >= 0 ? positive : negative
  const absolute = Math.abs(value)
  let degrees = Math.floor(absolute)
  let minutes = Math.round((absolute - degrees) * 60)
  if (minutes === 60) {
    degrees += 1
    minutes = 0
  }
  return `${degrees}°${String(minutes).padStart(2, '0')}′${hemisphere}`
}

function centre(slug: string) {
  const graph = pick(graphFiles, `${slug}-graph.json`)
  const points = graph.features
    .filter((feature) => feature.geometry.type === 'Point')
    .map((feature) => feature.geometry.coordinates)
  const lon = points.map((p) => p[0])
  const lat = points.map((p) => p[1])
  const midLon = (Math.min(...lon) + Math.max(...lon)) / 2
  const midLat = (Math.min(...lat) + Math.max(...lat)) / 2
  return `${degreesMinutes(midLat, 'N', 'S')} · ${degreesMinutes(midLon, 'E', 'W')}`
}

function dominantColor(lines: CityMap['lines']) {
  const ranked = Object.values(lines)
    .filter((line) => line.status === 'operational')
    .sort((a, b) => b.stations - a.stations)
  return ranked[0]?.color ?? '#888888'
}

export function buildStamp(slug: string): StampArt {
  const city = CITIES.find((entry) => entry.slug === slug)
  if (!city) throw new Error(`unknown city ${slug}`)

  const map = buildCity(slug)
  const bounds = frameBounds(map, OCTILINEAR, BAND_WIDTH)
  const portrait = bounds.width < bounds.height
  const paper = portrait
    ? { width: Math.round(PAPER_LONG / PAPER_RATIO), height: PAPER_LONG }
    : { width: PAPER_LONG, height: Math.round(PAPER_LONG / PAPER_RATIO) }

  const design = {
    x: INSET_X,
    y: INSET_TOP,
    width: paper.width - INSET_X * 2,
    height: paper.height - INSET_TOP - INSET_BOTTOM,
  }
  const scale = Math.min(design.width / bounds.width, design.height / bounds.height)
  const tx = design.x + (design.width - bounds.width * scale) / 2 - bounds.x * scale
  const ty = design.y + (design.height - bounds.height * scale) / 2 - bounds.y * scale

  const toLayout = (box: Box): Box => ({
    left: (box.left - tx) / scale,
    right: (box.right - tx) / scale,
    top: (box.top - ty) / scale,
    bottom: (box.bottom - ty) / scale,
  })

  const safe = { x: 32, y: 32, width: paper.width - 64, height: paper.height - 64 }
  const labelViewBox = [
    (safe.x - tx) / scale,
    (safe.y - ty) / scale,
    safe.width / scale,
    safe.height / scale,
  ].join(' ')

  const furniture = [
    { left: paper.width * 0.55, right: paper.width - 44, top: 90, bottom: 220 },
    { left: 44, right: paper.width * 0.62, top: paper.height - CAPTION_BAND, bottom: paper.height },
    { left: paper.width * 0.76, right: paper.width - 44, top: paper.height - CAPTION_BAND, bottom: paper.height },
  ].map(toLayout)

  const type = { fontSize: LABEL_SIZE / scale, offset: (LABEL_SIZE + RING_RADIUS) / scale }
  const firstPass = placeLabels(map.stations, OCTILINEAR, labelViewBox, {
    ...type,
    reserved: [...furniture, ...bandCorridors(map, OCTILINEAR, (BAND_WIDTH / scale) * 0.5)],
  })

  // A name crossing a band still reads through its paper halo, so a label that
  // cannot clear the full corridors is retried against narrow ones rather than
  // dropped. One unnamed terminus among five is more obvious than one name
  // grazing a line.
  const retry = placeLabels(firstPass.missing, OCTILINEAR, labelViewBox, {
    ...type,
    reserved: [
      ...furniture,
      ...firstPass.placed.map((label) => labelBox(label, type.fontSize)),
      ...bandCorridors(map, OCTILINEAR, (BAND_WIDTH / scale) * 0.22),
    ],
  })
  const placed = [...firstPass.placed, ...retry.placed]
  if (retry.dropped > 0) console.info(`[stamp] ${slug}: ${retry.dropped} label(s) had no free slot`)

  return {
    slug,
    name: city.name,
    network: city.network,
    ground: `color-mix(in oklab, ${dominantColor(map.lines)} 52%, ${GROUND_SHADE})`,
    paper,
    field: {
      width: paper.width + GUTTER_X * 2,
      height: paper.height + GUTTER_Y * 2,
      x: GUTTER_X,
      y: GUTTER_Y,
    },
    perforation: perforation(paper.width, paper.height, PERF_RADIUS, PERF_PITCH),
    transform: `translate(${fixed(tx)} ${fixed(ty)}) scale(${scale.toFixed(4)})`,
    bands: map.ribbons.map((ribbon) => ({
      d: toPath(simplify(ribbon.frames[OCTILINEAR], SIMPLIFY_EPSILON)),
      color: ribbon.color,
      status: ribbon.status,
    })),
    // ponytail: intermediate stops carry no glyph at stamp scale. Station
    // spacing is 1.7x band width here, so any per-stop mark reads as a dash
    // pattern. The full-bleed schematic register has room and draws them.
    stations: map.stations
      .filter((station) => station.interchange || station.degree === 1)
      .map((station) => ({
        kind: station.interchange ? ('interchange' as const) : ('terminus' as const),
        x: station.frames[OCTILINEAR][0],
        y: station.frames[OCTILINEAR][1],
      })),
    labels: placed,
    // ponytail: band width is paper-space, divided back out of the schematic
    // scale. Stays under layouts.ts BAND_GAP for Bengaluru because no two lines
    // share track there; Mumbai's shared corridors need the gap raised first.
    bandWidth: BAND_WIDTH / scale,
    labelSize: LABEL_SIZE / scale,
    ringRadius: RING_RADIUS / scale,
    dotRadius: DOT_RADIUS / scale,
    glyphStroke: GLYPH_STROKE / scale,
    stationCount: map.stations.length,
    lineCount: Object.values(map.lines).filter((line) => line.status === 'operational').length,
    denomination: DENOMINATION,
    issued: ISSUED,
    coordinates: centre(slug),
  }
}
