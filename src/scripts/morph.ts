type Payload = {
  ribbons: number[][][]
  stations: number[][][]
}

const REST_WINDOW = 0.14

function lerpInto(target: number[], a: number[], b: number[], t: number) {
  for (let i = 0; i < target.length; i += 1) {
    target[i] = a[i] + (b[i] - a[i]) * t
  }
}

function toPath(flat: number[]) {
  let d = `M${flat[0].toFixed(1)} ${flat[1].toFixed(1)}`
  for (let i = 2; i < flat.length; i += 2) {
    d += `L${flat[i].toFixed(1)} ${flat[i + 1].toFixed(1)}`
  }
  return d
}

export function mountMorph(root: SVGSVGElement) {
  const source = root.querySelector<HTMLScriptElement>('script[type="application/json"]')
  if (!source?.textContent) return

  const data: Payload = JSON.parse(source.textContent)
  const paths = Array.from(root.querySelectorAll<SVGPathElement>('.metro-line'))
  const dots = Array.from(root.querySelectorAll<SVGCircleElement>('.metro-station'))
  const labelGroups = Array.from(root.querySelectorAll<SVGGElement>('.metro-labels'))
  const frameCount = data.ribbons[0]?.length ?? 0
  if (frameCount < 2 || paths.length !== data.ribbons.length) return

  const scratch = data.ribbons.map((frames) => frames[0].slice())
  let current = -1

  const render = (progress: number) => {
    const clamped = Math.max(0, Math.min(frameCount - 1, progress))
    if (Math.abs(clamped - current) < 0.001) return
    current = clamped

    const index = Math.min(Math.floor(clamped), frameCount - 2)
    const t = ease(clamped - index)

    for (let i = 0; i < paths.length; i += 1) {
      const frames = data.ribbons[i]
      lerpInto(scratch[i], frames[index], frames[index + 1], t)
      paths[i].setAttribute('d', toPath(scratch[i]))
    }

    for (let i = 0; i < dots.length; i += 1) {
      const frames = data.stations[i]
      const from = frames[index]
      const to = frames[index + 1]
      dots[i].setAttribute('cx', (from[0] + (to[0] - from[0]) * t).toFixed(1))
      dots[i].setAttribute('cy', (from[1] + (to[1] - from[1]) * t).toFixed(1))
    }

    const nearest = Math.round(clamped)
    const settled = 1 - Math.min(1, Math.abs(clamped - nearest) / REST_WINDOW)
    labelGroups.forEach((group, i) => {
      group.style.opacity = i === nearest ? String(settled) : '0'
    })

    root.dataset.frame = String(nearest)
  }

  return { render, frameCount }
}

function ease(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}
