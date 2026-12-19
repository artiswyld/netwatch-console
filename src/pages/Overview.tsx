import { useMemo } from 'react'
import { Link } from 'react-router'

import { Banner } from '../components/Banner'
import { Bars, Legend, Meter, Stat, TimeChart } from '../components/Charts'
import { Frame } from '../components/Frame'
import { DotRule } from '../components/Leader'
import { Mascot } from '../components/Mascot'
import { PageHeader } from '../components/PageHeader'
import { Panel } from '../components/Panel'
import { Tag } from '../components/Tag'
import { banner } from '../content'
import { ago, bps, clock, count, gbps, pct, uptime } from '../lib/format'
import { useConsole } from '../lib/telemetry'
import { useTitle } from '../lib/useTitle'

/** Fleet health: throughput, host load, tunnels, events, consumers, runs. */
export function Overview() {
  useTitle('OVERVIEW')
  const { snap, hist } = useConsole()
  const { resources: r, traffic: t } = snap

  const online = snap.peers.filter((p) => p.enabled && p.handshake > snap.ts - 300_000)
  const open = snap.alerts.filter((a) => a.level !== 'info')
  const topUsers = useMemo(
    () => [...snap.users].sort((a, b) => b.rx + b.tx - (a.rx + a.tx)).slice(0, 5),
    [snap.users],
  )
  const recentRuns = snap.runs.slice(0, 5)

  return (
    <Frame wide>
      <PageHeader
        kicker="SYS / FLEET HEALTH"
        title="NETWORK OVERVIEW"
        intro="ONE HOST, SIX INTERFACES, ONE GREEN LINE. SAMPLES ARRIVE EVERY TWO SECONDS."
        mascot="thumb"
        aside={<Tag tone={open.length > 0 ? 'line' : 'fill'}>{open.length > 0 ? `${open.length} OPEN` : 'ALL GREEN'}</Tag>}
      />

      <div className="flex items-stretch gap-3">
        <Banner
          title={banner.title}
          right={banner.right}
          lines={[banner.lines[0], `RX ${bps(t.rx)} / TX ${bps(t.tx)} / ${count(t.conc)} FLOWS`]}
          className="min-w-0 flex-1"
        />
        <Mascot pose="wave" className="w-10 shrink-0 self-center sm:w-14" title="Mascot waving from the banner" />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="THROUGHPUT" value={gbps(t.rx + t.tx)} note={`IN ${bps(t.rx)}`} spark={hist.map((h) => h.rx)} />
        <Stat label="HOST CPU" value={pct(r.cpu)} note={`${r.cores} CORES / LOAD ${r.load[0].toFixed(2)}`} spark={hist.map((h) => h.cpu)} />
        <Stat label="MEMORY" value={pct(r.mem)} note={`SWAP ${pct(r.swap)} / DISK ${pct(r.disk)}`} spark={hist.map((h) => h.mem)} />
        <Stat label="TUNNELS ONLINE" value={`${online.length}/${snap.peers.length}`} note={`${count(t.pps)} PKTS/S`} spark={hist.map((h) => h.users)} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
        <Panel title="THROUGHPUT / LAST 3 MINUTES" aside={<Legend items={[{ label: 'IN' }, { label: 'OUT', dashed: true }]} />}>
          <div className="px-3 py-2">
            <TimeChart points={hist} series={[{ key: 'rx', label: 'IN' }, { key: 'tx', label: 'OUT', dashed: true }]} format={bps} />
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 border-t-2 border-ph-faint px-3 py-2 text-micro text-ph-dim sm:grid-cols-4">
            <span>
              IN <span className="text-ph">{bps(t.rx)}</span>
            </span>
            <span>
              OUT <span className="text-ph">{bps(t.tx)}</span>
            </span>
            <span>
              LAT <span className="text-ph">{t.latency.toFixed(1)}MS</span>
            </span>
            <span>
              LOSS <span className="text-ph">{t.loss.toFixed(2)}%</span>
            </span>
          </div>
        </Panel>

        <Panel title="HOST RESOURCES" aside={<span className="text-micro text-ph-dim">{snap.host.toUpperCase()}</span>}>
          <div className="flex flex-col gap-3 px-3 py-3">
            <Meter label="CPU" value={r.cpu} detail="%" />
            <Meter label="MEMORY" value={r.mem} detail="%" />
            <Meter label="SWAP" value={r.swap} detail="%" />
            <Meter label="DISK" value={r.disk} detail="%" />
            <DotRule />
            <dl className="m-0 grid grid-cols-2 gap-x-3 gap-y-1 text-micro">
              <dt className="text-ph-dim">LOAD 1/5/15</dt>
              <dd className="m-0 text-right tabular-nums">
                {r.load[0].toFixed(2)} / {r.load[1].toFixed(2)} / {r.load[2].toFixed(2)}
              </dd>
              <dt className="text-ph-dim">UPTIME</dt>
              <dd className="m-0 text-right tabular-nums">{uptime(r.uptime)}</dd>
              <dt className="text-ph-dim">PROCESSES</dt>
              <dd className="m-0 text-right tabular-nums">{r.procs}</dd>
              <dt className="text-ph-dim">TEMP</dt>
              <dd className="m-0 text-right tabular-nums">{r.temp === null ? '--' : `${r.temp.toFixed(0)}C`}</dd>
            </dl>
          </div>
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Panel
          title="VPN TUNNELS"
          aside={
            <Link to="/vpn" className="focus-ring text-micro underline decoration-ph-faint underline-offset-4 hover:decoration-ph">
              ALL PEERS
            </Link>
          }
        >
          <div className="overflow-x-auto">
          <table className="tbl min-w-[300px] md:min-w-[440px]">
            <thead>
              <tr>
                <th>PEER</th>
                <th className="hidden sm:table-cell">ENDPOINT</th>
                <th className="num">RX</th>
                <th className="num">TX</th>
                <th className="num hidden sm:table-cell">HANDSHAKE</th>
              </tr>
            </thead>
            <tbody>
              {snap.peers.slice(0, 6).map((p) => {
                const live = p.enabled && p.handshake > snap.ts - 300_000
                return (
                  <tr key={p.id}>
                    <td>
                      <span aria-hidden="true" className="mr-1 text-ph-dim">
                        {live ? '●' : '○'}
                      </span>
                      {p.name}
                    </td>
                    <td className="hidden text-ph-dim sm:table-cell">{p.endpoint}</td>
                    <td className="num">{bps(p.rx / 3600)}</td>
                    <td className="num">{bps(p.tx / 3600)}</td>
                    <td className="num hidden text-ph-dim sm:table-cell">{ago(p.handshake, snap.ts)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          </div>
        </Panel>

        <Panel title="EVENT FEED" aside={<span className="text-micro text-ph-dim">{snap.alerts.length} IN BUFFER</span>}>
          <ul className="m-0 flex list-none flex-col px-3 py-1">
            {snap.alerts.slice(0, 6).map((a) => (
              <li key={a.id} className="flex items-baseline gap-2 border-b border-ph-faint/40 py-1 text-body last:border-0">
                <span className="w-[3ch] shrink-0 text-ph-dim" aria-hidden="true">
                  {a.level === 'crit' ? '!!' : a.level === 'warn' ? '!' : '·'}
                </span>
                <span className="w-[8ch] shrink-0 text-micro tabular-nums text-ph-dim">{clock(a.at)}</span>
                <span className="min-w-0 flex-1 truncate">{a.text}</span>
                <span className="shrink-0 text-micro text-ph-dim">{ago(a.at, snap.ts)}</span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="TOP CONSUMERS" aside={<Link to="/users" className="focus-ring text-micro underline decoration-ph-faint underline-offset-4 hover:decoration-ph">USERS</Link>}>
          <div className="px-3 py-3">
            <Bars
              items={topUsers.map((u) => ({ label: u.user, sub: u.dept, value: u.rx + u.tx }))}
              format={(n) => bps(n / 86400)}
            />
          </div>
        </Panel>

        <Panel title="ENCRYPTED RUNS" aside={<Link to="/runs" className="focus-ring text-micro underline decoration-ph-faint underline-offset-4 hover:decoration-ph">VAULT</Link>}>
          <div className="overflow-x-auto">
          <table className="tbl min-w-[300px] md:min-w-[380px]">
            <thead>
              <tr>
                <th>RUN</th>
                <th className="hidden sm:table-cell">CIPHER</th>
                <th className="num hidden sm:table-cell">AGE</th>
                <th>STATE</th>
              </tr>
            </thead>
            <tbody>
              {recentRuns.map((run) => (
                <tr key={run.id}>
                  <td>{run.name}</td>
                  <td className="hidden text-ph-dim sm:table-cell">{run.cipher}</td>
                  <td className="num hidden text-ph-dim sm:table-cell">{ago(run.started, snap.ts)}</td>
                  <td>
                    <Tag tone={run.status === 'failed' ? 'line' : 'fill'}>{run.status.toUpperCase()}</Tag>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </Panel>
      </div>
    </Frame>
  )
}
