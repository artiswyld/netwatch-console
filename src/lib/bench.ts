// Two real GPU benchmarks, run in this browser on the adapter that is actually
// driving the screen. The scores are this console's own units: compare runs on
// the same card, never across cards.
//
// The WebGL2 run happens in a worker with an OffscreenCanvas: a heavy shader on
// a software rasteriser is slow enough to freeze the UI if it ran on the main
// thread, and a frozen console during a benchmark is a bug, not a result.

export type BenchKind = 'WEBGL2' | 'WEBGPU'

export type Bench = {
  bench: BenchKind
  /** Arbitrary console units (work units per second / 1e6). */
  score: number
  /** Wall-clock milliseconds the run took. */
  ms: number
  /** Whichever adapter string the browser or WebGPU will admit to. */
  gpu: string
}

const PX = 1024
const GL_BUDGET_MS = 1200
const GL_TIMEOUT_MS = 25_000

type WorkerReply = { ok: boolean; score?: number; ms?: number; gpu?: string; px?: number; error?: string }

export function benchWebgl2(budgetMs = GL_BUDGET_MS): Promise<Bench> {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas')
    canvas.width = PX
    canvas.height = PX
    if (typeof canvas.transferControlToOffscreen !== 'function') {
      reject(new Error('OFFSCREEN CANVAS UNAVAILABLE IN THIS BROWSER'))
      return
    }

    let off: OffscreenCanvas
    try {
      off = canvas.transferControlToOffscreen()
    } catch (err) {
      reject(new Error(err instanceof Error ? err.message : 'OFFSCREEN CANVAS FAILED'))
      return
    }

    const worker = new Worker(new URL('./bench.worker.ts', import.meta.url), { type: 'module' })
    const settle = (fn: () => void) => {
      window.clearTimeout(timer)
      worker.terminate()
      fn()
    }
    const timer = window.setTimeout(() => {
      settle(() => reject(new Error(`BENCH TIMED OUT AFTER ${GL_TIMEOUT_MS / 1000}S`)))
    }, GL_TIMEOUT_MS)

    worker.onmessage = (event: MessageEvent) => {
      const reply = event.data as WorkerReply
      settle(() => {
        if (reply.ok && typeof reply.score === 'number') {
          resolve({
            bench: 'WEBGL2',
            score: Math.round(reply.score),
            ms: Math.round(reply.ms ?? 0),
            gpu: `${reply.gpu ?? 'WEBGL2 ADAPTER'} · ${reply.px ?? PX}PX`,
          })
        } else {
          reject(new Error(reply.error || 'BENCH FAILED'))
        }
      })
    }
    worker.onerror = (event) => {
      settle(() => reject(new Error(event.message || 'BENCH WORKER FAILED')))
    }

    worker.postMessage({ canvas: off, width: PX, height: PX, budgetMs }, [off])
  })
}

const WGSL = `
@group(0) @binding(0) var<storage, read_write> data: array<f32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  var x: f32 = data[gid.x];
  for (var i: u32 = 0u; i < 512u; i = i + 1u) {
    x = sin(x * 1.0001) * 0.999 + 0.5;
  }
  data[gid.x] = x;
}`

const N = 1 << 20
const WG_ITER = 512
const WGPU_BUDGET_MS = 1200

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function benchWebgpu(): Promise<Bench> {
  const nav = navigator as unknown as { gpu?: { requestAdapter(opts?: unknown): Promise<any> } }
  const g = (globalThis as unknown as Record<string, any>).GPUBufferUsage
  if (!nav.gpu || !g) throw new Error('WEBGPU UNAVAILABLE IN THIS BROWSER')

  // Chromium on Windows ignores powerPreference for WebGPU; asking for it only
  // logs a warning, so the adapter is whatever the browser chose.
  const adapter = await nav.gpu.requestAdapter()
  if (!adapter) throw new Error('NO WEBGPU ADAPTER PRESENTED')
  const device = await adapter.requestDevice()

  const storage = device.createBuffer({ size: N * 4, usage: g.STORAGE | g.COPY_SRC | g.COPY_DST })
  const readback = device.createBuffer({ size: 16, usage: g.MAP_READ | g.COPY_DST })

  const module = device.createShaderModule({ code: WGSL })
  const pipeline = device.createComputePipeline({ layout: 'auto', compute: { module, entryPoint: 'main' } })
  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: storage } }],
  })

  const dispatch = () => {
    const encoder = device.createCommandEncoder()
    const pass = encoder.beginComputePass()
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, bindGroup)
    pass.dispatchWorkgroups(N / 64)
    pass.end()
    device.queue.submit([encoder.finish()])
  }

  dispatch() // warm up: pipeline compilation is not the benchmark
  await device.queue.onSubmittedWorkDone()

  // One dispatch, then wait for it: a tight submit loop on a slow adapter just
  // queues a minute of work and reports submission time instead of GPU time.
  const start = performance.now()
  let reps = 0
  while (performance.now() - start < WGPU_BUDGET_MS || reps < 2) {
    dispatch()
    await device.queue.onSubmittedWorkDone()
    reps++
    if (reps > 5000) break
  }

  // Read a value back so the timing covers finished work, not just submissions.
  const encoder = device.createCommandEncoder()
  encoder.copyBufferToBuffer(storage, 0, readback, 0, 16)
  device.queue.submit([encoder.finish()])
  await readback.mapAsync(1 /* GPUMapMode.READ */)
  readback.unmap()

  const ms = performance.now() - start
  const score = (reps * N * WG_ITER) / (ms / 1000) / 1e6
  const info = adapter.info
  const gpu = String(info?.description || info?.device || info?.vendor || 'WEBGPU ADAPTER').toUpperCase()
  return { bench: 'WEBGPU', score: Math.round(score), ms: Math.round(ms), gpu }
}
/* eslint-enable @typescript-eslint/no-explicit-any */
