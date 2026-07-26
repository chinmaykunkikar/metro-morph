type Payload = {
  ribbons: number[][][]
  stations: number[][][]
}

export type Fit = { scale: number; tx: number; ty: number }

/**
 * Frame indices in the order the morph shows them, which is not the order they are
 * stored in. buildCity emits geographic first and then GRIDS, so the stored order
 * runs geographic, octilinear, ortholinear, hexalinear, orthoradial: straight to
 * the Beck ideal on the first beat and then away from it again.
 *
 * Read as a sequence it should tighten instead. Geography, then a radial grid that
 * is still curved, then sixty degrees, then right angles only, and last the
 * octilinear plate the stamp prints. Every beat gives something up.
 */
const SEQUENCE = [0, 4, 3, 2, 1]

// How close to a stop the labels may appear, as a fraction of one beat. They are
// unreadable while the geometry is still moving under them.
const REST_WINDOW = 0.16

export const BEATS = ['Geographic', 'Orthoradial', 'Hexalinear', 'Ortholinear', 'Octilinear', 'Issued']

function lerpInto(target: number[], a: number[], b: number[], t: number) {
  for (let i = 0; i < target.length; i += 1) target[i] = a[i] + (b[i] - a[i]) * t
}

function toPath(flat: number[]) {
  let d = `M${flat[0].toFixed(1)} ${flat[1].toFixed(1)}`
  for (let i = 2; i < flat.length; i += 2) d += `L${flat[i].toFixed(1)} ${flat[i + 1].toFixed(1)}`
  return d
}

function ease(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

function clamp(value: number, low: number, high: number) {
  return Math.max(low, Math.min(high, value))
}

export function mountMorph(root: SVGSVGElement, stage: Fit, plate: Fit) {
  const source = root.querySelector<HTMLScriptElement>('script[type="application/json"]')
  if (!source?.textContent) return

  const data: Payload = JSON.parse(source.textContent)
  const fit = root.querySelector<SVGGElement>('[data-morph-fit]')
  const casings = Array.from(root.querySelectorAll<SVGPathElement>('.metro-casing path'))
  const paths = Array.from(root.querySelectorAll<SVGPathElement>('.metro-line'))
  const dots = Array.from(root.querySelectorAll<SVGCircleElement>('.metro-station'))
  const labelGroups = Array.from(root.querySelectorAll<SVGGElement>('.metro-labels'))
  const back = root.querySelector<SVGGElement>('.sheet-back')
  const front = root.querySelector<SVGGElement>('.sheet-front')
  if (!fit || paths.length !== data.ribbons.length || dots.length !== data.stations.length) return

  const legs = SEQUENCE.length - 1
  const scratch = data.ribbons.map((frames) => frames[0].slice())
  let current = -1

  const render = (position: number) => {
    const clamped = clamp(position, 0, legs + 1)
    if (Math.abs(clamped - current) < 0.0005) return
    current = clamped

    const leg = clamp(clamped, 0, legs)
    const index = Math.min(Math.floor(leg), legs - 1)
    const t = ease(leg - index)
    const from = SEQUENCE[index]
    const to = SEQUENCE[index + 1]

    for (let i = 0; i < paths.length; i += 1) {
      const frames = data.ribbons[i]
      lerpInto(scratch[i], frames[from], frames[to], t)
      const d = toPath(scratch[i])
      paths[i].setAttribute('d', d)
      casings[i]?.setAttribute('d', d)
    }

    for (let i = 0; i < dots.length; i += 1) {
      const frames = data.stations[i]
      const a = frames[from]
      const b = frames[to]
      dots[i].setAttribute('cx', (a[0] + (b[0] - a[0]) * t).toFixed(1))
      dots[i].setAttribute('cy', (a[1] + (b[1] - a[1]) * t).toFixed(1))
    }

    // The last beat is not another grid. The schematic contracts into the panel it
    // gets printed in and the sheet assembles around it, which is the only place
    // the two halves of this project actually meet.
    const settle = ease(clamp(clamped - legs, 0, 1))
    const scale = stage.scale + (plate.scale - stage.scale) * settle
    const tx = stage.tx + (plate.tx - stage.tx) * settle
    const ty = stage.ty + (plate.ty - stage.ty) * settle
    fit.setAttribute('transform', `translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${scale.toFixed(5)})`)

    if (back) back.style.opacity = String(settle)
    if (front) front.style.opacity = String(settle)

    const stop = Math.round(leg)
    const rested = 1 - Math.min(1, Math.abs(leg - stop) / REST_WINDOW)
    const shown = SEQUENCE[stop]
    labelGroups.forEach((group, i) => {
      group.style.opacity = i === shown ? String(Math.max(rested, settle)) : '0'
    })

    root.dataset.beat = String(clamped >= legs + 0.5 ? BEATS.length - 1 : stop)
  }

  return { render, stops: BEATS.length }
}
