// Coverage model and scaled CS (RUBRIC C10, and retention by segment for C9): how each coverage tier is
// staffed and how it retains, and the reach and outcome of the digital programs that serve pooled accounts.
import { CSMS, type Account, type Coverage } from '../data/generate.ts'
import { activityFor } from '../data/activity.ts'
import * as M from '../data/metrics.ts'
import { useAppState } from '../state.tsx'
import { fmtMoney, fmtPct, plural } from '../format.ts'
import { Card } from './ui.tsx'

const TIERS: Coverage[] = ['High-touch', 'Mid-touch', 'Pooled']

export function CoverageModelCard() {
  const { accounts, openList } = useAppState()
  const rows = TIERS.map((t) => {
    const all = accounts.filter((a) => a.coverage === t)
    const live = M.activeAccounts(all)
    const csms = CSMS.filter((c) => c.coverage === t).length
    const r = M.retentionAt(all, 24)
    return { t, live, csms, perCsm: csms ? Math.round(live.length / csms) : 0, grr: r.grr, nrr: r.nrr, health: Math.round(M.ratio(M.sum(live.map((a) => a.health)), live.length)) }
  })
  return (
    <Card
      title="Retention by coverage model"
      sub="Who serves which accounts, and how each tier retains over the last 12 months. Click a tier to see its accounts."
      table={{ head: ['Tier', 'Accounts', 'ARR', 'CSMs', 'Accounts per CSM', 'Avg health', 'GRR', 'NRR'], rows: rows.map((r) => [r.t, r.live.length, fmtMoney(M.totalArr(r.live)), r.csms, r.perCsm, r.health, fmtPct(r.grr, 1), fmtPct(r.nrr, 1)]) }}
    >
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>Tier</th>
              <th className="right">Accounts</th>
              <th className="right">ARR</th>
              <th className="right">Per CSM</th>
              <th className="right">Avg health</th>
              <th className="right">GRR</th>
              <th className="right">NRR</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.t}
                className="clickable"
                tabIndex={0}
                onClick={() => openList({ title: `${r.t} accounts`, accounts: r.live })}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), openList({ title: `${r.t} accounts`, accounts: r.live }))}
              >
                <td className="acct-name">{r.t}</td>
                <td className="right num">{r.live.length}</td>
                <td className="right num">{fmtMoney(M.totalArr(r.live))}</td>
                <td className="right num">{r.csms ? `${r.perCsm} (${plural(r.csms, 'CSM')})` : '—'}</td>
                <td className="right num">{r.health}</td>
                <td className="right num">{fmtPct(r.grr, 1)}</td>
                <td className="right num">{fmtPct(r.nrr, 1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

/** Digital programs for pooled accounts: sends and opens in the last 90 days, and whether engaged accounts do better. */
export function DigitalProgramsCard() {
  const { accounts, signals, openList } = useAppState()
  const allPooled = M.activeAccounts(accounts).filter((a) => a.coverage === 'Pooled')
  const pooled = allPooled.filter((a) => a.stage !== 'Contract signed') // programs start at kickoff
  const sends = pooled.flatMap((a) => activityFor(a, signals).filter((x) => x.kind === 'Automated email' && x.day >= -90).map((x) => ({ a, x })))
  const programs = [...new Set(sends.map((s) => s.x.title))].sort().map((title) => {
    const xs = sends.filter((s) => s.x.title === title)
    return { title, sent: xs.length, reached: new Set(xs.map((s) => s.a.id)).size, opened: M.ratio(xs.filter((s) => s.x.detail === 'Opened').length, xs.length) }
  })
  const engagedIds = new Set(sends.filter((s) => s.x.detail === 'Opened').map((s) => s.a.id))
  const engaged = pooled.filter((a) => engagedIds.has(a.id))
  const quiet = pooled.filter((a) => !engagedIds.has(a.id))
  const avg = (xs: Account[], f: (a: Account) => number) => M.ratio(M.sum(xs.map(f)), xs.length)
  const reached = new Set(sends.map((s) => s.a.id)).size
  return (
    <Card
      title="Digital programs (pooled accounts)"
      sub={`Last 90 days: ${plural(sends.length, 'email')} reached ${reached} of ${plural(pooled.length, 'pooled account')} past kickoff (${fmtPct(M.ratio(reached, pooled.length))})${allPooled.length > pooled.length ? `; ${allPooled.length - pooled.length} more signed, not yet kicked off` : ''}. Below: accounts that opened at least one, against those that opened none.`}
      table={{ head: ['Program', 'Sent', 'Accounts reached', 'Open rate'], rows: programs.map((p) => [p.title, p.sent, p.reached, fmtPct(p.opened)]) }}
    >
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>Pooled accounts</th>
              <th className="right">Accounts</th>
              <th className="right">Avg health</th>
              <th className="right">License utilization</th>
            </tr>
          </thead>
          <tbody>
            {[
              { label: 'Opened a program email', xs: engaged },
              { label: 'Opened none', xs: quiet },
            ].map((r) => (
              <tr
                key={r.label}
                className="clickable"
                tabIndex={0}
                onClick={() => openList({ title: `Pooled accounts: ${r.label.toLowerCase()}`, subtitle: 'Last 90 days', accounts: r.xs })}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), openList({ title: `Pooled accounts: ${r.label.toLowerCase()}`, subtitle: 'Last 90 days', accounts: r.xs }))}
              >
                <td>{r.label}</td>
                <td className="right num">{r.xs.length}</td>
                <td className="right num">{Math.round(avg(r.xs, (a) => a.health))}</td>
                <td className="right num">{fmtPct(avg(r.xs, M.utilization))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="small muted" style={{ marginTop: 8 }}>
        By program: {programs.map((p) => `${p.title} ${fmtPct(p.opened)} opened`).join(' · ')}. Use the Table toggle for sends and reach.
      </div>
    </Card>
  )
}
