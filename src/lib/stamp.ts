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

const FIELD = { width: 2000, height: 1250 }
const STAMP = { x: 1010, y: 92, width: 780, height: 1053 }
const PAPER_MARGIN = 30

// One dark theme throughout. Four near-black values a few points apart: the
// surround, the paper, the printed panel, and the security tint. Everything
// that reads as colour comes from the real line inks and the foil.
const SERIES_FIELD = '#07070a'
const SERIES_PAPER = '#17171e'
const SERIES_BASE = '#0c0c11'

const PERF_RADIUS = 12
const PERF_PITCH = 28
const PERF_JITTER = 1.2

// The schematic is fitted inside the printed panel and pushed off-axis. The
// unnamed plate scales past the panel instead, so the network is cropped by the
// perforation rather than drifting out onto the surround.
const DIAGRAM_INSET = 58
const DIAGRAM_CROP = 1.34
const DIAGRAM_BIAS_X = 0.34
const DIAGRAM_BIAS_Y = 0.44

const CONTOUR_WIDEST = 620
const CONTOUR_STEP = 19
const CONTOUR_LAYERS = 32
const CONTOUR_HAIRLINE = 3

const BAND_WIDTH = 9
const CASING_EXTRA = 5
const LABEL_SIZE = 13
const RING_RADIUS = 8
const DOT_RADIUS = 4.5
const GLYPH_STROKE = 2
const SIMPLIFY_EPSILON = 2
const PLATE_SHIFT = 1.8
const OCTAGRAM_RADIUS = 15

const CANCEL = { x: 1806, y: 190, outer: 112, inner: 94 }
const KILLER = { count: 5, gap: 19, amplitude: 7, period: 120 }
const MICROTEXT_SIZE = 5
const MICROTEXT_TRACK = 0.06
const MICROTEXT_INSET = 26

const DENOMINATION = '₹5'
const ISSUED = '2026'

type Rect = { x: number; y: number; width: number; height: number }

export type StampArt = {
  slug: string
  name: string
  network: string
  field: Rect & { width: number; height: number }
  stamp: Rect
  printed: Rect
  ground: string
  paperTone: string
  base: string
  accent: string
  contourTones: [string, string]
  microtext: string
  microtextWidth: number
  serial: string
  perforation: string
  perforationUnit: string
  diagramTransform: string
  diagram: { tx: number; ty: number; scale: number }
  networkPath: string
  contours: { width: number; tone: number }[]
  hairline: number
  octagram: string
  cancel: { x: number; y: number; outer: number; inner: number; arc: string; killers: string[] }
  bands: { d: string; color: string; shiftX: number; shiftY: number; status: string }[]
  stations: { kind: 'interchange' | 'terminus'; x: number; y: number }[]
  labels: PlacedLabel[]
  bandWidth: number
  casingWidth: number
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

// `unit` emits the same tooth pattern normalised to a 0..1 box, for use as an
// objectBoundingBox clipPath. The foil canvas is a rectangle over a scalloped
// silhouette, so without it the layer leaks light between the teeth.
export function perforation(
  width: number,
  height: number,
  radius: number,
  pitch: number,
  unit = false,
) {
  const across = bites(width, pitch)
  const down = bites(height, pitch)
  const wobble = wobbler()
  const sx = unit ? 1 / width : 1
  const sy = unit ? 1 / height : 1
  const digits = unit ? 5 : 1
  const nx = (value: number) => (value * sx).toFixed(digits)
  const ny = (value: number) => (value * sy).toFixed(digits)
  const arc = (r: number, x: number, y: number) =>
    `A${(r * sx).toFixed(digits)} ${(r * sy).toFixed(digits)} 0 0 0 ${nx(x)} ${ny(y)}`

  const tooth = (centre: number) => ({
    at: centre + wobble(PERF_JITTER),
    r: radius + wobble(PERF_JITTER * 0.4),
    off: wobble(PERF_JITTER * 0.5),
  })

  let d = 'M0 0'
  for (const centre of across) {
    const { at, r, off } = tooth(centre)
    d += `L${nx(at - r)} ${ny(off)}${arc(r, at + r, off)}`
  }
  d += `L${nx(width)} 0`
  for (const centre of down) {
    const { at, r, off } = tooth(centre)
    d += `L${nx(width + off)} ${ny(at - r)}${arc(r, width + off, at + r)}`
  }
  d += `L${nx(width)} ${ny(height)}`
  for (const centre of [...across].reverse()) {
    const { at, r, off } = tooth(centre)
    d += `L${nx(at + r)} ${ny(height + off)}${arc(r, at - r, height + off)}`
  }
  d += `L0 ${ny(height)}`
  for (const centre of [...down].reverse()) {
    const { at, r, off } = tooth(centre)
    d += `L${nx(off)} ${ny(at + r)}${arc(r, off, at - r)}`
  }
  return `${d}Z`
}

function flip(run: number[]) {
  const out: number[] = []
  for (let i = run.length - 2; i >= 0; i -= 2) out.push(run[i], run[i + 1])
  return out
}

// The pipeline emits one polyline per edge. Stroked separately at contour width
// their round caps overlap at every junction, and the union outline picks up a
// notch there, which is what makes the hairline rings look jagged. Joining them
// into continuous runs per line gives real linejoins and a clean offset.
function chain(runs: number[][]) {
  const pending = runs.map((run) => run.slice())
  const joinedRuns: number[][] = []
  const at = (run: number[], head: boolean) =>
    head ? `${Math.round(run[0])}:${Math.round(run[1])}` : `${Math.round(run[run.length - 2])}:${Math.round(run[run.length - 1])}`

  while (pending.length > 0) {
    let run = pending.pop()!
    let extended = true
    while (extended) {
      extended = false
      for (let i = 0; i < pending.length; i += 1) {
        const other = pending[i]
        if (at(run, false) === at(other, true)) run = [...run, ...other.slice(2)]
        else if (at(run, false) === at(other, false)) run = [...run, ...flip(other).slice(2)]
        else if (at(run, true) === at(other, false)) run = [...other, ...run.slice(2)]
        else if (at(run, true) === at(other, true)) run = [...flip(other), ...run.slice(2)]
        else continue
        pending.splice(i, 1)
        extended = true
        break
      }
    }
    joinedRuns.push(run)
  }
  return joinedRuns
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

function killerBars(startX: number, centreY: number, endX: number) {
  const steps = 54
  return Array.from({ length: KILLER.count }, (_, row) => {
    const base = centreY + (row - (KILLER.count - 1) / 2) * KILLER.gap
    let d = ''
    for (let step = 0; step <= steps; step += 1) {
      const x = startX + (endX - startX) * (step / steps)
      const y = base + Math.sin((x / KILLER.period) * Math.PI * 2) * KILLER.amplitude
      d += `${step === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`
    }
    return d
  })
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
// straight. At an 11px band they are invisible; at 21 they pinch the band and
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

// The character count is only an estimate, because glyph advance depends on
// whichever font the host actually resolves. textLength on the element makes the
// fit exact; this just gets close enough that the spacing correction is
// invisible at five pixels.
function microprint(line: string, width: number) {
  const advance = MICROTEXT_SIZE * (0.64 + MICROTEXT_TRACK)
  const fits = Math.max(1, Math.floor(width / advance))
  const unit = `${line.replace(/<+$/, '')} `
  return unit.repeat(Math.ceil(fits / unit.length)).slice(0, fits)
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

export function buildStamp(slug: string, variant: Variant = 'named'): StampArt {
  const city = CITIES.find((entry) => entry.slug === slug)
  if (!city) throw new Error(`unknown city ${slug}`)

  const map = buildCity(slug)
  const bounds = frameBounds(map, OCTILINEAR, BAND_WIDTH)

  const printed = {
    x: STAMP.x + PAPER_MARGIN,
    y: STAMP.y + PAPER_MARGIN,
    width: STAMP.width - PAPER_MARGIN * 2,
    height: STAMP.height - PAPER_MARGIN * 2,
  }

  const zone = {
    x: printed.x + DIAGRAM_INSET,
    y: printed.y + DIAGRAM_INSET,
    width: printed.width - DIAGRAM_INSET * 2,
    height: printed.height - DIAGRAM_INSET * 2,
  }
  const fit = Math.min(zone.width / bounds.width, zone.height / bounds.height)
  const scale = variant === 'unnamed' ? fit * DIAGRAM_CROP : fit
  const tx = zone.x + (zone.width - bounds.width * scale) * DIAGRAM_BIAS_X - bounds.x * scale
  const ty = zone.y + (zone.height - bounds.height * scale) * DIAGRAM_BIAS_Y - bounds.y * scale

  const labelViewBox = [
    (STAMP.x + 14 - tx) / scale,
    (STAMP.y + 14 - ty) / scale,
    (STAMP.width - 28) / scale,
    (STAMP.height - 28) / scale,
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

  const grouped = new Map<string, { color: string; status: string; runs: number[][] }>()
  for (const ribbon of map.ribbons) {
    const key = `${ribbon.line}|${ribbon.color}|${ribbon.status}`
    const entry = grouped.get(key) ?? { color: ribbon.color, status: ribbon.status, runs: [] }
    entry.runs.push(simplify(ribbon.frames[OCTILINEAR], SIMPLIFY_EPSILON))
    grouped.set(key, entry)
  }
  const bands = [...grouped.values()].flatMap((entry) =>
    chain(entry.runs).map((run) => ({
      d: toPath(run),
      color: entry.color,
      status: entry.status,
      ...plateShift(entry.color),
    })),
  )

  const centre = graphCentre(slug)
  const coordinates = `${centre.lat.degrees}°${String(centre.lat.minutes).padStart(2, '0')}′${centre.lat.hemisphere} · ${centre.lon.degrees}°${String(centre.lon.minutes).padStart(2, '0')}′${centre.lon.hemisphere}`
  const machineLine = [
    'IND',
    city.name.slice(0, 3).toUpperCase(),
    city.network.replace(/[^A-Za-z]/g, '').toUpperCase(),
    `${map.stations.length}S`,
    ISSUED,
  ]
    .join('<')
    .padEnd(34, '<')
    .slice(0, 34)

  return {
    slug,
    name: city.name,
    network: city.network,
    field: { x: 0, y: 0, ...FIELD },
    stamp: STAMP,
    printed,
    ground: SERIES_FIELD,
    paperTone: SERIES_PAPER,
    base: SERIES_BASE,
    accent: vividColor(map.lines),
    contourTones: ['#26262f', '#2c2c38'],
    // Microprinting: the machine line repeated at a size where it reads as a
    // hairline rule until you zoom in, which is the point of it. Sized to the
    // panel from the glyph advance and cut to length, because repeating by a
    // fixed count runs it off the paper.
    microtext: microprint(machineLine, printed.width - MICROTEXT_INSET * 2),
    microtextWidth: printed.width - MICROTEXT_INSET * 2,
    serial: `${city.name.slice(0, 3).toUpperCase()} · 0001 · ${ISSUED}`,
    perforation: perforation(STAMP.width, STAMP.height, PERF_RADIUS, PERF_PITCH),
    perforationUnit: perforation(STAMP.width, STAMP.height, PERF_RADIUS, PERF_PITCH, true),
    diagramTransform: `translate(${fixed(tx)} ${fixed(ty)}) scale(${scale.toFixed(4)})`,
    diagram: { tx, ty, scale },
    // One concatenated path so each topographic layer costs a single node
    // instead of one per edge.
    networkPath: bands.map((band) => band.d).join(''),
    contours: Array.from({ length: CONTOUR_LAYERS }, (_, i) => ({
      width: CONTOUR_WIDEST - i * CONTOUR_STEP,
      tone: i % 2,
    })),
    hairline: CONTOUR_HAIRLINE,
    octagram: octagram(OCTAGRAM_RADIUS),
    cancel: {
      ...CANCEL,
      arc: `M${CANCEL.x - CANCEL.inner + 14} ${CANCEL.y}A${CANCEL.inner - 14} ${CANCEL.inner - 14} 0 0 1 ${CANCEL.x + CANCEL.inner - 14} ${CANCEL.y}`,
      killers: killerBars(CANCEL.x, CANCEL.y, FIELD.width + 40),
    },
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
    // ponytail: band width is field-space, divided back out of the schematic
    // scale. Stays under layouts.ts BAND_GAP for Bengaluru because no two lines
    // share track there; Mumbai's shared corridors need the gap raised first.
    bandWidth: BAND_WIDTH / scale,
    casingWidth: (BAND_WIDTH + CASING_EXTRA) / scale,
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
