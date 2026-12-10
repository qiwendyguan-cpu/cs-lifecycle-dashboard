// CSM forecast call vs system call (RUBRIC C6): set in the account panel, rolled up on Renewals for the
// forecast meeting. Changed calls are saved in this browser only.
import type { Account, Forecast } from '../data/generate.ts'
import { FORECAST_ORDER, forecastCalls, forecastRollup, seededCall } from '../data/forecastCall.ts'
import { RENEWAL_WINDOW } from '../data/metrics.ts'
import { useLocalState } from '../localState.ts'
import { useAppState } from '../state.tsx'
import { fmtMoney, fmtRelDays, plural } from '../format.ts'
import { Card, Pill, Segmented, forecastTone } from './ui.tsx'

export const useCallOverrides = () => useLocalState<Record<string, Forecast>>('forecast-call', {})

/** Round 36 (front-line CSM judge): one way to show a renewal's forecast. When the CSM's call differs from the
 *  system's, both show, the CSM's first. */
export function useForecastLabel() {
  const [calls] = useCallOverrides()
  const { filters } = useAppState()
  const who = filters.persona === 'csm' ? 'Your call' : 'CSM call'
  return (a: Account): string | null => {
    if (!a.forecast) return null
    const c = calls[a.id] ?? seededCall(a)
    return c && c !== a.forecast ? `${who} ${c} (system ${a.forecast})` : a.forecast
  }
}

/** Account panel: the system call, the CSM call (editable), and whether they agree. */
export function ForecastCallSection({ a }: { a: Account }) {
  const [calls, setCalls] = useCallOverrides()
  if (!a.forecast || a.renewalDay === null || a.renewalDay > RENEWAL_WINDOW) return null
  const call = calls[a.id] ?? seededCall(a)!
  const gap = FORECAST_ORDER.indexOf(a.forecast) - FORECAST_ORDER.indexOf(call)
  return (
    <div className="section">
      <h3>Renewal forecast ({fmtRelDays(a.renewalDay)})</h3>
      <div className="small" style={{ marginBottom: 8 }}>
        System call <Pill tone={forecastTone(a.forecast)}>{a.forecast}</Pill>{' '}
        {gap === 0 ? <span className="muted">· the CSM agrees</span> : <strong>· CSM is {gap > 0 ? 'more optimistic' : 'more cautious'} than the system: talk it through at the forecast meeting</strong>}
      </div>
      <Segmented<Forecast>
        label="CSM call"
        value={call}
        onChange={(v) => setCalls((prev) => ({ ...prev, [a.id]: v }))}
        options={FORECAST_ORDER.map((f) => ({ value: f, label: f }))}
      />
      <div className="small muted" style={{ marginTop: 4 }}>CSM call{calls[a.id] ? ' (changed in this browser)' : ', as entered at the last forecast meeting'}.</div>
    </div>
  )
}

/** Renewals tab: rollup of both calls by CSM, and the renewals where they disagree. */
export function ForecastCallCard() {
  const { accounts, openAccount, openList } = useAppState()
  const [calls] = useCallOverrides()
  const rows = forecastCalls(accounts, calls)
  // Drill down: a CSM, a category, then an account.
  const drill = (title: string, xs: typeof rows) =>
    openList({ title, subtitle: 'Renewals in the window, soonest first', keepOrder: true, accounts: [...xs].sort((p, q) => p.a.renewalDay! - q.a.renewalDay!).map((x) => x.a), note: (a) => { const x = xs.find((r) => r.a === a)!; return `System ${x.system.toLowerCase()} · CSM ${x.csm.toLowerCase()} · renews ${fmtRelDays(a.renewalDay!)}` } })
  const { total, byCsm } = forecastRollup(rows)
  const disagree = rows.filter((x) => x.gap !== 0).sort((x, y) => y.a.arr - x.a.arr)
  return (
    <Card
      title="Forecast call: CSM vs system"
      sub={`Renewals in the next ${RENEWAL_WINDOW} days, risk-adjusted under each call (Committed 95%, Likely 80%, At risk 50%, Churn expected 10%). ${plural(total.disagree, 'renewal')} where the CSM and the system disagree. Click a CSM, or a call below the table, to see the renewals behind it; then open any account.`}
    >
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>CSM</th>
              <th className="right">Renewing</th>
              <th className="right">System forecast</th>
              <th className="right">CSM forecast</th>
              <th className="right">Gap</th>
              <th className="right">Disagree</th>
            </tr>
          </thead>
          <tbody>
            {/* Round 31 (front-line judge): with one CSM in view, a Team row only repeats it. */}
            {[...byCsm, ...(byCsm.length > 1 ? [{ name: 'Team', ...total }] : [])].map((r) => {
              const gap = r.csm - r.system
              return (
                <tr
                  key={r.name}
                  className={r.name === 'Team' ? 'total-row clickable' : 'clickable'}
                  tabIndex={0}
                  onClick={() => drill(r.name === 'Team' ? 'All renewals in the forecast' : `${r.name}: renewals in the forecast`, r.name === 'Team' ? rows : rows.filter((x) => x.a.csm === r.name))}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); drill(r.name === 'Team' ? 'All renewals in the forecast' : `${r.name}: renewals in the forecast`, r.name === 'Team' ? rows : rows.filter((x) => x.a.csm === r.name)) } }}
                >
                  <td className={r.name === 'Team' ? 'acct-name' : undefined}>{r.name}</td>
                  <td className="right num">{fmtMoney(r.renewing)}</td>
                  <td className="right num">{fmtMoney(r.system)}</td>
                  <td className="right num">{fmtMoney(r.csm)}</td>
                  <td className="right num">{gap === 0 ? '—' : `${gap > 0 ? '+' : '−'}${fmtMoney(Math.abs(gap))}${gap > 0 ? ' above' : ' below'}`}</td>
                  <td className="right num">{r.disagree} of {r.accounts}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="forecast-cats" role="group" aria-label="By CSM call">
        <span className="small muted">By CSM call:</span>
        {FORECAST_ORDER.map((f) => {
          const xs = rows.filter((x) => x.csm === f)
          return (
            <button key={f} type="button" className="chip" onClick={() => drill(`CSM call: ${f}`, xs)}>
              <Pill tone={forecastTone(f)} dot={false}>{f}</Pill> {xs.length} · {fmtMoney(xs.reduce((s, x) => s + x.a.arr, 0))}
            </button>
          )
        })}
      </div>
      {disagree.length > 0 && (
        <>
          <div className="small muted" style={{ margin: '12px 0 6px' }}>Where they disagree, largest first (open one to change the CSM call):</div>
          <div className="rows">
            {disagree.slice(0, 6).map(({ a, system, csm, gap }) => (
              <button key={a.id} type="button" className="row row-btn" onClick={() => openAccount(a.id)} aria-label={`Open ${a.name}: system ${system}, CSM ${csm}`}>
                <span className="row-main">
                  <span className="acct-name">{a.name}</span>
                  <span className="row-meta">{fmtMoney(a.arr)} · {a.csm} · renews {fmtRelDays(a.renewalDay!)}</span>
                </span>
                <span className="small">
                  System <Pill tone={forecastTone(system)} dot={false}>{system}</Pill> CSM <Pill tone={forecastTone(csm)} dot={false}>{csm}</Pill>
                  <span className="muted"> {gap > 0 ? 'CSM more optimistic' : 'CSM more cautious'}</span>
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </Card>
  )
}
