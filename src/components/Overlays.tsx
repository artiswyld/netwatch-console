import { shortcuts } from '../content'
import { useTerminal } from '../lib/terminal'
import { Modal } from './Modal'

const SCOPES = ['ANYWHERE', 'CONSOLE'] as const

export function ShortcutsOverlay() {
  const { overlay, openOverlay } = useTerminal()
  return (
    <Modal open={overlay === 'shortcuts'} onClose={() => openOverlay(null)} title="KEYS [?]" wide>
      <div className="grid gap-6 sm:grid-cols-2">
        {SCOPES.map((scope) => (
          <section key={scope}>
            <h3 className="m-0 mb-2 text-body font-normal text-ph-dim">{scope}</h3>
            <dl className="m-0 flex flex-col gap-1">
              {shortcuts
                .filter((s) => s.scope === scope)
                .map((s) => (
                  <div key={s.label} className="flex items-end gap-2 text-lead">
                    <dt className="flex shrink-0 gap-1">
                      {s.keys.map((k, i) =>
                        k === '-' ? (
                          <span key={i} aria-hidden="true">
                            -
                          </span>
                        ) : (
                          <kbd key={i} className="inline-flex h-7 min-w-7 items-center justify-center bg-ph px-1 font-mono text-body text-ph-ink [text-shadow:none]">
                            {k}
                          </kbd>
                        ),
                      )}
                    </dt>
                    <span className="leader" aria-hidden="true" />
                    <dd className="m-0 text-right">{s.label}</dd>
                  </div>
                ))}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  )
}
