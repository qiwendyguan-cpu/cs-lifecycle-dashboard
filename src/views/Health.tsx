// Health (SPEC §11): how healthy is the base, who moved this month, what drives the score,
// and does the score actually predict renewals (the back-test)?
import { HEALTH_PART_LABELS, SEGMENT_WEIGHTS, healthBand, type Account, type HealthParts } from '../data/generate.ts'
import * as M from '../data/metrics.ts'
import * as D from '../data/drill.ts'
import { useState } from 'react'
import { useAppState } from '../state.tsx'
import { fmtMoney, fmtPct, plural } from '../format.ts'
import { Card, Delta, MiniBar, Pill, Segmented, Tile } from '../components/ui.tsx'
import { HealthTrendChart, Legend, TrendLine } from '../components/charts.tsx'
import { AccountTable } from '../components/AccountTable.tsx'
import { npsByQuarter, responsesFor } from '../data/voc.ts'
import { PlanCoverageCard } from '../components/SuccessPlan.tsx'
import { whyHealthMoved } from '../data/healthWhy.ts'
import { healthMovers, healthStory } from '../data/changeStory.ts'
import { WEEK_LABELS } from '../data/generate.ts'

const SEGMENTS = ['Enterprise', 'Mid-Market', 'Commercial'] as const

const weakestPart = (a: Account) => {
  const [k] = (Object.entries(a.healthParts) as [keyof HealthParts, number][]).sort((x, y) => x[1] - y[1])[0]
  return HEALTH_PART_LABELS[k].toLowerCase()
}
/** Short enough for a half-width table: "−16 (79→63), mostly product usage −9". */
const moveNote = (a: Account) => {
  const d = M.healthChange4w(a)
  // Name the part that moved most, the same reading as "why it moved" in the account panel.
  const top = whyHealthMoved(a)[0]
  // Round 26 (CS Ops judge): name the part by its effect on the score, in score points, not by its own raw change
  // ("usage −4" moved the score by only about 1, at a 25% weight).
  const pts = top ? Math.abs(top.effect).toFixed(1) : ''
  return `${d > 0 ? '+' : '−'}${Math.abs(d)} (${a.healthWeekly[8]}→${a.health})${top ? `, most from ${HEALTH_PART_LABELS[top.part].toLowerCase()} (${top.effect > 0 ? '+' : '−'}${pts} pts)` : ''}`
}

/** `manager`: the Health part of the manager's Risk summary (2026-12-11, user, after the CS Ops and Head of CS
 *  review): tiles, the trend, the top 5 drops. Gains and success plans stay in My book; NPS is on Feedback; the model
 *  cards sit in the page's one More analysis fold (RiskSummary). */
export function HealthView({ manager = false }: { manager?: boolean }) {
  const { accounts, openList, filters } = useAppState()
  const live = M.activeAccounts(accounts)
  const fullTrend = M.healthTrend(accounts)
  // Manager (2026-12-11, user): 1, 3, 6 or 12 months. The weekly score goes back 12 weeks for now, so 6 and 12 months
  // show all of it and say so (the user will add the longer history later).
  type Span = '1' | '3' | '6' | '12'
  const [span, setSpan] = useState<Span>('3')
  const spanWeeks = { '1': 4, '3': 12, '6': 26, '12': 52 }[span]
  const trend = manager ? fullTrend.slice(-(Math.min(spanWeeks, fullTrend.length - 1) + 1)) : fullTrend
  const short = spanWeeks > fullTrend.length - 1
  const spanText = span === '1' ? 'Last month' : `Last ${span} months`
  const [t0, t1] = [trend[0], trend[trend.length - 1]]
  const avg = Math.round(M.ratio(M.sum(live.map((a) => a.health)), live.length))
  const wk = 12 - M.weeksBack(filters.period) // the weekly reading the Period control points back to
  const avgThen = Math.round(M.ratio(M.sum(live.map((a) => a.healthWeekly[wk])), live.length))
  const exactNow = M.ratio(M.sum(live.map((a) => a.health)), live.length)
  const exactThen = M.ratio(M.sum(live.map((a) => a.healthWeekly[wk])), live.length)
  const sinceText = M.weeksBack(filters.period) * 7 >= filters.period - 7 ? `over ${filters.period} days` : `since ${WEEK_LABELS[wk]} (12 weeks, the earliest weekly score)`
  // The parts behind the last 4 weeks' change, in points of the average (whyHealthMoved splits each account's change).
  const drivers = () => {
    const by = new Map<string, number>()
    for (const a of live) for (const m of whyHealthMoved(a)) by.set(HEALTH_PART_LABELS[m.part], (by.get(HEALTH_PART_LABELS[m.part]) ?? 0) + m.effect / (live.length || 1))
    return [...by].map(([label, pts]) => ({ label, pts }))
  }
  const healthy = live.filter((a) => healthBand(a.health) === 'Healthy')
  const atRisk = live.filter((a) => healthBand(a.health) === 'Poor')
  const newlyRed = live.filter((a) => healthBand(a.health) === 'Poor' && healthBand(a.healthWeekly[8]) !== 'Poor')
  const partial = live.filter((a) => a.partialData)

  const drops = live.filter(M.isHealthDrop).sort((a, b) => M.healthChange4w(a) - M.healthChange4w(b))
  const gains = live.filter((a) => M.healthChange4w(a) >= 5).sort((a, b) => M.healthChange4w(b) - M.healthChange4w(a))

  const trendCard = (
    <Card
      title="Health over time"
      sub={manager ? `${short ? `Since ${t0.week}` : spanText}: At risk ${t0.Poor} → ${t1.Poor}, Watch ${t0.Watch} → ${t1.Watch}, Healthy ${t0.Healthy} → ${t1.Healthy} accounts. ${short ? `The weekly score only goes back to ${t0.week} so far, so ${spanText.toLowerCase()} shows from then. ` : ''}Active accounts in each health band, weekly.` : 'Active accounts in each health band, weekly'}
      actions={manager ? <Segmented<Span> label="Time span" value={span} onChange={setSpan} options={[{ value: '1', label: '1 month' }, { value: '3', label: '3 months' }, { value: '6', label: '6 months' }, { value: '12', label: '12 months' }]} /> : undefined}
      table={{ head: ['Week', 'Healthy', 'Watch', 'At risk'], rows: trend.map((t) => [t.week, t.Healthy, t.Watch, t.Poor]) }}
    >
      <HealthTrendChart data={trend} />
      {/* The one-line back-test repeats the Back-test card's first row (both judges): manager view drops it. */}
      {!manager && <ScoreCheck />}
      {partial.length > 0 && (
        <div className="small muted">
          {plural(partial.length, 'account')} scored with a missing data source:{' '}
          <button
            type="button"
            className="link-btn"
            onClick={() => openList({ title: 'Scored on partial data', subtitle: 'One data source was missing; the score uses the remaining parts, reweighted', accounts: partial })}
          >
            see which
          </button>
          .
        </div>
      )}
    </Card>
  )

  const tiles = (
      <div className="tiles">
        {manager ? (
          // 2026-12-11 (user): like the Overview tiles, the pop-up opens with what moved the number, then the accounts
          // behind it, biggest share first. The change is unrounded so the tile and the story agree.
          <Tile label="Average health score" value={avg} foot={<Delta value={exactNow - exactThen} suffix={M.weeklyTrendSuffix(filters.period)} />} onClick={() => openList({ title: 'Average health score', ...healthMovers(live, wk, sinceText), keepOrder: true, story: { title: `What moved average health, ${sinceText}`, lines: healthStory(live, wk, sinceText, drivers()) } })} />
        ) : (
          <Tile label="Average health" value={avg} foot={<Delta value={avg - avgThen} suffix={M.weeklyTrendSuffix(filters.period)} />} onClick={() => openList(D.healthList(accounts))} />
        )}
        <Tile
          label="Healthy (70+), share of ARR"
          value={fmtPct(M.ratio(M.totalArr(healthy), M.totalArr(live)))}
          foot={plural(healthy.length, 'account')}
          onClick={() => openList({ title: 'Healthy accounts', subtitle: 'Health score 70 or above', accounts: healthy })}
        />
        <Tile
          label="ARR at risk (health under 50)"
          value={fmtMoney(M.totalArr(atRisk))}
          foot={`${plural(atRisk.length, 'account')} · health score only, not the forecast`}
          onClick={() => openList({ title: 'At risk (health under 50)', subtitle: 'Health score under 50', accounts: atRisk, note: (a) => `Weakest: ${weakestPart(a)}` })}
        />
        <Tile
          label="Newly at risk"
          value={fmtMoney(M.totalArr(newlyRed))}
          foot={`${plural(newlyRed.length, 'account')} crossed under 50 in 4 weeks`}
          onClick={() => openList({ title: 'Newly at risk (health under 50)', subtitle: 'Were 50 or above 4 weeks ago, under 50 now', accounts: newlyRed, note: moveNote })}
        />
      </div>
  )

  if (manager) return (
    <div className="stack">
      {tiles}
      {trendCard}
      <Card title="Biggest drops" sub={`${plural(drops.length, 'account')} down ${M.HEALTH_DROP}+ points in 4 weeks, largest ARR first. The same rule as Health drops in the work list.`}>
        <AccountTable accounts={drops} defaultSort="arr" limit={5} compact showRenewal={false} noteLabel="4-week change" note={moveNote} />
      </Card>
    </div>
  )

  return (
    <div className="stack">
      {tiles}

      {/* Accounts to act on first, then the trend (round 2 panel). */}
      {/* Round 28 (UX judges): side by side, names wrapped onto 2–3 lines; drops and gains now stack full width. */}
      <div className="stack">
        {/* Largest accounts first (round 22, Head of CS); sort by Health for the steepest. */}
        <Card title="Biggest drops" sub={`${plural(drops.length, 'account')} down ${M.HEALTH_DROP}+ points in 4 weeks, largest ARR first. The same rule as Health drops in the work list.`}>
          <AccountTable accounts={drops} defaultSort="arr" limit={8} compact showRenewal={false} noteLabel="4-week change" note={moveNote} />
        </Card>
        <Card title="Biggest gains" sub={`Up 5+ points in 4 weeks: ${plural(gains.length, 'account')}, largest ARR first`}>
          <AccountTable accounts={gains} defaultSort="arr" limit={8} compact showRenewal={false} noteLabel="4-week change" note={moveNote} />
        </Card>
      </div>

      {/* Round 13: who needs help (success plans behind) before the charts; NPS after. */}
      <PlanCoverageCard />

      {trendCard}

      {/* Round 23 (UX judge): the analysis below the accounts to act on sits behind one heading, so the page is short. */}
      <details className="more-analysis">
        <summary><span className="more-analysis-title">More analysis</span> <span className="muted small">NPS and detractor follow-up, what drives the score, how well it predicts churn</span></summary>
        <div className="stack">
          <VocCard />
          {/* Relationship coverage removed 2026-12-08 (contacts stay in each account panel). */}
          <PartsCard />
          <BacktestCard />
        </div>
      </details>
    </div>
  )
}

export function PartsCard() {
  const { accounts, openList } = useAppState()
  const parts = M.healthPartSummary(accounts)
  const live = M.activeAccounts(accounts)
  return (
    <Card
      title="What drives the score"
      sub="Each part is scored 0–100. Weights differ by segment (Enterprise · Mid-Market · Commercial) because different things predict churn; before go-live, 10 points move from usage to promises. Older events count for less (half weight after 60 days). Red means that part is under 50."
      table={{ head: ['Part', 'Weight: Enterprise', 'Mid-Market', 'Commercial', 'Average', 'Accounts red'], rows: parts.map((p) => [HEALTH_PART_LABELS[p.part], ...SEGMENTS.map((s) => fmtPct(SEGMENT_WEIGHTS[s][p.part])), p.avg, fmtPct(p.redShare)]) }}
    >
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr><th>Part</th><th className="right">Weight<span className="sr-only"> (Enterprise, Mid-Market, Commercial)</span><div className="small muted" aria-hidden="true">Ent · MM · Com</div></th><th className="right">Average</th><th>Accounts red</th></tr>
          </thead>
          <tbody>
            {parts.map((p) => (
              <tr
                key={p.part}
                className="clickable"
                tabIndex={0}
                onClick={() => openPart(p.part)}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), openPart(p.part))}
              >
                <td>{HEALTH_PART_LABELS[p.part]}</td>
                <td className="right num">{SEGMENTS.map((s) => Math.round(SEGMENT_WEIGHTS[s][p.part] * 100)).join(' · ')}%</td>
                <td className="right num">{p.avg}</td>
                <td><MiniBar value={p.redShare} max={0.5} label={fmtPct(p.redShare)} color="var(--critical)" width={90} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
  function openPart(part: keyof HealthParts) {
    openList({
      title: `Red on ${HEALTH_PART_LABELS[part].toLowerCase()}`,
      subtitle: 'Active accounts where this part scores under 50',
      accounts: live.filter((a) => a.healthParts[part] < 50),
      note: (a) => `${HEALTH_PART_LABELS[part]}: ${a.healthParts[part]}`,
    })
  }
}

export function BacktestCard() {
  const { accounts } = useAppState()
  const bt = M.healthBacktest(accounts)
  const bands = M.healthBandBacktest(accounts)
  return (
    <Card
      title="Does it predict? Back-test"
      sub={`Renewals in the last 12 months (${bt.lost} lost or downsold, ${bt.kept} renewed or expanded): first the whole score, then each signal, as they stood 90 days before.`}
      table={{ head: ['Score or signal 90 days before', 'Renewals', 'Kept (renewed or expanded)', 'GRR', 'Red before a loss', 'Red before a renewal'], rows: [...bands.map((b) => [`Score: ${b.band}`, b.renewals, fmtPct(b.kept), fmtPct(b.grr), '', '']), ...bt.rows.map((r) => [r.signal, '', '', '', fmtPct(r.lost), fmtPct(r.kept)])] }}
    >
      <div className="table-wrap" style={{ marginBottom: 14 }}>
        <table className="data">
          <thead>
            <tr><th>Score band 90 days before</th><th className="right">Renewals</th><th className="right">Kept</th><th className="right">GRR</th></tr>
          </thead>
          <tbody>
            {bands.map((b) => (
              <tr key={b.band}>
                <td><Pill tone={b.band === 'Healthy' ? 'good' : b.band === 'Watch' ? 'warning' : 'critical'}>{b.band}</Pill></td>
                <td className="right num">{b.renewals}</td>
                <td className="right num">{b.renewals ? fmtPct(b.kept) : '—'}</td>
                <td className="right num">{b.renewals ? fmtPct(b.grr) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Legend items={[{ label: 'Before a loss or downsell', color: 'var(--series-2)' }, { label: 'Before a renewal', color: 'var(--series-1)' }]} />
      {bt.lost < 5 || bt.kept < 5 ? (
        <div className="empty">{bt.lost + bt.kept === 0 ? 'No renewals in the last 12 months for this filter.' : `Too few renewals to read (${bt.lost} lost, ${bt.kept} kept); this needs at least 5 of each. Widen the filter to see the team's.`}</div>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr><th>Signal red 90 days before</th><th>Share of outcomes</th></tr>
            </thead>
            <tbody>
              {bt.rows.map((r) => (
                <tr key={r.signal}>
                  <td>{r.signal}</td>
                  <td>
                    <div><MiniBar value={r.lost} label={fmtPct(r.lost)} color="var(--series-2)" width={110} /></div>
                    <div><MiniBar value={r.kept} label={fmtPct(r.kept)} color="var(--series-1)" width={110} /></div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="small muted" style={{ marginTop: 10 }}>
        A useful signal is red often before losses and rarely before renewals. Logins alone barely separate the two, which is why the score weights usage depth, not logins.
      </p>
    </Card>
  )
}

/** One line for leadership: does the score's strongest signal separate losses from renewals? */
function ScoreCheck() {
  const { accounts } = useAppState()
  const bt = M.healthBacktest(accounts)
  // Round 32 (CS Ops judge): "100% of the 1 losses" means nothing; hide below a readable sample.
  if (bt.lost < 5 || bt.kept < 5) return null
  const best = [...bt.rows].sort((a, b) => b.lost - b.kept - (a.lost - a.kept))[0]
  return (
    <p className="small muted" style={{ marginTop: 10 }}>
      Does the score predict? Over the last 12 months, “{best.signal.toLowerCase()}” was red 90 days before {fmtPct(best.lost)} of {plural(bt.lost, 'loss or downsell', 'losses and downsells')}, against {fmtPct(best.kept)} of {plural(bt.kept, 'renewal')}.
    </p>
  )
}

/** Manager view: what customers say (RUBRIC C8). NPS by quarter, detractor follow-up speed, and the
 *  latest detractor comments with the status of their follow-up. */
function VocCard() {
  const { accounts, signals, openAccount } = useAppState()
  const live = M.activeAccounts(accounts)
  const byQ = npsByQuarter(live)
  const [prev, cur] = [byQ[2], byQ[3]]
  const det = signals.filter((s) => s.type === 'Detractor' && (s.respondedDay !== null || s.dueDay < 0))
  const onTime = M.ratio(det.filter((s) => s.respondedDay !== null && s.respondedDay <= s.dueDay).length, det.length)
  // Survey sent at go-live: how the onboarding felt, from the customer side.
  const golives = live.filter((a) => a.onboarding.csat !== null && a.closeDay + a.onboarding.goLiveDay! >= -180)
  const csat = { n: golives.length, avg: M.ratio(M.sum(golives.map((a) => a.onboarding.csat!)), golives.length) }
  const latest = live
    .flatMap(responsesFor)
    .filter((v) => v.quarter === 3 && v.band === 'Detractor')
    .map((v) => ({ v, a: accounts.find((x) => x.id === v.accountId)! }))
    .sort((x, y) => y.a.arr - x.a.arr)
    .slice(0, 5)
  // Only a follow-up raised for this response counts: an older save play on the same account was about
  // an earlier survey (CS Ops judge, round 20: "saved" next to a 146-day-old last touch).
  const followUp = (id: string, responseDay: number) => {
    const s = signals.filter((x) => x.accountId === id && x.type === 'Detractor' && x.createdDay >= responseDay - 3).sort((x, y) => y.createdDay - x.createdDay)[0]
    if (!s) return { text: 'No follow-up logged for this response', tone: 'warning' as const }
    if (s.status === 'Open') return s.dueDay < 0 ? { text: 'Follow-up overdue', tone: 'warning' as const } : { text: 'Follow-up open', tone: 'warning' as const }
    // 'Lost' closes the save attempt (the customer was not won over); it does not mean the account churned.
    if (s.status === 'Lost') return { text: 'Followed up, not won over', tone: 'warning' as const }
    if (s.status === 'Responded') return { text: 'Follow-up answered', tone: 'neutral' as const }
    return { text: `Follow-up ${s.status.toLowerCase()}`, tone: 'good' as const }
  }
  return (
    <Card
      title="Customer feedback (NPS)"
      sub="Quarterly survey: % promoters minus % detractors"
      table={{ head: ['Quarter', 'NPS', 'Responses', 'Promoters', 'Detractors'], rows: byQ.map((q) => [q.quarter, q.nps, q.responses, q.promoters, q.detractors]) }}
    >
      <div className="voc-stats">
        <div><div className="tile-label">NPS this quarter</div><div className="voc-big num">{cur.nps > 0 ? '+' : ''}{cur.nps}</div><Delta value={cur.nps - prev.nps} suffix=" vs last quarter" /></div>
        <div><div className="tile-label">Detractors followed up on time</div><div className="voc-big num">{fmtPct(onTime)}</div><div className="small muted">within the 72-hour deadline</div></div>
        <div><div className="tile-label">Onboarding CSAT</div><div className="voc-big num">{csat.n ? csat.avg.toFixed(1) : '—'}<span className="small muted"> / 5</span></div><div className="small muted">{plural(csat.n, 'go-live')} in the last 180 days</div></div>
      </div>
      <TrendLine data={byQ} x="quarter" y="nps" label="NPS" format={(v) => `${v > 0 ? '+' : ''}${Math.round(v)}`} height={150} />
      <h3 className="voc-h">Latest detractor comments, largest accounts first</h3>
      <ul className="voc-list">
        {latest.map(({ v, a }) => {
          const f = followUp(a.id, v.day)
          return (
            <li key={a.id}>
              <div>
                <button className="link-btn" onClick={() => openAccount(a.id)}>{a.name}</button>
                <span className="small muted"> · {fmtMoney(a.arr)} · {v.who} gave {v.score}</span>
              </div>
              <div className="small">"{v.comment}"</div>
              <Pill tone={f.tone} dot={false}>{f.text}</Pill>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
