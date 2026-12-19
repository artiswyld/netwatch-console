import type { ReactNode } from 'react'

import { Leader } from './Leader'
import { Mascot, type Pose } from './Mascot'

/** Kicker with a dotted leader, a big title, an intro line and a mascot stamp. */
export function PageHeader({
  kicker,
  title,
  intro,
  aside,
  mascot,
}: {
  kicker: string
  title: string
  intro?: ReactNode
  aside?: ReactNode
  mascot?: Pose
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <Leader className="text-body" right={aside}>
          {kicker}
        </Leader>
        <h1 className="m-0 text-title font-normal sm:text-display">{title}</h1>
        {intro && <p className="m-0 max-w-[60ch] text-lead text-ph-dim">{intro}</p>}
      </div>
      {mascot && (
        <Mascot
          pose={mascot}
          className="mt-1 h-10 w-10 shrink-0 opacity-90 sm:h-16 sm:w-16"
          title={`${title} mascot`}
        />
      )}
    </div>
  )
}
