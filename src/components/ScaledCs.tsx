// Coverage model and scaled CS (RUBRIC C10, and retention by segment for C9): how each coverage tier is
// staffed and how it retains, and the reach and outcome of the digital programs that serve scaled accounts.
import { useState } from 'react'
import { CSMS, dateOf, type Account, type Coverage } from '../data/generate.ts'
import { activityFor } from '../data/activity.ts'
import * as M from '../data/metrics.ts'
import { useAppState } from '../state.tsx'
import { fmtMoney, fmtPct, plural } from '../format.ts'
import { Card, Segmented } from './ui.tsx'

const TIERS: Coverage[] = ['High-touch', 'Mid-touch', 'Scaled']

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

/** Digital programs for scaled accounts: sends and opens in the last 90 days, and whether engaged accounts do better. */
export function DigitalProgramsCard() {
  const { accounts, signals, openList } = useAppState()
  const allScaled = M.activeAccounts(accounts).filter((a) => a.coverage === 'Scaled')
  const scaled = allScaled.filter((a) => a.stage !== 'Contract signed') // programs start at kickoff
  const sends = scaled.flatMap((a) => activityFor(a, signals).filter((x) => x.kind === 'Automated email' && x.day >= -90).map((x) => ({ a, x })))
  const programs = [...new Set(sends.map((s) => s.x.title))].sort().map((title) => {
    const xs = sends.filter((s) => s.x.title === title)
    return { title, sent: xs.length, reached: new Set(xs.map((s) => s.a.id)).size, opened: M.ratio(xs.filter((s) => s.x.detail === 'Opened').length, xs.length) }
  })
  const engagedIds = new Set(sends.filter((s) => s.x.detail === 'Opened').map((s) => s.a.id))
  const engaged = scaled.filter((a) => engagedIds.has(a.id))
  const quiet = scaled.filter((a) => !engagedIds.has(a.id))
  const avg = (xs: Account[], f: (a: Account) => number) => M.ratio(M.sum(xs.map(f)), xs.length)
  const reached = new Set(sends.map((s) => s.a.id)).size
  return (
    <Card
      title="Digital programs (scaled accounts)"
      sub={`Last 90 days: ${plural(sends.length, 'email')} reached ${reached} of ${plural(scaled.length, 'scaled account')} past kickoff (${fmtPct(M.ratio(reached, scaled.length))})${allScaled.length > scaled.length ? `; ${allScaled.length - scaled.length} more signed, not yet kicked off` : ''}. Below: accounts that opened at least one, against those that opened none.`}
      table={{ head: ['Program', 'Sent', 'Accounts reached', 'Open rate'], rows: programs.map((p) => [p.title, p.sent, p.reached, fmtPct(p.opened)]) }}
    >
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>Scaled accounts</th>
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
                onClick={() => openList({ title: `Scaled accounts: ${r.label.toLowerCase()}`, subtitle: 'Last 90 days', accounts: r.xs })}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), openList({ title: `Scaled accounts: ${r.label.toLowerCase()}`, subtitle: 'Last 90 days', accounts: r.xs }))}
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

type Cut = 'cohort' | 'segment' | 'region'
const CUT_LABEL: Record<Cut, string> = { cohort: 'Signup year', segment: 'Segment', region: 'Region' }

/** Retention by signup cohort, segment or region (RUBRIC C9): which customers we keep, over the last 12 months. */
export function RetentionCutsCard({ benchmark }: { benchmark: { NRR: number; GRR: number } }) {
  const { accounts, openList } = useAppState()
  const [cut, setCut] = useState<Cut>('cohort')
  // Only accounts that were paying 12 months ago can be measured.
  const base = accounts.filter((a) => a.arrHistory[12] > 0)
  const keyOf = (a: Account) => (cut === 'cohort' ? String(dateOf(a.closeDay).getFullYear()) : cut === 'segment' ? a.segment : a.region)
  const groups = [...new Set(base.map(keyOf))].sort()
  const rows = groups.map((g) => {
    const xs = base.filter((a) => keyOf(a) === g)
    const r = M.retentionAt(xs, 24)
    const lost = xs.filter((a) => a.arrHistory[24] === 0).length
    return { g, xs, start: M.sum(xs.map((a) => a.arrHistory[12])), grr: r.grr, nrr: r.nrr, logo: M.ratio(lost, xs.length) }
  })
  const open = (r: (typeof rows)[number]) =>
    openList({
      noteLabel: 'ARR then and now', title: `${CUT_LABEL[cut]}: ${r.g}`,
      subtitle: 'Accounts paying 12 months ago, with ARR then and now',
      accounts: r.xs,
      note: (a) => `${fmtMoney(a.arrHistory[12])} → ${a.arrHistory[24] ? fmtMoney(a.arrHistory[24]) : 'churned'}`,
    })
  const tone = (v: number, b: number) => (v * 100 < b ? 'warn-text' : '')
  return (
    <Card
      title="Retention by cohort, segment and region"
      sub={`Last 12 months, accounts that were paying a year ago. Red is below the median (GRR ${benchmark.GRR}%, NRR ${benchmark.NRR}%). Click a row for its accounts.`}
      table={{ head: [CUT_LABEL[cut], 'Accounts', 'ARR a year ago', 'GRR', 'NRR', 'Logos lost'], rows: rows.map((r) => [r.g, r.xs.length, fmtMoney(r.start), fmtPct(r.grr, 1), fmtPct(r.nrr, 1), fmtPct(r.logo)]) }}
    >
      <div style={{ marginBottom: 8 }}>
        <Segmented<Cut> label="Split retention by" value={cut} onChange={setCut} options={(Object.keys(CUT_LABEL) as Cut[]).map((c) => ({ value: c, label: CUT_LABEL[c] }))} />
      </div>
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>{CUT_LABEL[cut]}</th>
              <th className="right">Accounts</th>
              <th className="right">ARR a year ago</th>
              <th className="right">GRR</th>
              <th className="right">NRR</th>
              <th className="right">Logos lost</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.g} className="clickable" tabIndex={0} onClick={() => open(r)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), open(r))}>
                <td className="acct-name">{r.g}{r.xs.length < 10 && <div className="acct-sub">Too few accounts to read</div>}</td>
                <td className="right num">{r.xs.length}</td>
                <td className="right num">{fmtMoney(r.start)}</td>
                <td className={`right num ${tone(r.grr, benchmark.GRR)}`}>{fmtPct(r.grr, 1)}{r.grr * 100 < benchmark.GRR && <span className="sr-only"> (below median)</span>}</td>
                <td className={`right num ${tone(r.nrr, benchmark.NRR)}`}>{fmtPct(r.nrr, 1)}{r.nrr * 100 < benchmark.NRR && <span className="sr-only"> (below median)</span>}</td>
                <td className="right num">{fmtPct(r.logo)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
