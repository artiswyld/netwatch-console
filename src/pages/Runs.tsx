import { useMemo, useState } from 'react'

import { Button } from '../components/Button'
import { Bars, Meter, Stat, TimeChart } from '../components/Charts'
import { Field } from '../components/Field'
import { Frame } from '../components/Frame'
import { Modal } from '../components/Modal'
import { PageHeader } from '../components/PageHeader'
import { Panel } from '../components/Panel'
import { Segmented } from '../components/Segmented'
import { Tag } from '../components/Tag'
import type { RunStatus } from '../lib/api'
import { ago, bytes, count, date, dur, until } from '../lib/format'
import { useConsole } from '../lib/telemetry'
import { useTerminal } from '../lib/terminal'
import { useTitle } from '../lib/useTitle'

const FILTERS = [
  { id: 'all', label: 'ALL' },
  { id: 'sealed', label: 'SEALED' },
  { id: 'running', label: 'RUNNING' },
  { id: 'failed', label: 'FAILED' },
] as const

const CIPHERS = ['AES-256-GCM', 'CHACHA20-POLY1305', 'AES-192-GCM'] as const
const NODES = ['fra-1', 'fra-2', 'lon-1', 'sfo-1', 'ams-1'] as const

type Filter = (typeof FILTERS)[number]['id']

/** Encrypted runs: key posture, certificates, keys and the job ledger. */
export function Runs() {
  useTitle('ENCRYPTED RUNS')
  const { snap, hist, actions } = useConsole()
  const { notify } = useTerminal()
  const [filter, setFilter] = useState<Filter>('all')
  const [queueOpen, setQueueOpen] = useState(false)
  const [name, setName] = useState('')
  const [node, setNode] = useState<string>(NODES[0])
  const [cipher, setCipher] = useState<string>(CIPHERS[0])
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)

  const c = snap.crypto
  const runs = snap.runs.filter((r) => (filter === 'all' ? true : r.status === (filter as RunStatus)))
  const sealed = snap.runs.filter((r) => r.status === 'sealed')
  const sealedBytes = sealed.reduce((s, r) => s + r.bytes, 0)
  const failing = snap.runs.filter((r) => r.status === 'failed').length
  const handshakes = c.handshakes.reduce((s, h) => ({ ok: s.ok + h.ok, fail: s.fail + h.fail }), { ok: 0, fail: 0 })
  const successRate = (handshakes.ok / Math.max(1, handshakes.ok + handshakes.fail)) * 100
  const nextCert = useMemo(() => [...c.certs].sort((a, b) => a.expires - b.expires)[0], [c.certs])

  const submit = async () => {
    if (!name.trim()) {
      setError('NAME THE JOB.')
      return
    }
    setBusy(true)
    await actions.queueRun({ name: name.trim(), node, cipher })
    setBusy(false)
    setQueueOpen(false)
    notify(`RUN ${name.trim().toUpperCase()} QUEUED`)
    setName('')
    setError(undefined)
  }

  return (
    <Frame wide>
      <PageHeader
        kicker="ENC / VAULT LEDGER"
        title="ENCRYPTED RUNS"
        intro="EVERY JOB IS SEALED WITH A ROTATING SESSION KEY BEFORE IT TOUCHES DISK. KEYS RETIRE ON SCHEDULE."
        mascot="wave"
        aside={<Tag tone="fill">{c.cipher}</Tag>}
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="SEALED RUNS" value={String(sealed.length)} note={`${bytes(sealedBytes)} ENCRYPTED`} />
        <Stat label="SUCCESS RATE" value={`${successRate.toFixed(2)}%`} note={`${count(handshakes.ok)} HANDSHAKES`} spark={hist.map((h) => h.rx)} />
        <Stat label="KEY AGE" value={`${c.keyAgeH}H`} note={`ROTATES IN ${c.rotateInH}H`} />
        <Stat label="FAILING JOBS" value={String(failing)} note={failing > 0 ? 'NEEDS AN OPERATOR' : 'LEDGER CLEAN'} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <Panel title="RUN LEDGER" aside={<Segmented label="State" value={filter} options={FILTERS.map((f) => ({ id: f.id, label: f.label }))} onChange={setFilter} />}>
          <div className="overflow-x-auto">
            <table className="tbl min-w-[300px] md:min-w-[680px]">
              <thead>
                <tr>
                  <th>RUN</th>
                  <th className="hidden md:table-cell">NODE</th>
                  <th className="hidden md:table-cell">CIPHER</th>
                  <th className="hidden lg:table-cell">KEY</th>
                  <th className="num hidden sm:table-cell">DURATION</th>
                  <th className="num hidden sm:table-cell">BYTES</th>
                  <th>STATE</th>
                  <th className="num" />
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <span className="block">{r.name}</span>
                      <span className="text-micro text-ph-dim">
                        {r.id} · {ago(r.started, snap.ts)}
                      </span>
                    </td>
                    <td className="hidden text-ph-dim md:table-cell">{r.node}</td>
                    <td className="hidden text-ph-dim md:table-cell">{r.cipher}</td>
                    <td className="hidden text-ph-dim lg:table-cell">{r.keyId}</td>
                    <td className="num hidden sm:table-cell">{dur(r.durationMs)}</td>
                    <td className="num hidden sm:table-cell">{bytes(r.bytes)}</td>
                    <td>
                      <Tag tone={r.status === 'failed' ? 'line' : 'fill'}>{r.status.toUpperCase()}</Tag>
                    </td>
                    <td className="num">
                      {r.status === 'running' && (
                        <button
                          type="button"
                          className="focus-ring px-1 underline decoration-ph-faint underline-offset-4 hover:decoration-ph"
                          onClick={() => {
                            void actions.sealRun(r.id)
                            notify(`RUN ${r.id.toUpperCase()} SEALED`)
                          }}
                        >
                          SEAL
                        </button>
                      )}
                      {r.status === 'failed' && (
                        <button
                          type="button"
                          className="focus-ring px-1 underline decoration-ph-faint underline-offset-4 hover:decoration-ph"
                          onClick={() => {
                            void actions.queueRun({ name: r.name, node: r.node, cipher: r.cipher })
                            notify(`REQUEUED ${r.name}`)
                          }}
                        >
                          RETRY
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {runs.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-3 text-ph-dim">
                      NO RUNS IN THIS STATE.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-ph-faint px-3 py-2">
            <span className="text-micro text-ph-dim">
              {count(snap.runs.length)} RUNS · {bytes(snap.runs.reduce((s, r) => s + r.bytes, 0))} SEALED THIS SHIFT
            </span>
            <Button size="sm" variant="fill" onClick={() => setQueueOpen(true)}>
              + QUEUE RUN
            </Button>
          </div>
        </Panel>

        <div className="flex flex-col gap-4">
          <Panel title="KEY POSTURE">
            <div className="flex flex-col gap-3 px-3 py-3">
              <dl className="m-0 grid grid-cols-2 gap-x-3 gap-y-1 text-body">
                <dt className="text-ph-dim">CIPHER</dt>
                <dd className="m-0 text-right">{c.cipher}</dd>
                <dt className="text-ph-dim">KDF</dt>
                <dd className="m-0 text-right">{c.kdf}</dd>
                <dt className="text-ph-dim">TRANSPORT</dt>
                <dd className="m-0 text-right">{c.tls}</dd>
              </dl>
              <Meter label="SESSION KEY AGE" value={(c.keyAgeH / 48) * 100} detail="%" />
              <p className="m-0 text-micro leading-snug text-ph-dim">
                ROTATION IN {c.rotateInH}H. OLD KEYS STAY READABLE FOR 30 DAYS, THEN SHRED.
              </p>
              <TimeChart points={hist} series={[{ key: 'tx', label: 'ENCRYPTED OUT' }]} format={(n) => `${bytes(n)}/S`} height={104} />
            </div>
          </Panel>

          <Panel title="CERTIFICATES" aside={<span className="text-micro text-ph-dim">{nextCert ? until(nextCert.expires) : '--'} NEXT</span>}>
            <table className="tbl">
              <thead>
                <tr>
                  <th>NAME</th>
                  <th>KIND</th>
                  <th className="num">EXPIRES</th>
                </tr>
              </thead>
              <tbody>
                {c.certs.map((cert) => (
                  <tr key={cert.name}>
                    <td>
                      <span className="block">{cert.name}</span>
                      <span className="text-micro text-ph-dim">{cert.fp}</span>
                    </td>
                    <td className="text-ph-dim">{cert.kind}</td>
                    <td className="num">{date(cert.expires)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="KEYS">
          <table className="tbl">
            <thead>
              <tr>
                <th>ID</th>
                <th>ALGORITHM</th>
                <th>CREATED</th>
                <th>STATE</th>
              </tr>
            </thead>
            <tbody>
              {c.keys.map((k) => (
                <tr key={k.id}>
                  <td>{k.id}</td>
                  <td className="text-ph-dim">{k.algo}</td>
                  <td className="text-ph-dim">{ago(k.created, snap.ts)}</td>
                  <td>
                    <Tag tone={k.state === 'active' ? 'fill' : 'line'}>{k.state.toUpperCase()}</Tag>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>

        <Panel title="HANDSHAKES">
          <div className="px-3 py-3">
            <Bars items={c.handshakes.map((h) => ({ label: h.proto, sub: `${count(h.fail)} REJECTED`, value: h.ok }))} format={count} />
            <p className="m-0 mt-3 text-micro text-ph-dim">
              REJECTS ARE PEERS THAT PRESENTED A RETIRED KEY. {c.kdf} IS ENFORCED ON EVERY CHANNEL.
            </p>
          </div>
        </Panel>
      </div>

      <Modal
        open={queueOpen}
        onClose={() => setQueueOpen(false)}
        title="QUEUE ENCRYPTED RUN"
        footer={
          <div className="flex justify-end gap-2">
            <Button size="sm" onClick={() => setQueueOpen(false)}>
              CANCEL
            </Button>
            <Button size="sm" variant="fill" loading={busy} onClick={() => void submit()} data-autofocus>
              QUEUE RUN
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-4">
          <Field
            label="JOB NAME"
            placeholder="ledger-compact"
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              setError(undefined)
            }}
            error={error}
            help="UPPERCASED IN THE LEDGER."
          />
          <div className="flex flex-col gap-1.5">
            <span className="text-body">NODE &gt;</span>
            <Segmented label="Node" value={node} options={NODES.map((n) => ({ id: n, label: n.toUpperCase() }))} onChange={setNode} />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-body">CIPHER &gt;</span>
            <Segmented label="Cipher" value={cipher} options={CIPHERS.map((x) => ({ id: x, label: x }))} onChange={setCipher} />
          </div>
          <p className="m-0 text-micro leading-snug text-ph-dim">
            THE RUN STARTS WITH A FRESH SESSION KEY, STREAMS THROUGH {c.tls}, AND SEALS ON COMPLETION.
          </p>
        </div>
      </Modal>
    </Frame>
  )
}
