import { useMemo, useState } from 'react'

import { Button } from '../components/Button'
import { Bars, Legend, Stat, TimeChart } from '../components/Charts'
import { CodeBlock } from '../components/CodeBlock'
import { Field } from '../components/Field'
import { Frame } from '../components/Frame'
import { Modal } from '../components/Modal'
import { PageHeader } from '../components/PageHeader'
import { Panel } from '../components/Panel'
import { Segmented } from '../components/Segmented'
import { Tag } from '../components/Tag'
import type { Peer, VpnProvider } from '../lib/api'
import { ago, bps, bytes, count, shortKey } from '../lib/format'
import { useConsole } from '../lib/telemetry'
import { useTerminal } from '../lib/terminal'
import { useTitle } from '../lib/useTitle'

const NODES = ['fra-1', 'fra-2', 'lon-1', 'sfo-1', 'ams-1'] as const

const PROVIDERS: { id: VpnProvider; label: string }[] = [
  { id: 'wireguard', label: 'WIREGUARD' },
  { id: 'openvpn', label: 'OPENVPN' },
]

/** VPN settings: which stack is in charge, and the tunnels behind it. */
export function Vpn() {
  useTitle('VPN SETTINGS')
  const { snap, actions } = useConsole()
  const { notify } = useTerminal()
  const vpn = snap.vpn

  const choose = (id: VpnProvider) => {
    if (id === vpn.provider) return
    void actions.setVpn({ provider: id })
    notify(`PROVIDER SET TO ${id.toUpperCase()}`)
  }

  const toggleKill = () => {
    const next = !vpn.killSwitch
    void actions.setVpn({ killSwitch: next })
    notify(`KILL SWITCH ${next ? 'ARMED' : 'DISARMED'}`)
  }

  return (
    <Frame wide>
      <PageHeader
        kicker="VPN / STACK + TUNNELS"
        title="VPN SETTINGS"
        intro="ONE WAY IN, TWO STACKS TO CHOOSE FROM. PICK A PROVIDER AND EVERYTHING BELOW FOLLOWS IT."
        mascot="hardhat"
        aside={<Tag tone="fill">{vpn.provider.toUpperCase()}</Tag>}
      />

      <Panel title="PROVIDER" aside={<span className="text-micro text-ph-dim">THE STACK ON THE PUBLIC EDGE</span>}>
        <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-3">
          <Segmented
            label="Provider"
            value={vpn.provider}
            options={PROVIDERS}
            onChange={(id) => choose(id as VpnProvider)}
          />
          <div className="flex items-baseline gap-2">
            <span className="text-micro text-ph-dim">KILL SWITCH</span>
            <button
              type="button"
              onClick={toggleKill}
              className="focus-ring px-1 text-body underline decoration-ph-faint underline-offset-4 hover:decoration-ph"
            >
              {vpn.killSwitch ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>
        <p className="m-0 border-t-2 border-ph-faint px-3 py-2 text-micro leading-snug text-ph-dim">
          WIREGUARD IS A LIGHTWEIGHT UDP KEYPAIR MESH. OPENVPN IS A TLS TUNNEL THAT SURVIVES HOSTILE NETWORKS. THE
          KILL SWITCH DROPS CLEARTEXT ROUTES ON BOTH.
        </p>
      </Panel>

      {vpn.provider === 'wireguard' ? <WireguardSection /> : <OpenVpnSection />}
    </Frame>
  )
}

/** The WireGuard half: peers, keys, handshakes and tunnel load. */
function WireguardSection() {
  const { snap, hist, actions } = useConsole()
  const { notify } = useTerminal()
  const [addOpen, setAddOpen] = useState(false)
  const [config, setConfig] = useState<Peer | null>(null)
  const [remove, setRemove] = useState<Peer | null>(null)
  const [name, setName] = useState('')
  const [node, setNode] = useState<string>(NODES[0])
  const [allowed, setAllowed] = useState('')
  const [endpoint, setEndpoint] = useState('')
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)

  const profile = snap.vpn.wireguard
  const peers = snap.peers
  const online = peers.filter((p) => p.enabled && p.handshake > snap.ts - 300_000)
  const armed = peers.filter((p) => p.enabled)
  const transfer = peers.reduce((sum, p) => sum + p.rx + p.tx, 0)
  const wgIfaces = snap.ifaces.filter((f) => f.name.startsWith('wg'))
  // On a host with no WireGuard device, show the real interfaces instead of an
  // empty panel.
  const tunnels = wgIfaces.length > 0 ? wgIfaces : snap.ifaces

  const rowActions = (p: Peer) => (
    <>
      <button
        type="button"
        className="focus-ring px-1 underline decoration-ph-faint underline-offset-4 hover:decoration-ph"
        onClick={() => void actions.togglePeer(p.id, !p.enabled)}
      >
        {p.enabled ? 'DISABLE' : 'ENABLE'}
      </button>
      <button
        type="button"
        className="focus-ring px-1 underline decoration-ph-faint underline-offset-4 hover:decoration-ph"
        onClick={() => setConfig(p)}
      >
        CFG
      </button>
      <button
        type="button"
        className="focus-ring px-1 underline decoration-ph-faint underline-offset-4 hover:decoration-ph"
        onClick={() => setRemove(p)}
      >
        REVOKE
      </button>
    </>
  )

  const nextFree = useMemo(() => {
    const used = new Set(peers.flatMap((p) => p.allowed))
    for (let i = 2; i < 250; i++) if (!used.has(`10.8.0.${i}/32`)) return `10.8.0.${i}/32`
    return '10.8.0.99/32'
  }, [peers])

  const submit = async () => {
    if (!name.trim()) {
      setError('GIVE THE PEER A NAME.')
      return
    }
    setBusy(true)
    await actions.addPeer({
      name: name.trim(),
      node,
      allowed: allowed.trim() || nextFree,
      endpoint: endpoint.trim() || 'dynamic',
    })
    setBusy(false)
    setAddOpen(false)
    setName('')
    setAllowed('')
    setEndpoint('')
    setError(undefined)
    notify(`PEER ${name.trim().toUpperCase()} ADDED`)
  }

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="PEERS ONLINE"
          value={`${online.length}/${peers.length}`}
          note={`${armed.length} ARMED`}
          spark={hist.map((h) => h.rx)}
        />
        <Stat
          label="FASTEST HANDSHAKE"
          value={`${peers.length ? Math.min(...peers.map((p) => Math.max(0, Math.round((snap.ts - p.handshake) / 1000)))) : 0}S`}
          note="LAST CONTACT"
        />
        <Stat label="TRANSFER" value={bytes(transfer)} note="RX + TX, ALL PEERS" />
        <Stat
          label="TUNNELS"
          value={`${tunnels.filter((t) => t.state === 'up').length}/${tunnels.length}`}
          note={tunnels.map((t) => t.name).join(' · ')}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Panel
          title="PEERS"
          aside={
            <Button size="sm" variant="fill" onClick={() => setAddOpen(true)}>
              + ADD PEER
            </Button>
          }
        >
          <div className="overflow-x-auto">
            <table className="tbl min-w-[300px] md:min-w-[720px]">
              <thead>
                <tr>
                  <th>PEER</th>
                  <th className="hidden md:table-cell">PUBLIC KEY</th>
                  <th className="hidden md:table-cell">ALLOWED IPS</th>
                  <th className="num">RX</th>
                  <th className="num hidden sm:table-cell">TX</th>
                  <th className="num hidden md:table-cell">HANDSHAKE</th>
                  <th>STATE</th>
                  <th className="num hidden md:table-cell">ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                {peers.map((p) => {
                  const live = p.enabled && p.handshake > snap.ts - 300_000
                  return (
                    <tr key={p.id}>
                      <td>
                        <span className="block whitespace-nowrap">{p.name}</span>
                        <span className="block text-micro text-ph-dim">{p.node}</span>
                        <span className="mt-0.5 flex flex-wrap gap-x-2 text-micro md:hidden">{rowActions(p)}</span>
                      </td>
                      <td className="hidden text-ph-dim md:table-cell">{shortKey(p.pubkey)}</td>
                      <td className="hidden text-ph-dim md:table-cell">{p.allowed.join(', ')}</td>
                      <td className="num">{bytes(p.rx)}</td>
                      <td className="num hidden sm:table-cell">{bytes(p.tx)}</td>
                      <td className="num hidden text-ph-dim md:table-cell">{ago(p.handshake, snap.ts)}</td>
                      <td>
                        <Tag tone={live ? 'fill' : 'line'}>{!p.enabled ? 'ARMED OFF' : live ? 'LIVE' : 'IDLE'}</Tag>
                      </td>
                      <td className="num hidden whitespace-nowrap md:table-cell">
                        <span className="flex gap-2">{rowActions(p)}</span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Panel>

        <div className="flex flex-col gap-4">
          <Panel title="PROFILE" aside={<Tag tone="line">{`${profile.proto} :${profile.port}`}</Tag>}>
            <dl className="m-0 grid grid-cols-2 gap-x-3 gap-y-1 px-3 py-3 text-micro">
              <dt className="text-ph-dim">CIPHER</dt>
              <dd className="m-0 text-right">{profile.cipher}</dd>
              <dt className="text-ph-dim">MTU</dt>
              <dd className="m-0 text-right tabular-nums">{profile.mtu}</dd>
              <dt className="text-ph-dim">DNS</dt>
              <dd className="m-0 text-right tabular-nums">{profile.dns}</dd>
              <dt className="text-ph-dim">KEEPALIVE</dt>
              <dd className="m-0 text-right tabular-nums">{profile.keepalive}S</dd>
            </dl>
          </Panel>

          <Panel title="TUNNEL LOAD" aside={<Legend items={[{ label: 'RX' }, { label: 'TX', dashed: true }]} />}>
            <div className="px-3 py-2">
              <TimeChart
                points={hist}
                series={[{ key: 'rx', label: 'RX' }, { key: 'tx', label: 'TX', dashed: true }]}
                format={bps}
                height={132}
              />
            </div>
          </Panel>

          <Panel title={wgIfaces.length > 0 ? 'INTERFACES' : 'INTERFACES / NO WG DEVICE'}>
            <table className="tbl">
              <thead>
                <tr>
                  <th>IF</th>
                  <th className="num">RX</th>
                  <th className="num">TX</th>
                </tr>
              </thead>
              <tbody>
                {tunnels.map((f) => (
                  <tr key={f.name}>
                    <td>
                      {f.name} <span className="text-micro text-ph-dim">MTU {f.mtu}</span>
                    </td>
                    <td className="num">{bps(f.rx)}</td>
                    <td className="num">{bps(f.tx)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="m-0 border-t-2 border-ph-faint px-3 py-2 text-micro text-ph-dim">
              {wgIfaces.length === 0
                ? 'NO WIREGUARD INTERFACE ON THIS HOST — SHOWING EVERY INTERFACE INSTEAD.'
                : tunnels.flatMap((t) => t.addrs.filter(Boolean)).join(' · ')}
            </p>
          </Panel>

          <Panel title="PEER LOAD">
            <div className="px-3 py-3">
              <Bars
                items={[...peers]
                  .sort((a, b) => b.rx + b.tx - (a.rx + a.tx))
                  .slice(0, 6)
                  .map((p) => ({ label: p.name, value: p.rx + p.tx }))}
                format={bytes}
              />
            </div>
          </Panel>
        </div>
      </div>

      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="ADD WIREGUARD PEER"
        footer={
          <div className="flex justify-end gap-2">
            <Button size="sm" onClick={() => setAddOpen(false)}>
              CANCEL
            </Button>
            <Button size="sm" variant="fill" loading={busy} onClick={() => void submit()} data-autofocus>
              PROVISION PEER
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-4">
          <Field
            label="PEER NAME"
            placeholder="build-agent-03"
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              setError(undefined)
            }}
            error={error}
            help="LOWERCASE, HYPHENS. IT BECOMES THE KEY COMMENT."
            data-autofocus
          />
          <div className="flex flex-col gap-1.5">
            <span className="text-body">NODE &gt;</span>
            <Segmented label="Node" value={node} options={NODES.map((n) => ({ id: n, label: n.toUpperCase() }))} onChange={setNode} />
          </div>
          <Field
            label="ALLOWED IPS"
            placeholder={nextFree}
            value={allowed}
            onChange={(e) => setAllowed(e.target.value)}
            help={`LEAVE EMPTY FOR THE NEXT FREE ADDRESS (${nextFree}).`}
          />
          <Field
            label="ENDPOINT"
            placeholder="203.0.113.9:51820"
            value={endpoint}
            onChange={(e) => setEndpoint(e.target.value)}
            help="EMPTY MEANS THE PEER DIALS IN."
          />
          <p className="m-0 text-micro leading-snug text-ph-dim">
            THE SERVER GENERATES THE KEYPAIR AND APPENDS THE PEER TO wg0. THE PRIVATE KEY IS SHOWN ONCE, IN THE PEER CONFIG.
          </p>
        </div>
      </Modal>

      <Modal
        open={config !== null}
        onClose={() => setConfig(null)}
        title={config ? `CONFIG / ${config.name}` : 'CONFIG'}
        wide
        footer={
          <div className="flex items-center justify-between gap-2">
            <span className="text-micro text-ph-dim">
              {config ? `${config.node.toUpperCase()} / PUBKEY ${shortKey(config.pubkey, 4, 4)}` : ''}
            </span>
            <Button size="sm" variant="fill" onClick={() => setConfig(null)}>
              CLOSE
            </Button>
          </div>
        }
      >
        {config && (
          <div className="flex flex-col gap-3">
            <CodeBlock
              lines={[
                '[Interface]',
                `# ${config.name} / ${config.node}`,
                `Address = ${config.allowed[0]}`,
                'PrivateKey = <generated on peer, never leaves it>',
                `DNS = ${profile.dns}`,
                '',
                '[Peer]',
                '# netwatch-fra-1',
                `PublicKey = ${config.pubkey}`,
                'AllowedIPs = 10.8.0.0/24, 10.20.0.0/16',
                `Endpoint = ${config.endpoint}`,
                `PersistentKeepalive = ${profile.keepalive}`,
                '',
                '# server side',
                '[Peer]',
                `# ${config.name}`,
                `PublicKey = ${config.pubkey}`,
                `AllowedIPs = ${config.allowed.join(', ')}`,
              ]}
            />
            <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-1 text-micro">
              <dt className="text-ph-dim">CREATED</dt>
              <dd className="m-0 text-right">{ago(config.created, snap.ts)}</dd>
              <dt className="text-ph-dim">LAST HANDSHAKE</dt>
              <dd className="m-0 text-right">{ago(config.handshake, snap.ts)}</dd>
              <dt className="text-ph-dim">TRANSFER</dt>
              <dd className="m-0 text-right">
                {bytes(config.rx)} IN / {bytes(config.tx)} OUT
              </dd>
              <dt className="text-ph-dim">FLOWS</dt>
              <dd className="m-0 text-right">{count(config.rx / 900)}</dd>
            </dl>
          </div>
        )}
      </Modal>

      <Modal
        open={remove !== null}
        onClose={() => setRemove(null)}
        title="REVOKE PEER"
        footer={
          <div className="flex justify-end gap-2">
            <Button size="sm" onClick={() => setRemove(null)}>
              KEEP PEER
            </Button>
            <Button
              size="sm"
              variant="fill"
              onClick={() => {
                if (remove) {
                  void actions.removePeer(remove.id)
                  notify(`PEER ${remove.name.toUpperCase()} REVOKED`)
                }
                setRemove(null)
              }}
            >
              REVOKE NOW
            </Button>
          </div>
        }
      >
        <p className="m-0 text-lead">DROP {remove?.name.toUpperCase()} FROM THE MESH?</p>
        <p className="m-0 mt-2 text-body text-ph-dim">
          ITS ALLOWED IPS ({remove?.allowed.join(', ')}) ARE RELEASED AND THE PUBLIC KEY IS UNLISTED. THE PEER CANNOT
          RECONNECT UNTIL YOU PROVISION IT AGAIN.
        </p>
      </Modal>
    </>
  )
}

/** The OpenVPN half: server profile, connected clients and their routes. */
function OpenVpnSection() {
  const { snap, hist } = useConsole()
  const vpn = snap.vpn
  const o = vpn.openvpn
  const sessions = vpn.sessions
  const moved = sessions.reduce((sum, s) => sum + s.rx + s.tx, 0)

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="SESSIONS" value={String(sessions.length)} note="CLIENTS ON THE TUNNEL" spark={hist.map((h) => h.rx)} />
        <Stat label="TRANSFER" value={bytes(moved)} note="RX + TX, ALL SESSIONS" />
        <Stat label="LISTENER" value={`${o.proto}:${o.port}`} note={`${o.cipher} / ${o.auth}`} />
        <Stat
          label="KILL SWITCH"
          value={vpn.killSwitch ? 'ON' : 'OFF'}
          note={vpn.killSwitch ? 'CLEARTEXT ROUTES DROPPED' : 'TRAFFIC CAN LEAK'}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Panel
          title="CLIENT SESSIONS"
          aside={<span className="text-micro text-ph-dim">{sessions.length} CONNECTED</span>}
        >
          <div className="overflow-x-auto">
            <table className="tbl min-w-[300px] md:min-w-[620px]">
              <thead>
                <tr>
                  <th>USER</th>
                  <th>VIRTUAL IP</th>
                  <th className="hidden md:table-cell">REAL ADDRESS</th>
                  <th className="num">RX</th>
                  <th className="num hidden sm:table-cell">TX</th>
                  <th className="hidden md:table-cell">CONNECTED</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <span className="block whitespace-nowrap">{s.user}</span>
                      <span className="block text-micro text-ph-dim">{s.proto}</span>
                    </td>
                    <td className="tabular-nums">{s.virtual}</td>
                    <td className="hidden text-ph-dim md:table-cell">{s.real}</td>
                    <td className="num">{bytes(s.rx)}</td>
                    <td className="num hidden sm:table-cell">{bytes(s.tx)}</td>
                    <td className="hidden text-ph-dim md:table-cell">{ago(s.started, snap.ts)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <div className="flex flex-col gap-4">
          <Panel title="SERVER PROFILE" aside={<Tag tone="line">TLS</Tag>}>
            <dl className="m-0 grid grid-cols-2 gap-x-3 gap-y-1 px-3 py-3 text-micro">
              <dt className="text-ph-dim">PROTO</dt>
              <dd className="m-0 text-right">{o.proto}</dd>
              <dt className="text-ph-dim">PORT</dt>
              <dd className="m-0 text-right tabular-nums">{o.port}</dd>
              <dt className="text-ph-dim">CIPHER</dt>
              <dd className="m-0 text-right">{o.cipher}</dd>
              <dt className="text-ph-dim">AUTH</dt>
              <dd className="m-0 text-right">{o.auth}</dd>
              <dt className="text-ph-dim">TLS</dt>
              <dd className="m-0 text-right">{o.tls}</dd>
              <dt className="text-ph-dim">DNS</dt>
              <dd className="m-0 text-right tabular-nums">{o.dns}</dd>
            </dl>
          </Panel>

          <Panel title="PUSHED ROUTES">
            <p className="m-0 px-3 py-3 text-micro leading-relaxed">{o.push}</p>
            <p className="m-0 border-t-2 border-ph-faint px-3 py-2 text-micro text-ph-dim">
              HANDED TO EVERY CLIENT ON CONNECT. DNS IS PINNED TO THE TUNNEL.
            </p>
          </Panel>

          <Panel title="SESSION LOAD">
            <div className="px-3 py-3">
              <Bars
                items={[...sessions]
                  .sort((a, b) => b.rx + b.tx - (a.rx + a.tx))
                  .map((s) => ({ label: s.user, value: s.rx + s.tx }))}
                format={bytes}
              />
            </div>
          </Panel>
        </div>
      </div>
    </>
  )
}
