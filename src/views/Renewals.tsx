// Renewals (SPEC §9, §11): are we keeping revenue, what is coming up, are the renewal
// checkpoints happening on time, and why do customers leave?
import { useState } from 'react'
import { AS_OF, isRiskyCall, type Account, type Checkpoint, type Forecast } from '../data/generate.ts'
import { outstandingCheckpoint, passedCheckpoint } from '../data/generate.ts'
import * as M from '../data/metrics.ts'
import * as D from '../data/drill.ts'
import { ACCOUNT_BY_ID, useAppState } from '../state.tsx'
import { accountRows, useWorkItems } from '../components/WorkQueue.tsx'
import { fmtMoney, fmtPct, fmtRelDays, plural } from '../format.ts'
import { BarList, Card, Pill, Tile, type Tone } from '../components/ui.tsx'
import { StackedBars } from '../components/charts.tsx'
import { AccountTable } from '../components/AccountTable.tsx'
import { ForecastCallCard, useForecastCalls, useForecastLabel } from '../components/ForecastCall.tsx'
import { FORECAST_COLOR, FORECAST_ORDER } from '../data/forecastCall.ts'
import { RetentionCutsCard } from '../components/ScaledCs.tsx'
import { useLocalVersion } from '../localState.ts'
import { dueIn, ownSteps, planFor } from '../components/plan.ts'
import { noPlanText } from '../components/managerList.ts'
import { dueWords } from '../components/NextStep.tsx'
import { contractFor } from '../data/contract.ts'


// 2026-12-14 (user): renewals by month are stacked by the CSM's forecast (it was the health band since round 29), the
// same four bands as the forecast by CSM.
type Band = Forecast
const BANDS = FORECAST_ORDER.map((key) => ({ key, color: FORECAST_COLOR[key] }))
/** Day offset of the 1st of the i-th calendar month from the as-of date (a 1st). */
const calDate = (i: number) => new Date(AS_OF.getFullYear(), AS_OF.getMonth() + i, 1)
const calDay = (i: number) => Math.round((calDate(i).getTime() - new Date(AS_OF.getFullYear(), AS_OF.getMonth(), 1).getTime()) / 86400000)

/** Median for private B2B SaaS companies (SaaS Capital, 2025). Sources are listed on the About tab. */
const BENCHMARK = M.RETENTION_BENCHMARK
const CP_TONE: Record<Checkpoint['status'], Tone> = { Done: 'good', 'Done late': 'neutral', Missed: 'warning', 'Due soon': 'neutral', Upcoming: 'neutral' }
const CP_SHORT: Record<Checkpoint['status'], string> = { Done: 'Done', 'Done late': 'Done late', Missed: 'Missed', 'Due soon': 'Due soon', Upcoming: 'Upcoming' }
const CP_NAME: Record<Checkpoint['t'], string> = { 120: 'Value review', 90: 'Exec sponsor', 60: 'Proposal', 30: 'Signature' }

export function RenewalsView() {
  const { accounts, openList, filters } = useAppState()
  // 2026-12-10 (user): at risk is the health score alone (M.isAtRisk); the CSM's call is the forecast, shown beside it.
  const mine = filters.persona === 'csm'
  useForecastCalls() // re-render when a call changes
  const forecastLabel = useForecastLabel()
  const riskyHere = M.isAtRisk
  const fc = M.renewalForecast(accounts, 120)
  const upcoming = M.activeAccounts(accounts).filter((a) => a.renewalDay !== null && a.renewalDay <= 120 && a.forecast)
  // Account count in each month's label, so the bars show both ARR and how many accounts.
  // Round 30 (user): calendar months that start on the 1st (AS_OF is the 1st), labelled from the 1st.
  const byMonth = [0, 1, 2, 3].map((i) => {
    const from = calDay(i), to = calDay(i + 1)
    const xs = upcoming.filter((a) => a.renewalDay! >= from && a.renewalDay! < to)
    const sumBand = (b: Band) => M.totalArr(xs.filter((a) => a.forecast === b))
    const start = calDate(i)
    const month = start.toLocaleString('en-US', { month: 'short', year: 'numeric' })
    // Round 31 (front-line judge): calendar months read as "Dec", not "Dec 1".
    return { month, xs, accounts: xs.length, label: start.toLocaleString('en-US', { month: 'short' }), riskAdj: xs.reduce((s, a) => s + a.arr * (a.forecast ? M.FORECAST_WEIGHT[a.forecast] : 1), 0), largest: [...xs].sort((p, q) => q.arr - p.arr)[0], notices: xs.filter((a) => { const n = M.noticeDayOf(a); return n !== null && n >= 0 }).length, total: M.totalArr(xs), ...(Object.fromEntries(FORECAST_ORDER.map((f) => [f, sumBand(f)])) as Record<Forecast, number>) }
  })
  const [band, setBand] = useState<Band | null>(null)
  const shownBands = band ? BANDS.filter((b) => b.key === band) : BANDS
  const listBand = (r: (typeof byMonth)[number], b: Band | null) =>
    openList({
      title: `Renewing in ${r.month}${b ? `: ${b}` : ''}`,
      subtitle: 'Largest ARR first',
      accounts: r.xs.filter((a) => !b || a.forecast === b).sort((x, y) => y.arr - x.arr),
    })
  const toWork = M.activeAccounts(accounts).filter((a) => M.renewalToWork(a))
  // Round 33 (front-line judge: $853K vs $714K): in My book the risk-adjusted base is the same renewals-to-work list.
  const radj = mine ? { renewing: M.totalArr(toWork), riskAdjusted: toWork.reduce((s, a) => s + a.arr * (a.forecast ? M.FORECAST_WEIGHT[a.forecast] : 1), 0) } : fc
  const due30 = upcoming.filter((a) => a.renewalDay! <= 30)
  // Round 43 (usability judge): a notice deadline inside 30 days is as pressing as a renewal date, so the tile names them.
  const noticeSoon = upcoming.filter((a) => { const n = M.noticeDayOf(a); return n !== null && n >= 0 && n <= 30 && a.renewalDay! > 30 }).length
  const { open: workOpen, parked, played } = useWorkItems(undefined, true), work = [...workOpen, ...parked] // a renewal with a plan is still work: the same count as the list's filter (round 87)
  const covered = mine ? new Set(work.filter((i) => i.kind === 'Renewal' && i.owner !== filters.csm).map((i) => i.owner)) : new Set<string>()
  const kr = M.retentionAt(accounts, 24)
  const renewalWork = work.filter((i) => i.kind === 'Renewal')
  const nextSteps = renewalWork.filter((i) => i.id.startsWith('task:')).length
  const cpWork = renewalWork.filter((i) => i.id.startsWith('cp:')).length
  // Round 28b fix: this list keeps the renewal-window definition Overview uses (same count everywhere). At-risk accounts
  // that renew later but must be decided sooner (notice deadline within 90 days) are named in the subtitle and lead
  // the Notice deadlines list below (Head of CS and front-line CSM judges).
  // Round 37 (usability judge): in My book every card on this tab uses the same renewals-to-work base as the tiles.
  const atRiskRenewals = (mine ? toWork : upcoming).filter(riskyHere).sort((a, b) => b.arr - a.arr)
  const noticeIn = mine ? [] : M.activeAccounts(accounts).filter((a) => a.renewalDay !== null && a.renewalDay > 120 && M.isAtRisk(a) && (() => { const n = contractFor(a).noticeDay; return n !== null && n >= 0 && n <= M.RENEWAL_WINDOW })())
  // Round 63 (Head of CS judge: Zephyrine, $306K, Expected to churn with notice in 91 days, was nowhere on the manager's page).
  const laterCalls = M.activeAccounts(accounts).filter((a) => isRiskyCall(a.forecast) && !(mine ? toWork : [...upcoming, ...noticeIn]).includes(a) && a.renewalDay !== null).sort((a, b) => (mine ? a.renewalDay! - b.renewalDay! : b.arr - a.arr))
  // Round 76 (Head of CS): a doubtful call with health 50 or more was named nowhere on this page.
  const doubtful = (mine ? toWork : upcoming).filter((a) => isRiskyCall(a.forecast) && !riskyHere(a)).sort((a, b) => b.arr - a.arr)
  const laterToWork = mine ? toWork.filter((a) => !upcoming.includes(a)) : []

  const monthCard = (
      <Card
        title="Renewals by month"
        sub={`ARR up for renewal in the next 120 days by calendar month, coloured by the CSM's forecast call (not the health score). Click a colour to see those accounts.${laterToWork.length ? ` ${plural(laterToWork.length, 'renewal')} to work (${fmtMoney(M.totalArr(laterToWork))}) renew later and are here for the notice deadline only, so they are not in the chart.` : ''}`}
        table={{ head: ['Month', 'Total', 'Accounts', ...BANDS.map((b) => b.key), 'Risk-adjusted', 'Largest renewal'], rows: byMonth.map((r) => [r.month, fmtMoney(r.total), r.accounts, ...BANDS.map((b) => fmtMoney(r[b.key])), fmtMoney(r.riskAdj), r.largest ? `${r.largest.name} (${fmtMoney(r.largest.arr)})` : '—']) }}
      >
        <div role="group" aria-label="Show one forecast band" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
          <button type="button" className="chip" aria-pressed={band === null} onClick={() => setBand(null)}>All calls</button>
          {BANDS.map((b) => (
            <button key={b.key} type="button" className="chip" aria-pressed={band === b.key} onClick={() => setBand(band === b.key ? null : b.key)}>
              <span className="level-dot" style={{ background: b.color }} aria-hidden="true" />{b.key} · {fmtMoney(byMonth.reduce((t, r) => t + r[b.key], 0))}
            </button>
          ))}
        </div>
        <StackedBars
          data={byMonth.map((r) => ({ month: r.month, label: r.label, ...Object.fromEntries(FORECAST_ORDER.map((f) => [f, r[f]])) }))}
          x="label"
          legend={false}
          series={shownBands.map((b) => ({ key: b.key, label: b.key, color: b.color }))}
          format={fmtMoney}
          totals
          onBarClick={(row, key) => listBand(byMonth.find((r) => r.label === row.label)!, (key as Band | undefined) ?? band)}
        />
        {/* 2026-12-11 (user): no tiles under the chart; the per-month detail is in the Table view. */}
      </Card>
  )
  return (
    <div className="stack">
      <div className="tiles">
          {/* Round 32 (judges): in My book, the one "renewals to work" definition, as on Overview and All accounts. */}
          <Tile
            label={mine ? 'Renewals to work, 120 days' : 'Renewing in 120 days'}
            value={fmtMoney(mine ? M.totalArr(toWork) : fc.renewing)}
            foot={mine ? `${plural(toWork.length, 'account')}${toWork.length > upcoming.length ? `: ${upcoming.length} renewing (${fmtMoney(fc.renewing)}), ${laterToWork.length} later with a notice deadline (${fmtMoney(M.totalArr(laterToWork))})` : ''}` : plural(fc.accounts, 'account')}
            onClick={() =>
              openList(mine ? D.renewalsToWorkList(toWork) : {
                noteLabel: 'Forecast', title: 'Renewing in the next 120 days',
                subtitle: D.RISKIEST, keepOrder: true,
                accounts: [...upcoming].sort(D.riskiestFirst),
                note: (a) => `${forecastLabel(a) ?? 'No call yet'}${D.renewalFlags(a)}`,
              })
            }
          />
        <Tile label="Risk-adjusted renewals" value={fmtMoney(radj.riskAdjusted)} foot={`${fmtPct(M.ratio(radj.riskAdjusted, radj.renewing))} of ${fmtMoney(radj.renewing)}${mine ? `, renewals to work; ${fmtMoney(fc.riskAdjusted)} of it renews in 120 days` : M.decidedSoon(accounts).length ? `; ${fmtMoney(M.totalArr(M.decidedSoon(accounts)))} more, in doubt or expected to churn, has a notice date in 120 days` : ''}`} onClick={() => openList(D.riskAdjustedList(mine ? toWork : upcoming, mine, (a) => { const s = ownSteps(planFor(a.id))[0]; return s ? `next, ${s.text.charAt(0).toLowerCase()}${s.text.slice(1)}, ${dueWords(dueIn(s))}` : noPlanText(a, played) }, `Retention over 12 months: GRR ${fmtPct(kr.grr, 1)}, NRR ${fmtPct(kr.nrr, 1)}.`))} />
        {/* New to this tab (NRR and GRR, with their trend, are on Overview). */}
        <Tile
          label="Renewing in 30 days"
          value={fmtMoney(M.totalArr(due30))}
          foot={`${plural(due30.length, 'account')}${mine ? ` · ${due30.filter(riskyHere).length} with health under 50` : ` · ${fmtMoney(M.sum(upcoming.filter((a) => a.renewalDay! <= M.quarterEnd()).map((a) => a.arr * (a.forecast ? M.FORECAST_WEIGHT[a.forecast] : 1))))} expected of ${fmtMoney(M.totalArr(upcoming.filter((a) => a.renewalDay! <= M.quarterEnd())))} this quarter${((n) => (n ? `; ${n} called safe need a check` : ''))(upcoming.filter((a) => a.renewalDay! <= M.quarterEnd() && !isRiskyCall(a.forecast) && M.forecastConflict(a)).length)}`}`}
          hint={`${due30.filter((a) => isRiskyCall(a.forecast)).length} are called In doubt or Expected to churn${noticeSoon ? `; ${plural(noticeSoon, 'later renewal')} also ${noticeSoon === 1 ? 'has its' : 'have their'} notice deadline in 30 days` : ''}.`}
          onClick={() => openList({ noteLabel: 'Forecast', title: 'Renewing in 30 days', subtitle: D.RISKIEST, keepOrder: true, accounts: [...due30].sort(D.riskiestFirst), note: (a) => `${forecastLabel(a) ?? 'No call yet'}${D.renewalFlags(a)}` })}
        />
        {/* Round 30 (user: counts must match between pages): the same open renewal tasks as the Renewals filter in the
            work list, from the same rule, so the two numbers agree. */}
        <Tile
          label="Renewal tasks open"
          value={renewalWork.length}
          foot={`${cpWork} checkpoints · ${renewalWork.filter((i) => i.id.startsWith('fc:')).length} risky calls · ${renewalWork.filter((i) => i.id.startsWith('rc:')).length} to confirm${((n) => (n ? ` · ${plural(n, 'blocker')}` : ''))(renewalWork.filter((i) => i.id.startsWith('blk:')).length)}${nextSteps ? ` · ${plural(nextSteps, 'next step')}` : ''}${covered.size ? ` · some with ${[...covered].join(', ')}` : ''}`}
          onClick={() => openList({ noteLabel: 'Tasks', title: 'Open renewal tasks', total: plural(renewalWork.length, 'task'), subtitle: 'Deadline this week first, then the order of the work list; largest first within the week', keepOrder: true, accounts: ((xs) => { const wk = (a: Account) => { const d = M.nextDeadline(a); return d >= 0 && d <= 7 }; return [...xs.filter(wk).sort((x, y) => y.arr - x.arr), ...xs.filter((a) => !wk(a))] })([...new Map(accountRows(renewalWork).map((i) => [i.accountId, ACCOUNT_BY_ID.get(i.accountId)!])).values()]), note: (a) => renewalWork.filter((i) => i.accountId === a.id).map((i) => i.title).join(' · ') })}
        />
      </div>


      {/* 2026-12-10 (user): in the manager view the month chart comes before Largest renewals at risk. */}
      {filters.persona !== 'csm' && monthCard}

      {/* Who to act on first, above the charts (round 2 panel): at-risk renewals by size, then checkpoints. */}
      <div className={filters.persona === 'csm' ? 'grid grid-2' : 'stack'}>
        <Card
          title="Largest renewals at risk"
          // The visible first sentence carries the count and the later-renewing accounts; the definition follows.
          sub={atRiskRenewals.length + noticeIn.length === 0 ? `None at risk ${mine ? 'among your renewals to work' : 'renewing in 120 days'}. At risk means a health score under 50.` : `${plural(atRiskRenewals.length + noticeIn.length, 'account')} (${fmtMoney(M.totalArr([...atRiskRenewals, ...noticeIn]))}) at risk${mine ? ', renewing or with a notice deadline in 120 days' : `: ${atRiskRenewals.length} renewing in 120 days`}${noticeIn.length ? `, and ${noticeIn.length} renewing later with a notice deadline within 120 days (${noticeIn.slice(0, 2).map((a) => a.name).join(', ')}${noticeIn.length > 2 ? '…' : ''})` : ''}. At risk means a health score under 50, the same rule everywhere.`}
        >
          {/* Round 38 (CS Ops judge): the later-renewing ones named in the subtitle are in the list too. */}
          {atRiskRenewals.length + noticeIn.length > 0 && <AccountTable
            accounts={[...atRiskRenewals, ...noticeIn]}
            limit={8}
            compact
            showRenewal={false}
            noteLabel="Renewal"
            note={(a) => { const n = contractFor(a).noticeDay; const when = n !== null && n >= 0 ? `Notice deadline ${fmtRelDays(n)}, renews ${fmtRelDays(a.renewalDay!)}` : `Renews ${fmtRelDays(a.renewalDay!)}`; return <><span className={n !== null && n >= 0 && n <= 1 ? 'warn-text' : undefined}>{when}</span>{a.forecast ? ` · call: ${M.callText(a)}${a.forecastReason ? ` (${a.forecastReason.toLowerCase()})` : ''}` : ''}</> }}
          />}
          {doubtful.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <button type="button" className="link-btn" onClick={() => openList({ noteLabel: 'Forecast', title: 'Doubtful renewals with health 50 or more', subtitle: 'Called In doubt or Expected to churn, largest first', keepOrder: true, accounts: doubtful, note: (a) => `${forecastLabel(a)}${D.renewalFlags(a)}` })}>
                Also doubtful, with health 50 or more ({plural(doubtful.length, 'account')}, {fmtMoney(M.totalArr(doubtful))}) ›
              </button>
              <div className="small muted">{doubtful.slice(0, 4).map((a) => { const n = M.noticeDayOf(a); return `${a.name} ${fmtMoney(a.arr)}, ${n !== null && n >= 0 && n <= 30 ? `notice ${fmtRelDays(n)}` : `renews ${fmtRelDays(a.renewalDay!)}`}` }).join('; ')}{doubtful.length > 4 ? `; ${doubtful.length - 4} more` : ''}</div>
            </div>
          )}
          {/* Round 39 (front-line CSM judge): the CSM's own In doubt / Expected to churn calls renewing after the window. */}
          {laterCalls.length > 0 && (
            <button type="button" className="link-btn" style={{ marginTop: 8 }} onClick={() => openList({ noteLabel: 'Forecast', title: `${mine ? 'Your ' : ''}In doubt or Expected to churn calls, renewing later`, subtitle: `Outside the 120-day window. Expected to churn first, then soonest`, keepOrder: true, accounts: [...laterCalls].sort(D.riskiestFirst), note: (a) => forecastLabel(a) })}>
              Also called In doubt or Expected to churn, renewing later ({fmtMoney(M.totalArr(laterCalls))}): {laterCalls.map((a) => a.name).slice(0, 2).join(', ')}{laterCalls.length > 2 ? ` +${laterCalls.length - 2}` : ''} ›
            </button>
          )}
        </Card>
        {/* Round 30 (user): the per-account checkpoint table is CSM work; it shows in My book only. */}
        {filters.persona === 'csm' && <CheckpointCard />}
      </div>

      {/* 2026-12-11 (user): "Your renewal forecast" removed from My book; the manager keeps Renewal forecast by CSM. */}
      {!mine && <ForecastCallCard />}

      {filters.persona === 'csm' && monthCard}



      {/* Team retention analytics: for the manager. A CSM's own renewals are covered above. */}
      {filters.persona !== 'csm' && (
        <>
          {/* 2026-12-15 (user, after asking the CS Ops and Head of CS judges): "Retention over time" removed; the same trend is
              on Overview, under the NRR and GRR tiles. Its button lands here. */}
          <div id="why-customers-left" tabIndex={-1}>
            <ChurnCard />
          </div>

          <RetentionCutsCard benchmark={BENCHMARK} />
        </>
      )}
    </div>
  )
}

// The next date that matters (metrics.ts) orders this table and My renewals alike.
const nextDate = M.nextDeadline
const noticeAhead = (a: Account, days = 30) => { const n = M.noticeDayOf(a); return n !== null && n >= 0 && n <= days }
function CheckpointCard() {
  useLocalVersion() // a renewal confirmed anywhere shows here
  const { accounts, openAccount } = useAppState()
  const rows = M.activeAccounts(accounts)
    // Round 31 (front-line judge): a renewal whose notice deadline falls in the window is in this table too.
    .filter((a) => M.renewalToWork(a))
    .sort((a, b) => nextDate(a) - nextDate(b))
  // Round 65 (CSM judge: Deltaview, notice tomorrow, left the table once its T-60 was done): a notice deadline within 30 days keeps the row.
  const byNotice = (a: Account) => a.renewalDay! > 120 || noticeAhead(a)
  // Round 66 (three judges): attention means there is work for it. A Commit call needs none, nor does a notice date months out.
  const attention = (a: Account) => !!outstandingCheckpoint(a) || a.checkpoints.some((c) => c.status === 'Due soon') || (noticeAhead(a) && a.forecast !== 'Commit') || (noticeAhead(a, 7) && !D.confirmedHere(a))
  // Renewals with a missed or due-soon checkpoint first; the rest one click away.
  const [showAll, setShowAll] = useState(false)
  const needs = rows.filter(attention)
  const shown = showAll ? rows : needs.slice(0, 10)
  return (
    <Card title="Renewal checkpoints" sub={`${needs.length ? `${needs.length} of ${plural(rows.length, 'renewal')} to work ${needs.length === 1 ? 'needs' : 'need'} attention, soonest deadline first` : 'No renewal needs attention now'}. Attention means a checkpoint missed or due soon, or a notice deadline within 30 days on a renewal not called Commit; the rest are behind Show all. ${fmtPct(M.checkpointOnTime(accounts))} of past checkpoints done on time. Value review at 120 days out, exec sponsor at 90, proposal at 60, signature at 30.`}>
      {shown.length === 0 ? (
        <div className="empty">{rows.length ? 'No checkpoint missed or due soon.' : 'No renewals in the next 120 days for this filter.'}</div>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Account</th>
                {[120, 90, 60, 30].map((t) => <th key={t}>T-{t}</th>)}
              </tr>
            </thead>
            <tbody>
              {shown.map((a) => (
                <tr
                  key={a.id}
                  className="clickable"
                  onClick={() => openAccount(a.id)}
                >
                  <td>
                    <button type="button" className="row-link acct-name">{a.name}</button>
                    <div className="acct-sub">{fmtMoney(a.arr)} · {D.confirmedHere(a) ? 'renewal confirmed' : byNotice(a) ? <span className={M.noticeDayOf(a)! <= 1 ? 'warn-text' : undefined}>notice {fmtRelDays(M.noticeDayOf(a)!)}</span> : fmtRelDays(a.renewalDay!)}{a.forecast && !D.confirmedHere(a) && <> · call: {M.callText(a)}</>}{M.forecastConflict(a) && <strong> · {M.conflictShort(a)}</strong>}</div>
                  </td>
                  {([120, 90, 60, 30] as const).map((t) => {
                    const c = a.checkpoints.find((x) => x.t === t)
                    return (
                      <td key={t} title={c ? `${CP_NAME[t]}: ${c.status}` : undefined}>
                        {c ? passedCheckpoint(a, c) ? <Pill tone="neutral" dot={false} title="Missed, but a later checkpoint is done">Skipped</Pill> : c.status === 'Due soon' && c.dueDay <= 1 ? <Pill tone="warning" dot={false}>{Math.round(c.dueDay) <= 0 ? 'Due today' : 'Due tomorrow'}</Pill> : <Pill tone={CP_TONE[c.status]} dot={false}>{CP_SHORT[c.status]}</Pill> : <span className="muted" title="Not due yet">—</span>}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > Math.min(needs.length, 10) && (
        <button className="link-btn" style={{ marginTop: 8 }} onClick={() => setShowAll((x) => !x)} aria-expanded={showAll}>
          {showAll ? 'Show fewer' : `Show all ${rows.length} renewals`}
        </button>
      )}
      <div className="small muted" style={{ marginTop: 6 }}>Done late = done after its date · Due soon = due within 14 days.</div>
    </Card>
  )
}

function ChurnCard() {
  const { accounts, openList } = useAppState()
  const rows = M.churnReasons(accounts)
  const churned = M.churned12m(accounts)
  const brief = M.joinedAndLeft12m(accounts)
  return (
    <Card
      title="Why customers left"
      sub={`Churned in the last 12 months: ${plural(churned.length, 'account')} (${fmtPct(M.logoChurn(accounts), 1)} logo churn), ${fmtMoney(M.sum(rows.map((r) => r.arr)))} ARR, the same figure as Churn in the ARR bridge and the Churned tile (ARR 12 months ago). ${brief.length ? `Not counted: ${plural(brief.length, 'customer')} who joined and left within the year (${fmtMoney(M.sum(brief.map((a) => a.arrHistory.findLast((x) => x > 0) ?? 0)))}), as in the bridge. ` : ''}Click a reason to see the accounts.`}
      table={{ head: ['Reason', 'Accounts', 'ARR lost'], rows: rows.map((r) => [r.reason, r.accounts, fmtMoney(r.arr)]) }}
    >
      {rows.length === 0 ? (
        <div className="empty">No churn in the last 12 months for this filter.</div>
      ) : (
        <BarList
          rows={rows.map((r) => ({
            label: (
              <button
                className="link-btn"
                onClick={() => openList({ noteLabel: 'Left', title: `Churned: ${r.reason}`, subtitle: 'Last 12 months, largest ARR lost first', arrOf: (a) => a.arrHistory[12], accounts: churned.filter((a) => (a.churnReason ?? 'Unknown') === r.reason), note: (a) => (a.churnDay !== null ? fmtRelDays(a.churnDay) : 'This year') })}
              >
                {r.reason} ({r.accounts})
              </button>
            ),
            value: r.arr,
          }))}
          max={Math.max(...rows.map((r) => r.arr))}
          format={fmtMoney}
          color="var(--series-2)"
        />
      )}
    </Card>
  )
}
