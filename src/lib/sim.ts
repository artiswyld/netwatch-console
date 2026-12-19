// A local stand-in for the FastAPI backend. It keeps counters moving, ages
// handshakes, retires keys and occasionally raises an event, so every screen
// behaves the same with no server running. The header badge says SIM.

import type { Alert, Cert, Crypto, HistPoint, Iface, KeyRow, Level, NewPeer, Peer, Run, Snapshot, UserRow, Vm, VmLink, Vpn } from './api'

function mulberry32(seed: number) {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

function keyFor(seed: string, len = 42) {
  let h = 2166136261
  let out = ''
  for (let i = 0; i < len; i++) {
    h ^= seed.charCodeAt(i % Math.max(1, seed.length)) + i * 31
    h = Math.imul(h, 16777619)
    out += B64[(h >>> 24) & 63]
  }
  return `${out}=`
}

const MIN = 60_000
const HOUR = 3_600_000

const PEER_SEED: { name: string; node: string; endpoint: string; allowed: string[] }[] = [
  { name: 'ops-gateway', node: 'fra-1', endpoint: '198.51.100.7:51820', allowed: ['10.8.0.2/32', '10.8.1.0/24'] },
  { name: 'laptop-jw', node: 'home-3', endpoint: '203.0.113.44:49712', allowed: ['10.8.0.11/32'] },
  { name: 'ci-runner-01', node: 'fra-2', endpoint: '198.51.100.19:51820', allowed: ['10.8.0.21/32'] },
  { name: 'ci-runner-02', node: 'fra-2', endpoint: '198.51.100.20:51820', allowed: ['10.8.0.22/32'] },
  { name: 'edge-lon', node: 'lon-1', endpoint: '192.0.2.88:51820', allowed: ['10.9.0.0/24'] },
  { name: 'edge-sfo', node: 'sfo-1', endpoint: '192.0.2.140:51820', allowed: ['10.10.0.0/24'] },
  { name: 'phone-mk', node: 'mobile', endpoint: '203.0.113.91:33108', allowed: ['10.8.0.44/32'] },
  { name: 'audit-box', node: 'ams-1', endpoint: '198.51.100.62:51820', allowed: ['10.8.0.60/32'] },
]

const USER_SEED: { user: string; dept: string; quota: number; status: UserRow['status'] }[] = [
  { user: 'J. WYLD', dept: 'PLATFORM', quota: 8, status: 'active' },
  { user: 'A. OKAFOR', dept: 'PLATFORM', quota: 8, status: 'active' },
  { user: 'M. KOVÁCS', dept: 'SECURITY', quota: 6, status: 'active' },
  { user: 'T. IBRAHIM', dept: 'DATA', quota: 12, status: 'active' },
  { user: 'R. NOVAK', dept: 'DATA', quota: 12, status: 'idle' },
  { user: 'S. LEE', dept: 'SUPPORT', quota: 4, status: 'active' },
  { user: 'D. FERRER', dept: 'SUPPORT', quota: 4, status: 'idle' },
  { user: 'K. ADEYEMI', dept: 'SRE', quota: 10, status: 'active' },
  { user: 'P. HALVORSEN', dept: 'SRE', quota: 10, status: 'active' },
  { user: 'L. DUBOIS', dept: 'SECURITY', quota: 6, status: 'blocked' },
  { user: 'C. RAMIREZ', dept: 'PLATFORM', quota: 8, status: 'idle' },
  { user: 'N. TANAKA', dept: 'SRE', quota: 10, status: 'active' },
]

const IFACE_SEED: { name: string; mtu: number; state: Iface['state']; addrs: string[] }[] = [
  { name: 'wg0', mtu: 1420, state: 'up', addrs: ['10.8.0.1/24'] },
  { name: 'wg1', mtu: 1420, state: 'up', addrs: ['10.9.0.1/24', '10.10.0.1/24'] },
  { name: 'eth0', mtu: 1500, state: 'up', addrs: ['198.51.100.7/24'] },
  { name: 'eth1', mtu: 9000, state: 'up', addrs: ['10.20.0.5/16'] },
  { name: 'bond0', mtu: 9000, state: 'up', addrs: ['10.20.1.5/16'] },
  { name: 'tun-eu', mtu: 1380, state: 'down', addrs: ['10.30.0.1/30'] },
]

const VM_SEED: { name: string; role: string; node: string; state: Vm['state']; nets: VmLink[] }[] = [
  {
    name: 'db-01',
    role: 'POSTGRES PRIMARY',
    node: 'fra-1',
    state: 'running',
    nets: [
      { id: 'br-lab', kind: 'BRIDGED', network: 'bridge-lab', ip: '10.20.0.11/24', gw: '10.20.0.1', mac: '52:54:00:9a:11:01' },
      { id: 'nat-uplink', kind: 'NAT', network: 'virbr0', ip: '192.168.122.11/24', gw: '192.168.122.1', mac: '52:54:00:9a:11:02' },
      { id: 'vlan20', kind: 'HOST-ONLY', network: 'vboxnet2', ip: '10.30.20.11/24', gw: '10.30.20.1', mac: '52:54:00:9a:11:03' },
    ],
  },
  {
    name: 'api-01',
    role: 'API FRONTEND',
    node: 'fra-2',
    state: 'running',
    nets: [
      { id: 'br-lab', kind: 'BRIDGED', network: 'bridge-lab', ip: '10.20.0.21/24', gw: '10.20.0.1', mac: '52:54:00:9a:21:01' },
      { id: 'nat-uplink', kind: 'NAT', network: 'virbr0', ip: '192.168.122.21/24', gw: '192.168.122.1', mac: '52:54:00:9a:21:02' },
      { id: 'dmz', kind: 'MACVLAN', network: 'dmz-vlan', ip: '172.16.4.21/24', gw: '172.16.4.1', mac: '52:54:00:9a:21:03' },
    ],
  },
  {
    name: 'api-02',
    role: 'API FRONTEND',
    node: 'fra-2',
    state: 'running',
    nets: [
      { id: 'br-lab', kind: 'BRIDGED', network: 'bridge-lab', ip: '10.20.0.22/24', gw: '10.20.0.1', mac: '52:54:00:9a:22:01' },
      { id: 'nat-uplink', kind: 'NAT', network: 'virbr0', ip: '192.168.122.22/24', gw: '192.168.122.1', mac: '52:54:00:9a:22:02' },
      { id: 'dmz', kind: 'MACVLAN', network: 'dmz-vlan', ip: '172.16.4.22/24', gw: '172.16.4.1', mac: '52:54:00:9a:22:03' },
    ],
  },
  {
    name: 'build-01',
    role: 'CI RUNNER',
    node: 'lon-1',
    state: 'running',
    nets: [
      { id: 'br-lab', kind: 'BRIDGED', network: 'bridge-lab', ip: '10.20.0.31/24', gw: '10.20.0.1', mac: '52:54:00:9a:31:01' },
      { id: 'nat-uplink', kind: 'NAT', network: 'virbr0', ip: '192.168.122.31/24', gw: '192.168.122.1', mac: '52:54:00:9a:31:02' },
      { id: 'iso-lab', kind: 'HOST-ONLY', network: 'vboxnet7', ip: '10.30.40.31/24', gw: '10.30.40.1', mac: '52:54:00:9a:31:03' },
    ],
  },
  {
    name: 'lab-07',
    role: 'MALWARE LAB',
    node: 'ams-1',
    state: 'paused',
    nets: [
      { id: 'iso-lab', kind: 'HOST-ONLY', network: 'vboxnet7', ip: '10.30.40.71/24', gw: '10.30.40.1', mac: '52:54:00:9a:71:01' },
      { id: 'nat-uplink', kind: 'NAT', network: 'virbr0', ip: '192.168.122.71/24', gw: '192.168.122.1', mac: '52:54:00:9a:71:02' },
      { id: 'br-sink', kind: 'BRIDGED', network: 'bridge-sink', ip: '10.99.0.71/24', gw: '10.99.0.1', mac: '52:54:00:9a:71:03' },
    ],
  },
  {
    name: 'edge-03',
    role: 'HONEYPOT',
    node: 'sfo-1',
    state: 'stopped',
    nets: [
      { id: 'dmz', kind: 'MACVLAN', network: 'dmz-vlan', ip: '172.16.4.31/24', gw: '172.16.4.1', mac: '52:54:00:9a:33:01' },
      { id: 'nat-uplink', kind: 'NAT', network: 'virbr0', ip: '192.168.122.131/24', gw: '192.168.122.1', mac: '52:54:00:9a:33:02' },
    ],
  },
]

const OPENVPN_SEED: [string, string, string][] = [
  ['J. WYLD', '10.9.0.41', '203.0.113.44:52014'],
  ['A. OKAFOR', '10.9.0.42', '198.51.100.23:44117'],
  ['M. KOVACS', '10.9.0.43', '192.0.2.77:60122'],
  ['T. IBRAHIM', '10.9.0.44', '203.0.113.90:51888'],
  ['K. ADEYEMI', '10.9.0.45', '198.51.100.88:50901'],
]

const EVENT_POOL: { level: Level; code: string; text: string; src: string }[] = [
  { level: 'warn', code: 'WG-HS', text: 'NO HANDSHAKE IN 180S FROM peer edge-lon', src: 'wg0' },
  { level: 'info', code: 'KEY-ROT', text: 'SESSION KEY ROTATED FOR SEALED RUN job-2291', src: 'vault' },
  { level: 'crit', code: 'LOSS', text: 'PACKET LOSS 4.2 PERCENT ON eth0 / SPINE-2', src: 'eth0' },
  { level: 'info', code: 'PEER-UP', text: 'PEER phone-mk RE-ESTABLISHED TUNNEL', src: 'wg1' },
  { level: 'warn', code: 'CPU', text: 'CPU SUSTAINED ABOVE 85 PERCENT FOR 60S', src: 'host' },
  { level: 'info', code: 'QUOTA', text: 'USER T. IBRAHIM AT 78 PERCENT OF DAILY QUOTA', src: 'users' },
  { level: 'warn', code: 'TLS', text: 'CERTIFICATE vault.netwatch.internal EXPIRES IN 9 DAYS', src: 'vault' },
  { level: 'crit', code: 'DROP', text: 'INTERFACE tun-eu IS DOWN / ROUTE WITHDRAWN', src: 'tun-eu' },
  { level: 'info', code: 'SEAL', text: 'RUN job-2288 SEALED, 1.8 GB ENCRYPTED AT 1.4 GBPS', src: 'vault' },
  { level: 'warn', code: 'SCAN', text: 'PORT SCAN FROM 203.0.113.191 BLOCKED AT EDGE', src: 'eth0' },
]

const CIPHERS = ['AES-256-GCM', 'CHACHA20-POLY1305', 'AES-192-GCM'] as const
const NODES = ['fra-1', 'fra-2', 'lon-1', 'sfo-1', 'ams-1'] as const

function wave(i: number) {
  return Math.sin(i / 7.3) * 0.16 + Math.sin(i / 2.7) * 0.05 + Math.sin(i / 19) * 0.08
}

export type Sim = ReturnType<typeof createSim>

export function createSim() {
  const rnd = mulberry32(20261208)
  const now = Date.now()
  let tick = 0
  let seq = 2280

  const peers: Peer[] = PEER_SEED.map((p, i) => ({
    id: `peer-${i + 1}`,
    name: p.name,
    node: p.node,
    pubkey: keyFor(p.name + p.endpoint),
    endpoint: p.endpoint,
    allowed: p.allowed,
    rx: 4.2e9 * (0.3 + rnd() * 1.6),
    tx: 1.6e9 * (0.3 + rnd() * 1.6),
    handshake: now - Math.round(rnd() * 190_000),
    enabled: i !== 5,
    created: now - Math.round((10 + rnd() * 300) * 24 * HOUR),
  }))

  const ifaces: Iface[] = IFACE_SEED.map((f) => ({
    name: f.name,
    mtu: f.mtu,
    state: f.state,
    addrs: f.addrs,
    rx: 4e6 + rnd() * 70e6,
    tx: 1e6 + rnd() * 26e6,
  }))

  const vms: Vm[] = VM_SEED.map((v, i) => ({
    id: `vm-${i + 1}`,
    name: v.name,
    role: v.role,
    node: v.node,
    state: v.state,
    cpu: 8 + rnd() * 62,
    mem: 22 + rnd() * 58,
    active: v.nets[0].id,
    switched: now - (3 + Math.round(rnd() * 260)) * MIN,
    switches: 1 + Math.floor(rnd() * 6),
    nets: v.nets,
  }))

  const vpn: Vpn = {
    provider: 'wireguard',
    killSwitch: true,
    wireguard: { proto: 'UDP', port: 51820, mtu: 1420, cipher: 'CHACHA20-POLY1305', dns: '10.8.0.1', keepalive: 25 },
    openvpn: {
      proto: 'UDP',
      port: 1194,
      cipher: 'AES-256-GCM',
      auth: 'SHA256',
      tls: 'TLS 1.3 / X25519',
      dns: '10.9.0.1',
      push: '10.9.0.0/24, 10.20.0.0/16, 10.30.0.0/16',
    },
    sessions: OPENVPN_SEED.map(([user, virtual, real], i) => ({
      id: `ovpn-${i + 1}`,
      user,
      virtual,
      real,
      proto: 'UDP',
      started: now - (6 + Math.round(rnd() * 300)) * MIN,
      rx: 3.4e9 * (0.2 + rnd() * 0.9),
      tx: 1.1e9 * (0.2 + rnd() * 0.9),
    })),
  }

  const users: UserRow[] = USER_SEED.map((u, i) => ({
    id: `u${100 + i}`,
    user: u.user,
    dept: u.dept,
    sessions: u.status === 'blocked' ? 0 : 1 + Math.floor(rnd() * 4),
    rx: u.quota * 1e9 * (0.08 + rnd() * 0.6),
    tx: u.quota * 1e9 * (0.03 + rnd() * 0.22),
    quota: u.quota * 1e9,
    status: u.status,
  }))

  const runs: Run[] = Array.from({ length: 9 }, (_, i) => {
    const started = now - (i + 1) * 11 * MIN - Math.round(rnd() * 4 * MIN)
    const status: Run['status'] = i === 0 ? 'running' : i === 4 ? 'failed' : 'sealed'
    return {
      id: `job-${seq - i}`,
      name: ['NIGHTLY-INDEX', 'KEY-ROTATE', 'ARCHIVE-SEAL', 'LEDGER-COMPACT', 'SCAN-SWEEP', 'SNAPSHOT-SYNC', 'AUDIT-PASS', 'LOG-SEAL', 'BACKUP-VERIFY'][i % 9],
      node: NODES[Math.floor(rnd() * NODES.length)],
      cipher: CIPHERS[Math.floor(rnd() * CIPHERS.length)],
      keyId: `k-${(2000 + i * 7).toString(16)}`,
      status,
      started,
      durationMs: status === 'running' ? now - started : Math.round(rnd() * 900_000) + 20_000,
      bytes: status === 'failed' ? Math.round(rnd() * 4e8) : Math.round(rnd() * 3.2e9) + 2e8,
    }
  })

  const alerts: Alert[] = Array.from({ length: 7 }, (_, i) => {
    const e = EVENT_POOL[i % EVENT_POOL.length]
    return { id: `ev-${i}`, at: now - i * 4 * MIN - Math.round(rnd() * 90_000), ...e }
  })

  const certs: Cert[] = [
    { name: 'vault.netwatch.internal', kind: 'TLS SERVER', issuer: 'NETWATCH-CA-2', expires: now + 9 * 24 * HOUR, fp: '4B:9E:2C:71:AA:10:FF:03' },
    { name: 'console.netwatch.internal', kind: 'TLS SERVER', issuer: 'NETWATCH-CA-2', expires: now + 148 * 24 * HOUR, fp: '7D:11:84:B0:C2:56:39:EE' },
    { name: 'wg-mesh.netwatch.internal', kind: 'MTLS PEER', issuer: 'MESH-ROOT-1', expires: now + 41 * 24 * HOUR, fp: 'A0:33:F9:5D:6B:22:14:9C' },
    { name: 'backup.netwatch.internal', kind: 'TLS CLIENT', issuer: 'NETWATCH-CA-2', expires: now + 302 * 24 * HOUR, fp: 'FE:02:9B:47:12:C8:6D:51' },
  ]

  const keys: KeyRow[] = Array.from({ length: 5 }, (_, i) => ({
    id: `k-${(2000 + i * 7).toString(16)}`,
    algo: CIPHERS[i % CIPHERS.length],
    created: now - (i * 7 + 2) * 24 * HOUR,
    state: i === 0 ? 'active' : i < 3 ? 'standby' : 'retired',
  }))

  const crypto: Crypto = {
    cipher: 'AES-256-GCM',
    kdf: 'HKDF-SHA512',
    tls: 'TLS 1.3 / X25519',
    keyAgeH: 37,
    rotateInH: 11,
    handshakes: [
      { proto: 'TLS 1.3', ok: 184_232, fail: 41 },
      { proto: 'WIREGUARD', ok: 12_408, fail: 7 },
      { proto: 'SSH', ok: 908, fail: 12 },
    ],
    certs,
    keys,
  }

  function trafficFor(i: number) {
    const rx = 58e6 * (1 + wave(i)) + (rnd() - 0.5) * 6e6
    const ratio = 0.38 + Math.sin(i / 11) * 0.06
    return { rx: Math.max(1e6, rx), tx: Math.max(5e5, rx * ratio) }
  }

  function snapshot(): Snapshot {
    const { rx, tx } = trafficFor(tick)
    const cpu = Math.min(99, Math.max(3, 38 + wave(tick) * 90 + (rnd() - 0.5) * 9))
    const mem = Math.min(97, Math.max(12, 61 + wave(tick + 12) * 55 + (rnd() - 0.5) * 4))
    return {
      ts: Date.now(),
      host: 'netwatch-fra-1',
      source: 'sim',
      resources: {
        cpu,
        mem,
        swap: Math.min(60, Math.max(0, 8 + wave(tick + 30) * 20 + rnd() * 4)),
        disk: 72 + Math.sin(tick / 40) * 0.4,
        temp: 51 + wave(tick) * 8,
        cores: 16,
        load: [cpu / 22, cpu / 26, cpu / 34],
        uptime: 26 * 86400 + 7 * 3600 + 12 * 60 + (tick * 2) % 60,
        procs: 412 + Math.floor(rnd() * 8),
      },
      traffic: {
        rx,
        tx,
        pps: Math.round(rx / 940),
        latency: 8.4 + Math.sin(tick / 5) * 2.2 + rnd() * 1.4,
        loss: Math.max(0, 0.04 + wave(tick + 4) * 0.4),
        conc: 240 + Math.round(Math.sin(tick / 9) * 60 + rnd() * 20),
      },
      ifaces: ifaces.map((f) => ({ ...f })),
      peers: peers.map((p) => ({ ...p })),
      vpn: { ...vpn, wireguard: { ...vpn.wireguard }, openvpn: { ...vpn.openvpn }, sessions: vpn.sessions.map((s) => ({ ...s })) },
      vms: vms.map((v) => ({ ...v, nets: v.nets.map((n) => ({ ...n })) })),
      users: users.map((u) => ({ ...u })),
      alerts: alerts.map((a) => ({ ...a })),
      runs: runs.map((r) => ({ ...r })),
      crypto: { ...crypto, keyAgeH: crypto.keyAgeH + Math.floor(tick / 1800) },
    }
  }

  function step(): Snapshot {
    tick++
    ifaces.forEach((f) => {
      if (f.state !== 'up') return
      const scale = f.name.startsWith('wg') ? 0.9 : 1
      f.rx = Math.max(2e5, f.rx * 0.72 + trafficFor(tick).rx * scale * 0.34)
      f.tx = Math.max(1e5, f.tx * 0.72 + trafficFor(tick).tx * scale * 0.3)
    })
    peers.forEach((p) => {
      if (!p.enabled) return
      const active = p.handshake > Date.now() - 240_000
      p.rx += active ? Math.round(1.2e6 + rnd() * 5e6) : 0
      p.tx += active ? Math.round(4e5 + rnd() * 2e6) : 0
      if (active && rnd() > 0.72) p.handshake = Date.now()
    })
    users.forEach((u) => {
      if (u.status !== 'active') return
      u.rx += Math.round(rnd() * 5e6)
      u.tx += Math.round(rnd() * 1.8e6)
    })
    runs.forEach((r) => {
      if (r.status !== 'running') return
      r.durationMs = Date.now() - r.started
      if (r.durationMs > 240_000) r.status = 'sealed'
    })
    if (tick % 9 === 0) {
      const e = EVENT_POOL[Math.floor(rnd() * EVENT_POOL.length)]
      alerts.unshift({ id: `ev-${Date.now()}`, at: Date.now(), ...e })
      if (alerts.length > 40) alerts.pop()
    }
    if (tick % 5 === 0) {
      crypto.handshakes = crypto.handshakes.map((h) => ({ ...h, ok: h.ok + Math.round(rnd() * 900), fail: h.fail + (rnd() > 0.9 ? 1 : 0) }))
    }
    return snapshot()
  }

  function history(n: number): HistPoint[] {
    return Array.from({ length: n }, (_, k) => {
      const i = tick - (n - 1 - k)
      const t = trafficFor(i)
      return {
        t: Date.now() - (n - 1 - k) * 2000,
        rx: t.rx,
        tx: t.tx,
        cpu: Math.min(99, Math.max(3, 38 + wave(i) * 90)),
        mem: Math.min(97, Math.max(12, 61 + wave(i + 12) * 55)),
        users: 6 + Math.round(Math.sin(i / 8) * 3 + 3),
        lat: 8.4 + Math.sin(i / 5) * 2.2,
      }
    })
  }

  let counter = peers.length
  function addPeer(input: NewPeer): Peer {
    const p: Peer = {
      id: `peer-${++counter}-${Date.now().toString(36)}`,
      name: input.name.toLowerCase().replace(/[^a-z0-9-]+/g, '-') || 'new-peer',
      node: input.node || 'fra-1',
      pubkey: keyFor(input.name + Date.now()),
      endpoint: input.endpoint || 'dynamic',
      allowed: [input.allowed || '10.8.0.99/32'],
      rx: 0,
      tx: 0,
      handshake: 0,
      enabled: true,
      created: Date.now(),
    }
    peers.unshift(p)
    return p
  }

  function togglePeer(id: string, enabled: boolean) {
    const p = peers.find((x) => x.id === id)
    if (p) p.enabled = enabled
  }

  function removePeer(id: string) {
    const i = peers.findIndex((x) => x.id === id)
    if (i >= 0) peers.splice(i, 1)
  }

  function queueRun(input: { name: string; node: string; cipher: string }): Run {
    const run: Run = {
      id: `job-${++seq}`,
      name: input.name.toUpperCase().replace(/[^A-Z0-9-]+/g, '-') || 'MANUAL-RUN',
      node: input.node || 'fra-1',
      cipher: input.cipher || 'AES-256-GCM',
      keyId: keys[0].id,
      status: 'running',
      started: Date.now(),
      durationMs: 0,
      bytes: 0,
    }
    runs.unshift(run)
    alerts.unshift({ id: `ev-${Date.now()}`, at: Date.now(), level: 'info', code: 'RUN', text: `RUN ${run.id} STARTED ON ${run.node}`, src: 'vault' })
    return run
  }

  function sealRun(id: string) {
    const r = runs.find((x) => x.id === id)
    if (r && r.status === 'running') {
      r.status = 'sealed'
      r.durationMs = Date.now() - r.started
      r.bytes = Math.round(2e8 + rnd() * 2e9)
    }
  }

  function setVpn(patch: { provider?: Vpn['provider']; killSwitch?: boolean }) {
    if (patch.provider) vpn.provider = patch.provider
    if (typeof patch.killSwitch === 'boolean') vpn.killSwitch = patch.killSwitch
  }

  function switchVm(id: string, netId: string) {
    const vm = vms.find((x) => x.id === id)
    const net = vm?.nets.find((n) => n.id === netId)
    if (!vm || !net || vm.active === netId) return
    vm.active = netId
    vm.switched = Date.now()
    vm.switches += 1
    alerts.unshift({
      id: `ev-${Date.now()}`,
      at: Date.now(),
      level: 'info',
      code: 'VMSW',
      text: `VM ${vm.name.toUpperCase()} SWITCHED TO ${net.ip} ON ${net.network.toUpperCase()}`,
      src: 'vms',
    })
  }

  function blockUser(id: string, blocked: boolean) {
    const u = users.find((x) => x.id === id)
    if (u) {
      u.status = blocked ? 'blocked' : 'idle'
      u.sessions = blocked ? 0 : 1
    }
  }

  return { snapshot, step, history, addPeer, togglePeer, removePeer, queueRun, sealRun, blockUser, switchVm, setVpn }
}
