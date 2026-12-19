import { useCallback, useEffect, useState } from 'react'

import { Button } from '../components/Button'
import { Bars, Stat } from '../components/Charts'
import { Frame } from '../components/Frame'
import { PageHeader } from '../components/PageHeader'
import { Panel } from '../components/Panel'
import { Tag } from '../components/Tag'
import { api, type ScanResult, type Vm } from '../lib/api'
import { cx } from '../lib/cx'
import { ago, count } from '../lib/format'
import { useConsole } from '../lib/telemetry'
import { useTerminal } from '../lib/terminal'
import { useTitle } from '../lib/useTitle'

/** An address without its prefix: 10.20.0.11/24 -> 10.20.0.11. */
const ipOf = (ip: string) => ip.split('/')[0]

/** Guests and the address each one is switched onto right now. */
export function Vms() {
  useTitle('VM NETWORKS')
  const { snap, actions } = useConsole()
  const { notify } = useTerminal()

  const vms = snap.vms
  const activeLink = (vm: Vm) => vm.nets.find((n) => n.id === vm.active) ?? vm.nets[0]
  const running = vms.filter((v) => v.state === 'running')
  const pool = vms.reduce((s, v) => s + v.nets.length, 0)
  const switches = vms.reduce((s, v) => s + v.switches, 0)
  const networks = [...new Set(vms.flatMap((v) => v.nets.map((n) => n.network)))]
  const byNetwork = networks
    .map((net) => {
      const links = vms.flatMap((v) => v.nets.filter((n) => n.network === net))
      return { label: net.toUpperCase(), sub: links[0]?.kind, value: links.length }
    })
    .sort((a, b) => b.value - a.value)
  const recent = [...vms].sort((a, b) => b.switched - a.switched)
  const guestIps = new Set(vms.flatMap((v) => v.nets.map((n) => ipOf(n.ip))))

  const [scan, setScan] = useState<ScanResult | null>(null)
  const [scanning, setScanning] = useState(false)
  const [scanError, setScanError] = useState<string | null>(null)

  const runScan = useCallback(async () => {
    setScanning(true)
    setScanError(null)
    try {
      setScan(await api.scanNetwork())
    } catch (e) {
      setScanError(e instanceof Error ? `SCANNER OFFLINE — ${e.message}` : 'SCANNER OFFLINE')
    } finally {
      setScanning(false)
    }
  }, [])

  // Show the last probe straight away; if there is none, run one on first visit.
  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const cached = await api.latestScan()
        if (!alive) return
        if (cached.at > 0) setScan(cached)
        else await runScan()
      } catch {
        if (alive) setScanError('SCANNER OFFLINE — THE API MUST BE RUNNING')
      }
    })()
    return () => {
      alive = false
    }
  }, [runScan])

  const switchTo = (vm: Vm, netId: string) => {
    if (netId === vm.active) return
    const target = vm.nets.find((n) => n.id === netId)
    void actions.switchVm(vm.id, netId)
    if (target) notify(`${vm.name.toUpperCase()} → ${ipOf(target.ip)}`)
  }

  const addressButtons = (vm: Vm) => (
    <div className="flex flex-wrap gap-x-3 gap-y-1">
      {vm.nets.map((n) => (
        <button
          key={n.id}
          type="button"
          disabled={n.id === vm.active}
          title={`${n.kind} · ${n.network} · GW ${n.gw} · ${n.mac}`}
          className={cx(
            'focus-ring whitespace-nowrap px-1 py-1 text-micro underline underline-offset-4',
            n.id === vm.active ? 'text-ph-dim decoration-dotted' : 'decoration-ph-faint hover:decoration-ph',
          )}
          onClick={() => switchTo(vm, n.id)}
        >
          {ipOf(n.ip)}
        </button>
      ))}
    </div>
  )

  return (
    <Frame wide>
      <PageHeader
        kicker="VMN / NIC + ADDRESS SWITCH"
        title="VM NETWORKS"
        intro="EVERY GUEST CARRIES MORE THAN ONE ADDRESS. FLIP THE ACTIVE ONE AND ITS ROUTES FOLLOW ON THE NEXT TICK — NO REBOOT."
        mascot="run"
        aside={<Tag tone="fill">{`${running.length} RUNNING`}</Tag>}
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="GUESTS ONLINE"
          value={`${running.length}/${vms.length}`}
          note={`${vms.length - running.length} OFF THE WIRE`}
        />
        <Stat label="ADDRESS POOL" value={String(pool)} note={`ACROSS ${networks.length} NETWORKS`} />
        <Stat label="SWITCHES" value={count(switches)} note="SINCE BOOT" />
        <Stat
          label="LIVE HOSTS"
          value={scan ? String(scan.hosts.length) : '—'}
          note={scan ? `SCANNED ${scan.scanned} IN ${(scan.durationMs / 1000).toFixed(1)}S` : 'PRESS SCAN'}
        />
      </div>

      <Panel
        title="GUESTS / ACTIVE ADDRESS"
        aside={
          <span className="text-micro text-ph-dim">
            {vms.length} GUESTS · {pool} ADDRESSES
          </span>
        }
      >
        <div className="overflow-x-auto">
          <table className="tbl min-w-[300px] md:min-w-[820px]">
            <thead>
              <tr>
                <th>GUEST</th>
                <th className="hidden sm:table-cell">NODE</th>
                <th>STATE</th>
                <th>ACTIVE IP</th>
                <th className="hidden md:table-cell">NETWORK</th>
                <th className="hidden md:table-cell">SWITCH TO</th>
              </tr>
            </thead>
            <tbody>
              {vms.map((vm) => {
                const link = activeLink(vm)
                return (
                  <tr key={vm.id}>
                    <td>
                      <span className="block leading-none">{vm.name}</span>
                      <span className="block text-micro text-ph-dim">{vm.role}</span>
                      <div className="mt-1 md:hidden">{addressButtons(vm)}</div>
                    </td>
                    <td className="hidden text-ph-dim sm:table-cell">{vm.node}</td>
                    <td>
                      <Tag tone={vm.state === 'running' ? 'fill' : 'line'}>{vm.state.toUpperCase()}</Tag>
                    </td>
                    <td className="whitespace-nowrap tabular-nums">
                      {ipOf(link.ip)}
                      <span className="ml-2 text-micro text-ph-dim">{link.kind}</span>
                      <span className="hidden text-micro text-ph-dim sm:block">SWITCHED {ago(vm.switched, snap.ts)}</span>
                    </td>
                    <td className="hidden text-ph-dim md:table-cell">{link.network.toUpperCase()}</td>
                    <td className="hidden md:table-cell">{addressButtons(vm)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="m-0 border-t-2 border-ph-faint px-3 py-2 text-micro leading-snug text-ph-dim">
          THE BRIGHT ADDRESS IS THE ONE IN USE. PICK ANOTHER TO MOVE THE GUEST; THE OLD NIC IS RELEASED AND THE NEW ONE
          COMES UP ARMED.
        </p>
      </Panel>

      <Panel
        title="LIVE SCAN / LOCAL SUBNETS"
        aside={
          <div className="flex flex-wrap items-center gap-2">
            {scan && <span className="text-micro text-ph-dim">{scan.subnets.join(' · ')}</span>}
            <Button size="sm" variant="fill" loading={scanning} onClick={() => void runScan()}>
              SCAN NOW
            </Button>
          </div>
        }
      >
        {scanError ? (
          <p className="m-0 px-3 py-3 text-ph-dim">{scanError}</p>
        ) : !scan ? (
          <p className="m-0 px-3 py-3 text-ph-dim">{scanning ? 'PROBING THE LOCAL SUBNETS…' : 'NO SCAN YET.'}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl min-w-[300px] md:min-w-[700px]">
              <thead>
                <tr>
                  <th>ADDRESS</th>
                  <th className="hidden sm:table-cell">MAC</th>
                  <th className="hidden md:table-cell">HOST</th>
                  <th>PORTS</th>
                  <th className="num">RTT</th>
                  <th>SEEN VIA</th>
                </tr>
              </thead>
              <tbody>
                {scan.hosts.map((h) => (
                  <tr key={h.ip}>
                    <td className="whitespace-nowrap tabular-nums">
                      {h.ip}
                      {guestIps.has(h.ip) && (
                        <Tag tone="fill" className="ml-2">
                          GUEST
                        </Tag>
                      )}
                    </td>
                    <td className="hidden text-ph-dim sm:table-cell">{h.mac ?? '—'}</td>
                    <td className="hidden md:table-cell">{h.hostname ?? '—'}</td>
                    <td className="tabular-nums">{h.ports.length ? h.ports.join(' · ') : '—'}</td>
                    <td className="num">{h.rtt === null ? '—' : `${h.rtt.toFixed(0)}MS`}</td>
                    <td>
                      <Tag tone="line">{h.via}</Tag>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="m-0 border-t-2 border-ph-faint px-3 py-2 text-micro leading-snug text-ph-dim">
          REAL PROBE OF THIS HOST'S PRIVATE SUBNETS: ARP TABLE, ONE ICMP PER ADDRESS, THEN TCP CONNECT ON 22/80/443/445.
          NOTHING OUTSIDE RFC1918 IS TOUCHED. LAST SCAN {scan ? ago(scan.at, snap.ts) : '—'}.
        </p>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="ADDRESS POOL / BY NETWORK">
          <div className="px-3 py-3">
            <Bars items={byNetwork} format={(n) => `${count(n)} IPS`} />
          </div>
        </Panel>
        <Panel title="SWITCH LOG" aside={<span className="text-micro text-ph-dim">MOST RECENT FIRST</span>}>
          <div className="flex flex-col">
            {recent.slice(0, 6).map((vm) => {
              const link = activeLink(vm)
              return (
                <div
                  key={vm.id}
                  className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-ph-faint px-3 py-2 last:border-b-0"
                >
                  <span className="min-w-0">
                    {vm.name}
                    <span className="ml-2 text-micro text-ph-dim">{link.kind}</span>
                  </span>
                  <span className="tabular-nums">
                    {ipOf(link.ip)}
                    <span className="ml-2 text-micro text-ph-dim">{ago(vm.switched, snap.ts)}</span>
                  </span>
                </div>
              )
            })}
          </div>
        </Panel>
      </div>
    </Frame>
  )
}
