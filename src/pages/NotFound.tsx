import { Frame } from '../components/Frame'
import { Mascot } from '../components/Mascot'
import { PageHeader } from '../components/PageHeader'
import { Panel } from '../components/Panel'
import { TLink } from '../components/TLink'
import { notFound } from '../content'
import { useTitle } from '../lib/useTitle'

export function NotFound() {
  useTitle('NO CARRIER')
  return (
    <Frame className="justify-center">
      <PageHeader kicker={notFound.code} title={notFound.title} intro={notFound.text} mascot="thumb" />
      <Panel title="DROP BACK TO A KNOWN ROUTE">
        <div className="flex flex-wrap items-center gap-x-8 gap-y-4 px-3 py-3">
          <Mascot pose="run" className="h-20 w-20 shrink-0 sm:h-24 sm:w-24" title="Mascot on the run" />
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-lead">
            <TLink to="/">OVERVIEW</TLink>
            <TLink to="/vpn">VPN SETTINGS</TLink>
            <TLink to="/watch">NETWORK WATCH</TLink>
            <TLink to="/runs">ENCRYPTED RUNS</TLink>
            <TLink to="/users">USERS</TLink>
          </div>
        </div>
      </Panel>
    </Frame>
  )
}
