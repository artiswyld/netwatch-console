import { cx } from '../lib/cx'
import { Mascot } from './Mascot'

/** The console's mark: the vault-dweller mascot, lit on the tube. */
export function Logo({ className, title = 'Netwatch mascot' }: { className?: string; title?: string }) {
  return <Mascot pose="thumb" title={title} className={cx('shrink-0', className)} />
}
