const VERTEX = `
attribute vec2 aPosition;
varying vec2 vUv;
void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`

// Intaglio relief lit by the cursor. The security contours are rasterised to a
// height field, differenced into a normal, and given a specular term whose light
// sits where the pointer is. The oil film only tints the highlight, so colour
// appears where the relief catches light instead of washing over everything.
// The phase is perturbed by the film itself, which is what stops the
// interference bands reading as regular diagonal stripes.
const FRAGMENT = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uFilm;
uniform sampler2D uRelief;
uniform vec2 uTilt;
uniform vec2 uTexel;
uniform float uAspect;

vec3 spectrum(float phase) {
  return 0.5 + 0.5 * cos(6.28318 * (phase + vec3(0.0, 0.35, 0.7)));
}

float height(vec2 uv) {
  return texture2D(uRelief, uv).r;
}

void main() {
  vec2 flipped = vec2(vUv.x, 1.0 - vUv.y);
  vec2 centred = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5);

  float hx = height(flipped + vec2(uTexel.x, 0.0)) - height(flipped - vec2(uTexel.x, 0.0));
  float hy = height(flipped + vec2(0.0, uTexel.y)) - height(flipped - vec2(0.0, uTexel.y));
  vec3 normal = normalize(vec3(-hx * 26.0, -hy * 26.0, 1.0));

  vec3 light = normalize(vec3(uTilt.x * 1.5, -uTilt.y * 1.5, 0.62));
  vec3 halfway = normalize(light + vec3(0.0, 0.0, 1.0));
  float spec = pow(max(dot(normal, halfway), 0.0), 30.0);
  float grazing = pow(1.0 - max(dot(normal, vec3(0.0, 0.0, 1.0)), 0.0), 0.7);

  vec3 film = texture2D(uFilm, clamp(flipped + uTilt * 0.04, 0.002, 0.998)).rgb;
  float energy = clamp(dot(film, vec3(0.36, 0.5, 0.14)) * 3.4, 0.0, 1.0);

  // Organic phase: the film's own luminance drags the bands off any straight
  // diagonal, so the interference follows the blooms.
  float phase = dot(centred, uTilt) * 1.6 + energy * 1.9 + height(flipped) * 1.3;
  vec3 hue = spectrum(fract(phase));

  vec3 tint = mix(vec3(0.62), hue, 0.55);
  vec3 lit = tint * spec * 1.5 * (0.35 + energy * 0.65)
           + hue * grazing * energy * 0.1
           + film * 0.16;

  float edge = smoothstep(0.0, 0.02, vUv.x) * smoothstep(1.0, 0.98, vUv.x)
             * smoothstep(0.0, 0.014, vUv.y) * smoothstep(1.0, 0.986, vUv.y);

  gl_FragColor = vec4(lit * edge, 1.0);
}
`

type Spec = {
  path: string
  widths: number[]
  tx: number
  ty: number
  scale: number
  stamp: { x: number; y: number; width: number; height: number }
}

const RELIEF_WIDTH = 512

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

// Rasterises the contour stack into a height field. Widest stroke first and
// darkest, so each successive terrace sits a step higher and the gradient peaks
// along every contour edge, which is where the light needs to catch.
function reliefMap(spec: Spec) {
  const canvas = document.createElement('canvas')
  canvas.width = RELIEF_WIDTH
  canvas.height = Math.round((RELIEF_WIDTH * spec.stamp.height) / spec.stamp.width)
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const unit = RELIEF_WIDTH / spec.stamp.width
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.setTransform(unit, 0, 0, unit, -spec.stamp.x * unit, -spec.stamp.y * unit)
  ctx.transform(spec.scale, 0, 0, spec.scale, spec.tx, spec.ty)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  const path = new Path2D(spec.path)
  spec.widths.forEach((width, index) => {
    const step = Math.round((index / Math.max(spec.widths.length - 1, 1)) * 255)
    ctx.strokeStyle = `rgb(${step},${step},${step})`
    ctx.lineWidth = width / spec.scale
    ctx.stroke(path)
  })
  return canvas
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
  let relief: HTMLCanvasElement | null
  try {
    handle = program(gl)
    relief = reliefMap(JSON.parse(payload.textContent) as Spec)
  } catch (error) {
    console.error('Foil layer failed to build:', error)
    return
  }
  if (!relief) return
  gl.useProgram(handle)

  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const position = gl.getAttribLocation(handle, 'aPosition')
  gl.enableVertexAttribArray(position)
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)

  upload(gl, 1, relief)
  gl.uniform1i(gl.getUniformLocation(handle, 'uRelief'), 1)
  gl.uniform2f(gl.getUniformLocation(handle, 'uTexel'), 1 / relief.width, 1 / relief.height)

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
