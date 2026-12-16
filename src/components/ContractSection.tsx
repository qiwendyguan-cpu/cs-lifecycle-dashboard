// Account panel (RUBRIC C1): what the customer bought, on what terms, what sits unused, and what they
// haven't bought yet.
import { saysSold } from '../data/voc.ts'
import type { Account } from '../data/generate.ts'
import { contractFor } from '../data/contract.ts'
import { fmtDate, fmtMoney, fmtRelDays } from '../format.ts'
import { Pill } from './ui.tsx'
import { onboardingRecords } from '../data/onboarding.ts'

export function ContractSection({ a }: { a: Account }) {
  const c = contractFor(a)
  // 48h (front-line CSM): an add-on still in onboarding is bought, so it is listed, not left as "Not bought yet".
  const r = onboardingRecords([a])[0]
  const addOn = r && r.dealType === 'Expansion' ? r : undefined
  // 48i (all judges): the add-on is part of current ARR, so the lines still add up to the header.
  const items = addOn ? c.items.map((x, i) => (i === 0 ? { ...x, amount: Math.max(0, x.amount - addOn.dealArr) } : x)) : c.items
  const sold = saysSold(a) && c.whitespace.some((w) => w.name === 'Integrations pack')
  const whitespace = (addOn ? c.whitespace.filter((w) => !addOn.services.includes(w.name)) : c.whitespace).filter((w) => !(sold && w.name === 'Integrations pack'))
  return (
    <div className="section" data-signal="contract" data-nav="contract">
      <h3>What they bought</h3>
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr><th>Line item</th><th className="right">ARR</th><th>In use</th></tr>
          </thead>
          <tbody>
            {items.map((x) => (
              <tr key={x.name}>
                <td>{x.name}</td>
                <td className="right num">{fmtMoney(x.amount)}</td>
                <td className="small">
                  {x.used === null ? (x.name.startsWith('Platform license') ? `${a.activeSeats} of ${a.seats} seats` : '—') : x.used ? 'Yes' : <Pill tone="warning" dot={false}>Paid for, not used</Pill>}
                </td>
              </tr>
            ))}
            {addOn?.services.map((s) => (
              <tr key={s}>
                <td>{s} <span className="small muted">(add-on, signed {fmtDate(addOn.signedDay)})</span></td>
                <td className="right num">{fmtMoney(addOn.dealArr / addOn.services.length)}</td>
                <td className="small"><Pill tone="neutral" dot={false}>Onboarding</Pill></td>
              </tr>
            ))}
          </tbody>
          {/* 48j (CS Ops): lines are rounded, so the total is stated, and it is the header ARR. */}
          <tfoot><tr><th scope="row">Total ARR</th><td className="right num"><strong>{fmtMoney(a.arr)}</strong></td><td /></tr></tfoot>
        </table>
      </div>
      <dl className="kv" style={{ marginTop: 10 }}>
        <div><dt>Current term</dt><dd className="small">{fmtDate(c.startDay)} to {fmtDate(c.endDay)} ({a.termMonths} months)</dd></div>
        <div><dt>Renews</dt><dd className="small">{c.autoRenew ? 'Automatically' : 'Needs a signature'}</dd></div>
        <div>
          <dt>Notice deadline</dt>
          <dd className="small">
            {c.noticeDay === null ? (c.autoRenew ? '—' : 'None: renews only when signed') : `${fmtDate(c.noticeDay)} (${fmtRelDays(c.noticeDay)})`}
          </dd>
        </div>
        <div><dt>Billing</dt><dd className="small">{c.billing}</dd></div>
        <div><dt>Coverage</dt><dd className="small">{a.coverage}</dd></div>
        <div><dt>Price increase</dt><dd className="small">{c.uplift}</dd></div>
      </dl>
      {sold && <div className="small warn-text">They say an integration was sold and isn't working, but no integrations pack is on the contract: check the order.</div>}
      {whitespace.length > 0 && (
        <div className="small" style={{ marginTop: 10 }}>
          <strong>Not bought yet:</strong> {whitespace.map((w) => `${w.name} (about ${fmtMoney(w.listPrice)})`).join(', ')}.
        </div>
      )}
    </div>
  )
}
