// Health (SPEC §11): how healthy is the base, who moved this month, what drives the score,
// and does the score actually predict renewals (the back-test)?
import { HEALTH_PART_LABELS, HEALTH_WEIGHTS, healthBand, type Account, type HealthParts } from '../data/generate.ts'
import * as M from '../data/metrics.ts'
import { useAppState } from '../state.tsx'
import { fmtMoney, fmtPct, plural } from '../format.ts'
import { Card, Delta, MiniBar, Tile } from '../components/ui.tsx'
import { HealthTrendChart, Legend } from '../components/charts.tsx'
import { AccountTable } from '../components/AccountTable.tsx'

const weakestPart = (a: Account) => {
  const [k] = (Object.entries(a.healthParts) as [keyof HealthParts, number][]).sort((x, y) => x[1] - y[1])[0]
  return HEALTH_PART_LABELS[k].toLowerCase()
}
const SHORT_PART: Record<keyof HealthParts, string> = { usage: 'usage', stakeholders: 'stakeholders', support: 'support', commercial: 'commercial', sentiment: 'sentiment', promises: 'promises' }
const weakestKey = (a: Account) => (Object.entries(a.healthParts) as [keyof HealthParts, number][]).sort((x, y) => x[1] - y[1])[0][0]
/** Short enough for a half-width table: "−16 (79→63), weakest usage". */
const moveNote = (a: Account) => {
  const d = M.healthChange4w(a)
  return `${d > 0 ? '+' : '−'}${Math.abs(d)} (${a.healthWeekly[8]}→${a.health}), weakest ${SHORT_PART[weakestKey(a)]}`
}

export function HealthView() {
  const { accounts, filters, openList } = useAppState()
  const lead = filters.persona === 'leadership'
  const live = M.activeAccounts(accounts)
  const trend = M.healthTrend(accounts)
  const avg = Math.round(M.ratio(M.sum(live.map((a) => a.health)), live.length))
  const avg4w = Math.round(M.ratio(M.sum(live.map((a) => a.healthWeekly[8])), live.length))
  const healthy = live.filter((a) => healthBand(a.health) === 'Healthy')
  const atRisk = live.filter((a) => healthBand(a.health) === 'At risk')
  const newlyRed = live.filter((a) => healthBand(a.health) === 'At risk' && healthBand(a.healthWeekly[8]) !== 'At risk')
  const partial = live.filter((a) => a.partialData)

  const drops = live.filter((a) => M.healthChange4w(a) <= -5).sort((a, b) => M.healthChange4w(a) - M.healthChange4w(b))
  const gains = live.filter((a) => M.healthChange4w(a) >= 5).sort((a, b) => M.healthChange4w(b) - M.healthChange4w(a))

  const trendCard = (
    <Card
      title="Health over time"
      sub="Active accounts in each health band, weekly"
      table={{ head: ['Week', 'Healthy', 'Watch', 'At risk'], rows: trend.map((t) => [t.week, t.Healthy, t.Watch, t['At risk']]) }}
    >
      <HealthTrendChart data={trend} />
      {lead && <ScoreCheck />}
    </Card>
  )

  if (lead) {
    return (
      <div className="stack">
        <div className="tiles">
          <Tile
            label="Healthy (70+)"
            value={fmtPct(M.ratio(M.totalArr(healthy), M.totalArr(live)))}
            foot={`of ARR · ${plural(healthy.length, 'account')}`}
            onClick={() => openList({ title: 'Healthy accounts', subtitle: 'Health score 70 or above', accounts: healthy })}
          />
          <Tile
            label="ARR with health under 50"
            value={fmtMoney(M.totalArr(atRisk))}
            danger
            foot={plural(atRisk.length, 'account')}
            onClick={() => openList({ title: 'At-risk accounts', subtitle: 'Health score under 50', accounts: atRisk, note: (a) => `Weakest: ${weakestPart(a)}` })}
          />
          <Tile
            label="Newly under 50"
            value={fmtMoney(M.totalArr(newlyRed))}
            foot={`${plural(newlyRed.length, 'account')} crossed under 50 in 4 weeks`}
            onClick={() => openList({ title: 'Newly at risk', subtitle: 'Were 50 or above 4 weeks ago, under 50 now', accounts: newlyRed, note: moveNote })}
          />
        </div>
        {trendCard}
      </div>
    )
  }

  return (
    <div className="stack">
      <div className="tiles">
        <Tile label="Average health" value={avg} foot={<Delta value={avg - avg4w} suffix="vs 4 weeks ago" />} />
        <Tile
          label="Healthy (70+)"
          value={fmtPct(M.ratio(healthy.length, live.length))}
          foot={plural(healthy.length, 'account')}
          onClick={() => openList({ title: 'Healthy accounts', subtitle: 'Health score 70 or above', accounts: healthy })}
        />
        <Tile
          label="At risk (under 50)"
          value={fmtPct(M.ratio(atRisk.length, live.length))}
          danger
          foot={plural(atRisk.length, 'account')}
          onClick={() => openList({ title: 'At-risk accounts', subtitle: 'Health score under 50', accounts: atRisk, note: (a) => `Weakest: ${weakestPart(a)}` })}
        />
        <Tile
          label="Newly at risk"
          value={newlyRed.length}
          foot="Crossed under 50 in the last 4 weeks"
          onClick={() => openList({ title: 'Newly at risk', subtitle: 'Were 50 or above 4 weeks ago, under 50 now', accounts: newlyRed, note: moveNote })}
        />
        <Tile
          label="Partial data"
          value={partial.length}
          foot="Scored with a missing source"
          onClick={() =>
            openList({ title: 'Scored on partial data', subtitle: 'One data source was missing; the score uses the remaining parts, reweighted', accounts: partial })
          }
        />
      </div>

      {trendCard}

      <div className="grid grid-2">
        <Card title="Biggest drops" sub={`Down 5+ points in 4 weeks: ${plural(drops.length, 'account')}`}>
          <AccountTable accounts={drops} defaultSort="given" limit={8} compact showRenewal={false} noteLabel="4-week change" note={moveNote} />
        </Card>
        <Card title="Biggest gains" sub={`Up 5+ points in 4 weeks: ${plural(gains.length, 'account')}`}>
          <AccountTable accounts={gains} defaultSort="given" limit={8} compact showRenewal={false} noteLabel="4-week change" note={moveNote} />
        </Card>
      </div>

      <div className="grid grid-2">
        <PartsCard />
        <BacktestCard />
      </div>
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
      sub="Each part is scored 0–100; the weights add to 100%. Red means that part is under 50."
      table={{ head: ['Part', 'Weight', 'Average', 'Accounts red'], rows: parts.map((p) => [HEALTH_PART_LABELS[p.part], fmtPct(HEALTH_WEIGHTS[p.part]), p.avg, fmtPct(p.redShare)]) }}
    >
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr><th>Part</th><th className="right">Weight</th><th className="right">Average</th><th>Accounts red</th></tr>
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
                <td className="right num">{fmtPct(HEALTH_WEIGHTS[p.part])}</td>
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
  return (
    <Card
      title="Does it predict? Back-test"
      sub={`Renewals in the last 12 months: how often each signal was red 90 days before. ${bt.lost} lost or downsold, ${bt.kept} renewed or expanded.`}
      table={{ head: ['Signal', 'Red before a loss', 'Red before a renewal'], rows: bt.rows.map((r) => [r.signal, fmtPct(r.lost), fmtPct(r.kept)]) }}
    >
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
