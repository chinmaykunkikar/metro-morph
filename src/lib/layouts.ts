export type Point = [number, number]

export type Ribbon = {
  color: string
  status: string
  line: string
  frames: number[][]
}

export type Station = {
  id: string
  label: string
  degree: number
  lines: number
  interchange: boolean
  frames: number[][]
}

export type CityMap = {
  city: string
  size: number
  viewBox: string
  layouts: string[]
  ribbons: Ribbon[]
  stations: Station[]
  lines: Record<string, { color: string; status: string; stations: number }>
  termini: Record<string, string[]>
}

// Two frames: geography, and the settled curvilinear plate the natural engine
// draws. The four grid styles still exist as pipeline outputs; they stopped
// being morph beats when the natural style became every city's assigned class.
export const LAYOUTS = ['geographic', 'natural'] as const

const SAMPLES = 18
const SIZE = 1000
const PAD = 70
const BAND_GAP = 11

type Feature = {
  geometry: { type: string; coordinates: number[] | number[][] }
  properties: Record<string, any>
}

const geoFiles = import.meta.glob<{ features: Feature[] }>('../../data/out/*-geo.json', { eager: true })
const layoutFiles = import.meta.glob<{ features: Feature[] }>('../../data/out/*-layout.json', { eager: true })
const lineFiles = import.meta.glob<Record<string, any>>('../../data/out/*-lines.json', { eager: true })

export function pick<T>(files: Record<string, T>, suffix: string): T {
  const hit = Object.entries(files).find(([path]) => path.endsWith(suffix))
  if (!hit) throw new Error(`missing data file *${suffix}; run "make CITY=<city>" in the pipeline first`)
  const module = hit[1] as T & { default?: T }
  return module.default ?? module
}

// BMRCL sold naming rights, so OSM carries the sponsor as part of the official
// station name. The sponsor is not what the station is called.
const RENAMES: Record<string, string> = {
  'Delta Electronics Bommasandra': 'Bommasandra',
  // OSM names the Airport Express platforms after the terminal building. Everyone
  // else, including DMRC's own map, calls the interchange New Delhi.
  'New Delhi Airport Express Terminal': 'New Delhi',
}

// Shares a metropolitan area but not an operator, or not the mode.
const EXCLUDED: Record<string, string[]> = {
  mumbai: ['Navi Mumbai Line 1', 'Monorail'],
}

// Branches that OSM carries as separate routes but the operator numbers and
// paints as one line, which is why they arrive sharing a hex. Left separate they
// print two identical legend rows and read as an interchange at every junction.
const MERGED: Record<string, Record<string, string>> = {
  mumbai: {
    'Line 2B': 'Line 2',
    'Line 9': 'Line 7',
    // Thane to Vashi is Harbour service, so the corridor is one line. Kept
    // separate it drew a second band alongside the first for its whole length
    // and marked every stop along it as an interchange.
    'Trans-Harbour Line': 'Harbour Line',
  },
}

export function shortLabel(name: string) {
  if (RENAMES[name]) return RENAMES[name]
  const stripped = name
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[,\s]+$/, '')
  if (stripped.length <= 24 || !stripped.includes(',')) return stripped
  const tail = stripped.split(',').pop()!.trim()
  return tail.length > 2 && tail.length < stripped.length ? tail : stripped
}

function split(collection: { features: Feature[] }) {
  const nodes = new Map<string, Point>()
  const labels = new Map<string, string>()
  const edges: { from: string; to: string; coords: Point[]; lines: any[] }[] = []

  const byId = new Map<string, string>()
  for (const feature of collection.features) {
    if (feature.geometry.type !== 'Point') continue
    const { id, station_id, station_label } = feature.properties
    byId.set(id, station_id)
    nodes.set(station_id, feature.geometry.coordinates as Point)
    labels.set(station_id, station_label ?? '')
  }
  for (const feature of collection.features) {
    if (feature.geometry.type !== 'LineString') continue
    const from = byId.get(feature.properties.from)
    const to = byId.get(feature.properties.to)
    if (!from || !to) continue
    edges.push({ from, to, coords: feature.geometry.coordinates as Point[], lines: feature.properties.lines ?? [] })
  }
  return { nodes, labels, edges }
}

// Every frame needs the same vertex count per edge so the morph can interpolate
// between them, but sampling at even arc length walks straight past the corners
// of an octilinear elbow. Simplify then rebuilds each corner from whichever
// samples happened to straddle it, which cuts it, and a cut 45 degree corner is
// an arbitrary angle: it put a fifth of Mumbai's ink back off the grid after the
// layout itself had become exact.
//
// So spend the budget on the corners first. Every original vertex survives, and
// the remaining points are distributed along the segments by length.
function resample(coords: Point[], count: number): Point[] {
  if (coords.length < 2) return Array.from({ length: count }, () => coords[0] ?? [0, 0])
  if (coords.length <= count) return withVertices(coords, count)
  return evenly(coords, count)
}

function withVertices(coords: Point[], count: number): Point[] {
  const segments = coords.length - 1
  const lengths = coords
    .slice(1)
    .map((point, i) => Math.hypot(point[0] - coords[i][0], point[1] - coords[i][1]))
  const total = lengths.reduce((sum, length) => sum + length, 0)
  if (total === 0) return Array.from({ length: count }, () => coords[0])

  const spare = count - coords.length
  const quota = lengths.map((length) => (spare * length) / total)
  const share = quota.map(Math.floor)
  const shortfall = spare - share.reduce((sum, n) => sum + n, 0)
  const byRemainder = quota
    .map((q, i) => [q - share[i], i] as [number, number])
    .sort((a, b) => b[0] - a[0] || a[1] - b[1])
  for (let i = 0; i < shortfall; i += 1) share[byRemainder[i % segments][1]] += 1

  const out: Point[] = [coords[0]]
  for (let i = 0; i < segments; i += 1) {
    const [ax, ay] = coords[i]
    const [bx, by] = coords[i + 1]
    for (let j = 1; j <= share[i]; j += 1) {
      const t = j / (share[i] + 1)
      out.push([ax + (bx - ax) * t, ay + (by - ay) * t])
    }
    out.push(coords[i + 1])
  }
  return out
}

function evenly(coords: Point[], count: number): Point[] {
  const cum = [0]
  for (let i = 1; i < coords.length; i += 1) {
    cum.push(cum[i - 1] + Math.hypot(coords[i][0] - coords[i - 1][0], coords[i][1] - coords[i - 1][1]))
  }
  const total = cum[cum.length - 1]
  if (total === 0) return Array.from({ length: count }, () => coords[0])

  const out: Point[] = []
  let j = 0
  for (let i = 0; i < count; i += 1) {
    const target = (total * i) / (count - 1)
    while (j < cum.length - 2 && cum[j + 1] < target) j += 1
    const span = cum[j + 1] - cum[j]
    const t = span === 0 ? 0 : (target - cum[j]) / span
    out.push([
      coords[j][0] + t * (coords[j + 1][0] - coords[j][0]),
      coords[j][1] + t * (coords[j + 1][1] - coords[j][1]),
    ])
  }
  return out
}

function fitter(points: Point[]) {
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  const spanX = Math.max(maxX - minX, 1e-9)
  const spanY = Math.max(maxY - minY, 1e-9)
  const scale = (SIZE - 2 * PAD) / Math.max(spanX, spanY)
  const offX = (SIZE - spanX * scale) / 2
  const offY = (SIZE - spanY * scale) / 2
  return (p: Point): Point => [
    round(offX + (p[0] - minX) * scale),
    round(SIZE - (offY + (p[1] - minY) * scale)),
  ]
}

function round(value: number) {
  return Math.round(value * 10) / 10
}

// Ribbons carry the route id, the line table is keyed by name: lPurple_Line
// against "Purple Line".
function lineKey(id: string | undefined) {
  return (id ?? '').replace(/^l/, '').replace(/_/g, ' ')
}

// One pass per line over the edges that survived filtering. A station is a
// terminus of a line when only one of that line's edges reaches it, which is not
// the same as being a terminus of the network. Termini run west to east off the
// geographic frame, the way a printed legend lists a route.
//
// Station counts come from here rather than the line table, because merging two
// branches cannot be done by adding their totals: they share their junction.
function surveyLines(
  edges: { from: string; to: string; lines: string[] }[],
  nodes: Map<string, Point>,
) {
  const reach = new Map<string, Map<string, number>>()
  for (const edge of edges) {
    for (const line of edge.lines) {
      const perStation = reach.get(line) ?? new Map<string, number>()
      for (const end of [edge.from, edge.to]) perStation.set(end, (perStation.get(end) ?? 0) + 1)
      reach.set(line, perStation)
    }
  }

  const termini: Record<string, string[]> = {}
  const served: Record<string, number> = {}
  for (const [line, perStation] of reach) {
    served[line] = perStation.size
    termini[line] = [...perStation]
      .filter(([, count]) => count === 1)
      .map(([id]) => id)
      .sort((a, b) => {
        const left = nodes.get(a) ?? [0, 0]
        const right = nodes.get(b) ?? [0, 0]
        return left[0] - right[0] || left[1] - right[1]
      })
  }
  return { termini, served }
}

// Offsets each segment on its own normal and mitres the joins, so every segment
// stays parallel to the one it came from. Displacing each vertex along the
// bisector of its neighbours is cheaper but tilts both adjoining segments, which
// took a corridor of exact 45 degree elbows and put 71 of Mumbai's segments back
// at arbitrary angles wherever lines share track.
const MITRE_LIMIT = 4

function offsetPolyline(points: Point[], distance: number): Point[] {
  if (distance === 0 || points.length < 2) return points

  const normals = points.slice(1).map((next, i) => {
    const dx = next[0] - points[i][0]
    const dy = next[1] - points[i][1]
    const length = Math.hypot(dx, dy) || 1
    return [(-dy / length) * distance, (dx / length) * distance] as Point
  })

  const shift = (point: Point, normal: Point): Point => [point[0] + normal[0], point[1] + normal[1]]
  const out: Point[] = [shift(points[0], normals[0])]

  for (let i = 1; i < points.length - 1; i += 1) {
    const before: Point = [points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]]
    const after: Point = [points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]]
    const cross = before[0] * after[1] - before[1] * after[0]
    const start = shift(points[i - 1], normals[i - 1])
    const target = shift(points[i], normals[i])

    // Collinear, or a mitre long enough to spike: translate instead.
    if (Math.abs(cross) < 1e-9) {
      out.push(target)
      continue
    }
    const t = ((target[0] - start[0]) * after[1] - (target[1] - start[1]) * after[0]) / cross
    const corner: Point = [start[0] + before[0] * t, start[1] + before[1] * t]
    const reach = Math.hypot(corner[0] - points[i][0], corner[1] - points[i][1])
    out.push(reach > Math.abs(distance) * MITRE_LIMIT ? target : corner)
  }

  out.push(shift(points[points.length - 1], normals[normals.length - 1]))
  return out
}

export function buildCity(city: string): CityMap {
  const lines = pick(lineFiles, `${city}-lines.json`) as CityMap['lines']
  const sources = [
    split(pick(geoFiles, `${city}-geo.json`)),
    split(pick(layoutFiles, `${city}-natural-layout.json`)),
  ]

  const fits = sources.map((source) => fitter([...source.nodes.values()]))
  const rawBase = sources[0]

  // Only what is carrying passengers, and not the Navi Mumbai network, which is
  // a separate operator. Dropped here rather than in the pipeline because the
  // committed layouts were solved before this rule; the pipeline needs the same
  // edit to CITY_LINES before the next octi run reflows without them.
  const drop = new Set(EXCLUDED[city] ?? [])
  const merge = MERGED[city] ?? {}
  const carries = (key: string) =>
    !drop.has(key) && (lines[key]?.status ?? 'operational') === 'operational'

  // Every edge reduced to the canonical line keys it carries, so nothing
  // downstream has to know about route ids, branch naming or the merge table.
  const base = {
    ...rawBase,
    edges: rawBase.edges
      .map((edge) => ({
        ...edge,
        lines: [
          ...new Set(
            edge.lines
              .map((line: any) => lineKey(line.id))
              .filter(carries)
              .map((key: string) => merge[key] ?? key),
          ),
        ] as string[],
      }))
      .filter((edge) => edge.lines.length > 0),
  }

  const degree = new Map<string, number>()
  const touching = new Map<string, Set<string>>()
  const arriving = new Map<string, Set<string>>()
  for (const edge of base.edges) {
    const signature = [...edge.lines].sort().join('+')
    for (const end of [edge.from, edge.to]) {
      degree.set(end, (degree.get(end) ?? 0) + 1)
      if (!touching.has(end)) touching.set(end, new Set())
      for (const line of edge.lines) touching.get(end)!.add(line)
      if (!arriving.has(end)) arriving.set(end, new Set())
      arriving.get(end)!.add(signature)
    }
  }

  // Two lines calling at a station is not an interchange. Western and Harbour run
  // alongside each other from Churchgate to Andheri, so by that test Bandra, Khar
  // Road and Santa Cruz all qualified and the map filled up with names of places
  // you cannot change trains at.
  //
  // What makes an interchange is the set of lines *changing* here: look back and
  // look forward, and if every edge arriving carries the same lines, this is a
  // through station however many lines that is. A junction still counts, because
  // a line dividing is a decision even when it is one line: Central splits for
  // Kasara and Khopoli at Kalyan and OSM carries that as a single route.
  const isInterchange = (id: string) =>
    (arriving.get(id)?.size ?? 0) > 1 || (degree.get(id) ?? 0) > 2

  // A station left with no edges belonged only to a dropped line, so it would
  // otherwise sit on the diagram as an unconnected glyph with a name.
  const present = [...rawBase.nodes.keys()].filter((id) => degree.has(id))

  const stations: Station[] = present.map((id) => ({
    id,
    label: shortLabel(base.labels.get(id) ?? ''),
    degree: degree.get(id) ?? 0,
    lines: touching.get(id)?.size ?? 0,
    interchange: isInterchange(id),
    frames: sources.map((source, i) => {
      const point = source.nodes.get(id)
      return point ? fits[i](point) : [0, 0]
    }),
  }))

  const ribbons: Ribbon[] = []
  for (const edge of base.edges) {
    const key = `${edge.from}|${edge.to}`
    const perLayout = sources.map((source, i) => {
      const match =
        source.edges.find((e) => `${e.from}|${e.to}` === key) ??
        source.edges.find((e) => `${e.to}|${e.from}` === key)
      if (!match) return null
      const coords = match.from === edge.from ? match.coords : [...match.coords].reverse()
      return resample(coords, SAMPLES).map(fits[i])
    })
    if (perLayout.some((frame) => frame === null)) continue

    const count = edge.lines.length || 1
    edge.lines.forEach((line: string, index: number) => {
      const shift = (index - (count - 1) / 2) * BAND_GAP
      const raw = lines[line]?.color ?? '888888'
      ribbons.push({
        color: raw.startsWith('#') ? raw : `#${raw}`,
        status: lines[line]?.status ?? 'operational',
        line,
        frames: perLayout.map((frame) => offsetPolyline(frame as Point[], shift).flat()),
      })
    })
  }

  const survey = surveyLines(base.edges, base.nodes)

  return {
    city,
    size: SIZE,
    viewBox: unionViewBox(ribbons, stations),
    layouts: [...LAYOUTS],
    ribbons,
    stations,
    // Only the lines that survived filtering and absorbed their branches, with
    // counts taken off the graph rather than the line table.
    lines: Object.fromEntries(
      Object.entries(lines)
        .filter(([key]) => survey.served[key] !== undefined)
        .map(([key, line]) => [key, { ...line, stations: survey.served[key] }]),
    ),
    termini: Object.fromEntries(
      Object.entries(survey.termini).map(([key, ids]) => [
        key,
        ids.map((id) => shortLabel(rawBase.labels.get(id) ?? '')),
      ]),
    ),
  }
}

// Every layout is fitted into the same square, so a wide network letterboxes.
// Cropping to the union of all layouts removes the dead space without letting
// the frame shift mid-morph.
function unionViewBox(ribbons: Ribbon[], stations: Station[]) {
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

  for (const ribbon of ribbons) {
    for (const frame of ribbon.frames) {
      for (let i = 0; i < frame.length; i += 2) visit(frame[i], frame[i + 1])
    }
  }
  for (const station of stations) {
    for (const frame of station.frames) visit(frame[0], frame[1])
  }

  const margin = 16
  const x = Math.floor(minX - margin)
  const y = Math.floor(minY - margin)
  const width = Math.ceil(maxX - minX + margin * 2)
  const height = Math.ceil(maxY - minY + margin * 2)
  return `${x} ${y} ${width} ${height}`
}
