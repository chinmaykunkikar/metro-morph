import { LAYOUTS, buildCity, pick, type CityMap } from './layouts'
import { placeLabels, labelBox, type Box, type PlacedLabel } from './labels'
import { separate } from './separate'
import { CITIES } from './cities'

const SCHEMATIC = LAYOUTS.indexOf('octilinear')

export const VARIANTS = ['series', 'unnamed', 'mono', 'vivid'] as const
export type Variant = (typeof VARIANTS)[number]

export const PLATE: Record<Variant, string> = {
  series: 'PLATE A · SERIES',
  unnamed: 'PLATE B · UNNAMED',
  mono: 'PLATE C · MONOCHROME',
  vivid: 'PLATE D · UNTEMPERED',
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
// The halo is neutral: not the city's ink, and not plain white either. Tinted a
// couple of points toward the same blue the near-blacks carry, so the light reads
// as belonging to the series rather than as a lamp pointed at it.
const SERIES_HALO = '#bdbec9'

const PERF_RADIUS = 12
const PERF_PITCH = 28
const PERF_JITTER = 1.2
// Solid paper kept clear at each corner, measured to the first bite centre.
const PERF_CORNER = 30

// The schematic is fitted inside the printed panel and pushed off-axis. The
// unnamed plate scales past the panel instead, so the network is cropped by the
// perforation rather than drifting out onto the surround.
const DIAGRAM_INSET = 58
const DIAGRAM_TOP = 186
// The footer is two rules and the microprinting now that the line table is gone,
// and the height it used to take belongs to the map.
const DIAGRAM_BOTTOM = 122
const BAND_PERCENTILE = 0.15
const BAND_SHARE = 0.5
const BAND_FLOOR = 4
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
export const MAJOR_LABELS = 12

// Named stops are a curation, not a derivation. Promoted stations are labelled
// even when the topology says they are ordinary, and get first refusal at a slot;
// suppressed ones keep their glyph and lose their name.
//
// `keep` replaces the topological rule outright, in its own order. Past a certain
// size "every interchange and every terminus" stops being a curation: Delhi has 43
// of them, only 19 fit, and which 19 was decided by where the diagram happened to
// have room — so Madhuban Chowk and Dhansa Bus Stand were printed while Rajiv
// Chowk, Kashmere Gate and Central Secretariat were dropped. A list puts the
// famous stops first and lets the placer drop from the bottom.
//
// Kashmere Gate is listed first and still does not print. It is the one station
// where three lines meet, so its own bands and glyphs fill every slot in both
// rings, and its name is eight times the station spacing at the scale a landscape
// network gets inside a portrait panel. It stays at the top of the list because
// that is the editorial intent; what it needs is a bigger diagram, not a longer
// list.
const LABEL_POLICY: Record<string, { keep?: string[]; promote?: string[]; suppress?: string[] }> = {
  delhi: {
    keep: [
      'Kashmere Gate',
      'New Delhi',
      'Rajiv Chowk',
      'Central Secretariat',
      'Kalkaji Mandir',
      'Hauz Khas',
      'Botanical Garden',
      'Dwarka Sector 21',
    ],
  },
  mumbai: {
    promote: ['Thane', 'Vashi'],
    suppress: [
      'Sandhurst Road',
      'Mankhurd',
      'Kopar',
      'Dativali',
      'D. N. Nagar',
      'Kashigaon',
      'Sanpada',
      'Grant Road',
      'Mahalaxmi',
      'Baman-Dongri',
      'Jogeshwari',
      'Uran',
      'Nerul',
      // Collides with Dadar on every frame of the morph, and Dadar is the more
      // recognisable stop by far. Same story for the other two: the losing name
      // sits within one label box of an interchange the reader already knows.
      'Vadala Road',
      'Diamond Garden',
      'Mandale',
    ],
  },
}
// Names may run off the printed panel onto the paper margin, which is where the
// room is, but they have to clear the teeth: the label group is clipped by the
// perforation itself, and a bite reaches PERF_RADIUS plus its jitter inward. At the
// 14 this used to be, Delhi's Botanical Garden passed the frame test and then had
// its last letter eaten by a scallop.
const LABEL_BLEED = PERF_RADIUS + PERF_JITTER + 8
const RING_RADIUS = 8
const DOT_RADIUS = 4.5
const GLYPH_STROKE = 2
// Only enough to collapse the collinear samples between corners. It was 2, to
// absorb the micro-zigzags octi used to emit, and at 2 it was also eating the
// elbows: every edge came out as a single chord between its endpoints, which put
// the shape back at an arbitrary angle after the layout had become exact. The
// zigzags are gone now that the routing is generated rather than sampled, so this
// only has to beat floating-point noise on a straight run.
const SIMPLIFY_EPSILON = 0.05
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
  halo: string
  accent: string
  contourTones: [string, string]
  microtext: string
  microtextWidth: number
  serial: string
  perforation: string
  perforationUnit: string
  diagramTransform: string
  diagram: { tx: number; ty: number; scale: number }
  sweep: { x1: number; y1: number; x2: number; y2: number }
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
  interchangeCount: number
  denomination: string
  issued: string
  coordinates: string
  machineLine: string
}

type GraphFile = { features: { geometry: { type: string; coordinates: number[] } }[] }

const graphFiles = import.meta.glob<GraphFile>('../../data/out/*-graph.json', { eager: true })

const fixed = (value: number) => value.toFixed(1)

// Bites are inset from both ends so each corner keeps a solid lobe of paper, the
// way a real sheet does: the pins cannot punch closer to the corner than their own
// spacing without tearing it off. Starting them half a pitch in left about two
// units of paper at each corner, so the corner came out as a thin nub between two
// bites instead of a square of material.
function bites(length: number, pitch: number, corner: number) {
  const span = length - corner * 2
  const count = Math.max(3, Math.round(span / pitch))
  const step = span / count
  return Array.from({ length: count }, (_, i) => corner + (i + 0.5) * step)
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
  const across = bites(width, pitch, PERF_CORNER)
  const down = bites(height, pitch, PERF_CORNER)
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

// Ink is worked in OKLab rather than by editing the hexes in the pipeline: those
// are the real operator colours and the data should keep saying so. What is muted
// is the printing, which is also true of the thing being imitated.
const INK_CHROMA = 0.75

// Loudness on near-black paper is a lightness effect, not a chroma one, which is
// why taking a quarter of the chroma out did not settle the plate: holding L is
// the whole point of the desaturation, so a bright ink just went chalky at the
// same brightness.
//
// Measured on the raw inks, Mumbai spans L 0.383 for the Harbour Line, which is
// 1.9:1 against the panel and drowning in it, to 0.875 for Nerul-Uran, which is
// 13.5:1 and shouting — a 0.49 spread with no hierarchy behind it, and the loudest
// ink on the sheet belongs to a four-station branch. A band compresses every ink
// into one narrow range instead, keeping their order so the real relationship
// survives as a trace. Hue is untouched either way.
const TEMPERED = { chroma: 0.58, band: [0.5, 0.62] as [number, number] }
const TREATMENT: Record<Variant, { chroma: number; band?: [number, number] }> = {
  series: TEMPERED,
  unnamed: TEMPERED,
  mono: TEMPERED,
  // Kept as the reference plate: the operator inks at full lightness, which is
  // what the series is quieter than.
  vivid: { chroma: INK_CHROMA },
}

type Oklab = { L: number; a: number; b: number }

function toLinear(channel: number) {
  return channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4)
}

function toGamma(channel: number) {
  const bounded = Math.min(1, Math.max(0, channel))
  return bounded <= 0.0031308 ? 12.92 * bounded : 1.055 * Math.pow(bounded, 1 / 2.4) - 0.055
}

function toOklab(hex: string): Oklab | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!match) return null
  const value = parseInt(match[1], 16)
  const r = toLinear(((value >> 16) & 255) / 255)
  const g = toLinear(((value >> 8) & 255) / 255)
  const b = toLinear((value & 255) / 255)

  const long = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const medium = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const short = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)

  return {
    L: 0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short,
    a: 1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short,
    b: 0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short,
  }
}

function fromOklab({ L, a, b }: Oklab) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3

  const out = [
    toGamma(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    toGamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    toGamma(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ]
  return `#${out.map((c) => Math.round(c * 255).toString(16).padStart(2, '0')).join('')}`
}

// One press for the whole plate: every ink the city uses goes through the same
// transform, so the lookup is built once and the bands, the legend swatches and the
// accent all read from it rather than each converting their own hex.
//
// The band is normalised against the operational lines only, and per city, so each
// plate levels itself. A line under construction is remapped by the same ramp and
// clamped to its ends instead of widening it: on Mumbai, one dashed future line
// would otherwise set the range every operating line is compressed against.
export function seriesInk(map: CityMap, variant: Variant = 'series') {
  return inkPlate(map, variant)
}

/**
 * The stops worth naming, in the order they should win a contested slot. Shared
 * with the morph so the same stations are named at every stage of it, rather than
 * the schematic curating itself and the geographic view labelling all 185.
 */
export function curated(map: CityMap, slug: string) {
  const policy = LABEL_POLICY[slug] ?? {}
  if (policy.keep) {
    const rank = new Map(policy.keep.map((name, index) => [name, index]))
    const kept = map.stations.filter((station) => rank.has(station.label))
    // A name that matches nothing is a typo or a station OSM calls something else,
    // and it fails by quietly printing one fewer label than intended.
    if (kept.length < rank.size) {
      const found = new Set(kept.map((station) => station.label))
      const absent = policy.keep.filter((name) => !found.has(name))
      console.info(`[stamp] ${slug}: kept label(s) matching no station: ${absent.join(', ')}`)
    }
    return kept.sort((a, b) => rank.get(a.label)! - rank.get(b.label)!)
  }
  const promoted = new Set(policy.promote ?? [])
  const suppressed = new Set(policy.suppress ?? [])
  return map.stations
    .filter(
      (station) =>
        !suppressed.has(station.label) &&
        (promoted.has(station.label) || station.interchange || station.degree === 1),
    )
    .sort(
      (a, b) =>
        Number(promoted.has(b.label)) - Number(promoted.has(a.label)) ||
        b.lines - a.lines ||
        b.degree - a.degree ||
        a.label.localeCompare(b.label),
    )
}

/**
 * The furniture around the schematic — the four anchor points inside the panel,
 * the totals string across the footer, the title's ceiling and the ring key. Both
 * the live stamp component and the sheet used underneath the morph render the same
 * thing at these coordinates, so it is derived once here rather than typed twice.
 */
export function furniture(art: StampArt) {
  const { printed } = art
  const block = {
    left: printed.x + 26,
    right: printed.x + printed.width - 26,
    key: printed.y + printed.height - 74,
    totals: printed.y + printed.height - 40,
  }
  const totals = [
    `${art.lineCount} ${art.lineCount === 1 ? 'LINE' : 'LINES'}`,
    `${art.stationCount} STATIONS`,
    `${art.interchangeCount} ${art.interchangeCount === 1 ? 'INTERCHANGE' : 'INTERCHANGES'}`,
  ].join('  ·  ')
  // The title runs in the column left of the denomination and the foil star, and
  // is sized to fit it. The ratio is deliberately wider than this machine's thin
  // face measures, so a host that resolves a heavier fallback still clears.
  const titleCeiling = 38
  const titleColumn = printed.width - 126
  const titleSize = Math.min(titleCeiling, titleColumn / Math.max(art.network.length * 0.66, 1))
  // Keys the notation the diagram actually uses: the two ring sizes drawn on the
  // schematic, at the sizes they are drawn.
  const glyphKey = [
    { radius: 8, label: 'INTERCHANGE' as const },
    { radius: 4.5, label: 'TERMINUS' as const },
  ]
  return { block, totals, titleSize, glyphKey }
}

function inkPlate(map: CityMap, variant: Variant) {
  const { chroma, band } = TREATMENT[variant]
  const inks = [
    ...new Set([...Object.values(map.lines).map((line) => line.color), ...map.ribbons.map((ribbon) => ribbon.color)]),
  ]
  const lab = new Map<string, Oklab>()
  for (const hex of inks) {
    const value = toOklab(hex)
    if (value) lab.set(hex, value)
  }

  const operational = Object.values(map.lines)
    .filter((line) => line.status === 'operational')
    .map((line) => lab.get(line.color)?.L)
    .filter((value): value is number => value !== undefined)
  const low = Math.min(...operational)
  const high = Math.max(...operational)

  const plate = new Map<string, string>()
  for (const [hex, { L, a, b }] of lab) {
    const muted = { a: a * chroma, b: b * chroma }
    if (!band || operational.length === 0) {
      plate.set(hex, fromOklab({ L, ...muted }))
      continue
    }
    const t = high === low ? 0.5 : Math.min(1, Math.max(0, (L - low) / (high - low)))
    plate.set(hex, fromOklab({ L: band[0] + t * (band[1] - band[0]), ...muted }))
  }
  return (hex: string) => plate.get(hex) ?? hex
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

export function bandCorridors(map: CityMap, frame: number, halfWidth: number): Box[] {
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

export function buildStamp(slug: string, variant: Variant = 'series'): StampArt {
  const city = CITIES.find((entry) => entry.slug === slug)
  if (!city) throw new Error(`unknown city ${slug}`)

  const map = buildCity(slug)
  const bounds = frameBounds(map, SCHEMATIC, BAND_WIDTH)
  const ink = inkPlate(map, variant)

  const printed = {
    x: STAMP.x + PAPER_MARGIN,
    y: STAMP.y + PAPER_MARGIN,
    width: STAMP.width - PAPER_MARGIN * 2,
    height: STAMP.height - PAPER_MARGIN * 2,
  }

  // The zone clears the masthead above and the data block below, rather than
  // running the full panel and letting a dense network overrun both.
  const zone = {
    x: printed.x + DIAGRAM_INSET,
    y: printed.y + DIAGRAM_TOP,
    width: printed.width - DIAGRAM_INSET * 2,
    height: printed.height - DIAGRAM_TOP - DIAGRAM_BOTTOM,
  }
  const fit = Math.min(zone.width / bounds.width, zone.height / bounds.height)
  const scale = variant === 'unnamed' ? fit * DIAGRAM_CROP : fit

  // Ink weight follows the room each station actually got, measured in rendered
  // units so it tracks both things at once: shrink the diagram and the bands
  // shrink with it, and a network whose stops sit closer together gets thinner
  // bands than one with the same footprint and a third as many.
  //
  // The tight end of the distribution rather than the middle. Mumbai's median
  // spacing is wider than Bengaluru's, because the long suburban arms drag it up,
  // while the core the bands have to survive is a good deal tighter.
  const spans = map.ribbons
    .map((ribbon) => {
      const frame = ribbon.frames[SCHEMATIC]
      return Math.hypot(frame[frame.length - 2] - frame[0], frame[frame.length - 1] - frame[1])
    })
    .sort((a, b) => a - b)
  const tight = (spans[Math.floor(spans.length * BAND_PERCENTILE)] ?? 0) * scale
  const band = Math.min(BAND_WIDTH, Math.max(BAND_FLOOR, tight * BAND_SHARE))
  const inked = band / BAND_WIDTH
  const tx = zone.x + (zone.width - bounds.width * scale) * DIAGRAM_BIAS_X - bounds.x * scale
  const ty = zone.y + (zone.height - bounds.height * scale) * DIAGRAM_BIAS_Y - bounds.y * scale

  const labelViewBox = [
    (STAMP.x + LABEL_BLEED - tx) / scale,
    (STAMP.y + LABEL_BLEED - ty) / scale,
    (STAMP.width - LABEL_BLEED * 2) / scale,
    (STAMP.height - LABEL_BLEED * 2) / scale,
  ].join(' ')

  const type = { fontSize: LABEL_SIZE / scale, offset: (LABEL_SIZE + RING_RADIUS) / scale }

  // On a dense network the contested slots decide whether the map reads, so the
  // order matters more than the packing. Most lines first, then most edges.
  //
  // The lists on top of that are editorial, and have to be: which stops a reader
  // needs is not a property of the graph. Vashi is the case in point. Folding
  // Trans-Harbour into Harbour leaves one line arriving on both sides of it, so
  // the interchange test correctly says it is a through station, and it is still
  // the one you would name in Navi Mumbai.
  const named = curated(map, slug)

  const wide = bandCorridors(map, SCHEMATIC, (BAND_WIDTH / scale) * 0.5)
  const narrow = bandCorridors(map, SCHEMATIC, (BAND_WIDTH / scale) * 0.22)

  // The glyphs are hard at every strictness, including where the bands are soft. A
  // name may be printed over a line, because the knockout cuts a clean gap in it and
  // the line continues out the other side; printed over a ring it eats an arc out of
  // it, and a broken interchange ring reads as a fault in the printing rather than
  // as a name crossing a route.
  const marked = (RING_RADIUS * inked + GLYPH_STROKE) / scale
  const glyphs: Box[] = map.stations
    .filter((station) => station.interchange || station.degree === 1)
    .map((station) => {
      const [x, y] = station.frames[SCHEMATIC]
      return { left: x - marked, right: x + marked, top: y - marked, bottom: y + marked }
    })
  const boxes = (labels: PlacedLabel[]) => labels.map((label) => labelBox(label, type.fontSize))

  // The busiest nodes are the hardest to label, because their own bands radiate
  // in every direction and block all eight slots. Dadar has six edges, so it lost
  // its name to Kashigaon while ranking far above it. They get first refusal, and
  // against the narrow corridors, since a name reads through a band's halo.
  const editorial = LABEL_POLICY[slug]?.keep !== undefined
  const majors = placeLabels(named.slice(0, MAJOR_LABELS), SCHEMATIC, labelViewBox, {
    ...type,
    reserved: editorial ? glyphs : [...narrow, ...glyphs],
    soft: editorial ? narrow : undefined,
  })
  const rest = placeLabels(named.slice(MAJOR_LABELS), SCHEMATIC, labelViewBox, {
    ...type,
    reserved: [...boxes(majors.placed), ...wide, ...glyphs],
  })
  const retry = placeLabels([...majors.missing, ...rest.missing], SCHEMATIC, labelViewBox, {
    ...type,
    reserved: [...boxes(majors.placed), ...boxes(rest.placed), ...narrow, ...glyphs],
  })
  const placed = [...majors.placed, ...rest.placed, ...retry.placed]
  if (retry.dropped > 0) console.info(`[stamp] ${slug}: ${retry.dropped} label(s) had no free slot`)

  const grouped = new Map<string, { color: string; status: string; runs: number[][] }>()
  for (const ribbon of map.ribbons) {
    const key = `${ribbon.line}|${ribbon.color}|${ribbon.status}`
    const entry = grouped.get(key) ?? { color: ribbon.color, status: ribbon.status, runs: [] }
    entry.runs.push(simplify(ribbon.frames[SCHEMATIC], SIMPLIFY_EPSILON))
    grouped.set(key, entry)
  }
  // Separated at the casing width, so the two bands end up touching casings rather
  // than overlapping ink: the same spacing a shared corridor gets from BAND_GAP.
  const casing = (band + CASING_EXTRA * inked) / scale
  const joined = [...grouped.entries()].flatMap(([key, entry]) =>
    chain(entry.runs).map((points) => ({ line: key, points, entry })),
  )
  // Detected at the band width and moved by the casing width. Detecting at the
  // casing width instead would flag the shared corridors layouts.ts has already
  // spaced by BAND_GAP and pull them apart a second time.
  const apart = separate(
    joined.map(({ line, points }) => ({ line, points })),
    band / scale,
    casing,
  )
  if (apart.moved > 0) {
    const note = apart.stuck > 0 ? `, ${apart.stuck} with no room to move` : ''
    console.info(`[stamp] ${slug}: separated ${apart.moved} buried run(s)${note}`)
  }
  const bands = joined.map(({ entry }, index) => ({
    d: toPath(apart.runs[index]),
    color: ink(entry.color),
    status: entry.status,
    ...plateShift(entry.color),
  }))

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
    halo: SERIES_HALO,
    accent: ink(vividColor(map.lines)),
    // Two tones a hair off the panel, alternating so consecutive rings separate.
    // Kept this close on purpose: the tint should be at the edge of noticing,
    // felt as a surface rather than read as a second set of lines.
    contourTones: ['#16161c', '#18181f'],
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
    // The monochrome plate strokes every band from one film rather than per band,
    // so the sweep is stated in the schematic's own coordinates across the corner
    // the network occupies. A per-band gradient would restart on each line, and a
    // band with no width or no height at all has a degenerate bounding box.
    sweep: {
      x1: bounds.x,
      y1: bounds.y + bounds.height,
      x2: bounds.x + bounds.width,
      y2: bounds.y,
    },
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
        x: station.frames[SCHEMATIC][0],
        y: station.frames[SCHEMATIC][1],
      })),
    labels: placed,
    // ponytail: band width is field-space, divided back out of the schematic
    // scale. Stays under layouts.ts BAND_GAP for Bengaluru because no two lines
    // share track there; Mumbai's shared corridors need the gap raised first.
    bandWidth: band / scale,
    casingWidth: casing,
    labelSize: LABEL_SIZE / scale,
    ringRadius: (RING_RADIUS * inked) / scale,
    dotRadius: (DOT_RADIUS * inked) / scale,
    glyphStroke: (GLYPH_STROKE * inked) / scale,
    stationCount: map.stations.length,
    lineCount: Object.values(map.lines).filter((line) => line.status === 'operational').length,
    interchangeCount: map.stations.filter((station) => station.interchange).length,
    denomination: DENOMINATION,
    issued: ISSUED,
    coordinates,
    machineLine,
  }
}
