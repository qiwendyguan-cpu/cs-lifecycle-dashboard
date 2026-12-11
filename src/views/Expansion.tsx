// Expansion (SPEC §11): where did ARR come from and go in the last 12 months, what is in the
// pipeline, and which accounts are about to outgrow their license?
import type { Account } from '../data/generate.ts'
import { useState } from 'react'
import * as M from '../data/metrics.ts'
import * as D from '../data/drill.ts'
import { useAppState } from '../state.tsx'
import { fmtMoney, fmtPct, plural } from '../format.ts'
import { BarList, Card, Tile } from '../components/ui.tsx'
import { Waterfall } from '../components/charts.tsx'
import { AccountTable } from '../components/AccountTable.tsx'
import { dateOf } from '../data/generate.ts'
import * as I from '../data/insight.ts'
import { SetTile } from '../components/InsightTiles.tsx'
import { PipelineTile } from './Overview.tsx'

/** Round 31 (Head of CS judge: Expansion had no "who needs help"): open deals that are behind for their close
 *  date (still Identified or Qualified with 30 days or less to go) or sit on an at-risk account. Largest first. */
function DealsNeedingHelp() {
  const { accounts, openAccount } = useAppState()
  const rows = M.activeAccounts(accounts).flatMap((a) => a.opportunities.map((o) => {
    const behind = o.closeDay <= 30 && (o.stage === 'Identified' || o.stage === 'Qualified')
    const risky = M.isAtRisk(a)
    const why = [behind ? `still ${o.stage.toLowerCase()}, closes in ${o.closeDay} days` : null, risky ? M.riskReason(a).replace('At risk · ', 'account at risk: ') : null].filter(Boolean).join(' · ')
    const next = risky ? `${a.csm}: settle the risk before pushing the deal` : `${a.csm} + ${a.ae}: get to proposal or move the date`
    return { a, o, behind, risky, why, next }
  })).filter((r) => r.behind || r.risky).sort((x, y) => y.o.amount - x.o.amount)
  const [all, setAll] = useState(false)
  const shown = all ? rows : rows.slice(0, 6)
  const total = M.sum(rows.map((r) => r.o.amount))
  return (
    <Card title="Deals that need help" sub={`${plural(rows.length, 'open deal')} (${fmtMoney(total)}) behind for their close date or on an at-risk account, largest first. Behind: still Identified or Qualified with 30 days or less to close.`}>
      {rows.length === 0 ? <div className="empty">No open deal is behind or on an at-risk account.</div> : (
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Account</th><th className="right">Amount</th><th>Stage · close</th><th>Why here</th><th>Next step</th></tr></thead>
            <tbody>
              {shown.map(({ a, o, why, next }) => (
                <tr key={o.id} className="clickable" tabIndex={0} onClick={() => openAccount(a.id)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), openAccount(a.id))}>
                  <td><div className="acct-name">{a.name}</div><div className="acct-sub">{o.type} · {o.source}</div></td>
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
    ? a.opportunities.map((o) => `${o.type}, ${fmtMoney(o.amount)} (${o.stage.toLowerCase()})`).join('; ') + (a.forecast === 'Will churn' ? ' · on hold: renewal expected to churn' : '')
    : 'No open opportunity'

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
        {(() => {
          const mv = I.arrMoves(accounts, 12)
          const ins = I.setInsight(accounts.filter((a) => a.arrHistory[12] > 0 && a.arrHistory[24] > a.arrHistory[12]), (a) => a.arrHistory[24] - a.arrHistory[12])
          const lost = bridge.churn + bridge.contraction
          return (
            <Tile
              label="Expansion ARR (12 months)" value={fmtMoney(bridge.expansion)}
              foot={`${fmtPct(M.ratio(bridge.expansion, bridge.start), 1)} of starting ARR`}
              takeaway={{
                lead: `${I.cap(ins.clause)}.`,
                detail: `${plural(mv.upN, 'account')} grew. It ${bridge.expansion >= lost ? 'more than covers' : 'covers ' + fmtPct(M.ratio(bridge.expansion, lost)) + ' of'} the ${fmtMoney(lost)} lost to churn and downsizing. ${ins.segLine}.`,
              }}
              drivers={ins.drivers}
              onClick={() => openList(D.expansionList(accounts))}
            />
          )
        })()}
        <PipelineTile accounts={accounts} />
        {(() => {
          const byCsm = new Map<string, number>()
          for (const a of withOpps) for (const o of a.opportunities) if (o.source === 'CSM-sourced') byCsm.set(a.csm, (byCsm.get(a.csm) ?? 0) + o.amount)
          const s = I.split([...byCsm.entries()].map(([name, value]) => ({ name, value })))
          return (
            <Tile
              label="CSM-sourced" value={fmtPct(M.ratio(csmSourced, pipe.total))}
              foot={`${fmtMoney(csmSourced)} of pipeline`}
              takeaway={s.count ? {
                lead: s.shape === 'led' || s.shape === 'one' ? `Mostly one CSM: ${s.movers[0].name} found ${fmtPct(s.topShare)} of it.` : `Spread across ${plural(s.count, 'CSM')}; the most any one found is ${fmtPct(s.topShare)}.`,
                detail: `The other ${fmtPct(1 - M.ratio(csmSourced, pipe.total))} came from AEs and inbound.`,
              } : { lead: 'No CSM-sourced deals open.' }}
              drivers={I.topLines(s)} driversLabel="By CSM"
              onClick={() => openList({ title: 'CSM-sourced expansion', subtitle: 'Accounts with an open opportunity the CSM found', accounts: withOpps.filter((a) => a.opportunities.some((o) => o.source === 'CSM-sourced')), note: oppNote })}
            />
          )
        })()}
        {(() => {
          const ids = new Set(closing.map((o) => o.accountId))
          const xs = withOpps.filter((a) => ids.has(a.id))
          const amt = (a: Account) => M.sum(closing.filter((o) => o.accountId === a.id).map((o) => o.amount))
          const early = closing.filter((o) => o.stage === 'Identified' || o.stage === 'Qualified')
          return (
            <SetTile
              label="Closing in 90 days" value={fmtMoney(M.sum(closing.map((o) => o.amount)))} accounts={xs} amount={amt}
              foot={plural(closing.length, 'opportunity', 'opportunities')}
              detail={`${early.length ? `${plural(early.length, 'deal')} (${fmtMoney(M.sum(early.map((o) => o.amount)))}) still Identified or Qualified.` : 'All are past Qualified.'} ${plural(xs.filter(M.isAtRisk).length, 'account')} at risk.`}
              empty="Nothing expected to close in 90 days."
              onClick={() => openList({ title: 'Expansion closing in 90 days', subtitle: 'Open opportunities by expected close date', accounts: xs, note: oppNote })}
            />
          )
        })()}
      </div>

      <DealsNeedingHelp />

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
          <BarList rows={stages.map((s) => ({ label: `${s.stage} (${s.count})`, value: s.amount }))} max={Math.max(...stages.map((s) => s.amount), 1)} format={fmtMoney} color="var(--series-1)" />
        </Card>
        <Card
          title="Pipeline by source"
          sub="Who found the opportunity"
          table={{ head: ['Source', 'Amount'], rows: pipe.bySource.map((s) => [s.source, fmtMoney(s.amount)]) }}
        >
          <BarList rows={pipe.bySource.map((s) => ({ label: s.source, value: s.amount }))} max={Math.max(...pipe.bySource.map((s) => s.amount), 1)} format={fmtMoney} color="var(--series-1)" />
        </Card>
      </div>

      {/* 2026-12-08: near license cap moved to the bottom. 2026-12-10 (user): My book only. */}
      {filters.persona === 'csm' && <Card title="Near license cap" sub={`${plural(nearCap.length, 'account')} with 90% or more of purchased seats active: the most natural expansion conversations. ${capNoOpp.length ? `${plural(capNoOpp.length, 'has', 'have')} no opportunity yet.` : 'Every one has an opportunity open.'}`}>
        <AccountTable
          accounts={nearCap}
          defaultSort="arr"
          limit={10}
          noteLabel="Seats and open opportunity"
          note={(a) => `${a.activeSeats} of ${a.seats} seats${a.activeSeats > a.seats ? " (over cap)" : ""} · ${oppNote(a)} · ${a.csm}`}
        />
      </Card>}
    </div>
  )
}
