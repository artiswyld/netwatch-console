import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import { api, type HistPoint, type NewPeer, type Snapshot, type VpnProvider } from './api'
import { createSim } from './sim'

// One poller for the whole console: it asks FastAPI for a snapshot every two
// seconds, keeps a rolling buffer for the charts, and falls back to the local
// simulator (badge: API SIM) when nothing answers.

const HISTORY = 90
const POLL_MS = 2000

type Actions = {
  addPeer: (peer: NewPeer) => Promise<void>
  togglePeer: (id: string, enabled: boolean) => Promise<void>
  removePeer: (id: string) => Promise<void>
  blockUser: (id: string, blocked: boolean) => Promise<void>
  switchVm: (id: string, net: string) => Promise<void>
  setVpn: (patch: { provider?: VpnProvider; killSwitch?: boolean }) => Promise<void>
  queueRun: (run: { name: string; node: string; cipher: string }) => Promise<void>
  sealRun: (id: string) => Promise<void>
}

type ConsoleState = {
  snap: Snapshot
  hist: HistPoint[]
  source: 'LIVE' | 'SIM'
  error: string | null
  actions: Actions
  refresh: () => void
}

const Ctx = createContext<ConsoleState | null>(null)

export function ConsoleProvider({ children }: { children: ReactNode }) {
  const simRef = useRef<ReturnType<typeof createSim> | null>(null)
  if (!simRef.current) simRef.current = createSim()
  const sim = simRef.current

  const [snap, setSnap] = useState<Snapshot>(() => sim.snapshot())
  const [hist, setHist] = useState<HistPoint[]>(() => sim.history(HISTORY))
  const [source, setSource] = useState<'LIVE' | 'SIM'>('SIM')
  const [error, setError] = useState<string | null>(null)
  const live = useRef(false)

  const apply = useCallback((next: Snapshot) => {
    setSnap(next)
    setHist((prev) => [
      ...prev.slice(-(HISTORY - 1)),
      {
        t: next.ts,
        rx: next.traffic.rx,
        tx: next.traffic.tx,
        cpu: next.resources.cpu,
        mem: next.resources.mem,
        users: next.users.filter((u) => u.status === 'active').length,
        lat: next.traffic.latency,
      },
    ])
  }, [])

  const tick = useCallback(async () => {
    try {
      const next = await api.snapshot()
      live.current = true
      setSource('LIVE')
      setError(null)
      apply(next)
    } catch (e) {
      live.current = false
      setSource('SIM')
      setError(e instanceof Error ? e.message : 'API OFFLINE')
      apply(sim.step())
    }
  }, [apply, sim])

  useEffect(() => {
    void tick()
    const id = window.setInterval(() => void tick(), POLL_MS)
    return () => window.clearInterval(id)
  }, [tick])

  const mutate = useCallback(
    async (remote: () => Promise<unknown>, local: () => void) => {
      if (live.current) {
        try {
          await remote()
        } catch {
          // The next poll reports the failure; the screen keeps its last data.
        }
        await tick()
        return
      }
      local()
      apply(sim.snapshot())
    },
    [apply, sim, tick],
  )

  const actions = useMemo<Actions>(
    () => ({
      addPeer: (peer) =>
        mutate(
          () => api.addPeer(peer),
          () => {
            sim.addPeer(peer)
          },
        ),
      togglePeer: (id, enabled) =>
        mutate(
          () => api.togglePeer(id, enabled),
          () => sim.togglePeer(id, enabled),
        ),
      removePeer: (id) =>
        mutate(
          () => api.removePeer(id),
          () => sim.removePeer(id),
        ),
      blockUser: (id, blocked) =>
        mutate(
          () => api.blockUser(id, blocked),
          () => sim.blockUser(id, blocked),
        ),
      switchVm: (id, net) =>
        mutate(
          () => api.switchVm(id, net),
          () => sim.switchVm(id, net),
        ),
      setVpn: (patch) =>
        mutate(
          () => api.setVpn(patch),
          () => sim.setVpn(patch),
        ),
      queueRun: (run) =>
        mutate(
          () => api.queueRun(run),
          () => {
            sim.queueRun(run)
          },
        ),
      sealRun: (id) =>
        mutate(
          () => api.sealRun(id),
          () => sim.sealRun(id),
        ),
    }),
    [mutate, sim],
  )

  const value = useMemo<ConsoleState>(
    () => ({ snap, hist, source, error, actions, refresh: () => void tick() }),
    [snap, hist, source, error, actions, tick],
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useConsole() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useConsole outside ConsoleProvider')
  return v
}
