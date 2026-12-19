import { brand } from '../content'
import { API_BASE } from '../lib/api'
import { useTerminal } from '../lib/terminal'
import { Mascot } from './Mascot'

export function Footer() {
  const { openOverlay } = useTerminal()
  return (
    <footer className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-t-2 border-ph-faint pt-2 text-micro">
      <p className="m-0 flex items-center gap-2 tracking-[0.08em]">
        <Mascot pose="face" className="h-6 w-6 shrink-0" title="Netwatch mascot badge" />
        <span aria-hidden="true">{'↳'} </span>
        {brand.tagline}
      </p>
      <div className="flex flex-wrap items-center gap-x-4 text-ph-dim">
        <span className="max-w-[34ch] truncate" title={API_BASE}>
          {API_BASE}
        </span>
        <span>{brand.version}</span>
        <a
          href="https://icons8.com/icons/set/fallout-vault-boy--green"
          target="_blank"
          rel="noreferrer noopener"
          className="focus-ring min-h-9 underline decoration-ph-faint decoration-2 underline-offset-4 hover:decoration-ph"
        >
          ICONS BY ICONS8
        </a>
        <button
          type="button"
          onClick={() => openOverlay('shortcuts')}
          className="focus-ring min-h-9 underline decoration-ph-faint decoration-2 underline-offset-4 hover:decoration-ph"
        >
          KEYS [?]
        </button>
      </div>
    </footer>
  )
}
