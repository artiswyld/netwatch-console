import { useEffect, useMemo, useState } from 'react'

import { Button } from '../components/Button'
import { Stat } from '../components/Charts'
import { CodeBlock } from '../components/CodeBlock'
import { Field } from '../components/Field'
import { Frame } from '../components/Frame'
import { PageHeader } from '../components/PageHeader'
import { Panel } from '../components/Panel'
import { Segmented } from '../components/Segmented'
import { Tag } from '../components/Tag'
import { api, type NetTool, type NetToolResult } from '../lib/api'
import { cx } from '../lib/cx'
import { ago, dur } from '../lib/format'
import { useConsole } from '../lib/telemetry'
import { useTerminal } from '../lib/terminal'
import { useTitle } from '../lib/useTitle'

/** A bench for the network tools you reach for first: ping, trace, dns, scan, http. */
export function NetTest() {
  useTitle('NET TEST')
  const { snap } = useConsole()
  const { notify } = useTerminal()
  const [tools, setTools] = useState<NetTool[]>([])
  const [tool, setTool] = useState('ping')
  const [target, setTarget] = useState('127.0.0.1')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<NetToolResult | null>(null)
  const [history, setHistory] = useState<NetToolResult[]>([])
  const [error, setError] = useState<string | null>(null)
  const [offline, setOffline] = useState(false)

  useEffect(() => {
    let alive = true
    void api
      .tools()
      .then((r) => {
        if (alive) setTools(r.tools)
      })
      .catch(() => {
        if (alive) setOffline(true)
      })
    return () => {
      alive = false
    }
  }, [])

  const active = tools.find((t) => t.id === tool)
  const quick = useMemo(() => ['127.0.0.1', snap.host, 'http://127.0.0.1:8000/api/health'], [snap.host])

  const run = async () => {
    const value = target.trim()
    if (!value) {
      setError('GIVE THE TOOL A TARGET.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const r = await api.runTool(tool, value)
      setResult(r)
      setHistory((prev) => [r, ...prev].slice(0, 6))
      notify(`${r.tool.toUpperCase()} ${r.ok ? 'OK' : `EXIT ${r.exitCode}`} · ${dur(r.durationMs)}`)
    } catch (e) {
      setError(offline ? 'TOOLBENCH OFFLINE — THE API MUST BE RUNNING' : e instanceof Error ? e.message : 'RUN FAILED')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Frame wide>
      <PageHeader
        kicker="NTT / PACKET + PATH TOOLS"
        title="NET TEST"
        intro="PING, TRACE, RESOLVE, SCAN AND FETCH FROM THE API HOST. REAL PACKETS, VALIDATED TARGETS, NO SHELL."
        mascot="run"
        aside={<Tag tone="fill">{`${tools.length} TOOLS`}</Tag>}
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="TOOLS" value={tools.length ? String(tools.length) : '—'} note="ALLOWLISTED, NO SHELL" />
        <Stat
          label="LAST EXIT"
          value={result ? String(result.exitCode) : '—'}
          note={result ? result.tool.toUpperCase() : 'NO RUN YET'}
        />
        <Stat
          label="LAST RUNTIME"
          value={result ? dur(result.durationMs) : '—'}
          note={result ? result.target.toUpperCase() : 'NO RUN YET'}
        />
        <Stat
          label="BENCH"
          value={offline ? 'OFFLINE' : 'READY'}
          note={offline ? 'START THE API TO RUN TOOLS' : 'TARGETS RUN SERVER-SIDE'}
        />
      </div>

      <Panel title="BENCH" aside={<Tag tone="line">{active ? active.cmd.toUpperCase() : '--'}</Tag>}>
        <div className="flex flex-col gap-3 px-3 py-3">
          {tools.length > 0 && (
            <Segmented
              label="Tool"
              value={tool}
              options={tools.map((t) => ({ id: t.id, label: t.name }))}
              onChange={setTool}
            />
          )}
          <div className="flex flex-wrap items-end gap-3">
            <Field
              label={active?.arg ?? 'TARGET'}
              placeholder={tool === 'http' ? 'http://127.0.0.1:8000/api/health' : '127.0.0.1'}
              value={target}
              onChange={(e) => {
                setTarget(e.target.value)
                setError(null)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void run()
              }}
              error={error ?? undefined}
              className="min-w-[220px] flex-1"
            />
            <Button variant="fill" loading={busy} onClick={() => void run()}>
              RUN
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-micro">
            <span className="text-ph-dim">QUICK</span>
            {quick.map((q) => (
              <button
                key={q}
                type="button"
                className="focus-ring px-1 underline decoration-ph-faint underline-offset-4 hover:decoration-ph"
                onClick={() => {
                  setTarget(q)
                  setError(null)
                }}
              >
                {q.toUpperCase()}
              </button>
            ))}
          </div>
          {active && (
            <p className="m-0 text-micro leading-snug text-ph-dim">
              {active.about}. RUNS ON THE API HOST AS {active.cmd.toUpperCase()}; THE TARGET IS PASSED AS AN ARGUMENT,
              NEVER INTO A SHELL.
            </p>
          )}
        </div>
      </Panel>

      <Panel
        title="OUTPUT"
        aside={
          <span className="text-micro text-ph-dim">
            {result ? `${result.target} · ${dur(result.durationMs)} · EXIT ${result.exitCode}` : 'NO RUN YET'}
          </span>
        }
      >
        <div className="px-3 py-3">
          <CodeBlock
            lines={(result?.output ?? (busy ? 'RUNNING…' : 'PICK A TOOL, TYPE A TARGET, PRESS RUN.')).split('\n')}
          />
        </div>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="TOOLBOX" aside={<span className="text-micro text-ph-dim">THE KALI CLASSICS, BUILT IN</span>}>
          <div className="flex flex-col">
            {tools.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTool(t.id)}
                className={cx(
                  'focus-ring flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-ph-faint px-3 py-2 text-left last:border-b-0',
                  t.id === tool ? 'bg-ph/15' : 'hover:bg-ph/10',
                )}
              >
                <span className="min-w-0">
                  {t.name}
                  <span className="ml-2 text-micro text-ph-dim">{t.cmd}</span>
                </span>
                <span className="text-micro text-ph-dim">{t.about}</span>
              </button>
            ))}
          </div>
          <p className="m-0 border-t-2 border-ph-faint px-3 py-2 text-micro leading-snug text-ph-dim">
            BUILT-IN EQUIVALENTS, NOT THE KALI BINARIES THEMSELVES. EACH ONE IS BOUNDED — FOUR ECHOES, TWELVE HOPS,
            SIXTEEN PORTS — AND ONLY THESE FIVE CAN EVER BE STARTED.
          </p>
        </Panel>

        <Panel title="RECENT RUNS" aside={<span className="text-micro text-ph-dim">THIS SESSION</span>}>
          {history.length === 0 ? (
            <p className="m-0 px-3 py-3 text-micro text-ph-dim">NOTHING RUN YET.</p>
          ) : (
            <div className="flex flex-col">
              {history.map((r, i) => (
                <div
                  key={`${r.started}-${i}`}
                  className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-ph-faint px-3 py-2 last:border-b-0"
                >
                  <span className="min-w-0">
                    {r.tool.toUpperCase()}
                    <span className="ml-2 text-micro text-ph-dim">{r.target}</span>
                  </span>
                  <span className="tabular-nums">
                    EXIT {r.exitCode}
                    <span className="ml-2 text-micro text-ph-dim">
                      {dur(r.durationMs)} · {ago(r.started, snap.ts)}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </Frame>
  )
}
