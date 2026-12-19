// Wire types shared with the FastAPI backend (server/main.py) and the client
// for it. The console falls back to the local simulator when the API is not
// answering, so the same screens work from a static preview.

export type Level = 'info' | 'warn' | 'crit'

export type Resources = {
  cpu: number
  mem: number
  swap: number
  disk: number
  temp: number | null
  cores: number
  load: [number, number, number]
  uptime: number
  procs: number
}

export type Iface = {
  name: string
  rx: number
  tx: number
  state: 'up' | 'down'
  mtu: number
  addrs: string[]
}

export type Peer = {
  id: string
  name: string
  node: string
  pubkey: string
  endpoint: string
  allowed: string[]
  rx: number
  tx: number
  handshake: number
  enabled: boolean
  created: number
}

export type GpuAdapter = {
  name: string
  vendor: string
  driver: string
  vramBytes: number | null
  status: string
  source: string
}

export type GpuLive = {
  name: string
  driver: string
  memTotalMb: number | null
  memUsedMb: number | null
  tempC: number | null
  utilPct: number | null
  smMhz: number | null
  memMhz: number | null
  powerW: number | null
  powerLimitW: number | null
  fanPct: number | null
}

export type GpuProfile = { id: string; label: string; powerPct: number; clockPct: number; note: string }

export type GpuVendorTool = {
  vendor: string
  tool: string
  about: string
  levers: [string, string][]
}

export type GpuRun = {
  id: string
  at: number
  bench: string
  score: number
  ms: number
  gpu: string
  profile: string
}

export type GpuSnapshot = {
  at: number
  adapters: GpuAdapter[]
  live: { vendor: string; source: string; gpus: GpuLive[] } | null
  profiles: GpuProfile[]
  vendorTools: GpuVendorTool[]
  active: string
  runs: GpuRun[]
}

export type NetTool = { id: string; name: string; cmd: string; about: string; arg: string }

export type NetToolResult = {
  tool: string
  target: string
  started: number
  durationMs: number
  exitCode: number
  ok: boolean
  output: string
}

export type ScanHost = {
  ip: string
  mac: string | null
  hostname: string | null
  rtt: number | null
  ports: number[]
  via: string
}

export type ScanResult = {
  at: number
  durationMs: number
  subnets: string[]
  hosts: ScanHost[]
  scanned: number
  truncated: boolean
}

export type VpnProvider = 'wireguard' | 'openvpn'

export type VpnSession = {
  id: string
  user: string
  virtual: string
  real: string
  proto: string
  started: number
  rx: number
  tx: number
}

export type Vpn = {
  provider: VpnProvider
  killSwitch: boolean
  wireguard: { proto: string; port: number; mtu: number; cipher: string; dns: string; keepalive: number }
  openvpn: { proto: string; port: number; cipher: string; auth: string; tls: string; dns: string; push: string }
  sessions: VpnSession[]
}

export type VmKind = 'BRIDGED' | 'NAT' | 'HOST-ONLY' | 'MACVLAN'

/** One address a guest can be switched onto: a NIC, a network and an IP. */
export type VmLink = { id: string; kind: VmKind; network: string; ip: string; gw: string; mac: string }

export type Vm = {
  id: string
  name: string
  role: string
  node: string
  state: 'running' | 'paused' | 'stopped'
  cpu: number
  mem: number
  active: string
  switched: number
  switches: number
  nets: VmLink[]
}

export type UserRow = {
  id: string
  user: string
  dept: string
  sessions: number
  rx: number
  tx: number
  quota: number
  status: 'active' | 'idle' | 'blocked'
}

export type Alert = {
  id: string
  at: number
  level: Level
  code: string
  text: string
  src: string
}

export type RunStatus = 'sealed' | 'running' | 'failed'

export type Run = {
  id: string
  name: string
  node: string
  cipher: string
  keyId: string
  status: RunStatus
  started: number
  durationMs: number
  bytes: number
}

export type Cert = { name: string; kind: string; issuer: string; expires: number; fp: string }
export type KeyRow = { id: string; algo: string; created: number; state: 'active' | 'standby' | 'retired' }

export type Crypto = {
  cipher: string
  kdf: string
  tls: string
  keyAgeH: number
  rotateInH: number
  handshakes: { proto: string; ok: number; fail: number }[]
  certs: Cert[]
  keys: KeyRow[]
}

export type Traffic = {
  rx: number
  tx: number
  pps: number
  latency: number
  loss: number
  conc: number
}

export type Snapshot = {
  ts: number
  host: string
  source: 'fastapi' | 'sim'
  resources: Resources
  traffic: Traffic
  ifaces: Iface[]
  peers: Peer[]
  vpn: Vpn
  vms: Vm[]
  users: UserRow[]
  alerts: Alert[]
  runs: Run[]
  crypto: Crypto
}

export type HistPoint = { t: number; rx: number; tx: number; cpu: number; mem: number; users: number; lat: number }

export type NewPeer = { name: string; node: string; allowed: string; endpoint: string }

export const API_BASE: string =
  (import.meta.env.VITE_API_BASE as string | undefined) ?? (import.meta.env.DEV ? 'http://127.0.0.1:8000/api' : '/api')

export class ApiError extends Error {}

async function request<T>(path: string, init?: RequestInit, timeoutMs = 2500): Promise<T> {
  const ctrl = new AbortController()
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
    })
    if (!res.ok) throw new ApiError(`${res.status} ${res.statusText}`)
    return (await res.json()) as T
  } finally {
    window.clearTimeout(timer)
  }
}

export const api = {
  snapshot: () => request<Snapshot>('/telemetry'),
  peers: () => request<Peer[]>('/peers'),
  addPeer: (peer: NewPeer) => request<Peer>('/peers', { method: 'POST', body: JSON.stringify(peer) }),
  togglePeer: (id: string, enabled: boolean) =>
    request<Peer>(`/peers/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ enabled }) }),
  removePeer: (id: string) => request<{ ok: boolean }>(`/peers/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  setVpn: (patch: { provider?: VpnProvider; killSwitch?: boolean }) =>
    request<Vpn>('/vpn', { method: 'PATCH', body: JSON.stringify(patch) }),
  switchVm: (id: string, net: string) =>
    request<Vm>(`/vms/${encodeURIComponent(id)}/switch`, { method: 'POST', body: JSON.stringify({ net }) }),
  blockUser: (id: string, blocked: boolean) =>
    request<UserRow>(`/users/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ blocked }) }),
  queueRun: (run: { name: string; node: string; cipher: string }) =>
    request<Run>('/runs', { method: 'POST', body: JSON.stringify(run) }),
  sealRun: (id: string) => request<Run>(`/runs/${encodeURIComponent(id)}/seal`, { method: 'POST' }),
  gpu: () => request<GpuSnapshot>('/gpu'),
  setGpuProfile: (active: string) =>
    request<GpuSnapshot>('/gpu', { method: 'PATCH', body: JSON.stringify({ active }) }),
  addGpuRun: (run: { bench: string; score: number; ms: number; gpu: string; profile: string }) =>
    request<GpuSnapshot>('/gpu/runs', { method: 'POST', body: JSON.stringify(run) }),
  tools: () => request<{ tools: NetTool[] }>('/tools'),
  runTool: (tool: string, target: string) =>
    request<NetToolResult>('/tools/run', { method: 'POST', body: JSON.stringify({ tool, target }) }, 45_000),
  latestScan: () => request<ScanResult>('/scan'),
  scanNetwork: () => request<ScanResult>('/scan', { method: 'POST' }, 60_000),
  healthy: () => request<{ ok: boolean }>('/health'),
}
