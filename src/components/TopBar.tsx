import { useEffect, useState } from 'react'
import { NavLink } from 'react-router'

import { brand } from '../content'
import { cx } from '../lib/cx'
import { clock } from '../lib/format'
import { useConsole } from '../lib/telemetry'
import { Mascot } from './Mascot'

/** Status line: who we are, whether the API is answering, and the UTC clock. */
export function TopBar() {
  const { source, error } = useConsole()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1 border-b-2 border-ph-faint pb-2 text-body">
      <div className="flex min-w-0 items-center gap-2">
        <Mascot pose="face" className="h-6 w-6 shrink-0" title="Netwatch mascot" />
        <NavLink to="/" className="wordmark focus-ring inline-flex min-h-9 items-center gap-1">
          <span aria-hidden="true">{'↗'}</span>
          {brand.name}
        </NavLink>
        <span className="truncate text-ph-dim">/ {brand.sub}</span>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-micro">
        <span
          className={cx('inline-flex h-6 items-center border-2 px-1.5', source === 'LIVE' ? 'border-ph text-ph' : 'border-ph-faint text-ph-dim')}
          title={source === 'LIVE' ? 'Live data from FastAPI' : `Local simulator${error ? ` (${error})` : ''}`}
        >
          {source === 'LIVE' ? 'API LIVE' : 'API SIM'}
        </span>
        <span className="text-ph-dim">{brand.status}</span>
        <span className="tabular-nums text-lead">{clock(now)}</span>
        <span className="hidden text-ph-dim sm:inline">UTC</span>
      </div>
    </header>
  )
}
