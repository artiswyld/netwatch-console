import { useMemo } from 'react'

import type { HistPoint } from '../lib/api'
import { cx } from '../lib/cx'
import { clock } from '../lib/format'

// Charts are two inks only: full phosphor green on black. The area under the
// trace is a solid green mass, and every trace carries a black outline so it
// stays legible both on the black glass and inside the green fill.

export function Spark({ values, height = 26, className }: { values: number[]; height?: number; className?: string }) {
  const d = useMemo(() => {
    if (values.length < 2) return ''
    const max = Math.max(...values)
    const min = Math.min(...values)
    const span = max - min || 1
    return values
      .map((v, i) => `${i === 0 ? 'M' : 'L'}${(i / (values.length - 1)) * 100},${(height - 2 - ((v - min) / span) * (height - 4)).toFixed(2)}`)
      .join(' ')
  }, [values, height])
  return (
    <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" className={cx('block h-full w-full', className)} aria-hidden="true">
      <path d={d} fill="none" stroke="var(--ph-ink)" strokeWidth={3.5} vectorEffect="non-scaling-stroke" />
      <path d={d} fill="none" stroke="var(--ph)" strokeWidth={1.75} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

export type Series = { key: keyof HistPoint; label: string; dashed?: boolean }

export function TimeChart({
  points,
  series,
  format = (n) => String(Math.round(n)),
  height = 170,
}: {
  points: HistPoint[]
  series: Series[]
  format: (n: number) => string
  height?: number
}) {
  const W = 600
  const top = 14
  const max = Math.max(1, ...points.flatMap((p) => series.map((s) => Number(p[s.key]))))
  const x = (i: number) => (i / Math.max(1, points.length - 1)) * W
  const y = (v: number) => height - 1 - (v / max) * (height - top)
  const gridY = [0, 0.25, 0.5, 0.75, 1].map((f) => top + (height - top) * f)

  const paths = series.map((s) => ({
    ...s,
    d: points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(2)},${y(Number(p[s.key])).toFixed(2)}`).join(' '),
  }))
  const area = paths.length > 0 ? `${paths[0].d} L${W},${height} L0,${height} Z` : ''

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between text-micro text-ph">
        <span>PEAK {format(max)}</span>
        <span>{points.length} SAMPLES</span>
      </div>
      <div className="border-2 border-ph-faint bg-black">
        <svg
          viewBox={`0 0 ${W} ${height}`}
          preserveAspectRatio="none"
          className="block w-full"
          style={{ height }}
          role="img"
          aria-label={`Chart of ${series.map((s) => s.label).join(' and ')}, peak ${format(max)}`}
        >
          {/* Green rule on the black glass. */}
          {gridY.map((gy, i) => (
            <line
              key={`up-${i}`}
              x1={0}
              x2={W}
              y1={gy}
              y2={gy}
              stroke="var(--ph-faint)"
              strokeWidth={1}
              strokeDasharray="2 6"
              vectorEffect="non-scaling-stroke"
              opacity={0.85}
            />
          ))}
          {/* The filled mass under the primary series: solid phosphor, no tint. */}
          {area && <path d={area} fill="var(--ph)" stroke="none" />}
          {paths.map((p) => (
            <g key={p.key}>
              <path
                d={p.d}
                fill="none"
                stroke="var(--ph-ink)"
                strokeWidth={5}
                strokeDasharray={p.dashed ? '8 6' : undefined}
                vectorEffect="non-scaling-stroke"
              />
              <path
                d={p.d}
                fill="none"
                stroke="var(--ph)"
                strokeWidth={p.dashed ? 1.75 : 2}
                strokeDasharray={p.dashed ? '8 6' : undefined}
                vectorEffect="non-scaling-stroke"
              />
            </g>
          ))}
          {points.length > 0 && series.length > 0 && (
            <circle
              cx={W}
              cy={y(Number(points[points.length - 1][series[0].key]))}
              r={3.5}
              fill="#000000"
              stroke="var(--ph)"
              strokeWidth={1.5}
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>
      </div>
      <div className="flex items-baseline justify-between text-micro text-ph">
        <span>{points.length > 0 ? clock(points[0].t) : '--:--:--'}</span>
        <span>NOW</span>
        <span>{points.length > 0 ? clock(points[points.length - 1].t) : '--:--:--'}</span>
      </div>
    </div>
  )
}

export function Legend({ items }: { items: { label: string; dashed?: boolean }[] }) {
  return (
    <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-micro text-ph">
      {items.map((it) => (
        <span key={it.label} className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className={cx('block h-2.5 w-6', it.dashed ? 'border-t-2 border-dashed border-ph' : 'bg-ph')}
          />
          {it.label}
        </span>
      ))}
    </span>
  )
}

export function Stat({ label, value, note, spark }: { label: string; value: string; note?: string; spark?: number[] }) {
  return (
    <div className="relative flex flex-col justify-between gap-1 border-2 border-ph-faint px-3 py-2">
      <span className="text-micro text-ph">{label}</span>
      <span className="text-title leading-none tabular-nums">{value}</span>
      {note && <span className="text-micro text-ph-dim">{note}</span>}
      {spark && (
        <span className="mt-1 block h-6 bg-black" aria-hidden="true">
          <Spark values={spark} />
        </span>
      )}
    </div>
  )
}

/** Segmented phosphor meter: solid green blocks on a black track. */
export function Meter({ label, value, detail, max = 100 }: { label: string; value: number; detail?: string; max?: number }) {
  const w = Math.max(0, Math.min(100, (value / max) * 100))
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3 text-body leading-none">
        <span>{label}</span>
        <span className="tabular-nums text-ph">
          {value.toFixed(0)}
          {detail ? ` ${detail}` : '%'}
        </span>
      </div>
      <div
        className="meter"
        role="meter"
        aria-label={label}
        aria-valuenow={Math.round(value)}
        aria-valuemin={0}
        aria-valuemax={max}
      >
        <div className="meter-fill" style={{ width: `${w}%` }} />
      </div>
    </div>
  )
}

export function Bars({ items, format }: { items: { label: string; value: number; sub?: string }[]; format: (n: number) => string }) {
  const max = Math.max(1, ...items.map((i) => i.value))
  return (
    <div className="flex flex-col gap-2.5">
      {items.map((it) => (
        <div key={it.label}>
          <div className="flex items-baseline justify-between gap-3 text-body leading-none">
            <span className="min-w-0 truncate">
              {it.label}
              {it.sub && <span className="ml-2 text-micro text-ph-dim">{it.sub}</span>}
            </span>
            <span className="shrink-0 tabular-nums text-ph">{format(it.value)}</span>
          </div>
          <div className="mt-1 h-3 w-full border border-ph-faint bg-black">
            <div className="meter-fill h-full" style={{ width: `${Math.max(1.5, (it.value / max) * 100)}%` }} />
          </div>
        </div>
      ))}
    </div>
  )
}

export function Columns({ values, format, height = 64 }: { values: number[]; format: (n: number) => string; height?: number }) {
  const max = Math.max(1, ...values)
  return (
    <div className="flex items-end gap-1 border-b-2 border-ph-faint bg-black px-1 pt-1" style={{ height }}>
      {values.map((v, i) => (
        <div
          key={i}
          className="flex-1 bg-ph"
          style={{ height: `${Math.max(4, (v / max) * 100)}%` }}
          title={format(v)}
        />
      ))}
    </div>
  )
}
