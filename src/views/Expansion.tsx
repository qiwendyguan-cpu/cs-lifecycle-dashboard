// Expansion (SPEC §11): where did ARR come from and go in the last 12 months, what is in the
// pipeline, and which accounts are about to outgrow their license?
import type { Account } from '../data/generate.ts'
import { useState } from 'react'
import * as M from '../data/metrics.ts'
import * as D from '../data/drill.ts'
import { useAppState } from '../state.tsx'
import { fmtRelDays, fmtMoney, fmtPct, plural } from '../format.ts'
import { BarList, Card, Tile } from '../components/ui.tsx'
import { Waterfall } from '../components/charts.tsx'
import { AccountTable } from '../components/AccountTable.tsx'
import { whyAtRisk } from '../data/riskReason.ts'
import { REQUESTS, requestsFor } from '../data/requests.ts'
import { dateOf, isRiskyCall } from '../data/generate.ts'

/** Round 31 (Head of CS judge: Expansion had no "who needs help"): open deals that are behind for their close
 *  date (still Identified or Qualified with 30 days or less to go) or sit on an at-risk account. Largest first. */
function DealsNeedingHelp() {
  const { accounts, signals, openAccount, filters } = useAppState()
  const rows = M.activeAccounts(accounts).flatMap((a) => a.opportunities.map((o) => {
    const behind = o.closeDay <= 30 && (o.stage === 'Identified' || o.stage === 'Qualified')
    const doubt = isRiskyCall(a.forecast) && a.renewalDay !== null, cut = a.seatReductionRequested
    const sore = o.closeDay <= 60 && signals.some((s) => s.accountId === a.id && s.type === 'Detractor' && s.status === 'Open' && s.dueDay <= -14)
    const blocked = o.closeDay <= 60 && requestsFor(a).some((x) => x.blocker && !REQUESTS.find((d) => d.id === x.requestId)!.status.startsWith('Shipped')), risky = M.isAtRisk(a) || doubt || cut || sore || blocked // round 76 (CS Ops judge)
    const why = [behind ? `Still ${o.stage.toLowerCase()}, closes in ${o.closeDay} days` : null, M.isAtRisk(a) ? M.riskReason(a).replace('At risk · ', 'Account at risk: ') : null, doubt ? `Renewal called ${a.forecast}` : null, cut ? 'Asked to cut seats' : null, sore ? 'Detractor not answered' : null, blocked ? 'Open renewal blocker' : null].filter(Boolean).join(' · ')
    const who = filters.persona === 'csm' ? 'You' : a.csm // round 62: My book says "you"
    const next = risky ? `${who}: ${doubt ? (a.forecast === 'Expected to churn' ? 'agree a save plan first' : 'settle the renewal first') : cut ? 'agree the seat count first' : sore ? 'answer the survey complaint first' : blocked ? 'get a date for the blocker first' : M.isAtRisk(a) ? `${{ 'Low usage': 'get more seats in use', 'Champion left': 'meet the new champion', 'Open P1 ticket': 'get a fix date for the ticket', 'Late payment': 'settle the invoice', 'Sale promises late': 'close the late promises' }[whyAtRisk(a).label] ?? 'plan the recovery'} first` : 'settle the risk first'}` : `${who} + ${a.ae}: get to proposal or move the date`
    return { a, o, behind, risky, why, next }
  })).filter((r) => r.behind || r.risky).sort((x, y) => y.o.amount - x.o.amount)
  const [all, setAll] = useState(false)
  const shown = all ? rows : rows.slice(0, 6)
  const total = M.sum(rows.map((r) => r.o.amount))
  return (
    <Card title="Deals that need help" sub={`${plural(rows.length, 'open deal')} (${fmtMoney(total)}) behind for their close date, on an at-risk account, with a doubtful renewal, a seat cut requested, an unanswered detractor or an open renewal blocker, largest first. Behind: still Identified or Qualified with 30 days or less to close.`}>
      {rows.length === 0 ? <div className="empty">No open deal is behind, at risk or tied to a doubtful renewal.</div> : (
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Account</th><th className="right">Amount</th><th>Stage · close</th><th>Risk</th><th>Next step</th></tr></thead>
            <tbody>
              {shown.map(({ a, o, why, next }) => (
                <tr key={o.id} className="clickable" onClick={() => openAccount(a.id)}>
                  <td><button type="button" className="row-link acct-name">{a.name}</button><div className="acct-sub">{o.type} · {o.source}</div></td>
                  <td className="right num">{fmtMoney(o.amount)}</td>
                  <td className="small">{o.stage} · {dateOf(o.closeDay).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</td>
                  <td className="small">{why}</td>
                  <td className="small">{next}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > 6 && <button className="link-btn" style={{ marginTop: 8 }} aria-expanded={all} onClick={() => setAll((x) => !x)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button>}
    </Card>
  )
}

const oppNote = (a: Account) =>
  a.opportunities.length
    ? a.opportunities.map((o) => `${o.type}, ${fmtMoney(o.amount)} (${o.stage.toLowerCase()})`).join('; ') + (a.forecast === 'Expected to churn' ? ' · on hold: renewal expected to churn' : '')
    : 'No open opportunity'

const dealSum = (a: Account, csm = false) => a.opportunities.filter((o) => !csm || o.source === 'CSM-sourced').reduce((s, o) => s + o.amount, 0)

export function ExpansionView() {
  const { accounts, openList, filters } = useAppState()
  const bridge = M.arrBridge(accounts)
  const pipe = M.expansionPipeline(accounts)
  const stages = M.pipelineByStage(accounts)
  const live = M.activeAccounts(accounts)
  const withOpps = live.filter((a) => a.opportunities.length)
  const nearCap = M.nearLicenseCap(accounts)
  const capNoOpp = nearCap.filter((a) => !a.opportunities.length)
  const closing = withOpps.flatMap((a) => a.opportunities).filter((o) => o.closeDay >= 0 && o.closeDay <= 90)
  const csmSourced = pipe.bySource.find((s) => s.source === 'CSM-sourced')?.amount ?? 0

  return (
    <div className="stack">
      <div className="tiles">
        <Tile label="Expansion ARR (12 months)" value={fmtMoney(bridge.expansion)} foot={`${fmtPct(M.ratio(bridge.expansion, bridge.start), 1)} of starting ARR`} onClick={() => openList(D.expansionList(accounts))} />
        <Tile
          label="Expansion pipeline"
          value={fmtMoney(pipe.total)}
          foot={`${plural(pipe.count, "open deal")} on ${plural(withOpps.length, 'account')}`}
          onClick={() => openList({ total: `${fmtMoney(withOpps.reduce((t, a) => t + a.opportunities.reduce((s, o) => s + o.amount, 0), 0))} in open deals`, noteLabel: 'Open deals', title: 'Accounts with open expansion', subtitle: 'Largest deal first', keepOrder: true, accounts: [...withOpps].sort((x, y) => dealSum(y) - dealSum(x)), note: oppNote })}
        />
        <Tile label="CSM-sourced" value={fmtPct(M.ratio(csmSourced, pipe.total))} foot={`${fmtMoney(csmSourced)} of pipeline`} onClick={() => openList({ total: `${fmtMoney(csmSourced)} in CSM-sourced deals`, noteLabel: 'CSM-sourced deals', title: 'CSM-sourced expansion', subtitle: 'Accounts with an open opportunity the CSM found, largest deal first', keepOrder: true, accounts: withOpps.filter((a) => a.opportunities.some((o) => o.source === 'CSM-sourced')).sort((x, y) => dealSum(y, true) - dealSum(x, true)), note: (a) => a.opportunities.filter((o) => o.source === 'CSM-sourced').map((o) => `${o.type} ${fmtMoney(o.amount)}, ${o.stage.toLowerCase()}`).join(' · ') })} />
        <Tile
          label="Closing in 90 days"
          value={fmtMoney(M.sum(closing.map((o) => o.amount)))}
          foot={`${plural(closing.length, 'opportunity', 'opportunities')} · ${fmtMoney(M.sum(closing.filter((o) => o.stage === 'Identified').map((o) => o.amount)))} still Identified`}
          onClick={() => openList({ total: `${fmtMoney(closing.reduce((t, o) => t + o.amount, 0))} in deals closing`, noteLabel: 'Open deals', title: 'Expansion closing in 90 days', subtitle: 'Largest deal first', keepOrder: true, accounts: [...new Set([...closing].sort((x, y) => y.amount - x.amount).map((o) => o.accountId))].map((id) => live.find((a) => a.id === id)!).filter(Boolean), note: (a) => closing.filter((o) => o.accountId === a.id).sort((x, y) => x.closeDay - y.closeDay).map((o) => `${o.type} ${fmtMoney(o.amount)}, ${o.stage.toLowerCase()}, closes ${fmtRelDays(o.closeDay)}`).join(' · ') })}
        />
      </div>

      {filters.persona === 'csm' && <DealsNeedingHelp />}

      <Card
        title="ARR bridge, last 12 months"
        sub="Starting ARR, plus new logos and expansion, minus contraction and churn. Each step is rounded, so shown steps can differ from the total by $0.1M."
        table={{
          head: ['Step', 'ARR'],
          rows: [
            ['ARR 12 months ago', fmtMoney(bridge.start)],
            ['New logos', `+${fmtMoney(bridge.newLogo)}`],
            ['Expansion', `+${fmtMoney(bridge.expansion)}`],
            ['Contraction', `−${fmtMoney(bridge.contraction)}`],
            ['Churn', `−${fmtMoney(bridge.churn)}`],
            ['ARR now', fmtMoney(bridge.end)],
          ],
        }}
      >
        <Waterfall
          format={fmtMoney}
          steps={[
            { label: '12 months ago', value: bridge.start, kind: 'total' },
            { label: 'New logos', value: bridge.newLogo, kind: 'up' },
            { label: 'Expansion', value: bridge.expansion, kind: 'up' },
            { label: 'Contraction', value: bridge.contraction, kind: 'down' },
            { label: 'Churn', value: bridge.churn, kind: 'down' },
            { label: 'Now', value: bridge.end, kind: 'total' },
          ]}
        />
      </Card>

      <div className="grid grid-2">
        <Card
          title="Pipeline by stage"
          sub="Open expansion opportunities on active accounts"
          table={{ head: ['Stage', 'Opportunities', 'Amount'], rows: stages.map((s) => [s.stage, s.count, fmtMoney(s.amount)]) }}
        >
          <BarList rows={stages.map((s) => ({ label: <button type="button" className="link-btn" onClick={() => openList({ noteLabel: 'Open deals', title: `Pipeline: ${s.stage}`, total: fmtMoney(s.amount), accounts: withOpps.filter((a) => a.opportunities.some((o) => o.stage === s.stage)), note: oppNote })}>{`${s.stage} (${s.count})`}</button>, value: s.amount }))} max={Math.max(...stages.map((s) => s.amount), 1)} format={fmtMoney} color="var(--series-1)" />
        </Card>
        <Card
          title="Pipeline by source"
          sub="Who found the opportunity"
          table={{ head: ['Source', 'Amount'], rows: pipe.bySource.map((s) => [s.source, fmtMoney(s.amount)]) }}
        >
          <BarList rows={pipe.bySource.map((s) => ({ label: <button type="button" className="link-btn" onClick={() => openList({ noteLabel: 'Open deals', title: `Pipeline: ${s.source}`, total: fmtMoney(s.amount), accounts: withOpps.filter((a) => a.opportunities.some((o) => o.source === s.source)), note: oppNote })}>{s.source}</button>, value: s.amount }))} max={Math.max(...pipe.bySource.map((s) => s.amount), 1)} format={fmtMoney} color="var(--series-1)" />
        </Card>
      </div>

      {/* 2026-12-08: near license cap moved to the bottom. 2026-12-10 (user): My book only. */}
      {filters.persona === 'csm' && <Card title="Near or over license cap" sub={`${plural(nearCap.length, 'account')} with 90% or more of purchased seats active: the most natural expansion conversations. ${capNoOpp.length ? `${plural(capNoOpp.length, 'has', 'have')} no opportunity yet.` : 'Every one has an opportunity open.'}`}>
        <AccountTable
          accounts={nearCap}
          defaultSort="arr"
          limit={10}
          noteLabel="Seats and open opportunity"
          note={(a) => `${a.activeSeats} of ${a.seats} seats${a.activeSeats > a.seats ? " (over cap)" : ""} · ${oppNote(a)}`}
        />
      </Card>}

      {/* 2026-12-15 (user): last on the manager view; My book keeps it at the top. */}
      {filters.persona !== 'csm' && <DealsNeedingHelp />}
    </div>
  )
}
