// Copy for the console: brand, navigation, shortcuts. Page-specific strings
// live next to the page that draws them.

export const brand = {
  name: 'NETWATCH',
  sub: 'CONTROL CONSOLE',
  version: 'v2.4.0',
  operator: 'OPS / NIGHT SHIFT',
  tagline: 'GREEN LINE / ALL SYSTEMS UNDER WATCH',
  status: 'LINK GREEN',
}

export type NavItem = { to: string; label: string; code: string; hint: string }

export const nav: NavItem[] = [
  { to: '/', label: 'OVERVIEW', code: 'SYS', hint: 'FLEET HEALTH' },
  { to: '/vpn', label: 'VPN SETTINGS', code: 'VPN', hint: 'WIREGUARD + OPENVPN' },
  { to: '/vms', label: 'VM NETWORKS', code: 'VMN', hint: 'NIC + IP SWITCH' },
  { to: '/watch', label: 'NETWORK WATCH', code: 'NET', hint: 'TRAFFIC + EVENTS' },
  { to: '/net-test', label: 'NET TEST', code: 'NTT', hint: 'PING + SCAN' },
  { to: '/gpu', label: 'GPU LAB', code: 'GPU', hint: 'BENCH + TUNE' },
  { to: '/runs', label: 'ENCRYPTED RUNS', code: 'ENC', hint: 'KEYS + JOBS' },
  { to: '/users', label: 'USERS', code: 'USR', hint: 'QUOTA + SESSIONS' },
]

export const banner = {
  title: 'NETWATCH / NETWORK OPERATIONS',
  right: 'SCAN INTERVAL 2S',
  lines: ['EVERY TUNNEL, EVERY PACKET, ONE GREEN LINE.'],
}

export type Shortcut = { keys: string[]; label: string; scope: 'ANYWHERE' | 'CONSOLE' }

export const shortcuts: Shortcut[] = [
  { keys: ['1', '-', '8'], label: 'JUMP TO A TOOL', scope: 'CONSOLE' },
  { keys: ['H'], label: 'OVERVIEW', scope: 'CONSOLE' },
  { keys: ['P'], label: 'VPN SETTINGS', scope: 'CONSOLE' },
  { keys: ['V'], label: 'VM NETWORKS', scope: 'CONSOLE' },
  { keys: ['N'], label: 'NETWORK WATCH', scope: 'CONSOLE' },
  { keys: ['T'], label: 'NET TEST', scope: 'CONSOLE' },
  { keys: ['G'], label: 'GPU LAB', scope: 'CONSOLE' },
  { keys: ['E'], label: 'ENCRYPTED RUNS', scope: 'CONSOLE' },
  { keys: ['U'], label: 'USERS', scope: 'CONSOLE' },
  { keys: ['C'], label: 'CYCLE PHOSPHOR', scope: 'ANYWHERE' },
  { keys: ['F'], label: 'SCANLINES + FLICKER ON/OFF', scope: 'ANYWHERE' },
  { keys: ['?'], label: 'THIS LIST', scope: 'ANYWHERE' },
  { keys: ['ESC'], label: 'CLOSE AN OVERLAY', scope: 'ANYWHERE' },
]

export type Phosphor = 'orange' | 'amber' | 'green'
export const phosphors: { id: Phosphor; label: string }[] = [
  { id: 'orange', label: 'ORANGE' },
  { id: 'amber', label: 'AMBER' },
  { id: 'green', label: 'GREEN' },
]

export const notFound = {
  code: 'ERR 404',
  title: 'NO CARRIER',
  text: 'THAT ROUTE IS NOT ON THIS NETWORK. THE SWITCH DROPPED IT.',
}
