import { useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router'

import { ShortcutsOverlay } from './components/Overlays'
import { Toast } from './components/Toast'
import { isTypingTarget, overlayOpen } from './lib/motion'
import { ConsoleProvider } from './lib/telemetry'
import { TerminalProvider, useTerminal } from './lib/terminal'
import { Gpu } from './pages/Gpu'
import { NetTest } from './pages/NetTest'
import { NotFound } from './pages/NotFound'
import { Overview } from './pages/Overview'
import { Runs } from './pages/Runs'
import { Users } from './pages/Users'
import { Vms } from './pages/Vms'
import { Watch } from './pages/Watch'
import { Vpn } from './pages/Vpn'

/** Keys that work on every screen. */
function GlobalKeys() {
  const navigate = useNavigate()
  const { cyclePhosphor, fx, setFx, openOverlay } = useTerminal()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (overlayOpen() || isTypingTarget(e)) return
      const go: Record<string, string> = {
        h: '/',
        w: '/vpn',
        p: '/vpn',
        v: '/vms',
        n: '/watch',
        t: '/net-test',
        g: '/gpu',
        e: '/runs',
        u: '/users',
        '1': '/',
        '2': '/vpn',
        '3': '/vms',
        '4': '/watch',
        '5': '/net-test',
        '6': '/gpu',
        '7': '/runs',
        '8': '/users',
      }
      const k = e.key.toLowerCase()
      if (go[k]) navigate(go[k])
      else if (k === 'c') cyclePhosphor()
      else if (k === 'f') setFx(!fx)
      else if (e.key === '?') openOverlay('shortcuts')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate, cyclePhosphor, fx, setFx, openOverlay])
  return null
}

function ScrollTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

export function App() {
  return (
    <TerminalProvider>
      <ConsoleProvider>
        <BrowserRouter>
          <a
            href="#main"
            className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:bg-[var(--ph)] focus:px-3 focus:py-2 focus:text-[var(--ph-ink)]"
          >
            SKIP TO CONTENT
          </a>
          <GlobalKeys />
          <ScrollTop />
          <Routes>
            <Route index element={<Overview />} />
            <Route path="vpn" element={<Vpn />} />
            <Route path="wireguard" element={<Navigate to="/vpn" replace />} />
            <Route path="vms" element={<Vms />} />
            <Route path="watch" element={<Watch />} />
            <Route path="net-test" element={<NetTest />} />
            <Route path="gpu" element={<Gpu />} />
            <Route path="runs" element={<Runs />} />
            <Route path="users" element={<Users />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
          <ShortcutsOverlay />
          <Toast />
        </BrowserRouter>
      </ConsoleProvider>
    </TerminalProvider>
  )
}
