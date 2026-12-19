import { useCallback, useEffect, useState } from 'react'

import { Button } from '../components/Button'
import { Meter, Stat } from '../components/Charts'
import { CodeBlock } from '../components/CodeBlock'
import { Frame } from '../components/Frame'
import { PageHeader } from '../components/PageHeader'
import { Panel } from '../components/Panel'
import { Segmented } from '../components/Segmented'
import { Tag } from '../components/Tag'
import { api, type GpuSnapshot } from '../lib/api'
import { benchWebgl2, benchWebgpu, type Bench, type BenchKind } from '../lib/bench'
import { ago, bytes, count, dur, pct } from '../lib/format'
import { useConsole } from '../lib/telemetry'
import { useTerminal } from '../lib/terminal'
import { useTitle } from '../lib/useTitle'

const row = 'flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-b border-ph-faint px-3 py-2 last:border-b-0'

/** GPU lab: what is in the box, what it is doing, and two real benchmarks. */
export function Gpu() {
  useTitle('GPU LAB')
  const { snap } = useConsole()
  const { notify } = useTerminal()
  const [g, setG] = useState<GpuSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<BenchKind | null>(null)
  const [last, setLast] = useState<Bench | null>(null)
  const [benchError, setBenchError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setG(await api.gpu())
      setError(null)
    } catch {
      setError('GPU LAB OFFLINE — THE API MUST BE RUNNING')
    }
  }, [])

  useEffect(() => {
    void load()
    const timer = window.setInterval(() => void load(), 5000)
    return () => window.clearInterval(timer)
  }, [load])

  const adapters = g?.adapters ?? []
  const primary = adapters[0]
  const liveGpu = g?.live?.gpus[0] ?? null
  const profile = g?.profiles.find((p) => p.id === (g?.active ?? 'stock')) ?? null
  const vendorTool =
    g?.vendorTools.find((t) => t.vendor === primary?.vendor) ??
    g?.vendorTools.find((t) => t.vendor === 'GENERIC') ??
    null

  const targetPower =
    liveGpu?.powerLimitW != null && profile ? (liveGpu.powerLimitW * profile.powerPct) / 100 : null

  const choose = (id: string) => {
    if (!g || id === g.active) return
    void api
      .setGpuProfile(id)
      .then((next) => {
        setG(next)
        notify(`PROFILE ${id.toUpperCase()}`)
      })
      .catch(() => setError('COULD NOT SAVE THE PROFILE — IS THE API UP?'))
  }

  const run = async (kind: BenchKind) => {
    setBusy(kind)
    setBenchError(null)
    try {
      const result = await (kind === 'WEBGL2' ? benchWebgl2() : benchWebgpu())
      setLast(result)
      setG(await api.addGpuRun({ ...result, profile: g?.active ?? 'stock' }))
      notify(`${result.bench} ${count(result.score)} IN ${dur(result.ms)}`)
    } catch (e) {
      setBenchError(e instanceof Error ? e.message : 'BENCH FAILED')
    } finally {
      setBusy(null)
    }
  }

  return (
    <Frame wide>
      <PageHeader
        kicker="GPU / DETECT + TUNE + BENCH"
        title="GPU LAB"
        intro="EVERY ADAPTER THE OS REPORTS, LIVE READINGS WHERE THE VENDOR EXPOSES THEM, AND TWO REAL GPU BENCHMARKS TO PROVE A TUNE."
        mascot="hardhat"
        aside={<Tag tone="fill">{`${adapters.length} ADAPTER${adapters.length === 1 ? '' : 'S'}`}</Tag>}
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="ADAPTERS"
          value={adapters.length ? String(adapters.length) : '—'}
          note={primary ? primary.status : error ?? 'NOT READ YET'}
        />
        <Stat label="VENDOR" value={primary?.vendor ?? '—'} note={primary ? primary.name.toUpperCase() : 'NO ADAPTER' } />
        <Stat
          label="VRAM REPORTED"
          value={primary?.vramBytes ? bytes(primary.vramBytes, 0) : '—'}
          note={primary?.vramBytes ? 'AS THE OS REPORTS IT' : 'NOT EXPOSED'}
        />
        <Stat
          label="DRIVER"
          value={primary ? primary.driver : '—'}
          note={g?.live ? `${g.live.source.toUpperCase()} LIVE` : 'NO VENDOR TELEMETRY'}
        />
      </div>

      <Panel title="ADAPTERS" aside={<span className="text-micro text-ph-dim">FROM {primary?.source ?? 'THE OS'}</span>}>
        {adapters.length === 0 ? (
          <p className="m-0 px-3 py-3 text-micro text-ph-dim">{error ?? 'NO ADAPTERS REPORTED.'}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl min-w-[300px] md:min-w-[640px]">
              <thead>
                <tr>
                  <th>ADAPTER</th>
                  <th>VENDOR</th>
                  <th className="hidden sm:table-cell">DRIVER</th>
                  <th className="num">VRAM</th>
                  <th>STATUS</th>
                </tr>
              </thead>
              <tbody>
                {adapters.map((a) => (
                  <tr key={`${a.name}-${a.driver}`}>
                    <td className="whitespace-nowrap">{a.name}</td>
                    <td>
                      <Tag tone="line">{a.vendor}</Tag>
                    </td>
                    <td className="hidden text-ph-dim sm:table-cell">{a.driver}</td>
                    <td className="num">{a.vramBytes ? bytes(a.vramBytes, 0) : '—'}</td>
                    <td className={a.status === 'OK' ? '' : 'text-ph-dim'}>{a.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="m-0 border-t-2 border-ph-faint px-3 py-2 text-micro leading-snug text-ph-dim">
          NVIDIA, AMD, INTEL AND ANYTHING ELSE WINDOWS ENUMERATES. VRAM ABOVE 4 GB CAN READ LOW — THAT FIELD IS CAPPED
          BY THE OS. READINGS COME FROM THE VENDOR BINARY ONLY WHERE ONE EXISTS.
        </p>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="LIVE READINGS"
          aside={<span className="text-micro text-ph-dim">{g?.live ? g.live.source.toUpperCase() : 'UNAVAILABLE'}</span>}
        >
          {liveGpu ? (
            <div className="flex flex-col gap-3 px-3 py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-lead">{liveGpu.name}</span>
                <span className="text-micro text-ph-dim">{liveGpu.driver}</span>
              </div>
              <div className="flex flex-col gap-2">
                <Meter label="UTIL" value={liveGpu.utilPct ?? 0} />
                <Meter
                  label="VRAM"
                  value={
                    liveGpu.memTotalMb && liveGpu.memUsedMb
                      ? (liveGpu.memUsedMb / liveGpu.memTotalMb) * 100
                      : 0
                  }
                />
              </div>
              <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-1 text-body">
                <dt className="text-ph-dim">TEMP</dt>
                <dd className="m-0 text-right tabular-nums">{liveGpu.tempC == null ? '—' : `${liveGpu.tempC.toFixed(0)}C`}</dd>
                <dt className="text-ph-dim">POWER</dt>
                <dd className="m-0 text-right tabular-nums">
                  {liveGpu.powerW == null ? '—' : `${liveGpu.powerW.toFixed(0)}W`}
                  {liveGpu.powerLimitW == null ? '' : ` / ${liveGpu.powerLimitW.toFixed(0)}W`}
                </dd>
                <dt className="text-ph-dim">SM CLOCK</dt>
                <dd className="m-0 text-right tabular-nums">{liveGpu.smMhz == null ? '—' : `${liveGpu.smMhz.toFixed(0)}MHZ`}</dd>
                <dt className="text-ph-dim">MEM CLOCK</dt>
                <dd className="m-0 text-right tabular-nums">{liveGpu.memMhz == null ? '—' : `${liveGpu.memMhz.toFixed(0)}MHZ`}</dd>
                <dt className="text-ph-dim">VRAM USED</dt>
                <dd className="m-0 text-right tabular-nums">
                  {liveGpu.memUsedMb == null ? '—' : `${liveGpu.memUsedMb.toFixed(0)} / ${liveGpu.memTotalMb?.toFixed(0)} MB`}
                </dd>
                <dt className="text-ph-dim">FAN</dt>
                <dd className="m-0 text-right tabular-nums">{liveGpu.fanPct == null ? '—' : pct(liveGpu.fanPct)}</dd>
              </dl>
            </div>
          ) : (
            <div className="flex flex-col gap-2 px-3 py-3 text-micro leading-snug text-ph-dim">
              <p className="m-0">
                NO VENDOR TELEMETRY BINARY ON THIS HOST (`NVIDIA-SMI` NOT FOUND), SO THERE ARE NO LIVE NUMBERS TO
                SHOW — ONLY WHAT THE OS REPORTS ABOVE.
              </p>
              <p className="m-0">
                PER-VENDOR READERS: AMD → ADRENALIN PERFORMANCE PAGE, OR `ROCM-SMI` ON LINUX. INTEL → ARC CONTROL, OR
                `INTEL_GPU_TOP`. THE BENCHMARK BELOW STILL MEASURES THIS GPU FOR REAL.
              </p>
            </div>
          )}
        </Panel>

        <Panel title="BENCHMARK" aside={<span className="text-micro text-ph-dim">REAL GPU WORK, IN THIS BROWSER</span>}>
          <div className="flex flex-col gap-3 px-3 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="fill" loading={busy === 'WEBGL2'} onClick={() => void run('WEBGL2')}>
                RUN WEBGL2
              </Button>
              <Button loading={busy === 'WEBGPU'} onClick={() => void run('WEBGPU')}>
                RUN WEBGPU
              </Button>
            </div>
            <div className="flex items-end justify-between gap-3 border-2 border-ph-dim bg-ph/5 px-3 py-2">
              <div>
                <div className="text-micro text-ph-dim">LAST SCORE</div>
                <div className="text-title leading-none tabular-nums">{last ? count(last.score) : '—'}</div>
              </div>
              <div className="text-right text-micro leading-snug text-ph-dim">
                {last ? (
                  <>
                    {last.bench} · {dur(last.ms)}
                    <br />
                    {last.gpu}
                  </>
                ) : (
                  'NOT RUN YET'
                )}
              </div>
            </div>
            {benchError && <p className="m-0 text-micro">{`! ${benchError}`}</p>}
            <p className="m-0 text-micro leading-snug text-ph-dim">
              WEBGL2: 128 SHADER ITERATIONS OVER UP TO 1024×1024 PIXELS, RESOLUTION ADAPTED TO THE CARD, 1.2 S. WEBGPU: 1M INVOCATIONS × 512 ITERATIONS,
              READ BACK TO PROVE COMPLETION. SCORES ARE THIS CONSOLE'S UNITS — COMPARE RUNS ON THE SAME CARD, NOT
              ACROSS CARDS.
            </p>
          </div>
        </Panel>
      </div>

      <Panel
        title="TUNING PROFILE"
        aside={<span className="text-micro text-ph-dim">{profile ? profile.note : 'NO PROFILE'}</span>}
      >
        <div className="flex flex-col gap-3 px-3 py-3">
          {g && (
            <Segmented
              label="Profile"
              value={g.active}
              options={g.profiles.map((p) => ({ id: p.id, label: p.label }))}
              onChange={choose}
            />
          )}
          <div className="flex flex-col">
            <div className={row}>
              <span className="text-ph-dim">POWER TARGET</span>
              <span className="tabular-nums">
                {profile ? pct(profile.powerPct) : '—'} OF LIMIT
                {targetPower != null ? ` → ${targetPower.toFixed(0)}W` : ''}
              </span>
            </div>
            <div className={row}>
              <span className="text-ph-dim">CLOCK TARGET</span>
              <span className="tabular-nums">
                {profile ? pct(profile.clockPct) : '—'}
                {liveGpu?.smMhz != null && profile
                  ? ` → ${(liveGpu.smMhz * (profile.clockPct / 100)).toFixed(0)}MHZ FROM ${liveGpu.smMhz.toFixed(0)}MHZ NOW`
                  : ''}
              </span>
            </div>
            <div className={row}>
              <span className="text-ph-dim">APPLIED BY</span>
              <span className="text-right">
                {vendorTool ? `${vendorTool.vendor} / ${vendorTool.tool}` : '—'}
                <span className="ml-2 text-micro text-ph-dim">THIS CONSOLE RECORDS THE PROFILE, IT DOES NOT WRITE LIMITS</span>
              </span>
            </div>
          </div>
          {vendorTool && (
            <CodeBlock
              lines={[`# ${vendorTool.vendor} — ${vendorTool.about}`, ...vendorTool.levers.map(([cmd, why]) => `${cmd}    # ${why}`)]}
            />
          )}
          <p className="m-0 text-micro leading-snug text-ph-dim">
            CLOCK AND POWER WRITES NEED ELEVATED VENDOR TOOLS AND CAN DESTABILISE THE CARD. PICK A PROFILE HERE, APPLY
            IT IN THE VENDOR PANEL OR WITH THE COMMANDS ABOVE, THEN RUN THE BENCH AGAIN — THE LOG BELOW KEEPS THE
            BEFORE AND AFTER UNDER THE PROFILE THAT WAS ACTIVE.
          </p>
        </div>
      </Panel>

      <Panel
        title="BENCH LOG"
        aside={<span className="text-micro text-ph-dim">{g ? `${g.runs.length} RUN${g.runs.length === 1 ? '' : 'S'}` : '—'}</span>}
      >
        {!g || g.runs.length === 0 ? (
          <p className="m-0 px-3 py-3 text-micro text-ph-dim">NO RUNS RECORDED YET — RUN A BENCH ABOVE.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl min-w-[300px] md:min-w-[640px]">
              <thead>
                <tr>
                  <th>WHEN</th>
                  <th>BENCH</th>
                  <th className="num">SCORE</th>
                  <th className="num hidden sm:table-cell">TIME</th>
                  <th>PROFILE</th>
                  <th className="hidden md:table-cell">ADAPTER</th>
                </tr>
              </thead>
              <tbody>
                {g.runs.map((r) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap text-ph-dim">{ago(r.at, snap.ts)}</td>
                    <td>{r.bench}</td>
                    <td className="num">{count(r.score)}</td>
                    <td className="num hidden sm:table-cell">{dur(r.ms)}</td>
                    <td>
                      <Tag tone="line">{r.profile.toUpperCase()}</Tag>
                    </td>
                    <td className="hidden text-ph-dim md:table-cell">{r.gpu}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </Frame>
  )
}
