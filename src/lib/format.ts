// Small formatters. Everything prints in the console's uppercase voice.

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']

export function bytes(n: number, digits = 1) {
  let v = Math.max(0, n)
  let u = 0
  while (v >= 1024 && u < UNITS.length - 1) {
    v /= 1024
    u++
  }
  return `${v.toFixed(u === 0 ? 0 : digits)} ${UNITS[u]}`
}

/** Bytes per second as a link rate: 42.1 MB/S, 1.20 GB/S. */
export function bps(n: number) {
  return `${bytes(n, n >= 100 * 1024 * 1024 ? 2 : 1)}/S`
}

export function gbps(n: number) {
  return `${((n * 8) / 1e9).toFixed(2)} GBPS`
}

export function pct(n: number, digits = 0) {
  return `${n.toFixed(digits)}%`
}

export function count(n: number) {
  return Math.round(n).toLocaleString('en-US')
}

/** Age of a timestamp, in the console's two-letter-ish units. */
export function ago(ts: number, now = Date.now()) {
  if (!ts) return 'NEVER'
  const s = Math.max(0, Math.round((now - ts) / 1000))
  if (s < 60) return `${s}S AGO`
  const m = Math.round(s / 60)
  if (m < 60) return `${m}M AGO`
  const h = Math.round(m / 60)
  if (h < 48) return `${h}H AGO`
  return `${Math.round(h / 24)}D AGO`
}

/** Time until a future timestamp. */
export function until(ts: number, now = Date.now()) {
  const s = Math.max(0, Math.round((ts - now) / 1000))
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}M`
  const h = Math.round(s / 3600)
  if (h < 48) return `${h}H`
  return `${Math.round(h / 24)}D`
}

export function clock(ts = Date.now(), withSeconds = true) {
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, '0')
  return withSeconds ? `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}` : `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`
}

export function date(ts: number) {
  const d = new Date(ts)
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}

export function dur(ms: number) {
  if (ms < 1000) return `${Math.round(ms)}MS`
  const s = ms / 1000
  if (s < 60) return `${s.toFixed(1)}S`
  const m = Math.floor(s / 60)
  const rest = Math.round(s % 60)
  if (m < 60) return `${m}M ${String(rest).padStart(2, '0')}S`
  return `${Math.floor(m / 60)}H ${String(m % 60).padStart(2, '0')}M`
}

export function uptime(seconds: number) {
  const d = Math.floor(seconds / 86400)
  const h = Math.floor((seconds % 86400) / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  return d > 0 ? `${d}D ${h}H ${m}M` : `${h}H ${m}M`
}

export function shortKey(key: string, head = 6, tail = 4) {
  if (key.length <= head + tail + 1) return key
  return `${key.slice(0, head)}…${key.slice(-tail)}`
}
