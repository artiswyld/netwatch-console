import { useState } from 'react'

import { Bars, Columns, Legend, Meter, Stat, TimeChart } from '../components/Charts'
import { Frame } from '../components/Frame'
import { PageHeader } from '../components/PageHeader'
import { Panel } from '../components/Panel'
import { Segmented } from '../components/Segmented'
import { Tag } from '../components/Tag'
import { ago, bps, clock, count, pct } from '../lib/format'
import { useConsole } from '../lib/telemetry'
import { useTitle } from '../lib/useTitle'

const RANGES = [
  { id: '30s', label: '30S' },
  { id: '60s', label: '60S' },
  { id: '3m', label: '3M' },
] as const

const LEVELS = [
  { id: 'all', label: 'ALL' },
  { id: 'warn', label: 'WARN' },
  { id: 'crit', label: 'CRIT' },
] as const

type Range = (typeof RANGES)[number]['id']
type LevelFilter = (typeof LEVELS)[number]['id']

/** Network watch: live traffic, interfaces, latency and the event stream. */
export function Watch() {
  useTitle('NETWORK WATCH')
  const { snap, hist } = useConsole()
  const [range, setRange] = useState<Range>('3m')
  const [level, setLevel] = useState<LevelFilter>('all')

  const points = hist.slice(range === '30s' ? -15 : range === '60s' ? -30 : -90)
  const events = snap.alerts.filter((a) => (level === 'all' ? true : level === 'crit' ? a.level === 'crit' : a.level !== 'info'))
  const total = snap.ifaces.reduce((s, f) => s + f.rx + f.tx, 0) || 1
  const crit = snap.alerts.filter((a) => a.level === 'crit').length

  return (
    <Frame wide>
      <PageHeader
        kicker="NET / PACKET WATCH"
        title="NETWORK WATCH"
        intro="EVERY INTERFACE, SAMPLE BY SAMPLE. THE EVENT BUFFER KEEPS THE LAST FORTY LINES."
        mascot="run"
        aside={<Segmented label="Window" value={range} options={RANGES.map((r) => ({ id: r.id, label: r.label }))} onChange={setRange} />}
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="AGGREGATE" value={bps(snap.traffic.rx + snap.traffic.tx)} note={`${count(snap.traffic.conc)} CONCURRENT FLOWS`} spark={hist.map((h) => h.rx + h.tx)} />
        <Stat label="PACKETS" value={`${count(snap.traffic.pps)}/S`} note={`AVG ${count((snap.traffic.rx + snap.traffic.tx) / 940 / 60)} PKT PER FLOW`} />
        <Stat label="LATENCY" value={`${snap.traffic.latency.toFixed(1)}MS`} note="P95 ACROSS THE MESH" spark={hist.map((h) => h.lat)} />
        <Stat label="LOSS" value={`${snap.traffic.loss.toFixed(2)}%`} note={crit > 0 ? `${crit} CRITICAL EVENTS` : 'NO CRITICAL EVENTS'} />
      </div>

      <Panel title="TRAFFIC / LIVE" aside={<Legend items={[{ label: 'IN' }, { label: 'OUT', dashed: true }]} />}>
        <div className="px-3 py-2">
          <TimeChart points={points} series={[{ key: 'rx', label: 'IN' }, { key: 'tx', label: 'OUT', dashed: true }]} format={bps} height={196} />
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-1 border-t-2 border-ph-faint px-3 py-2 text-micro text-ph-dim sm:grid-cols-4">
          <span>
            WINDOW <span className="text-ph">{range.toUpperCase()}</span>
          </span>
          <span>
            IN <span className="text-ph">{bps(snap.traffic.rx)}</span>
          </span>
          <span>
            OUT <span className="text-ph">{bps(snap.traffic.tx)}</span>
          </span>
          <span>
            SAMPLES <span className="text-ph">{points.length}</span>
          </span>
        </div>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Panel title="INTERFACES" aside={<span className="text-micro text-ph-dim">{snap.ifaces.filter((f) => f.state === 'up').length} UP</span>}>
          <div className="overflow-x-auto">
            <table className="tbl min-w-[320px] md:min-w-[620px]">
              <thead>
                <tr>
                  <th>IF</th>
                  <th>ADDRESS</th>
                  <th className="num">MTU</th>
                  <th className="num">RX</th>
                  <th className="num">TX</th>
                  <th>SHARE</th>
                </tr>
              </thead>
              <tbody>
                {snap.ifaces.map((f) => (
                  <tr key={f.name}>
                    <td>
                      <span aria-hidden="true" className="mr-1 text-ph-dim">
                        {f.state === 'up' ? '●' : '○'}
                      </span>
                      {f.name}
                    </td>
                    <td className="text-ph-dim">{f.addrs.join(', ')}</td>
                    <td className="num text-ph-dim">{f.mtu}</td>
                    <td className="num">{bps(f.state === 'up' ? f.rx : 0)}</td>
                    <td className="num">{bps(f.state === 'up' ? f.tx : 0)}</td>
                    <td className="w-[130px]">
                      <div className="meter meter-sm">
                        <div className="meter-fill" style={{ width: `${((f.rx + f.tx) / total) * 100}%` }} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <div className="flex flex-col gap-4">
          <Panel title="ROUND TRIP" aside={<span className="text-micro text-ph-dim">MS</span>}>
            <div className="px-3 py-2">
              <TimeChart points={points} series={[{ key: 'lat', label: 'LATENCY' }]} format={(n) => `${n.toFixed(1)}MS`} height={110} />
            </div>
          </Panel>
          <Panel title="PROTOCOL MIX">
            <div className="px-3 py-3">
              <Bars items={snap.crypto.handshakes.map((h) => ({ label: h.proto, sub: `${count(h.fail)} FAILED`, value: h.ok }))} format={count} />
            </div>
          </Panel>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Panel
          title="EVENT STREAM"
          aside={<Segmented label="Severity" value={level} options={LEVELS.map((l) => ({ id: l.id, label: l.label }))} onChange={setLevel} />}
        >
          <ul className="m-0 flex max-h-[320px] list-none flex-col overflow-y-auto px-3 py-1 scroll-ph">
            {events.map((a) => (
              <li key={a.id} className="flex items-baseline gap-2 border-b border-ph-faint/40 py-1 text-body last:border-0">
                <span className="w-[3ch] shrink-0 text-ph-dim" aria-hidden="true">
                  {a.level === 'crit' ? '!!' : a.level === 'warn' ? '!' : '·'}
                </span>
                <span className="w-[8ch] shrink-0 text-micro tabular-nums text-ph-dim">{clock(a.at)}</span>
                <span className="w-[9ch] shrink-0 text-micro text-ph-dim">{a.code}</span>
                <span className="min-w-0 flex-1">{a.text}</span>
                <span className="shrink-0 text-micro text-ph-dim">{ago(a.at, snap.ts)}</span>
              </li>
            ))}
            {events.length === 0 && <li className="py-3 text-body text-ph-dim">NO EVENTS AT THIS SEVERITY.</li>}
          </ul>
        </Panel>

        <Panel title="EDGE HEALTH">
          <div className="flex flex-col gap-3 px-3 py-3">
            <Meter label="TUNNEL UTILISATION" value={Math.min(100, ((snap.traffic.rx + snap.traffic.tx) / 120e6) * 100)} detail="%" />
            <Meter label="PACKET LOSS" value={Math.min(100, snap.traffic.loss * 25)} detail="%" />
            <Meter label="FLOW TABLE" value={Math.min(100, (snap.traffic.conc / 600) * 100)} detail="%" />
            <p className="m-0 text-micro leading-snug text-ph-dim">
              {snap.ifaces.filter((f) => f.state === 'up').length} OF {snap.ifaces.length} INTERFACES CARRY TRAFFIC. {pct(100 - snap.traffic.loss, 2)} OF PACKETS REACH THEIR PEER.
            </p>
            <Columns values={hist.slice(-24).map((h) => h.rx)} format={bps} />
          </div>
        </Panel>
      </div>

      <Tag>{`BUFFER ${snap.alerts.length} LINES`}</Tag>
    </Frame>
  )
}
