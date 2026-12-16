// The renewal forecast (RUBRIC C6), 2026-12-10 (user): one forecast, the CSM's call, set in the account panel with a
// reason when it is In doubt or Expected to churn, rolled up on the Renewal tab. Changes are saved in this browser only.
import { ACCOUNTS, CALLS_KEY, applyCall, isRiskyCall, type Account, type Forecast, type ForecastReason, type StoredCall } from '../data/generate.ts'
import { FORECAST_COLOR, FORECAST_ORDER, forecastRollup, forecastRows } from '../data/forecastCall.ts'
import { FORECAST_WEIGHTS_TEXT, RENEWAL_WINDOW, callText, forecastConflict } from '../data/metrics.ts'
import { useLocalState } from '../localState.ts'
import { useAppState } from '../state.tsx'
import { fmtMoney, fmtRelDays } from '../format.ts'
import { Card } from './ui.tsx'

/** The CSM's calls changed in this browser. Setting one updates the account everywhere. */
export function useForecastCalls() {
  const [calls, setCalls] = useLocalState<Record<string, StoredCall>>(CALLS_KEY, {})
  const byId = (id: string) => ACCOUNTS.find((a) => a.id === id)!
  const set = (a: Account, call: Forecast, reason: ForecastReason | null) => {
    const c = { call, reason: isRiskyCall(call) ? reason ?? a.forecastReason ?? a.seededReason ?? null : null }
    applyCall(byId(a.id), c)
    setCalls((p) => ({ ...p, [a.id]: c }))
  }
  const revert = (a: Account) => {
    applyCall(byId(a.id), undefined)
    setCalls((p) => { const n = { ...p }; delete n[a.id]; return n })
  }
  return { calls, set, revert }
}

/** One way to show a renewal's forecast: the call, and the reason when there is one. */
export function useForecastLabel() {
  useForecastCalls() // re-render when a call changes
  return (a: Account): string | null => (a.forecast ? `${callText(a)}${a.forecastReason ? ` (${a.forecastReason.toLowerCase()})` : ''}` : null)
}

/** Renewal tab: the forecast by CSM, and the renewals where the score and the call disagree. */
export function ForecastCallCard() {
  const { accounts, openAccount, openList, filters } = useAppState()
  useForecastCalls()
  const rows = forecastRows(accounts, filters.persona === 'csm')
  const drill = (title: string, xs: Account[]) =>
    openList({ noteLabel: 'Forecast', title, subtitle: 'Renewals in the window, soonest first', keepOrder: true, accounts: [...xs].sort((p, q) => p.renewalDay! - q.renewalDay!), note: (a) => `${callText(a)}${a.forecastReason ? ` · ${a.forecastReason}` : ''}` })
  const { total, byCsm } = forecastRollup(rows)
  const conflicts = rows.filter((a) => forecastConflict(a)).sort((x, y) => y.arr - x.arr)
  const team = byCsm.length > 1
  return (
    <Card
      title={filters.persona === 'csm' ? 'Your renewal forecast' : 'Renewal forecast by CSM'}
      sub={`The CSM's call on each renewal in the next ${RENEWAL_WINDOW} days, set in the account panel. Commit: the customer confirmed, or the contract already renews. Likely: on track, no blocker; move it to Commit once the customer confirms. In doubt: a real blocker, even if a checkpoint is done. Expected to churn: they signalled they are leaving. Health score says: the same renewals weighted by the share of ARR each health band kept in the last 12 months; a wide gap means the CSM knows something the score doesn't, or the reverse. CSM forecast weights the calls: ${FORECAST_WEIGHTS_TEXT}.`}
    >
      <div className="table-wrap">
        <table className="data forecast-table">
          <thead>
            <tr>
              <th>CSM</th>
              <th className="right">Renewing</th>
              <th className="right" title="Each renewal weighted by the CSM's call">CSM forecast</th>
              <th className="right" title="Each renewal weighted by its health band: the share of renewal ARR that Healthy, Watch and At risk accounts kept in the last 12 months">Health score says</th>
              {FORECAST_ORDER.map((f) => <th key={f} className="right">{f}</th>)}
              <th className="right" title="Renewals where the CSM's forecast and the facts point opposite ways: the health score, a seat cut, an open renewal blocker or a priority-1 ticket. They are listed below.">Conflicts</th>
            </tr>
          </thead>
          <tbody>
            {[...byCsm, ...(team ? [{ name: 'Team', ...total }] : [])].map((r) => {
              const xs = r.name === 'Team' ? rows : rows.filter((a) => a.csm === r.name)
              const go = () => drill(r.name === 'Team' ? 'All renewals in the forecast' : `${r.name}: renewals in the forecast`, xs)
              return (
                <tr key={r.name} className={r.name === 'Team' ? 'total-row clickable' : 'clickable'} onClick={go}>
                  <td><button type="button" className="row-link acct-name">{r.name}</button></td>
                  <td className="right num">{fmtMoney(r.renewing)}</td>
                  <td className="right num">{fmtMoney(r.riskAdjusted)}</td>
                  <td className="right num">{fmtMoney(r.byScore)}</td>
                  {FORECAST_ORDER.map((f) => <td key={f} className="right num">{r.count[f]}</td>)}
                  <td className="right num">{r.conflicts}{r.conflicts > 0 && <span className="muted"> · {fmtMoney(r.conflictArr)}</span>}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="forecast-cats" role="group" aria-label="By call">
        <span className="small muted">By call:</span>
        {FORECAST_ORDER.map((f) => {
          const xs = rows.filter((a) => a.forecast === f)
          return (
            <button key={f} type="button" className="chip" onClick={() => drill(`Forecast: ${f}`, xs)}>
              <span className="level-dot" style={{ background: FORECAST_COLOR[f] }} aria-hidden="true" />{f} · {xs.length} · {fmtMoney(xs.reduce((s, a) => s + a.arr, 0))}
            </button>
          )
        })}
      </div>
      {conflicts.length > 0 && (
        <>
          <h3 style={{ margin: '16px 0 2px' }}>Forecast conflicts with the facts ({conflicts.length})</h3>
          <div className="small muted" style={{ margin: '0 0 6px' }}>The CSM expects it to renew but health is under 50, the customer asked to cut seats, a renewal blocker is open or an urgent ticket is open within a month of renewal; or doubts it but health is 70+. Largest first: ask the CSM why.</div>
          <div className="rows">
            {conflicts.slice(0, 6).map((a) => (
              <button key={a.id} type="button" className="row row-btn" onClick={() => openAccount(a.id)} aria-label={`Open ${a.name}: ${forecastConflict(a)!.detail}`}>
                <span className="row-main">
                  <span className="acct-name">{a.name}</span>
                  <span className="row-meta">{fmtMoney(a.arr)} · {a.csm} · renews {fmtRelDays(a.renewalDay!)}</span>
                </span>
                <span className="small conflict"><strong>{forecastConflict(a)!.direction}</strong><span className="muted">{forecastConflict(a)!.detail}</span></span>
              </button>
            ))}
          </div>
        </>
      )}
    </Card>
  )
}
