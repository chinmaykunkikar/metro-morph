import { GRIDS, buildCity, pick, type CityMap } from './layouts'
import { placeLabels, labelBox, type Box, type PlacedLabel } from './labels'
import { CITIES } from './cities'

const OCTILINEAR = GRIDS.indexOf('octilinear') + 1

export const VARIANTS = ['named', 'unnamed', 'mono'] as const
export type Variant = (typeof VARIANTS)[number]

export const PLATE: Record<Variant, string> = {
  named: 'PLATE A · NAMED',
  unnamed: 'PLATE B · UNNAMED',
  mono: 'PLATE C · MONOCHROME',
}

const PAPER_LONG = 1215
const PAPER_RATIO = 1.35
const GUTTER_LEFT = 900
const GUTTER_RIGHT = 200
const GUTTER_Y = 92

const PERF_RADIUS = 13
const PERF_PITCH = 30
const PERF_JITTER = 1.2

const PAPER_MARGIN = 22
const ZONE_HEADER = 96
const ZONE_PANEL = 672
const ZONE_SIGIL = 130
const ZONE_CODE = 70

const DIAGRAM_MARGIN_X = 24
const DIAGRAM_INSET_TOP = 22
const DIAGRAM_INSET_BOTTOM = 20
const DIAGRAM_FILL = 0.88
const DIAGRAM_BIAS_X = 0.16
const DIAGRAM_BIAS_Y = 0.3

const CONTOUR_WIDEST = 640
const CONTOUR_STEP = 19
const CONTOUR_LAYERS = 32

const BAND_WIDTH = 22
const LABEL_SIZE = 19
const RING_RADIUS = 14
const DOT_RADIUS = 8
const GLYPH_STROKE = 3.6
const SIMPLIFY_EPSILON = 2
const PLATE_SHIFT = 2.4
const OCTAGRAM_RADIUS = 22
const OCTAGON_RADIUS = 34

const DENOMINATION = '₹5'
const ISSUED = '2026'

type Rect = { x: number; y: number; width: number; height: number }

export type StampArt = {
  slug: string
  name: string
  network: string
  ground: string
  base: string
  accent: string
  contourTones: [string, string]
  paper: { width: number; height: number }
  field: { width: number; height: number; x: number; y: number }
  printed: Rect
  panel: Rect
  sigilRow: number
  codeRow: number
  titleRow: number
  perforation: string
  diagramTransform: string
  networkPath: string
  contours: { width: number; tone: number }[]
  octagram: string
  octagon: string
  bands: { d: string; color: string; shiftX: number; shiftY: number; status: string }[]
  stations: { kind: 'interchange' | 'terminus'; x: number; y: number }[]
  labels: PlacedLabel[]
  bandWidth: number
  labelSize: number
  ringRadius: number
  dotRadius: number
  glyphStroke: number
  stationCount: number
  lineCount: number
  lines: { name: string; color: string; stations: number }[]
  denomination: string
  issued: string
  coordinates: string
  machineLine: string
}

type GraphFile = { features: { geometry: { type: string; coordinates: number[] } }[] }

const graphFiles = import.meta.glob<GraphFile>('../../data/out/*-graph.json', { eager: true })

const fixed = (value: number) => value.toFixed(1)

function bites(length: number, pitch: number) {
  const count = Math.max(4, Math.round(length / pitch))
  const step = length / count
  return Array.from({ length: count }, (_, i) => (i + 0.5) * step)
}

// A real perforation is punched by pins with a little play, so no two teeth are
// identical. Seeded off a counter rather than Math.random so the same city
// always builds byte-identical output.
function wobbler() {
  let seed = 0
  return (spread: number) => {
    seed += 1
    const noise = Math.sin(seed * 12.9898) * 43758.5453
    return (noise - Math.floor(noise) - 0.5) * 2 * spread
  }
}

export function perforation(width: number, height: number, radius: number, pitch: number) {
  const across = bites(width, pitch)
  const down = bites(height, pitch)
  const wobble = wobbler()
  const arc = (r: number, x: number, y: number) =>
    `A${fixed(r)} ${fixed(r)} 0 0 0 ${fixed(x)} ${fixed(y)}`

  const tooth = (centre: number) => ({
    at: centre + wobble(PERF_JITTER),
    r: radius + wobble(PERF_JITTER * 0.4),
    off: wobble(PERF_JITTER * 0.5),
  })

  let d = 'M0 0'
  for (const centre of across) {
    const { at, r, off } = tooth(centre)
    d += `L${fixed(at - r)} ${fixed(off)}${arc(r, at + r, off)}`
  }
  d += `L${width} 0`
  for (const centre of down) {
    const { at, r, off } = tooth(centre)
    d += `L${fixed(width + off)} ${fixed(at - r)}${arc(r, width + off, at + r)}`
  }
  d += `L${width} ${height}`
  for (const centre of [...across].reverse()) {
    const { at, r, off } = tooth(centre)
    d += `L${fixed(at + r)} ${fixed(height + off)}${arc(r, at - r, height + off)}`
  }
  d += `L0 ${height}`
  for (const centre of [...down].reverse()) {
    const { at, r, off } = tooth(centre)
    d += `L${fixed(off)} ${fixed(at + r)}${arc(r, off, at - r)}`
  }
  return `${d}Z`
}

// An {8/3} star polygon: every vertex reachable by stepping three around an
// octagon, so it draws as one closed path made only of 45 degree relationships.
function octagram(radius: number) {
  const points = Array.from({ length: 8 }, (_, i) => {
    const angle = (i / 8) * Math.PI * 2 - Math.PI / 2
    return [Math.cos(angle) * radius, Math.sin(angle) * radius]
  })
  let d = ''
  for (let i = 0; i < 8; i += 1) {
    const [x, y] = points[(i * 3) % 8]
    d += `${i === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`
  }
  return `${d}Z`
}

function octagon(radius: number) {
  return `${Array.from({ length: 8 }, (_, i) => {
    const angle = (i / 8) * Math.PI * 2 + Math.PI / 8
    const x = Math.cos(angle) * radius
    const y = Math.sin(angle) * radius
    return `${i === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`
  }).join('')}Z`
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
// straight. At an 11px band they are invisible; at 22 they pinch the band and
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

// Each ink is a separate plate on the press and none of them land perfectly, so
// every colour gets its own constant misregistration direction. Hashed off the
// hex so a line keeps the same fringe across every render.
function plateShift(color: string) {
  let hash = 0
  for (let i = 0; i < color.length; i += 1) hash = (hash * 31 + color.charCodeAt(i)) % 997
  const angle = (hash / 997) * Math.PI * 2
  return { shiftX: Math.cos(angle) * PLATE_SHIFT, shiftY: Math.sin(angle) * PLATE_SHIFT }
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

function degreesMinutes(value: number, positive: string, negative: string) {
  const hemisphere = value >= 0 ? positive : negative
  const absolute = Math.abs(value)
  let degrees = Math.floor(absolute)
  let minutes = Math.round((absolute - degrees) * 60)
  if (minutes === 60) {
    degrees += 1
    minutes = 0
  }
  return { degrees, minutes, hemisphere }
}

function graphCentre(slug: string) {
  const graph = pick(graphFiles, `${slug}-graph.json`)
  const points = graph.features
    .filter((feature) => feature.geometry.type === 'Point')
    .map((feature) => feature.geometry.coordinates)
  const lon = points.map((p) => p[0])
  const lat = points.map((p) => p[1])
  return {
    lat: degreesMinutes((Math.min(...lat) + Math.max(...lat)) / 2, 'N', 'S'),
    lon: degreesMinutes((Math.min(...lon) + Math.max(...lon)) / 2, 'E', 'W'),
  }
}

function dominantColor(lines: CityMap['lines']) {
  const ranked = Object.values(lines)
    .filter((line) => line.status === 'operational')
    .sort((a, b) => b.stations - a.stations)
  return ranked[0]?.color ?? '#888888'
}

// The document accent has to survive on a near-black base, so it is the most
// vivid operational line rather than the one with the most stations.
function vividColor(lines: CityMap['lines']) {
  let best = '#888888'
  let score = -1
  for (const line of Object.values(lines)) {
    if (line.status !== 'operational') continue
    const hex = line.color.replace('#', '')
    const channels = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16))
    const high = Math.max(...channels)
    const low = Math.min(...channels)
    const vividness = (high === 0 ? 0 : (high - low) / high) * (high / 255)
    if (vividness > score) {
      score = vividness
      best = line.color
    }
  }
  return best
}

export function buildStamp(slug: string): StampArt {
  const city = CITIES.find((entry) => entry.slug === slug)
  if (!city) throw new Error(`unknown city ${slug}`)

  const map = buildCity(slug)
  const bounds = frameBounds(map, OCTILINEAR, BAND_WIDTH)

  const paper = { width: Math.round(PAPER_LONG / PAPER_RATIO), height: PAPER_LONG }
  const printed = {
    x: PAPER_MARGIN,
    y: PAPER_MARGIN,
    width: paper.width - PAPER_MARGIN * 2,
    height: paper.height - PAPER_MARGIN * 2,
  }
  const panel = {
    x: printed.x,
    y: printed.y + ZONE_HEADER,
    width: printed.width,
    height: ZONE_PANEL,
  }
  const sigilRow = panel.y + panel.height
  const codeRow = sigilRow + ZONE_SIGIL
  const titleRow = codeRow + ZONE_CODE

  const zone = {
    x: panel.x + DIAGRAM_MARGIN_X,
    y: panel.y + DIAGRAM_INSET_TOP,
    width: panel.width - DIAGRAM_MARGIN_X * 2,
    height: panel.height - DIAGRAM_INSET_TOP - DIAGRAM_INSET_BOTTOM,
  }

  // Deliberately under-fills the zone so there is slack to push the diagram
  // off-axis; a diagram that exactly fits its box can only ever sit centred.
  const scale = Math.min(zone.width / bounds.width, zone.height / bounds.height) * DIAGRAM_FILL
  const tx = zone.x + (zone.width - bounds.width * scale) * DIAGRAM_BIAS_X - bounds.x * scale
  const ty = zone.y + (zone.height - bounds.height * scale) * DIAGRAM_BIAS_Y - bounds.y * scale

  const labelViewBox = [
    (panel.x + 8 - tx) / scale,
    (panel.y + 8 - ty) / scale,
    (panel.width - 16) / scale,
    (panel.height - 16) / scale,
  ].join(' ')

  const type = { fontSize: LABEL_SIZE / scale, offset: (LABEL_SIZE + RING_RADIUS) / scale }
  const firstPass = placeLabels(map.stations, OCTILINEAR, labelViewBox, {
    ...type,
    reserved: bandCorridors(map, OCTILINEAR, (BAND_WIDTH / scale) * 0.5),
  })

  // A name crossing a band still reads through its halo, so a label that cannot
  // clear the full corridors is retried against narrow ones rather than dropped.
  // One unnamed terminus among five is more obvious than one name grazing a line.
  const retry = placeLabels(firstPass.missing, OCTILINEAR, labelViewBox, {
    ...type,
    reserved: [
      ...firstPass.placed.map((label) => labelBox(label, type.fontSize)),
      ...bandCorridors(map, OCTILINEAR, (BAND_WIDTH / scale) * 0.22),
    ],
  })
  const placed = [...firstPass.placed, ...retry.placed]
  if (retry.dropped > 0) console.info(`[stamp] ${slug}: ${retry.dropped} label(s) had no free slot`)

  const dominant = dominantColor(map.lines)
  const bands = map.ribbons.map((ribbon) => ({
    d: toPath(simplify(ribbon.frames[OCTILINEAR], SIMPLIFY_EPSILON)),
    color: ribbon.color,
    status: ribbon.status,
    ...plateShift(ribbon.color),
  }))

  const centre = graphCentre(slug)
  const coordinates = `${centre.lat.degrees}°${String(centre.lat.minutes).padStart(2, '0')}′${centre.lat.hemisphere} · ${centre.lon.degrees}°${String(centre.lon.minutes).padStart(2, '0')}′${centre.lon.hemisphere}`
  const machineLine = [
    'IND',
    city.name.slice(0, 3).toUpperCase(),
    city.network.replace(/[^A-Za-z]/g, '').toUpperCase(),
    `${map.stations.length}S`,
    `${Object.values(map.lines).filter((line) => line.status === 'operational').length}L`,
    ISSUED,
    `${centre.lat.degrees}${centre.lat.hemisphere}${centre.lat.minutes}`,
    `${centre.lon.degrees}${centre.lon.hemisphere}${centre.lon.minutes}`,
  ]
    .join('<')
    .padEnd(44, '<')
    .slice(0, 44)

  return {
    slug,
    name: city.name,
    network: city.network,
    // Four values: a mid-dark field, a bright paper margin, a near-black printed
    // base, and the vivid line colour as the document accent.
    ground: `color-mix(in oklab, ${dominant} 20%, #131018)`,
    base: `color-mix(in oklab, ${dominant} 10%, #08070c)`,
    accent: vividColor(map.lines),
    contourTones: [
      `color-mix(in oklab, ${dominant} 18%, #0d0c12)`,
      `color-mix(in oklab, ${dominant} 26%, #100e15)`,
    ],
    paper,
    field: {
      width: paper.width + GUTTER_LEFT + GUTTER_RIGHT,
      height: paper.height + GUTTER_Y * 2,
      x: GUTTER_LEFT,
      y: GUTTER_Y,
    },
    printed,
    panel,
    sigilRow,
    codeRow,
    titleRow,
    perforation: perforation(paper.width, paper.height, PERF_RADIUS, PERF_PITCH),
    diagramTransform: `translate(${fixed(tx)} ${fixed(ty)}) scale(${scale.toFixed(4)})`,
    // One concatenated path so each topographic layer costs a single node
    // instead of one per edge.
    networkPath: bands.map((band) => band.d).join(''),
    contours: Array.from({ length: CONTOUR_LAYERS }, (_, i) => ({
      width: CONTOUR_WIDEST - i * CONTOUR_STEP,
      tone: i % 2,
    })),
    octagram: octagram(OCTAGRAM_RADIUS),
    octagon: octagon(OCTAGON_RADIUS),
    bands,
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
    lines: Object.entries(map.lines)
      .filter(([, line]) => line.status === 'operational')
      .sort((a, b) => b[1].stations - a[1].stations)
      .map(([name, line]) => ({ name, color: line.color, stations: line.stations })),
    denomination: DENOMINATION,
    issued: ISSUED,
    coordinates,
    machineLine,
  }
}
