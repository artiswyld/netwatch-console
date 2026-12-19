import { useEffect } from 'react'

import { cx } from '../lib/cx'

// The console's mascot: icons from the icons8 "Fallout vault boy" green set.
// They are single-colour PNGs, so each one is used as a CSS mask painted with
// the current text colour — that keeps the mascot on-theme (phosphor green on
// the tube, ink on a lit bar) and lets it scale to any size crisply.
//
// Icons: https://icons8.com/icons/set/fallout-vault-boy--green (free licence,
// linked from the footer).

export type Pose = 'thumb' | 'wave' | 'hardhat' | 'run' | 'face'

const ICONS: Record<Pose, { file: string; label: string }> = {
  thumb: { file: 'emblem-line.png', label: 'Vault-Tec emblem' },
  wave: { file: 'head-line.png', label: 'Vault dweller head' },
  hardhat: { file: 'emblem-solid.png', label: 'Vault-Tec emblem, solid' },
  run: { file: 'head-solid.png', label: 'Vault dweller head, bold' },
  face: { file: 'head-line.png', label: 'Vault dweller badge' },
}

/** Files used across the app, so the browser fetches each icon once. */
const FILES = [...new Set(Object.values(ICONS).map((i) => i.file))]

export function Mascot({ pose = 'thumb', className, title }: { pose?: Pose; className?: string; title?: string }) {
  const { file, label } = ICONS[pose]
  const url = `${import.meta.env.BASE_URL}icons8/${file}`

  // Warm the cache so a pose swap (or the 404) never shows an empty box.
  useEffect(() => {
    for (const f of FILES) {
      const img = new Image()
      img.src = `${import.meta.env.BASE_URL}icons8/${f}`
    }
  }, [])

  return (
    <span
      role="img"
      aria-label={title ?? label}
      className={cx('inline-block aspect-square shrink-0 bg-current', className)}
      style={{
        maskImage: `url(${url})`,
        WebkitMaskImage: `url(${url})`,
        maskSize: 'contain',
        WebkitMaskSize: 'contain',
        maskRepeat: 'no-repeat',
        WebkitMaskRepeat: 'no-repeat',
        maskPosition: 'center',
        WebkitMaskPosition: 'center',
        filter: 'drop-shadow(0 0 4px var(--ph-glow))',
      }}
    />
  )
}
