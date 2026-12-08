// Health (SPEC §11): how healthy is the base, who moved this month, what drives the score,
// and does the score actually predict renewals (the back-test)?
import { HEALTH_PART_LABELS, SEGMENT_WEIGHTS, healthBand, type Account, type HealthParts } from '../data/generate.ts'
import * as M from '../data/metrics.ts'
import * as D from '../data/drill.ts'
import { useAppState } from '../state.tsx'
import { fmtMoney, fmtPct, plural } from '../format.ts'
import { Card, Delta, MiniBar, Pill, Tile } from '../components/ui.tsx'
import { HealthTrendChart, Legend, TrendLine } from '../components/charts.tsx'
import { AccountTable } from '../components/AccountTable.tsx'
import { coverageOf } from '../data/relationships.ts'
import { npsByQuarter, responsesFor } from '../data/voc.ts'
import { PlanCoverageCard } from '../components/SuccessPlan.tsx'
import { whyHealthMoved } from '../data/healthWhy.ts'

const SEGMENTS = ['Enterprise', 'Mid-Market', 'SMB'] as const

const weakestPart = (a: Account) => {
  const [k] = (Object.entries(a.healthParts) as [keyof HealthParts, number][]).sort((x, y) => x[1] - y[1])[0]
  return HEALTH_PART_LABELS[k].toLowerCase()
}
/** Short enough for a half-width table: "−16 (79→63), mostly product usage −9". */
const moveNote = (a: Account) => {
  const d = M.healthChange4w(a)
  // Name the part that moved most, the same reading as "why it moved" in the account panel.
  const top = whyHealthMoved(a)[0]
  return `${d > 0 ? '+' : '−'}${Math.abs(d)} (${a.healthWeekly[8]}→${a.health})${top ? `, mostly ${HEALTH_PART_LABELS[top.part].toLowerCase()} ${top.change > 0 ? '+' : '−'}${Math.abs(top.change)}` : ''}`
}

export function HealthView() {
  const { accounts, openList, filters } = useAppState()
  const live = M.activeAccounts(accounts)
  const trend = M.healthTrend(accounts)
  const avg = Math.round(M.ratio(M.sum(live.map((a) => a.health)), live.length))
  const wk = 12 - M.weeksBack(filters.period) // the weekly reading the Period control points back to
  const avgThen = Math.round(M.ratio(M.sum(live.map((a) => a.healthWeekly[wk])), live.length))
  const healthy = live.filter((a) => healthBand(a.health) === 'Healthy')
  const atRisk = live.filter((a) => healthBand(a.health) === 'Poor')
  const newlyRed = live.filter((a) => healthBand(a.health) === 'Poor' && healthBand(a.healthWeekly[8]) !== 'Poor')
  const partial = live.filter((a) => a.partialData)

  const drops = live.filter((a) => M.healthChange4w(a) <= -5).sort((a, b) => M.healthChange4w(a) - M.healthChange4w(b))
  const gains = live.filter((a) => M.healthChange4w(a) >= 5).sort((a, b) => M.healthChange4w(b) - M.healthChange4w(a))

  const trendCard = (
    <Card
      title="Health over time"
      sub="Active accounts in each health band, weekly"
      table={{ head: ['Week', 'Healthy', 'Watch', 'Poor'], rows: trend.map((t) => [t.week, t.Healthy, t.Watch, t.Poor]) }}
    >
      <HealthTrendChart data={trend} />
      <ScoreCheck />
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

  return (
    <div className="stack">
      <div className="tiles">
        <Tile label="Average health" value={avg} foot={<Delta value={avg - avgThen} suffix={M.weeklyTrendSuffix(filters.period)} />} onClick={() => openList(D.healthList(accounts))} />
        <Tile
          label="Healthy (70+), share of ARR"
          value={fmtPct(M.ratio(M.totalArr(healthy), M.totalArr(live)))}
          foot={plural(healthy.length, 'account')}
          onClick={() => openList({ title: 'Healthy accounts', subtitle: 'Health score 70 or above', accounts: healthy })}
        />
        <Tile
          label="ARR in Poor health"
          value={fmtMoney(M.totalArr(atRisk))}
          foot={plural(atRisk.length, 'account')}
          onClick={() => openList({ title: 'Poor health', subtitle: 'Health score under 50', accounts: atRisk, note: (a) => `Weakest: ${weakestPart(a)}` })}
        />
        <Tile
          label="Newly Poor"
          value={fmtMoney(M.totalArr(newlyRed))}
          foot={`${plural(newlyRed.length, 'account')} crossed under 50 in 4 weeks`}
          onClick={() => openList({ title: 'Newly Poor', subtitle: 'Were 50 or above 4 weeks ago, under 50 now', accounts: newlyRed, note: moveNote })}
        />
      </div>

      {/* Accounts to act on first, then the trend (round 2 panel). */}
      <div className="grid grid-2">
        <Card title="Biggest drops" sub={`Down 5+ points in 4 weeks: ${plural(drops.length, 'account')}`}>
          <AccountTable accounts={drops} defaultSort="given" limit={8} compact showRenewal={false} noteLabel="4-week change" note={moveNote} />
        </Card>
        <Card title="Biggest gains" sub={`Up 5+ points in 4 weeks: ${plural(gains.length, 'account')}`}>
          <AccountTable accounts={gains} defaultSort="given" limit={8} compact showRenewal={false} noteLabel="4-week change" note={moveNote} />
        </Card>
      </div>

      {trendCard}

      <div className="grid grid-2">
        <VocCard />
        <PlanCoverageCard />
      </div>

      <div className="grid grid-2">
        <CoverageCard />
        <PartsCard />
      </div>

      <BacktestCard />
    </div>
  )
}

function PartsCard() {
  const { accounts, openList } = useAppState()
  const parts = M.healthPartSummary(accounts)
  const live = M.activeAccounts(accounts)
  return (
    <Card
      title="What drives the score"
      sub="Each part is scored 0–100. Weights differ by segment (Enterprise · Mid-Market · SMB) because different things predict churn; before go-live, 10 points move from usage to promises. Older events count for less (half weight after 60 days). Red means that part is under 50."
      table={{ head: ['Part', 'Weight: Enterprise', 'Mid-Market', 'SMB', 'Average', 'Accounts red'], rows: parts.map((p) => [HEALTH_PART_LABELS[p.part], ...SEGMENTS.map((s) => fmtPct(SEGMENT_WEIGHTS[s][p.part])), p.avg, fmtPct(p.redShare)]) }}
    >
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr><th>Part</th><th className="right">Weight<span className="sr-only"> (Enterprise, Mid-Market, SMB)</span><div className="small muted" aria-hidden="true">Ent · MM · SMB</div></th><th className="right">Average</th><th>Accounts red</th></tr>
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

function BacktestCard() {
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
      {bt.lost + bt.kept === 0 ? (
        <div className="empty">No renewals in the last 12 months for this filter.</div>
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
  if (!bt.lost || !bt.kept) return null
  const best = [...bt.rows].sort((a, b) => b.lost - b.kept - (a.lost - a.kept))[0]
  return (
    <p className="small muted" style={{ marginTop: 10 }}>
      Does the score predict? Over the last 12 months, “{best.signal.toLowerCase()}” was red 90 days before {fmtPct(best.lost)} of the {bt.lost} losses and
      downsells, against {fmtPct(best.kept)} of the {bt.kept} renewals.
    </p>
  )
}

/** Manager view: relationship gaps across the book (RUBRIC C7). Each row opens its accounts. */
function CoverageCard() {
  const { accounts, openList } = useAppState()
  const live = M.activeAccounts(accounts)
  const withCov = live.map((a) => ({ a, cov: coverageOf(a) }))
  const rows: { label: string; why: string; list: Account[] }[] = [
    { label: 'Single-threaded', why: 'One or no contacts reached in 90 days', list: withCov.filter((x) => x.cov.singleThreaded).map((x) => x.a) },
    { label: 'No exec sponsor', why: 'Nobody senior to escalate to or renew with', list: withCov.filter((x) => !x.cov.hasSponsor).map((x) => x.a) },
    { label: 'New champion', why: 'Champion changed in the last 90 days', list: withCov.filter((x) => x.cov.championChanged).map((x) => x.a) },
    { label: 'Champion unhappy', why: 'Champion scored 0–6 on a survey in the last 90 days, or sentiment is low', list: withCov.filter((x) => x.cov.gaps.includes('Champion unhappy')).map((x) => x.a) },
  ]
  return (
    <Card title="Relationship coverage" sub="Gaps that make an account easy to lose. Click a row for its accounts.">
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr><th>Gap</th><th className="right">Accounts</th><th className="right">ARR</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <td>
                  <button className="link-btn" onClick={() => openList({ title: r.label, subtitle: r.why, accounts: [...r.list].sort((x, y) => y.arr - x.arr), note: (a) => coverageOf(a).gaps.join(' · ') })}>
                    {r.label}
                  </button>
                  <div className="acct-sub">{r.why}</div>
                </td>
                <td className="right num">{r.list.length}</td>
                <td className="right num">{fmtMoney(M.totalArr(r.list))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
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
  const followUp = (id: string) => {
    const s = signals.filter((x) => x.accountId === id && x.type === 'Detractor').sort((x, y) => y.createdDay - x.createdDay)[0]
    if (!s) return { text: 'No follow-up yet (in the CSM queue)', tone: 'warning' as const }
    if (s.status === 'Open') return s.dueDay < 0 ? { text: 'Follow-up overdue', tone: 'critical' as const } : { text: 'Follow-up open', tone: 'warning' as const }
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
          const f = followUp(a.id)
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
