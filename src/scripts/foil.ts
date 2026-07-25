const VERTEX = `
attribute vec2 aPosition;
varying vec2 vUv;
void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`

// Thin-film interference over a hand-painted oil film. The texture supplies the
// blooms; the shader supplies the angle. Panning it alone would only slide the
// colour around, so the phase term rotates hue as well, which is what makes it
// read as optically variable ink rather than a moving picture.
const FRAGMENT = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uFilm;
uniform vec2 uTilt;
uniform float uAspect;

vec3 spectrum(float phase) {
  return 0.5 + 0.5 * cos(6.28318 * (phase + vec3(0.0, 0.33, 0.67)));
}

void main() {
  vec2 centred = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5);

  // Parallax: the film sits under a surface, so it lags the viewing angle.
  vec2 sampleUv = vUv + uTilt * 0.055;
  vec3 film = texture2D(uFilm, clamp(sampleUv, 0.001, 0.999)).rgb;
  float energy = dot(film, vec3(0.36, 0.5, 0.14));

  // Interference phase across the surface, biased by the tilt.
  float grating = dot(centred, normalize(vec2(0.78, 0.62))) * 5.2;
  float phase = grating + dot(centred, uTilt) * 4.6 + uTilt.x * 0.42;
  vec3 shifted = spectrum(fract(phase));

  // Narrow specular sweep, the flare you get crossing the light.
  float across = dot(centred, normalize(vec2(-0.62, 0.78))) - uTilt.x * 0.34;
  float sweep = exp(-across * across * 7.0);

  vec3 tint = mix(film, shifted * energy * 2.4, 0.62);
  vec3 out_ = tint * (0.5 + sweep * 1.5) + shifted * sweep * energy * 0.7;

  // Fade the very edge so the layer never outlines the perforation.
  float edge = smoothstep(0.0, 0.045, vUv.x) * smoothstep(1.0, 0.955, vUv.x)
             * smoothstep(0.0, 0.03, vUv.y) * smoothstep(1.0, 0.97, vUv.y);

  gl_FragColor = vec4(out_ * edge, 1.0);
}
`

type Frame = {
  gl: WebGLRenderingContext
  canvas: HTMLCanvasElement
  host: HTMLElement
  svg: SVGSVGElement
  tilt: WebGLUniformLocation | null
  aspect: WebGLUniformLocation | null
  rect: { x: number; y: number; width: number; height: number }
}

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

function place(frame: Frame) {
  const box = frame.svg.getBoundingClientRect()
  const outer = frame.host.getBoundingClientRect()
  if (box.width === 0) return
  const { x, y, width, height } = frame.rect
  Object.assign(frame.canvas.style, {
    left: `${box.left - outer.left + box.width * x}px`,
    top: `${box.top - outer.top + box.height * y}px`,
    width: `${box.width * width}px`,
    height: `${box.height * height}px`,
  })

  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  const pixelWidth = Math.round(box.width * width * ratio)
  const pixelHeight = Math.round(box.height * height * ratio)
  if (frame.canvas.width !== pixelWidth || frame.canvas.height !== pixelHeight) {
    frame.canvas.width = pixelWidth
    frame.canvas.height = pixelHeight
    frame.gl.viewport(0, 0, pixelWidth, pixelHeight)
    frame.gl.uniform1f(frame.aspect, pixelWidth / Math.max(pixelHeight, 1))
  }
}

export function mountFoil(host: HTMLElement) {
  const canvas = host.querySelector<HTMLCanvasElement>('[data-foil-canvas]')
  const svg = host.querySelector<SVGSVGElement>('svg.stamp-poster')
  const source = host.dataset.foilTexture
  if (!canvas || !svg || !source) return

  const gl = canvas.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: false })
  if (!gl) return

  let handle: WebGLProgram
  try {
    handle = program(gl)
  } catch (error) {
    console.error('Foil shader failed to build:', error)
    return
  }
  gl.useProgram(handle)

  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const position = gl.getAttribLocation(handle, 'aPosition')
  gl.enableVertexAttribArray(position)
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)

  const frame: Frame = {
    gl,
    canvas,
    host,
    svg,
    tilt: gl.getUniformLocation(handle, 'uTilt'),
    aspect: gl.getUniformLocation(handle, 'uAspect'),
    rect: {
      x: Number(host.dataset.foilX),
      y: Number(host.dataset.foilY),
      width: Number(host.dataset.foilW),
      height: Number(host.dataset.foilH),
    },
  }

  const texture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.uniform1i(gl.getUniformLocation(handle, 'uFilm'), 0)

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  let tilt: [number, number] = reduced.matches ? [0.34, -0.22] : [0, 0]
  let queued = false

  const draw = () => {
    queued = false
    place(frame)
    gl.uniform2f(frame.tilt, tilt[0], tilt[1])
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
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, film)
    canvas.dataset.ready = 'true'
    request()
  }
  film.onerror = () => console.error(`Foil texture failed to load: ${source}`)
  film.src = source

  if (!reduced.matches) {
    window.addEventListener(
      'pointermove',
      (event) => {
        const box = svg.getBoundingClientRect()
        if (box.width === 0) return
        tilt = [
          Math.max(-1, Math.min(1, ((event.clientX - box.left) / box.width) * 2 - 1)),
          Math.max(-1, Math.min(1, ((event.clientY - box.top) / box.height) * 2 - 1)),
        ]
        request()
      },
      { passive: true },
    )
  }
  window.addEventListener('resize', request)
}
