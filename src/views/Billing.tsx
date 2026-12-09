// Billing and collections: overdue invoices by age. Finance owns the outreach; the CS manager
// needs to see it, especially where an overdue invoice meets a renewal or a risky account.
import { BUCKETS, overdueInvoices, type Invoice } from '../data/invoices.ts'
import * as M from '../data/metrics.ts'
import { useAppState } from '../state.tsx'
import { fmtMoney, fmtRelDays, plural } from '../format.ts'
import { BarList, Card, Pill, Tile } from '../components/ui.tsx'
import { useState } from 'react'

export function BillingView() {
  const { accounts, openAccount, openList } = useAppState()
  const inv = overdueInvoices(accounts)
  const [showAll, setShowAll] = useState(false)
  const total = inv.reduce((s, x) => s + x.amount, 0)
  const csm = inv.filter((x) => x.csmNeeded)
  const atRenewal = inv.filter((x) => x.account.renewalDay !== null && x.account.renewalDay <= M.RENEWAL_WINDOW)
  // Kept apart from atRenewal so the two tiles never count the same invoice twice.
  const risky = inv.filter((x) => M.isAtRisk(x.account) && !atRenewal.includes(x))
  const riskyRenewing = atRenewal.filter((x) => M.isAtRisk(x.account)).length
  const invCtx = (x: Invoice) => `Overdue invoice ${x.number} · ${fmtMoney(x.amount)} · ${x.daysPastDue} days late · ${x.stage} (Finance: ${x.owner})`
  const list = (title: string, xs: Invoice[]) => openList({ title, keepOrder: true, accounts: xs.map((x) => x.account), note: (a) => { const x = xs.find((i) => i.account === a)!; return `${x.number} · ${fmtMoney(x.amount)} · ${x.daysPastDue} days late · ${x.stage}` } })
  const byBucket = BUCKETS.map((b) => { const xs = inv.filter((x) => x.bucket === b); return { b, xs, amount: xs.reduce((s, x) => s + x.amount, 0) } })
  return (
    <div className="stack">
      <div className="tiles">
        <Tile label="Overdue" value={fmtMoney(total)} foot={`${plural(inv.length, 'invoice')}, oldest first`} onClick={() => list('Overdue invoices', inv)} />
        <Tile label="Needs the CSM" value={csm.length} foot={`${fmtMoney(csm.reduce((s, x) => s + x.amount, 0))} · over 30 days, Finance has asked for help`} danger={csm.length > 0} onClick={() => list('Over 30 days: CSM help needed', csm)} />
        <Tile label="Owed by accounts renewing soon" value={fmtMoney(atRenewal.reduce((s, x) => s + x.amount, 0))} foot={`${plural(atRenewal.length, 'invoice')} on accounts renewing in 120 days (${riskyRenewing} of them at risk): settle before the renewal call`} onClick={() => list('Overdue and renewing in 120 days', atRenewal)} />
        <Tile label="Owed by at-risk accounts, renewal later" value={fmtMoney(risky.reduce((s, x) => s + x.amount, 0))} foot={`${plural(risky.length, 'invoice')} not in the renewing-soon tile. Late payment on an at-risk account often means they are leaving`} onClick={() => list('Overdue, at risk, renewal more than 120 days out', risky)} />
      </div>
      <Card title="Overdue invoices" sub={`${plural(inv.length, 'invoice')}, oldest first${showAll ? '' : '; the 5 oldest shown'}. Click a row to open the account.`}>
        {inv.length === 0 ? <div className="empty">No overdue invoices for this filter.</div> : (
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Account</th><th>Invoice</th><th className="right">Amount</th><th>Late</th><th>Finance owner · status</th><th>Also</th></tr></thead>
              <tbody>
                {(showAll ? inv : inv.slice(0, 5)).map((x) => (
                  <tr key={x.account.id} className="clickable" onClick={() => openAccount(x.account.id, invCtx(x))}>
                    <td><button type="button" className="row-link acct-name" aria-label={`Open ${x.account.name}, invoice ${x.number}`} onClick={(e) => { e.stopPropagation(); openAccount(x.account.id, invCtx(x)) }}>{x.account.name}</button><div className="acct-sub">{x.account.csm}</div></td>
                    <td className="small">{x.number}</td>
                    <td className="right num">{fmtMoney(x.amount)}</td>
                    <td><Pill tone={x.daysPastDue > 60 ? 'critical' : x.daysPastDue > 30 ? 'serious' : 'warning'}>{x.daysPastDue} days</Pill></td>
                    <td className="small">{x.owner} · {x.stage}</td>
                    <td className="small">
                      {[x.account.renewalDay !== null && x.account.renewalDay <= M.RENEWAL_WINDOW ? `renews ${fmtRelDays(x.account.renewalDay)}` : null, M.isAtRisk(x.account) ? 'at risk' : null].filter(Boolean).join(' · ') || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {inv.length > 5 && (
          <button className="link-btn" style={{ marginTop: 8 }} aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
            {showAll ? 'Show the 5 oldest' : `Show all ${inv.length}`}
          </button>
        )}
      </Card>
      <div className="grid grid-2">
        <Card title="By age" sub="Overdue amount by days past due. Click an age to see the invoices." table={{ head: ['Age', 'Invoices', 'Amount'], rows: byBucket.map((r) => [r.b, r.xs.length, fmtMoney(r.amount)]) }}>
          <BarList rows={byBucket.map((r) => ({ label: <button className="link-btn" onClick={() => list(`Overdue ${r.b}`, r.xs)}>{r.b} ({r.xs.length})</button>, value: r.amount }))} max={Math.max(1, ...byBucket.map((r) => r.amount))} format={fmtMoney} color="var(--series-2)" />
        </Card>
        <Card title="Who does what" sub="Finance owns collections. The CSM steps in when it touches the relationship.">
          <details><summary className="link-btn">Show the steps by age</summary>
          <ol className="process" style={{ gridTemplateColumns: '1fr' }}>
            <li><b>1–14 days · Finance</b><span>Automated reminder from billing.</span></li>
            <li><b>15–30 days · Finance</b><span>Second reminder; Finance checks the PO and billing contact are right.</span></li>
            <li><b>31–60 days · Finance + CSM</b><span>Finance calls accounts payable; the CSM asks the champion whether something is wrong (budget, dispute, or a sign of churn). Raises a Late payment signal.</span></li>
            <li><b>60+ days · Finance, CSM and AE</b><span>Escalation; holds on new orders and expansion until settled.</span></li>
          </ol>
          </details>
        </Card>
      </div>
    </div>
  )
}
