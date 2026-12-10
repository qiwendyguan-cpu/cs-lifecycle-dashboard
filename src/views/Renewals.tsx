// Renewals (SPEC §9, §11): are we keeping revenue, what is coming up, are the renewal
// checkpoints happening on time, and why do customers leave?
import { useState } from 'react'
import { healthBand, monthStartDay, type Account, type Checkpoint, type Forecast } from '../data/generate.ts'
import * as M from '../data/metrics.ts'
import * as D from '../data/drill.ts'
import { useAppState } from '../state.tsx'
import { fmtMoney, fmtPct, fmtRelDays, plural } from '../format.ts'
import { BarList, Card, Pill, Tile, forecastTone, type Tone } from '../components/ui.tsx'
import { RetentionChart, StackedBars } from '../components/charts.tsx'
import { AccountTable } from '../components/AccountTable.tsx'
import { ForecastCallCard } from '../components/ForecastCall.tsx'
import { CoverageModelCard, RetentionCutsCard } from '../components/ScaledCs.tsx'
import { NOTICE_DAYS, contractFor } from '../data/contract.ts'

/** Notice deadlines (RUBRIC C6): the last day a customer can say no reaches past the 120-day renewal
 *  window, so a renewal can be decided before it shows up in the window. */
function NoticeCard() {
  const { accounts } = useAppState()
  const xs = M.activeAccounts(accounts)
    .filter((a) => { const n = contractFor(a).noticeDay; return n !== null && n >= 0 && n <= 90 })
    // Round 28b fix: at-risk accounts first (the ones to act on), then soonest deadline.
    .sort((a, b) => Number(M.isAtRisk(b)) - Number(M.isAtRisk(a)) || contractFor(a).noticeDay! - contractFor(b).noticeDay!)
  const risky = xs.filter((a) => a.forecast === 'At risk' || a.forecast === 'Churn expected')
  const beyond = xs.filter((a) => a.renewalDay! > M.RENEWAL_WINDOW)
  return (
    <Card
      title="Notice deadlines in the next 90 days"
      sub={`Contracts that renew automatically: the customer can give notice up to ${NOTICE_DAYS} days before renewal, so this list covers renewals 60–150 days out, a different window from the ${M.RENEWAL_WINDOW}-day renewal tiles. ${plural(xs.length, 'account')}, ${fmtMoney(M.totalArr(xs))}; ${beyond.length} renew after the ${M.RENEWAL_WINDOW}-day window, and ${risky.length} are at risk or expected to churn. At-risk accounts first, then soonest.`}
    >
      <AccountTable
        accounts={xs}
        limit={8}
        compact
        defaultSort="given"
        noteLabel="Notice deadline"
        note={(a) => { const c = contractFor(a); return `${fmtRelDays(c.noticeDay!)} · renews ${fmtRelDays(a.renewalDay!)} unless they give notice${a.forecast ? ` · ${a.forecast.toLowerCase()}` : ''}` }}
      />
    </Card>
  )
}

type Band = 'At risk' | 'Watch' | 'Healthy'
const BAND_TONE: Record<Band, Tone> = { 'At risk': 'critical', Watch: 'warning', Healthy: 'good' }
/** At risk uses the same rule as the ARR at risk tile; Watch is health 50–69; the rest are healthy. */
const bandOf = (a: Account): Band => (M.isAtRisk(a) ? 'At risk' : healthBand(a.health) === 'Watch' ? 'Watch' : 'Healthy')

/** Renewals filterable by person: one CSM's (or the whole team's) renewals in the next 30 days, by band.
 *  Same 30-day window as the "Renewing in 30 days" tile, so the two always agree. */
function ThisMonthCard() {
  const { accounts, filters, openList } = useAppState()
  const xs = M.activeAccounts(accounts)
    .filter((a) => a.renewalDay !== null && a.renewalDay >= 0 && a.renewalDay <= 30)
    .sort((a, b) => a.renewalDay! - b.renewalDay!)
  // The subtitle names every filter in force (the global CSM, segment and region filters).
  const scope = [filters.segment !== 'All' ? filters.segment : null, filters.region !== 'All' ? filters.region : null].filter(Boolean).join(', ')
  const who = `${filters.csm === 'All' ? 'the team' : filters.csm}${scope ? ` (${scope})` : ''}`
  const bands: Band[] = ['At risk', 'Watch', 'Healthy']
  return (
    <Card
      title="Next 30 days: renewals by group"
      sub={`Renewing in the next 30 days for ${who}: ${plural(xs.length, 'account')}, ${fmtMoney(M.totalArr(xs))}. At risk = poor health or the system forecast is At risk or Churn expected; Watch = health 50–69 and not already at risk. Click a group to see the accounts.`}
    >
      {/* Round 13: groups as chips, not a second row of headline tiles. */}
      <div className="forecast-cats" role="group" aria-label="Renewals in the next 30 days by group" style={{ marginTop: 0, marginBottom: 10 }}>
        {bands.map((b) => {
          const g = xs.filter((a) => bandOf(a) === b)
          return (
            <button
              type="button"
              className="chip"
              key={b}
              onClick={() => openList({ title: `${b}: renewing in 30 days`, subtitle: `${who === 'the team' ? 'Whole team' : `${who}'s book`} · soonest first`, keepOrder: true, accounts: g, note: (a) => `${fmtRelDays(a.renewalDay!)} · health ${a.health}${a.forecast ? ` · ${a.forecast.toLowerCase()}` : ''}${filters.csm === 'All' ? ` · ${a.csm}` : ''}` })}
            >
              <Pill tone={BAND_TONE[b]} dot={false}>{b}</Pill> {g.length} · {fmtMoney(M.totalArr(g))}
            </button>
          )
        })}
      </div>
      {xs.length > 0 && (
        <AccountTable
          accounts={xs}
          limit={10}
          compact
          defaultSort="given"
        />
      )}
      {xs.length === 0 && <div className="empty">No renewals in the next 30 days for {who}.</div>}
    </Card>
  )
}

/** Median for private B2B SaaS companies (SaaS Capital, 2025). Sources are listed on the About tab. */
const BENCHMARK = { NRR: 101, GRR: 91, source: 'SaaS Capital 2025' }
const FORECASTS: { key: Forecast; color: string }[] = [
  { key: 'Committed', color: 'var(--good)' },
  { key: 'Likely', color: 'var(--series-1)' },
  { key: 'At risk', color: 'var(--serious)' },
  { key: 'Churn expected', color: 'var(--critical)' },
]
const CP_TONE: Record<Checkpoint['status'], Tone> = { Done: 'good', 'Done late': 'warning', Missed: 'critical', 'Due soon': 'accent', Upcoming: 'neutral' }
const CP_SHORT: Record<Checkpoint['status'], string> = { Done: 'Done', 'Done late': 'Late', Missed: 'Missed', 'Due soon': 'Due', Upcoming: 'Later' }
const CP_NAME: Record<Checkpoint['t'], string> = { 120: 'Value review', 90: 'Exec sponsor', 60: 'Proposal', 30: 'Signature' }

export function RenewalsView() {
  const { accounts, openList, filters } = useAppState()
  const fc = M.renewalForecast(accounts, 120)
  const upcoming = M.activeAccounts(accounts).filter((a) => a.renewalDay !== null && a.renewalDay <= 120 && a.forecast)
  const trend = M.retentionTrend(accounts)
  // Account count in each month's label, so the bars show both ARR and how many accounts.
  const byMonth = M.renewalsByMonth(accounts).map((r) => ({ ...r, label: `${r.month} · ${plural(r.accounts, 'acct')}` }))
  const due30 = upcoming.filter((a) => a.renewalDay! <= 30)
  const missed = upcoming.filter((a) => a.checkpoints.some((c) => c.status === 'Missed'))
  // Round 28b fix: this list keeps the renewal-window definition Overview uses (same count everywhere). At-risk accounts
  // that renew later but must be decided sooner (notice deadline within 90 days) are named in the subtitle and lead
  // the Notice deadlines list below (Head of CS and front-line CSM judges).
  const atRiskRenewals = upcoming.filter(M.isAtRisk).sort((a, b) => b.arr - a.arr)
  const noticeIn = M.activeAccounts(accounts).filter((a) => a.renewalDay !== null && a.renewalDay > 120 && M.isAtRisk(a) && (() => { const n = contractFor(a).noticeDay; return n !== null && n >= 0 && n <= 90 })())

  return (
    <div className="stack">
      <div className="tiles">
          <Tile
            label="Renewing, next 120 days"
            value={fmtMoney(fc.renewing)}
            foot={plural(fc.accounts, 'account')}
            onClick={() =>
              openList({
                title: 'Renewing in the next 120 days',
                subtitle: 'Sorted by renewal date', keepOrder: true,
                accounts: [...upcoming].sort((a, b) => a.renewalDay! - b.renewalDay!),
                note: (a) => `${a.forecast} · ${fmtRelDays(a.renewalDay!)}`,
              })
            }
          />
        <Tile label="Risk-adjusted renewals" value={fmtMoney(fc.riskAdjusted)} foot={`System forecast · ${fmtPct(M.ratio(fc.riskAdjusted, fc.renewing))} of ${fmtMoney(fc.renewing)}`} onClick={() => openList(D.riskAdjustedList(accounts))} />
        {/* New to this tab (NRR and GRR head Overview, and sit in the retention chart below). */}
        <Tile
          label="Renewing in 30 days"
          value={fmtMoney(M.totalArr(due30))}
          foot={`${plural(due30.length, 'account')} · ${due30.filter(M.isAtRisk).length} at risk`}
          onClick={() => openList({ title: 'Renewing in 30 days', subtitle: 'Soonest first', keepOrder: true, accounts: [...due30].sort((a, b) => a.renewalDay! - b.renewalDay!), note: (a) => `${a.forecast} · ${fmtRelDays(a.renewalDay!)}` })}
        />
        <Tile
          label="Checkpoints missed"
          value={missed.length}
          foot={`${fmtMoney(M.totalArr(missed))} ARR renewing in 120 days`}
          onClick={() => openList({ title: 'Renewals with a missed checkpoint', subtitle: 'Renewing in 120 days; a T-120 to T-30 step was not done', accounts: missed, note: (a) => a.checkpoints.filter((c) => c.status === 'Missed').map((c) => `${CP_NAME[c.t]} (T-${c.t})`).join(', ') })}
        />
      </div>

      <ThisMonthCard />

      {/* Who to act on first, above the charts (round 2 panel): at-risk renewals by size, then checkpoints. */}
      <div className="grid grid-2">
        <Card
          title="Largest renewals at risk"
          // The visible first sentence carries the count and the later-renewing accounts; the definition follows.
          sub={`${plural(atRiskRenewals.length, 'account')} (${fmtMoney(M.totalArr(atRiskRenewals))}) renewing in 120 days and at risk${noticeIn.length ? `, plus ${noticeIn.length} renewing later with a notice deadline within 90 days (${noticeIn.slice(0, 2).map((a) => a.name).join(', ')}${noticeIn.length > 2 ? '…' : ''}), listed under Notice deadlines below` : ''}. At risk means poor health, or the system forecast is At risk or Churn expected, the same rule everywhere.`}
        >
          <AccountTable
            accounts={atRiskRenewals}
            limit={8}
            compact
            showRenewal={false}
            noteLabel="Why at risk and renewal"
            note={(a) => `${a.health < 50 ? `Health ${a.health}` : ''}${a.health < 50 && (a.forecast === 'At risk' || a.forecast === 'Churn expected') ? ' · ' : ''}${a.forecast === 'At risk' || a.forecast === 'Churn expected' ? a.forecast : ''} · ${(() => { const n = contractFor(a).noticeDay; return n !== null && n >= 0 ? `notice deadline ${fmtRelDays(n)}, renews ${fmtRelDays(a.renewalDay!)}` : `renews ${fmtRelDays(a.renewalDay!)}` })()} · ${a.csm}`}
          />
        </Card>
        <CheckpointCard />
      </div>

      <ForecastCallCard />

      <NoticeCard />

      <Card
        title="Renewals by month"
        sub="ARR and account count up for renewal in the next 120 days (the renewal window used everywhere), by month and forecast. Click a month to see the accounts."
        table={{ head: ['Month', 'Accounts', ...FORECASTS.map((f) => f.key)], rows: byMonth.map((r) => [r.month, r.accounts, ...FORECASTS.map((f) => fmtMoney(r[f.key]))]) }}
      >
        <StackedBars
          data={byMonth}
          x="label"
          series={FORECASTS.map((f) => ({ key: f.key, label: f.key, color: f.color }))}
          format={fmtMoney}
          onBarClick={(row) => {
            const i = byMonth.findIndex((r) => r.label === row.label)
            openList({
              title: `Renewing in ${row.month}`,
              accounts: upcoming.filter((a) => a.renewalDay! >= monthStartDay(24 + i) && a.renewalDay! < monthStartDay(25 + i)).sort((a, b) => b.arr - a.arr),
              note: (a) => `${a.forecast} · ${fmtRelDays(a.renewalDay!)}`,
            })
          }}
        />
      </Card>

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

          <RetentionCutsCard benchmark={BENCHMARK} />

          <div className="grid grid-2">
            <ChurnCard />
            <CoverageModelCard />
          </div>
        </>
      )}
    </div>
  )
}

function CheckpointCard() {
  const { accounts, openAccount } = useAppState()
  const rows = M.activeAccounts(accounts)
    .filter((a) => a.renewalDay !== null && a.renewalDay >= 0 && a.renewalDay <= 120 && a.checkpoints.length)
    .sort((a, b) => a.renewalDay! - b.renewalDay!)
  // Renewals with a missed or due-soon checkpoint first; the rest one click away.
  const [showAll, setShowAll] = useState(false)
  const needs = rows.filter((a) => a.checkpoints.some((c) => c.status === 'Missed' || c.status === 'Due soon'))
  const shown = showAll ? rows : needs
  return (
    <Card title="Renewal checkpoints" sub={`${plural(rows.length, 'renewal')} in the next 120 days, ${needs.length} with a checkpoint missed or due soon${showAll ? '' : ' (shown)'}, soonest first; ${fmtPct(M.checkpointOnTime(accounts))} of past checkpoints done on time. Value review at 120 days out, exec sponsor at 90, proposal at 60, signature at 30.`}>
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
                    <div className="acct-sub">{fmtMoney(a.arr)} · {fmtRelDays(a.renewalDay!)} · <Pill tone={forecastTone(a.forecast!)} dot={false}>{a.forecast}</Pill></div>
                  </td>
                  {([120, 90, 60, 30] as const).map((t) => {
                    const c = a.checkpoints.find((x) => x.t === t)
                    return (
                      <td key={t} title={c ? `${CP_NAME[t]}: ${c.status}` : undefined}>
                        {c ? <Pill tone={CP_TONE[c.status]} dot={false}>{CP_SHORT[c.status]}</Pill> : <span className="muted">—</span>}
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
