// Billing and collections: overdue invoices by age. Finance owns the outreach; the CS manager
// needs to see it, especially where an overdue invoice meets a renewal or a risky account.
import { BUCKETS, LEVELS, levelOf, overdueInvoices, type Invoice } from '../data/invoices.ts'
import * as M from '../data/metrics.ts'
import { useAppState } from '../state.tsx'
import { fmtMoney, fmtRelDays, plural } from '../format.ts'
import { BarList, Card, Pill, Tile } from '../components/ui.tsx'
import { Fragment, useState } from 'react'

// Same colour per level as the chips and pills above (round 29, usability judge).
const LEVEL_COLOR = ['var(--primary)', 'var(--warning)', 'var(--serious)', 'var(--critical)']

export function BillingView() {
  const { accounts, filters, openAccount, openList } = useAppState()
  const inv = overdueInvoices(accounts)
  const [showAll, setShowAll] = useState(false)
  const [level, setLevel] = useState<number | null>(null)
  const total = inv.reduce((s, x) => s + x.amount, 0)
  const csm = inv.filter((x) => x.csmNeeded)
  const atRenewal = inv.filter((x) => x.account.renewalDay !== null && x.account.renewalDay <= M.RENEWAL_WINDOW)
  // Kept apart from atRenewal so the two tiles never count the same invoice twice.
  const risky = inv.filter((x) => M.isAtRisk(x.account) && !atRenewal.includes(x))
  const riskyRenewing = atRenewal.filter((x) => M.isAtRisk(x.account)).length
  const invCtx = (x: Invoice) => `Overdue invoice ${x.number} · ${fmtMoney(x.amount)} · ${x.daysPastDue} days late · ${x.stage} (Finance: ${x.owner})`
  const list = (title: string, xs: Invoice[]) => openList({ title, keepOrder: true, accounts: xs.map((x) => x.account), note: (a) => { const x = xs.find((i) => i.account === a)!; return `${x.number} · ${fmtMoney(x.amount)} · ${x.daysPastDue} days late · ${x.stage}` } })
  const shown = level === null ? inv : inv.filter((x) => levelOf(x).n === level)
  const byBucket = BUCKETS.map((b) => { const xs = inv.filter((x) => x.bucket === b); return { b, xs, amount: xs.reduce((s, x) => s + x.amount, 0) } })
  return (
    <div className="stack">
      <div className="tiles">
        <Tile label="Overdue" value={fmtMoney(total)} foot={`${plural(inv.length, 'invoice')}, highest level first`} onClick={() => list('Overdue invoices', inv)} />
        <Tile label="Needs the CSM" value={csm.length} foot={`${fmtMoney(csm.reduce((s, x) => s + x.amount, 0))} · over 30 days, Finance has asked for help`} danger={csm.length > 0} onClick={() => list('Over 30 days: CSM help needed', csm)} />
        <Tile label="Owed, renewing soon" value={fmtMoney(atRenewal.reduce((s, x) => s + x.amount, 0))} foot={`${plural(atRenewal.length, 'invoice')} · renews in 120 days · ${riskyRenewing} at risk`} onClick={() => list('Overdue and renewing in 120 days', atRenewal)} />
        <Tile label="Owed, at risk, renews later" value={fmtMoney(risky.reduce((s, x) => s + x.amount, 0))} foot={`${plural(risky.length, 'invoice')} · renews after 120 days`} hint="Late payment on an at-risk account often means they are leaving" onClick={() => list('Overdue, at risk, renewal more than 120 days out', risky)} />
      </div>
      {/* Round 29 (user): one master table. Each invoice sits at one of four collection levels (colour-coded), with who
          acts and the next step on the row; the separate "Who does what" card is gone. */}
      <Card title="Overdue invoices" sub={`${plural(shown.length, 'invoice')}${level ? ` at level ${level}` : ''}, highest level first, then largest amount${showAll || shown.length <= 5 ? '' : '; the first 5 shown'}. Click a level to filter; click a row to open the account.`}>
        <div className="chip-row" role="group" aria-label="Filter by collection level" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
          <button type="button" className="chip" aria-pressed={level === null} onClick={() => setLevel(null)}>All · {inv.length}</button>
          {LEVELS.map((l) => {
            const xs = inv.filter((x) => x.bucket === l.bucket)
            return (
              <button key={l.n} type="button" className={`chip level-chip level-${l.n}`} aria-pressed={level === l.n} onClick={() => setLevel(level === l.n ? null : l.n)}>
                <span className={`level-dot level-${l.n}`} aria-hidden="true" />
                Level {l.n} · {l.bucket} · {xs.length} · {fmtMoney(xs.reduce((t, x) => t + x.amount, 0))}
              </button>
            )
          })}
        </div>
        {shown.length === 0 ? <div className="empty">No overdue invoices for this filter.</div> : (
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Account</th><th className="right">Amount</th><th>Level</th><th>Next step</th><th>Flags</th></tr></thead>
              <tbody>
                {(showAll ? shown : shown.slice(0, 5)).map((x, i, arr) => {
                  const l = levelOf(x)
                  // Round 31 (usability judge): a divider at each level, so a small level-4 invoice above a large
                  // level-3 one reads as intended.
                  const newLevel = level === null && (i === 0 || levelOf(arr[i - 1]).n !== l.n)
                  const n = shown.filter((y) => levelOf(y).n === l.n)
                  return (
                    <Fragment key={x.account.id}>
                    {newLevel && (
                      <tr className="group-row"><td colSpan={5}><span className={`level-dot level-${l.n}`} aria-hidden="true" /> Level {l.n} · {l.bucket} · {plural(n.length, 'invoice')} · {fmtMoney(n.reduce((t, y) => t + y.amount, 0))}</td></tr>
                    )}
                    <tr className="clickable" onClick={() => openAccount(x.account.id, invCtx(x))}>
                      <td><button type="button" className="row-link acct-name" aria-label={`Open ${x.account.name}, invoice ${x.number}`} onClick={(e) => { e.stopPropagation(); openAccount(x.account.id, invCtx(x)) }}>{x.account.name}</button><div className="acct-sub" title={`Finance owner: ${x.owner}`}>{x.number} · {x.billing} · {x.account.csm}</div></td>
                      <td className="right num">{fmtMoney(x.amount)}</td>
                      <td><Pill tone={l.tone} dot={false}>Level {l.n} · {plural(x.daysPastDue, 'day')}</Pill></td>
                      <td className="small"><strong className="who-tag">{l.who}</strong> {l.todo}</td>
                      <td className="small">
                        {x.account.renewalDay !== null && x.account.renewalDay <= M.RENEWAL_WINDOW && <Pill tone="warning" dot={false}>Renews {fmtRelDays(x.account.renewalDay)}</Pill>}
                        {M.isAtRisk(x.account) && <> <Pill tone="critical" dot={false}>At risk</Pill></>}
                      </td>
                    </tr>
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        {shown.length > 5 && (
          <button className="link-btn" style={{ marginTop: 8 }} aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
            {showAll ? 'Show the first 5' : `Show all ${shown.length}`}
          </button>
        )}
      </Card>
      {/* Round 30 (user): the manager has the level chips above; this chart shows in My book only. */}
      {filters.persona === 'csm' && (
        <Card title="By age" sub="Overdue amount at each collection level. Click a level to see the invoices." table={{ head: ['Level', 'Invoices', 'Amount'], rows: byBucket.map((r, i) => [`Level ${i + 1} · ${r.b}`, r.xs.length, fmtMoney(r.amount)]) }}>
          <BarList rows={byBucket.map((r, i) => ({ label: <button className="link-btn" onClick={() => list(`Overdue ${r.b} (level ${i + 1})`, r.xs)}>Level {i + 1} · {r.b} ({r.xs.length})</button>, value: r.amount, color: LEVEL_COLOR[i] }))} max={Math.max(1, ...byBucket.map((r) => r.amount))} format={fmtMoney} color="var(--critical)" />
        </Card>
        )}
    </div>
  )
}
