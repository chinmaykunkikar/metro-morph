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
}

export const GRIDS = ['octilinear', 'ortholinear', 'hexalinear', 'orthoradial'] as const

const SAMPLES = 18
const SIZE = 1000
const PAD = 70
const BAND_GAP = 11

type Feature = {
  geometry: { type: string; coordinates: number[] | number[][] }
  properties: Record<string, any>
}

const geoFiles = import.meta.glob<{ features: Feature[] }>('../../data/out/*-warped.json', { eager: true })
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

function resample(coords: Point[], count: number): Point[] {
  if (coords.length < 2) return Array.from({ length: count }, () => coords[0] ?? [0, 0])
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

function offsetPolyline(points: Point[], distance: number): Point[] {
  if (distance === 0) return points
  return points.map((point, i) => {
    const prev = points[Math.max(i - 1, 0)]
    const next = points[Math.min(i + 1, points.length - 1)]
    const dx = next[0] - prev[0]
    const dy = next[1] - prev[1]
    const length = Math.hypot(dx, dy)
    if (length === 0) return point
    return [round(point[0] - (dy / length) * distance), round(point[1] + (dx / length) * distance)] as Point
  })
}

export function buildCity(city: string): CityMap {
  const lines = pick(lineFiles, `${city}-lines.json`) as CityMap['lines']
  const sources = [
    split(pick(geoFiles, `${city}-warped.json`)),
    ...GRIDS.map((grid) => split(pick(layoutFiles, `${city}-${grid}-layout.json`))),
  ]

  const fits = sources.map((source) => fitter([...source.nodes.values()]))
  const base = sources[0]

  const degree = new Map<string, number>()
  for (const edge of base.edges) {
    degree.set(edge.from, (degree.get(edge.from) ?? 0) + 1)
    degree.set(edge.to, (degree.get(edge.to) ?? 0) + 1)
  }

  const stations: Station[] = [...base.nodes.keys()].map((id) => ({
    id,
    label: shortLabel(base.labels.get(id) ?? ''),
    degree: degree.get(id) ?? 0,
    interchange: false,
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
    edge.lines.forEach((line: any, index: number) => {
      const shift = (index - (count - 1) / 2) * BAND_GAP
      ribbons.push({
        color: line.color?.startsWith('#') ? line.color : `#${line.color ?? '888888'}`,
        status: lines[line.id?.replace(/^l/, '').replace(/_/g, ' ')]?.status ?? 'operational',
        line: line.label ?? '',
        frames: perLayout.map((frame) => offsetPolyline(frame as Point[], shift).flat()),
      })
    })
  }

  const touching = new Map<string, Set<string>>()
  for (const edge of base.edges) {
    for (const line of edge.lines) {
      for (const end of [edge.from, edge.to]) {
        if (!touching.has(end)) touching.set(end, new Set())
        touching.get(end)!.add(line.label)
      }
    }
  }
  for (const station of stations) {
    station.interchange = (touching.get(station.id)?.size ?? 0) > 1
  }

  return {
    city,
    size: SIZE,
    viewBox: unionViewBox(ribbons, stations),
    layouts: ['geographic', ...GRIDS],
    ribbons,
    stations,
    lines,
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
