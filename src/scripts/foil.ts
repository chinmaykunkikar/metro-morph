const VERTEX = `
attribute vec2 aPosition;
varying vec2 vUv;
void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`

// Intaglio relief lit by the cursor, in two independent parts.
//
// A fixed patch of oil film sits in one corner and never moves, which is where
// the colour comes from. Separately, the pointer drags a small specular spot
// across hairline isolines cut out of the height field. Confining the highlight
// to a spot is the point: a full-surface term recolours the whole stamp on
// hover, which is not what foil does.
//
// The height field is smoothed before use. A terraced field differences into a
// staircase gradient, and the specular exponent is sensitive enough to swing
// fully on and off across every step, which reads as hard-edged fans.
const FRAGMENT = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uFilm;
uniform sampler2D uRelief;
uniform sampler2D uLines;
uniform vec2 uTilt;
uniform vec2 uTexel;
uniform float uAspect;
uniform float uReliefGain;

vec3 spectrum(float phase) {
  return 0.5 + 0.5 * cos(6.28318 * (phase + vec3(0.0, 0.35, 0.7)));
}

float height(vec2 uv) {
  return texture2D(uRelief, uv).r;
}

float falloff(vec2 delta, float radius) {
  return exp(-dot(delta, delta) / (radius * radius));
}

void main() {
  vec2 flipped = vec2(vUv.x, 1.0 - vUv.y);
  vec2 centred = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5);

  float h = height(flipped);
  float hx = height(flipped + vec2(uTexel.x, 0.0)) - height(flipped - vec2(uTexel.x, 0.0));
  float hy = height(flipped + vec2(0.0, uTexel.y)) - height(flipped - vec2(0.0, uTexel.y));
  vec3 normal = normalize(vec3(-hx * uReliefGain, -hy * uReliefGain, 1.0));

  // The rings are rasterised from the same geometry the SVG draws, so the light
  // lands on the lines that are actually there. Deriving them in the shader from
  // fract() of the height field reconstructed them at the height map's
  // resolution, and bilinear upscaling turned every facet edge into a staircase.
  float line = texture2D(uLines, flipped).r;

  vec3 light = normalize(vec3(uTilt.x, -uTilt.y, 1.25));
  vec3 halfway = normalize(light + vec3(0.0, 0.0, 1.0));
  float spec = pow(max(dot(normal, halfway), 0.0), 72.0);

  // The pointer lights a spot, not the sheet. Moving it slides a small
  // highlight across the relief and leaves the rest of the stamp alone.
  float spot = falloff(centred - vec2(uTilt.x * 0.5 * uAspect, uTilt.y * 0.5), 0.17);

  // A patch of oil film that stays where it is, the way the bloom sits in one
  // corner of a real foil. Independent of the pointer.
  vec2 patch = centred - vec2(-0.19 * uAspect, -0.26);
  float bloom = falloff(patch, 0.34);
  vec3 film = texture2D(uFilm, clamp(flipped + uTilt * 0.02, 0.002, 0.998)).rgb;

  float phase = h * 1.1 + dot(centred, uTilt) * 0.5;
  vec3 sheen = mix(vec3(1.0), spectrum(fract(phase)), 0.18);

  vec3 lit = sheen * spec * line * spot * 1.6
           + sheen * line * 0.015
           + film * bloom * 0.42;

  float edge = smoothstep(0.0, 0.02, vUv.x) * smoothstep(1.0, 0.98, vUv.x)
             * smoothstep(0.0, 0.014, vUv.y) * smoothstep(1.0, 0.986, vUv.y);

  gl_FragColor = vec4(lit * edge, 1.0);
}
`

type Spec = {
  path: string
  widths: number[]
  hairline: number
  tx: number
  ty: number
  scale: number
  stamp: { x: number; y: number; width: number; height: number }
}

const HEIGHT_WIDTH = 512
const LINE_WIDTH = 1024
const HEIGHT_SMOOTH = 7
const RELIEF_GAIN = 7

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type)
  if (!shader) throw new Error('could not create shader')
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) ?? 'shader compile failed')
  }
  return shader
}

function program(gl: WebGLRenderingContext) {
  const handle = gl.createProgram()
  if (!handle) throw new Error('could not create program')
  gl.attachShader(handle, compile(gl, gl.VERTEX_SHADER, VERTEX))
  gl.attachShader(handle, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT))
  gl.linkProgram(handle)
  if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(handle) ?? 'program link failed')
  }
  return handle
}

// Two rasters off one geometry. The height field is deliberately low frequency
// and smoothed, because it only supplies the surface normal that aims the
// specular. The ring mask is high resolution and sharp, because it decides
// exactly where the light lands, and it has to match the vector rings the SVG
// draws or the two read as different features.
function surface(spec: Spec) {
  const aspect = spec.stamp.height / spec.stamp.width

  const frame = (width: number) => {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = Math.round(width * aspect)
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    const unit = width / spec.stamp.width
    ctx.fillStyle = '#000000'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.setTransform(unit, 0, 0, unit, -spec.stamp.x * unit, -spec.stamp.y * unit)
    ctx.transform(spec.scale, 0, 0, spec.scale, spec.tx, spec.ty)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'miter'
    return { canvas, ctx }
  }

  const terraces = frame(HEIGHT_WIDTH)
  const rings = frame(LINE_WIDTH)
  if (!terraces || !rings) return null

  const path = new Path2D(spec.path)
  spec.widths.forEach((width, index) => {
    const step = Math.round((index / Math.max(spec.widths.length - 1, 1)) * 255)
    terraces.ctx.strokeStyle = `rgb(${step},${step},${step})`
    terraces.ctx.lineWidth = width / spec.scale
    terraces.ctx.stroke(path)

    rings.ctx.strokeStyle = '#ffffff'
    rings.ctx.lineWidth = width / spec.scale
    rings.ctx.stroke(path)
    rings.ctx.strokeStyle = '#000000'
    rings.ctx.lineWidth = Math.max(1, width - spec.hairline) / spec.scale
    rings.ctx.stroke(path)
  })

  // Smoothed by downscale and bilinear upscale rather than ctx.filter, which
  // Safari only got in 18 and silently ignores before that. A silently-ignored
  // blur would put the terraces straight back.
  const small = document.createElement('canvas')
  small.width = Math.max(2, Math.round(terraces.canvas.width / HEIGHT_SMOOTH))
  small.height = Math.max(2, Math.round(terraces.canvas.height / HEIGHT_SMOOTH))
  const down = small.getContext('2d')
  const smooth = document.createElement('canvas')
  smooth.width = terraces.canvas.width
  smooth.height = terraces.canvas.height
  const up = smooth.getContext('2d')
  if (!down || !up) return { height: terraces.canvas, lines: rings.canvas }
  down.drawImage(terraces.canvas, 0, 0, small.width, small.height)
  up.drawImage(small, 0, 0, smooth.width, smooth.height)
  return { height: smooth, lines: rings.canvas }
}

function upload(gl: WebGLRenderingContext, unit: number, source: TexImageSource) {
  const texture = gl.createTexture()
  gl.activeTexture(gl.TEXTURE0 + unit)
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
  return texture
}

export function mountFoil(host: HTMLElement) {
  const canvas = host.querySelector<HTMLCanvasElement>('[data-foil-canvas]')
  const svg = host.querySelector<SVGSVGElement>('svg.stamp-poster')
  // The SVG box is wider than its drawn content whenever max-height letterboxes
  // it, so the canvas is placed off an anchor rect inside the viewBox instead.
  const anchor = host.querySelector<SVGRectElement>('[data-foil-anchor]')
  const payload = host.querySelector<HTMLScriptElement>('[data-foil-spec]')
  const source = host.dataset.foilTexture
  if (!canvas || !svg || !anchor || !payload?.textContent || !source) return

  const gl = canvas.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: false })
  if (!gl) return

  let handle: WebGLProgram
  let maps: { height: HTMLCanvasElement; lines: HTMLCanvasElement } | null
  try {
    handle = program(gl)
    maps = surface(JSON.parse(payload.textContent) as Spec)
  } catch (error) {
    console.error('Foil layer failed to build:', error)
    return
  }
  if (!maps) return
  gl.useProgram(handle)

  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const position = gl.getAttribLocation(handle, 'aPosition')
  gl.enableVertexAttribArray(position)
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)

  upload(gl, 1, maps.height)
  gl.uniform1i(gl.getUniformLocation(handle, 'uRelief'), 1)
  upload(gl, 2, maps.lines)
  gl.uniform1i(gl.getUniformLocation(handle, 'uLines'), 2)
  gl.uniform2f(gl.getUniformLocation(handle, 'uTexel'), 1 / maps.height.width, 1 / maps.height.height)
  gl.uniform1f(gl.getUniformLocation(handle, 'uReliefGain'), RELIEF_GAIN)

  const tiltUniform = gl.getUniformLocation(handle, 'uTilt')
  const aspectUniform = gl.getUniformLocation(handle, 'uAspect')

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  let tilt: [number, number] = reduced.matches ? [0.4, -0.3] : [0.1, -0.1]
  let queued = false

  const place = () => {
    const box = anchor.getBoundingClientRect()
    const outer = host.getBoundingClientRect()
    if (box.width === 0) return
    Object.assign(canvas.style, {
      left: `${box.left - outer.left}px`,
      top: `${box.top - outer.top}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
    })

    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    const width = Math.max(1, Math.round(box.width * ratio))
    const height = Math.max(1, Math.round(box.height * ratio))
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
      gl.viewport(0, 0, width, height)
      gl.uniform1f(aspectUniform, width / height)
    }
  }

  const draw = () => {
    queued = false
    place()
    gl.uniform2f(tiltUniform, tilt[0], tilt[1])
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  const request = () => {
    if (queued) return
    queued = true
    requestAnimationFrame(draw)
  }

  const film = new Image()
  film.decoding = 'async'
  film.onload = () => {
    upload(gl, 0, film)
    gl.uniform1i(gl.getUniformLocation(handle, 'uFilm'), 0)
    canvas.dataset.ready = 'true'
    request()
  }
  film.onerror = () => console.error(`Foil texture failed to load: ${source}`)
  film.src = source

  if (!reduced.matches) {
    window.addEventListener(
      'pointermove',
      (event) => {
        const box = anchor.getBoundingClientRect()
        if (box.width === 0) return
        tilt = [
          Math.max(-1.4, Math.min(1.4, ((event.clientX - box.left) / box.width) * 2 - 1)),
          Math.max(-1.4, Math.min(1.4, ((event.clientY - box.top) / box.height) * 2 - 1)),
        ]
        request()
      },
      { passive: true },
    )
  }
  window.addEventListener('resize', request)
}
