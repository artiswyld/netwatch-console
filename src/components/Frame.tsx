import type { ReactNode } from 'react'
import { NavLink } from 'react-router'

import { brand, nav } from '../content'
import { cx } from '../lib/cx'
import { pct, uptime } from '../lib/format'
import { useConsole } from '../lib/telemetry'
import { Meter } from './Charts'
import { Footer } from './Footer'
import { Mascot } from './Mascot'
import { Logo } from './Logo'
import { MenuLink } from './MenuItem'
import { TopBar } from './TopBar'
import { Tube } from './Tube'

/** Console shell: one tube, a status line, the tool rail and the work area. */
export function Frame({ children, wide, className }: { children: ReactNode; wide?: boolean; className?: string }) {
  return (
    <div className="flex min-h-svh justify-center bg-void px-2 py-3 sm:px-4">
      <Tube
        className={cx(
          'w-full !rounded-[var(--radius-tube-sm)] sm:!rounded-[var(--radius-tube)]',
          wide ? 'max-w-[1560px]' : 'max-w-[1320px]',
        )}
        contentClassName="flex min-h-[calc(100svh-24px)] flex-col gap-3 px-3 py-3 sm:px-6 sm:py-4 lg:px-8"
      >
        <TopBar />
        <div className="flex min-h-0 flex-1 flex-col gap-4 lg:flex-row lg:gap-6">
          <ToolRail />
          <main id="main" className={cx('flex min-w-0 flex-1 flex-col gap-5', className)}>
            {children}
          </main>
        </div>
        <Footer />
      </Tube>
    </div>
  )
}

function ToolRail() {
  const { snap, source } = useConsole()
  const r = snap.resources
  return (
    <aside className="flex shrink-0 flex-col gap-3 lg:w-[224px] lg:border-r-2 lg:border-ph-faint lg:pr-4">
      <NavLink to="/" className="focus-ring hidden items-center gap-2 text-body lg:flex">
        <Logo className="h-8 w-8 shrink-0" />
        <span className="leading-none">
          <span className="wordmark-sm">{brand.name}</span>
          <span className="block text-micro text-ph-dim">{brand.operator}</span>
        </span>
      </NavLink>

      <nav aria-label="Tools" className="grid grid-cols-2 gap-1 pb-1 sm:gap-1.5 lg:flex lg:flex-col lg:overflow-visible lg:pb-0">
        {nav.map((n, i) => (
          <MenuLink
            key={n.to}
            to={n.to}
            index={i + 1}
            label={n.label}
            end={n.to === '/'}
            className="shrink-0 px-1.5 text-[0.95rem] leading-none lg:px-2 lg:text-lead"
          />
        ))}
      </nav>

      <div className="hidden flex-col gap-2 lg:flex">
        <div className="flex items-baseline justify-between text-micro text-ph-dim">
          <span>HOST / {snap.host.toUpperCase()}</span>
          <span>{source === 'LIVE' ? 'REAL' : 'SIM'}</span>
        </div>
        <Meter label="CPU" value={r.cpu} />
        <Meter label="MEM" value={r.mem} />
        <Meter label="DISK" value={r.disk} />
        <dl className="m-0 mt-1 grid grid-cols-2 gap-x-2 gap-y-0.5 text-micro text-ph-dim">
          <dt>LOAD</dt>
          <dd className="m-0 text-right tabular-nums text-ph">{r.load[0].toFixed(2)}</dd>
          <dt>PROCS</dt>
          <dd className="m-0 text-right tabular-nums text-ph">{r.procs}</dd>
          <dt>UPTIME</dt>
          <dd className="m-0 col-span-2 text-right tabular-nums text-ph">{uptime(r.uptime)}</dd>
          <dt>TEMP</dt>
          <dd className="m-0 text-right tabular-nums text-ph">{r.temp === null ? '--' : `${r.temp.toFixed(0)}C`}</dd>
        </dl>
      </div>

      <div className="hidden items-center gap-2 border-t-2 border-ph-faint pt-2 lg:flex">
        <Mascot pose="face" className="h-8 w-8 shrink-0" title="On watch" />
        <p className="m-0 text-micro leading-snug text-ph-dim">
          CPU {pct(r.cpu)} · MEM {pct(r.mem)} · {snap.peers.filter((p) => p.enabled).length} PEERS ARMED
        </p>
      </div>
    </aside>
  )
}
