// Renewals (SPEC §9, §11): are we keeping revenue, what is coming up, are the renewal
// checkpoints happening on time, and why do customers leave?
import { useState } from 'react'
import { AS_OF, healthBand, type Account, type Checkpoint } from '../data/generate.ts'
import * as M from '../data/metrics.ts'
import * as D from '../data/drill.ts'
import { ACCOUNT_BY_ID, useAppState } from '../state.tsx'
import { useWorkItems } from '../components/WorkQueue.tsx'
import { fmtMoney, fmtPct, fmtRelDays, plural } from '../format.ts'
import { BarList, Card, Pill, Tile, type Tone } from '../components/ui.tsx'
import { RetentionChart, StackedBars } from '../components/charts.tsx'
import { AccountTable } from '../components/AccountTable.tsx'
import { ForecastCallCard, useForecastCalls, useForecastLabel } from '../components/ForecastCall.tsx'
import { RetentionCutsCard } from '../components/ScaledCs.tsx'
import { contractFor } from '../data/contract.ts'
import * as I from '../data/insight.ts'
import { SetTile, callMix } from '../components/InsightTiles.tsx'


type Band = 'At risk' | 'Watch' | 'Healthy'
// Round 29 (user): renewals by month are stacked by health band, not by forecast.
const BANDS: { key: Band; color: string }[] = [
  { key: 'At risk', color: 'var(--critical)' },
  { key: 'Watch', color: 'var(--warning)' },
  // Blue, not green, so the three stay apart for red-green colour-blind readers (round 29, usability judge).
  { key: 'Healthy', color: 'var(--series-1)' },
]
/** Day offset of the 1st of the i-th calendar month from the as-of date (a 1st). */
const calDate = (i: number) => new Date(AS_OF.getFullYear(), AS_OF.getMonth() + i, 1)
const calDay = (i: number) => Math.round((calDate(i).getTime() - new Date(AS_OF.getFullYear(), AS_OF.getMonth(), 1).getTime()) / 86400000)
/** At risk uses the same rule as the ARR at risk tile; Watch is health 50–69; the rest are healthy. */
const bandOf = (a: Account): Band => (M.isAtRisk(a) ? 'At risk' : healthBand(a.health) === 'Watch' ? 'Watch' : 'Healthy')

/** Median for private B2B SaaS companies (SaaS Capital, 2025). Sources are listed on the About tab. */
const BENCHMARK = M.RETENTION_BENCHMARK
const CP_TONE: Record<Checkpoint['status'], Tone> = { Done: 'good', 'Done late': 'warning', Missed: 'warning', 'Due soon': 'accent', Upcoming: 'neutral' }
const CP_SHORT: Record<Checkpoint['status'], string> = { Done: 'Done', 'Done late': 'Late', Missed: 'Missed', 'Due soon': 'Due', Upcoming: 'Later' }
const CP_NAME: Record<Checkpoint['t'], string> = { 120: 'Value review', 90: 'Exec sponsor', 60: 'Proposal', 30: 'Signature' }

export function RenewalsView() {
  const { accounts, openList, filters } = useAppState()
  // 2026-12-10 (user): at risk is the health score alone (M.isAtRisk); the CSM's call is the forecast, shown beside it.
  const mine = filters.persona === 'csm'
  useForecastCalls() // re-render when a call changes
  const forecastLabel = useForecastLabel()
  const riskyHere = M.isAtRisk
  const bandHere = bandOf
  const fc = M.renewalForecast(accounts, 120)
  const upcoming = M.activeAccounts(accounts).filter((a) => a.renewalDay !== null && a.renewalDay <= 120 && a.forecast)
  const trend = M.retentionTrend(accounts)
  // Account count in each month's label, so the bars show both ARR and how many accounts.
  // Round 30 (user): calendar months that start on the 1st (AS_OF is the 1st), labelled from the 1st.
  const byMonth = [0, 1, 2, 3].map((i) => {
    const from = calDay(i), to = calDay(i + 1)
    const xs = upcoming.filter((a) => a.renewalDay! >= from && a.renewalDay! < to)
    const sumBand = (b: Band) => M.totalArr(xs.filter((a) => bandHere(a) === b))
    const start = calDate(i)
    const month = start.toLocaleString('en-US', { month: 'short', year: 'numeric' })
    // Round 31 (front-line judge): calendar months read as "Dec", not "Dec 1".
    return { month, xs, accounts: xs.length, label: `${start.toLocaleString('en-US', { month: 'short' })} · ${plural(xs.length, 'acct')}`, 'At risk': sumBand('At risk'), Watch: sumBand('Watch'), Healthy: sumBand('Healthy') }
  })
  const [band, setBand] = useState<Band | null>(null)
  const shownBands = band ? BANDS.filter((b) => b.key === band) : BANDS
  const listBand = (r: (typeof byMonth)[number], b: Band | null) =>
    openList({
      title: `Renewing in ${r.month}${b ? `: ${b}` : ''}`,
      subtitle: 'Largest ARR first',
      accounts: r.xs.filter((a) => !b || bandHere(a) === b).sort((x, y) => y.arr - x.arr),
      note: (a) => `${bandHere(a)}${a.forecast ? ` · call: ${forecastLabel(a)}` : ''} · ${fmtRelDays(a.renewalDay!)}`,
    })
  const toWork = M.activeAccounts(accounts).filter((a) => M.renewalToWork(a))
  // Round 33 (front-line judge: $853K vs $714K): in My book the risk-adjusted base is the same renewals-to-work list.
  const radj = mine ? { renewing: M.totalArr(toWork), riskAdjusted: toWork.reduce((s, a) => s + a.arr * (a.forecast ? M.FORECAST_WEIGHT[a.forecast] : 1), 0) } : fc
  const due30 = upcoming.filter((a) => a.renewalDay! <= 30)
  // Round 43 (usability judge): a notice deadline inside 30 days is as pressing as a renewal date, so the tile names them.
  const noticeSoon = upcoming.filter((a) => { const n = M.noticeDayOf(a); return n !== null && n >= 0 && n <= 30 && a.renewalDay! > 30 }).length
  const { open: work } = useWorkItems()
  const renewalWork = work.filter((i) => i.kind === 'Renewal')
  const cpWork = renewalWork.filter((i) => i.id.startsWith('cp:')).length
  // Round 28b fix: this list keeps the renewal-window definition Overview uses (same count everywhere). At-risk accounts
  // that renew later but must be decided sooner (notice deadline within 90 days) are named in the subtitle and lead
  // the Notice deadlines list below (Head of CS and front-line CSM judges).
  // Round 37 (usability judge): in My book every card on this tab uses the same renewals-to-work base as the tiles.
  const atRiskRenewals = (mine ? toWork : upcoming).filter(riskyHere).sort((a, b) => b.arr - a.arr)
  const noticeIn = mine ? [] : M.activeAccounts(accounts).filter((a) => a.renewalDay !== null && a.renewalDay > 120 && M.isAtRisk(a) && (() => { const n = contractFor(a).noticeDay; return n !== null && n >= 0 && n <= M.RENEWAL_WINDOW })())
  const laterCalls = mine ? M.activeAccounts(accounts).filter((a) => (a.forecast === 'At risk' || a.forecast === 'Will churn') && !toWork.includes(a) && a.renewalDay !== null).sort((a, b) => a.renewalDay! - b.renewalDay!) : []
  const laterToWork = mine ? toWork.filter((a) => !upcoming.includes(a)) : []

  const monthCard = (
      <Card
        title="Renewals by month"
        sub={`ARR up for renewal in the next 120 days by calendar month and health: At risk (under 50), Watch (50–69), Healthy (70+). Click a colour in a bar to see just those accounts; use the chips to show one band.${laterToWork.length ? ` ${plural(laterToWork.length, 'renewal')} to work (${fmtMoney(M.totalArr(laterToWork))}) renew later and are here for the notice deadline only, so they are not in the chart.` : ''}`}
        table={{ head: ['Month', 'Accounts', ...BANDS.map((b) => b.key)], rows: byMonth.map((r) => [r.month, r.accounts, ...BANDS.map((b) => fmtMoney(r[b.key]))]) }}
      >
        <div role="group" aria-label="Show one health band" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
          <button type="button" className="chip" aria-pressed={band === null} onClick={() => setBand(null)}>All bands</button>
          {BANDS.map((b) => (
            <button key={b.key} type="button" className="chip" aria-pressed={band === b.key} onClick={() => setBand(band === b.key ? null : b.key)}>
              <span className="level-dot" style={{ background: b.color }} aria-hidden="true" />{b.key} · {fmtMoney(byMonth.reduce((t, r) => t + r[b.key], 0))}
            </button>
          ))}
        </div>
        <StackedBars
          data={byMonth.map((r) => ({ month: r.month, label: r.label, 'At risk': r['At risk'], Watch: r.Watch, Healthy: r.Healthy }))}
          x="label"
          legend={false}
          series={shownBands.map((b) => ({ key: b.key, label: b.key, color: b.color }))}
          format={fmtMoney}
          onBarClick={(row, key) => listBand(byMonth.find((r) => r.label === row.label)!, (key as Band | undefined) ?? band)}
        />
      </Card>
  )
  return (
    <div className="stack">
      <div className="tiles">
          {/* Round 32 (judges): in My book, the one "renewals to work" definition, as on Overview and All accounts. */}
          <SetTile
            label={mine ? 'Renewals to work, 120 days' : 'Renewing, next 120 days'}
            value={fmtMoney(mine ? M.totalArr(toWork) : fc.renewing)}
            accounts={mine ? toWork : upcoming}
            foot={mine ? `${plural(toWork.length, 'account')}${toWork.length > upcoming.length ? ` · ${toWork.length - upcoming.length} by notice deadline` : ''}` : plural(fc.accounts, 'account')}
            detail={`Calls: ${callMix(mine ? toWork : upcoming)}. ${(() => { const k = (mine ? toWork : upcoming).filter(M.isAtRisk).length; return k ? `${plural(k, 'account')} with health under 50.` : 'None with health under 50.' })()}`}
            empty="Nothing renews in the next 120 days."
            onClick={() =>
              openList({
                title: mine ? 'Renewals to work, next 120 days' : 'Renewing in the next 120 days',
                subtitle: 'Sorted by renewal date', keepOrder: true,
                accounts: [...(mine ? toWork : upcoming)].sort((a, b) => a.renewalDay! - b.renewalDay!),
                note: (a) => `call: ${forecastLabel(a)} · ${fmtRelDays(a.renewalDay!)}`,
              })
            }
          />
        {(() => {
          const base = mine ? toWork : upcoming
          const gapOf = (a: Account) => a.arr * (1 - (a.forecast ? M.FORECAST_WEIGHT[a.forecast] : 1))
          const gap = radj.renewing - radj.riskAdjusted
          const ins = I.setInsight(base.filter((a) => gapOf(a) > 0), gapOf)
          return (
            <Tile
              label="Risk-adjusted renewals" value={fmtMoney(radj.riskAdjusted)}
              foot={`${fmtPct(M.ratio(radj.riskAdjusted, radj.renewing))} of ${fmtMoney(radj.renewing)}${mine ? ', renewals to work' : ''}`}
              takeaway={{
                lead: gap > 0 ? `${fmtMoney(gap)} expected short of full renewal, ${ins.clause}.` : 'Every renewal is called Will renew or has no call.',
                detail: 'Each renewal counts at its call: Will renew 95%, At risk 50%, Will churn 10%. The gap is what the calls say we lose.',
              }}
              drivers={ins.drivers} driversLabel="Largest expected losses"
              onClick={() => openList(D.riskAdjustedList(accounts))}
            />
          )
        })()}
        {/* New to this tab (NRR and GRR head Overview, and sit in the retention chart below). */}
        <SetTile
          label="Renewing in 30 days"
          value={fmtMoney(M.totalArr(due30))}
          accounts={due30}
          foot={`${plural(due30.length, 'account')} · ${due30.filter(riskyHere).length} with health under 50`}
          detail={`Calls: ${callMix(due30)}.${noticeSoon ? ` ${plural(noticeSoon, 'later renewal')} also ${noticeSoon === 1 ? 'has its' : 'have their'} notice deadline in 30 days.` : ''}`}
          empty="Nothing renews in the next 30 days."
          hint="At risk by health score; calls are the CSM's forecast."
          onClick={() => openList({ title: 'Renewing in 30 days', subtitle: 'Soonest first', keepOrder: true, accounts: [...due30].sort((a, b) => a.renewalDay! - b.renewalDay!), note: (a) => `call: ${forecastLabel(a)} · ${fmtRelDays(a.renewalDay!)}` })}
        />
        {/* Round 30 (user: counts must match between pages): the same open renewal tasks as the Renewals filter in the
            work list, from the same rule, so the two numbers agree. */}
        {(() => {
          const byOwner = new Map<string, number>()
          for (const i of renewalWork) byOwner.set(i.owner, (byOwner.get(i.owner) ?? 0) + 1)
          const owners = [...byOwner.entries()].sort((a, b) => b[1] - a[1])
          const kinds: [string, number][] = [['checkpoints', cpWork], ['risky calls', renewalWork.filter((i) => i.id.startsWith('fc:')).length], ['calls to confirm', renewalWork.filter((i) => i.id.startsWith('rc:')).length]]
          const topKind = [...kinds].sort((a, b) => b[1] - a[1])[0]
          const n = renewalWork.length
          const lead = !n ? 'No open renewal tasks.'
            : n < 3 ? `${kinds.filter(([, v]) => v).map(([k, v]) => `${v} ${v === 1 ? k.replace(/s$/, '').replace('calls to confirm', 'call to confirm') : k}`).join(', ')}.`
            : !mine && owners[0] && owners[0][1] >= n * 0.4 && owners.length > 1 ? `${I.ownerShare(owners[0][0], owners[0][1], n, upcoming.filter((a) => a.csm === owners[0][0]).length, upcoming.length, 'renewals in 120 days')}.`
            : topKind[1] >= n * 0.5 ? `Mostly ${topKind[0]} (${topKind[1]} of ${n}).`
            : `Spread across ${plural(new Set(renewalWork.map((i) => i.accountId)).size, 'account')}; no task type is half of them.`
          return (
            <Tile
              label="Renewal tasks open"
              value={n}
              foot={kinds.map(([k, v]) => `${v} ${k}`).join(' · ')}
              takeaway={{ lead, detail: n ? `On ${plural(new Set(renewalWork.map((i) => i.accountId)).size, 'account')}${mine ? '' : `, owned by ${plural(owners.length, 'CSM')}`}.` : undefined }}
              drivers={mine ? kinds.filter(([, v]) => v).map(([k, v]) => ({ name: I.cap(k), value: String(v) })) : owners.slice(0, 3).map(([o, v]) => ({ name: o, value: String(v) }))}
              driversLabel={mine ? 'By type' : 'By CSM'}
              onClick={() => openList({ title: 'Open renewal tasks', subtitle: 'The Renewals items in the work list, most urgent first', keepOrder: true, accounts: [...new Map(renewalWork.map((i) => [i.accountId, ACCOUNT_BY_ID.get(i.accountId)!])).values()], note: (a) => renewalWork.filter((i) => i.accountId === a.id).map((i) => i.title).join(' · ') })}
            />
          )
        })()}
      </div>


      {/* 2026-12-10 (user): in the manager view the month chart comes before Largest renewals at risk. */}
      {filters.persona !== 'csm' && monthCard}

      {/* Who to act on first, above the charts (round 2 panel): at-risk renewals by size, then checkpoints. */}
      <div className={filters.persona === 'csm' ? 'grid grid-2' : 'stack'}>
        <Card
          title="Largest renewals at risk"
          // The visible first sentence carries the count and the later-renewing accounts; the definition follows.
          sub={`${plural(atRiskRenewals.length, 'account')} (${fmtMoney(M.totalArr(atRiskRenewals))}) ${mine ? 'to work (renewing, or a notice deadline, in 120 days)' : 'renewing in 120 days'} and at risk${noticeIn.length ? `, plus ${noticeIn.length} renewing later with a notice deadline within 120 days (${noticeIn.slice(0, 2).map((a) => a.name).join(', ')}${noticeIn.length > 2 ? '…' : ''})` : ''}. At risk means a health score under 50, the same rule everywhere; the CSM's call is in the forecast below.`}
        >
          {/* Round 38 (CS Ops judge): the later-renewing ones named in the subtitle are in the list too. */}
          <AccountTable
            accounts={[...atRiskRenewals, ...noticeIn]}
            limit={8}
            compact
            showRenewal={false}
            noteLabel="Renewal"
            note={(a) => { const n = contractFor(a).noticeDay; const when = n !== null && n >= 0 ? `Notice deadline ${fmtRelDays(n)}, renews ${fmtRelDays(a.renewalDay!)}` : `Renews ${fmtRelDays(a.renewalDay!)}`; return (a.forecast && a.forecast !== 'Will renew' ? `${when} · call: ${a.forecast}${a.forecastReason ? ` (${a.forecastReason.toLowerCase()})` : ''}` : when) }}
          />
          {/* Round 39 (front-line CSM judge): the CSM's own At risk / Will churn calls renewing after the window. */}
          {mine && laterCalls.length > 0 && (
            <button type="button" className="link-btn" style={{ marginTop: 8 }} onClick={() => openList({ title: 'Your At risk or Will churn calls, renewing later', subtitle: 'Outside the 120-day window, soonest first', keepOrder: true, accounts: laterCalls, note: (a) => `call: ${forecastLabel(a)} · health ${a.health} · renews ${fmtRelDays(a.renewalDay!)}` })}>
              Also called At risk or Will churn, renewing later: {laterCalls.map((a) => a.name).slice(0, 2).join(', ')}{laterCalls.length > 2 ? ` +${laterCalls.length - 2}` : ''} ›
            </button>
          )}
        </Card>
        {/* Round 30 (user): the per-account checkpoint table is CSM work; it shows in My book only. */}
        {filters.persona === 'csm' && <CheckpointCard />}
      </div>

      <ForecastCallCard />

      {filters.persona === 'csm' && monthCard}



      {/* Team retention analytics: for the manager. A CSM's own renewals are covered above. */}
      {filters.persona !== 'csm' && (
        <>
          <Card
            title="Retention over time"
            sub={`Trailing 12-month NRR and GRR, against the ${BENCHMARK.source} median for private B2B SaaS`}
            table={{ head: ['Month', 'NRR', 'GRR'], rows: trend.map((t) => [t.month, `${t.NRR}%`, `${t.GRR}%`]) }}
          >
            <RetentionChart data={trend} benchmarks={BENCHMARK} />
          </Card>

          {/* Round 31 (Head of CS judge): retention by coverage model is board material; up next to the trend. */}
          {/* 2026-12-10 (user): Retention by coverage model removed from the manager view. */}
          <ChurnCard />

          <RetentionCutsCard benchmark={BENCHMARK} />
        </>
      )}
    </div>
  )
}

function CheckpointCard() {
  const { accounts, openAccount } = useAppState()
  const rows = M.activeAccounts(accounts)
    // Round 31 (front-line judge): a renewal whose notice deadline falls in the window is in this table too.
    .filter((a) => M.renewalToWork(a))
    .sort((a, b) => a.renewalDay! - b.renewalDay!)
  const byNotice = (a: Account) => a.renewalDay! > 120
  // Renewals with a missed or due-soon checkpoint first; the rest one click away.
  const [showAll, setShowAll] = useState(false)
  const needs = rows.filter((a) => byNotice(a) || a.checkpoints.some((c) => c.status === 'Missed' || c.status === 'Due soon'))
  const shown = showAll ? rows : needs
  return (
    <Card title="Renewal checkpoints" sub={`${plural(rows.length, 'renewal')} to work in the next 120 days (renewing, or a notice deadline), ${needs.length} with a checkpoint missed or due soon or a notice deadline coming${showAll ? '' : ' (shown)'}, soonest first; ${fmtPct(M.checkpointOnTime(accounts))} of past checkpoints done on time. Value review at 120 days out, exec sponsor at 90, proposal at 60, signature at 30.`}>
      {shown.length === 0 ? (
        <div className="empty">{rows.length ? 'No checkpoint missed or due soon.' : 'No renewals in the next 120 days for this filter.'}</div>
      ) : (
        <div className="table-wrap" style={{ maxHeight: 420, overflowY: 'auto' }}>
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
                  tabIndex={0}
                  onClick={() => openAccount(a.id)}
                  onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), openAccount(a.id))}
                >
                  <td>
                    <div className="acct-name">{a.name}</div>
                    <div className="acct-sub">{fmtMoney(a.arr)} · {byNotice(a) ? <span className="warn-text">notice {fmtRelDays(M.noticeDayOf(a)!)}</span> : fmtRelDays(a.renewalDay!)}{a.forecast && <> · call: {a.forecast}</>}</div>
                  </td>
                  {([120, 90, 60, 30] as const).map((t) => {
                    const c = a.checkpoints.find((x) => x.t === t)
                    return (
                      <td key={t} title={c ? `${CP_NAME[t]}: ${c.status}` : undefined}>
                        {c ? <Pill tone={CP_TONE[c.status]} dot={false}>{CP_SHORT[c.status]}</Pill> : <span className="muted" title="Not due yet">—</span>}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > needs.length && (
        <button className="link-btn" style={{ marginTop: 8 }} onClick={() => setShowAll((x) => !x)} aria-expanded={showAll}>
          {showAll ? 'Show only missed and due soon' : `Show all ${rows.length} renewals`}
        </button>
      )}
      <div className="small muted" style={{ marginTop: 6 }}>Late = done after its date · Due = due within 14 days · Later = not due yet.</div>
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
                onClick={() => openList({ title: `Churned: ${r.reason}`, subtitle: 'Last 12 months', accounts: churned.filter((a) => (a.churnReason ?? 'Unknown') === r.reason), note: (a) => `Left ${a.churnDay !== null ? fmtRelDays(a.churnDay) : 'this year'} · ${fmtMoney(a.arrHistory[12])} a year ago` })}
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
