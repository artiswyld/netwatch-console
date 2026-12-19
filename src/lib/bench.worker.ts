// WebGL2 benchmark worker. It owns an OffscreenCanvas so a slow rasteriser
// (software GL, a weak iGPU) blocks this thread and never the console UI.

const VERT = `#version 300 es
layout(location = 0) in vec2 pos;
void main() { gl_Position = vec4(pos, 0.0, 1.0); }`

const FRAG = `#version 300 es
precision highp float;
uniform vec2 res;
uniform float seed;
out vec4 outColor;
void main() {
  vec2 uv = (gl_FragCoord.xy / res) * 4.0 - 2.0;
  vec3 c = vec3(0.05);
  float z = 0.5 + seed;
  for (int i = 0; i < 128; i++) {
    vec2 q = uv * float(i + 1) * 0.25 + z;
    float d = dot(sin(q), cos(q.yx));
    z += d * 0.05;
    c += vec3(d * 0.002, d * 0.003, d * 0.001);
  }
  outColor = vec4(abs(c), 1.0);
}`

const ITER = 128

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type)
  if (!shader) throw new Error('SHADER ALLOC FAILED')
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(`SHADER: ${(gl.getShaderInfoLog(shader) ?? '').trim().slice(0, 120)}`)
  }
  return shader
}

function adapterName(gl: WebGL2RenderingContext) {
  const dbg = gl.getExtension('WEBGL_debug_renderer_info')
  const raw = gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER)
  return String(raw || 'WEBGL2 ADAPTER')
    .replace(/^ANGLE \((.*)\)$/, '$1')
    .replace(/\s+/g, ' ')
    .toUpperCase()
}

function run(canvas: OffscreenCanvas, budgetMs: number) {
  const gl = canvas.getContext('webgl2', {
    antialias: false,
    depth: false,
    stencil: false,
    alpha: false,
    powerPreference: 'high-performance',
  }) as WebGL2RenderingContext | null
  if (!gl) throw new Error('WEBGL2 UNAVAILABLE')

  const program = gl.createProgram()
  if (!program) throw new Error('PROGRAM ALLOC FAILED')
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERT))
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAG))
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`LINK: ${(gl.getProgramInfoLog(program) ?? '').trim().slice(0, 120)}`)
  }
  gl.useProgram(program)

  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)

  const seed = gl.getUniformLocation(program, 'seed')
  const res = gl.getUniformLocation(program, 'res')
  const canvasSize = canvas.width
  const probe = new Uint8Array(4)

  // gl.finish() returns before the GPU is done on this driver, which turns a
  // 1.2 s benchmark into forty seconds of queued frames. Reading one pixel back
  // blocks until the frame really landed, so the clock measures the GPU.
  const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, probe)

  const draw = (px: number) => {
    canvas.width = px
    canvas.height = px
    gl.viewport(0, 0, px, px)
    gl.uniform2f(res, px, px)
    gl.uniform1f(seed, 0)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    sync()
  }

  const gpu = adapterName(gl)

  // Pick the resolution whose frame lands near 100 ms. A software rasteriser
  // manages a 64 px frame where a real GPU eats 1024 px, and both get a number
  // instead of a timeout. Score normalises by pixels, so the sizes compare.
  const TARGET_FRAME_MS = 40
  const sizes = [1024, 512, 256, 128, 64].filter((s) => s <= canvasSize)
  let px = sizes[sizes.length - 1] ?? 64
  for (const size of sizes) {
    const t0 = performance.now()
    draw(size)
    const t = performance.now() - t0
    px = size // the last size tried is the fallback if every one is slow
    if (t <= TARGET_FRAME_MS) break // this one is fast enough: keep it
  }

  const start = performance.now()
  let frames = 0
  do {
    gl.uniform1f(seed, (frames % 64) * 0.01)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    sync()
    frames++
  } while ((performance.now() - start < budgetMs || frames < 4) && frames < 2000)

  const ms = performance.now() - start
  const score = (frames * px * px * ITER) / (ms / 1000) / 1e6
  gl.getExtension('WEBGL_lose_context')?.loseContext()
  return { score: Math.round(score), ms: Math.round(ms), gpu, frames, px }
}

self.onmessage = (event: MessageEvent) => {
  const { canvas, width, height, budgetMs } = event.data as {
    canvas: OffscreenCanvas
    width: number
    height: number
    budgetMs: number
  }
  try {
    // `width` and `height` are only the starting size; run() resizes the canvas
    // to whatever resolution this adapter can actually render.
    void width
    void height
    const result = run(canvas, budgetMs)
    ;(self as unknown as Worker).postMessage({ ok: true, ...result })
  } catch (err) {
    ;(self as unknown as Worker).postMessage({ ok: false, error: err instanceof Error ? err.message : String(err) })
  }
}
