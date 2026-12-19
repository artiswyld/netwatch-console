import { Bars, Legend, Meter, Stat, TimeChart } from '../components/Charts'
import { Frame } from '../components/Frame'
import { PageHeader } from '../components/PageHeader'
import { Panel } from '../components/Panel'
import { Tag } from '../components/Tag'
import { bytes, bps, count, pct } from '../lib/format'
import { useConsole } from '../lib/telemetry'
import { useTerminal } from '../lib/terminal'
import { useTitle } from '../lib/useTitle'

/** Users: traffic per person, quota burn, sessions and access state. */
export function Users() {
  useTitle('USERS')
  const { snap, hist, actions } = useConsole()
  const { notify } = useTerminal()

  const users = snap.users
  const active = users.filter((u) => u.status === 'active')
  const blocked = users.filter((u) => u.status === 'blocked')
  const sessions = users.reduce((s, u) => s + u.sessions, 0)
  const moved = users.reduce((s, u) => s + u.rx + u.tx, 0)
  const used = users.reduce((s, u) => s + u.rx + u.tx, 0) / users.reduce((s, u) => s + u.quota, 0) * 100
  const depts = [...new Set(users.map((u) => u.dept))].map((d) => ({
    label: d,
    value: users.filter((u) => u.dept === d).reduce((s, u) => s + u.rx + u.tx, 0),
  }))

  return (
    <Frame wide>
      <PageHeader
        kicker="USR / ACCESS + QUOTA"
        title="USERS"
        intro="WHO IS ON THE MESH, HOW MUCH THEY MOVED TODAY, AND HOW CLOSE THEY ARE TO THE CAP."
        mascot="face"
        aside={<Tag tone="fill">{`${active.length} ACTIVE`}</Tag>}
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="ACTIVE USERS" value={`${active.length}/${users.length}`} note={`${count(sessions)} LIVE SESSIONS`} spark={hist.map((h) => h.users)} />
        <Stat label="TRAFFIC TODAY" value={bytes(moved)} note={bps(moved / 86400)} />
        <Stat label="QUOTA BURN" value={pct(used)} note="ACROSS ALL ACCOUNTS" />
        <Stat label="BLOCKED" value={String(blocked.length)} note={blocked.length ? 'ACCESS REVOKED' : 'NO ACCOUNT BLOCKED'} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Panel title="ACTIVE SESSIONS / LIVE" aside={<Legend items={[{ label: 'USERS ON THE MESH' }]} />}>
          <div className="px-3 py-2">
            <TimeChart points={hist} series={[{ key: 'users', label: 'USERS' }]} format={(n) => String(Math.round(n))} height={152} />
          </div>
        </Panel>
        <Panel title="BY DEPARTMENT">
          <div className="px-3 py-3">
            <Bars items={depts.sort((a, b) => b.value - a.value)} format={bytes} />
          </div>
        </Panel>
      </div>

      <Panel title="ACCOUNTS" aside={<span className="text-micro text-ph-dim">{users.length} SEATS</span>}>
        <div className="overflow-x-auto">
          <table className="tbl min-w-[320px] md:min-w-[820px]">
            <thead>
              <tr>
                <th>USER</th>
                <th>DEPT</th>
                <th className="num">SESSIONS</th>
                <th className="num">RX</th>
                <th className="num">TX</th>
                <th>QUOTA</th>
                <th>STATE</th>
                <th className="num">ACCESS</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const spent = u.rx + u.tx
                return (
                  <tr key={u.id}>
                    <td>{u.user}</td>
                    <td className="text-ph-dim">{u.dept}</td>
                    <td className="num">{u.sessions}</td>
                    <td className="num">{bytes(u.rx)}</td>
                    <td className="num">{bytes(u.tx)}</td>
                    <td>
                      <div className="flex items-center gap-2">
                        <div className="meter meter-sm w-24">
                          <div className="meter-fill" style={{ width: `${Math.min(100, (spent / u.quota) * 100)}%` }} />
                        </div>
                        <span className="tabular-nums text-micro text-ph-dim">{pct((spent / u.quota) * 100)}</span>
                      </div>
                    </td>
                    <td>
                      <Tag tone={u.status === 'active' ? 'fill' : 'line'}>{u.status.toUpperCase()}</Tag>
                    </td>
                    <td className="num whitespace-nowrap">
                      <button
                        type="button"
                        className="focus-ring px-1 underline decoration-ph-faint underline-offset-4 hover:decoration-ph"
                        onClick={() => {
                          const block = u.status !== 'blocked'
                          void actions.blockUser(u.id, block)
                          notify(`${u.user} ${block ? 'BLOCKED' : 'RESTORED'}`)
                        }}
                      >
                        {u.status === 'blocked' ? 'RESTORE' : 'BLOCK'}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="TOP MOVERS">
          <div className="px-3 py-3">
            <Bars
              items={[...users]
                .sort((a, b) => b.rx + b.tx - (a.rx + a.tx))
                .slice(0, 8)
                .map((u) => ({ label: u.user, sub: u.dept, value: u.rx + u.tx }))}
              format={bytes}
            />
          </div>
        </Panel>
        <Panel title="QUOTA PRESSURE">
          <div className="flex flex-col gap-3 px-3 py-3">
            {[...users]
              .sort((a, b) => (b.rx + b.tx) / b.quota - (a.rx + a.tx) / a.quota)
              .slice(0, 5)
              .map((u) => (
                <Meter key={u.id} label={u.user} value={Math.min(100, ((u.rx + u.tx) / u.quota) * 100)} detail="%" />
              ))}
            <p className="m-0 text-micro leading-snug text-ph-dim">
              BLOCKING AN ACCOUNT DROPS ITS SESSIONS AND ROUTES ON THE NEXT TICK; QUOTA RESETS AT 00:00 UTC.
            </p>
          </div>
        </Panel>
      </div>
    </Frame>
  )
}
