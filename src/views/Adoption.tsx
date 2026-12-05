// Adoption (SPEC §11): are live customers using what they bought?
import { FEATURES, type Account } from '../data/generate.ts'
import * as M from '../data/metrics.ts'
import { useAppState } from '../state.tsx'
import { fmtMoney, fmtPct, plural } from '../format.ts'
import { BarList, Card, Tile } from '../components/ui.tsx'
import { AccountTable } from '../components/AccountTable.tsx'

const BUCKETS: [string, number, number][] = [['Under 40%', 0, 0.4], ['40–60%', 0.4, 0.6], ['60–80%', 0.6, 0.8], ['80–95%', 0.8, 0.95], ['95%+', 0.95, 9]]
/** Change in active seats over the last 4 weeks, as a share of seats bought. */
const seatTrend = (a: Account) => (a.activeSeatsWeekly[12] - a.activeSeatsWeekly[8]) / a.seats
const adoptionNote = (a: Account) => {
  const t = seatTrend(a)
  const trend = Math.abs(t) < 0.02 ? 'flat' : `${t > 0 ? '+' : '−'}${fmtPct(Math.abs(t))} in 4 weeks`
  return `${fmtPct(M.utilization(a))} of seats active (${trend}) · ${M.featureBreadth(a)} of ${FEATURES.length} features`
}

export function AdoptionView() {
  const { accounts, filters, openList } = useAppState()
  const lead = filters.persona === 'leadership'
  const live = M.liveAccounts(accounts)
  const utils = live.map(M.utilization)
  const under40 = live.filter((a) => M.utilization(a) < 0.4)
  const nearCap = M.nearLicenseCap(accounts)
  const falling = live.filter((a) => seatTrend(a) <= -0.1)
  const features = M.featureAdoption(accounts).sort((a, b) => b.pct - a.pct)
  const breadth = M.median(live.map(M.featureBreadth))

  const bucketList = (label: string) => {
    const [, lo, hi] = BUCKETS.find((b) => b[0] === label)!
    openList({
      title: `License utilization ${label}`,
      subtitle: 'Live accounts, share of purchased seats active in the last 30 days',
      accounts: live.filter((a) => M.utilization(a) >= lo && M.utilization(a) < hi),
      note: adoptionNote,
    })
  }

  const measure = (lo: number, hi: number) => {
    const xs = live.filter((a) => M.utilization(a) >= lo && M.utilization(a) < hi)
    return lead ? M.totalArr(xs) : xs.length
  }
  const bands = BUCKETS.map(([bucket, lo, hi]) => ({ bucket, value: measure(lo, hi) }))
  const fmtBand = (v: number) => (lead ? fmtMoney(v) : String(v))
  const utilCard = (
    <Card
      title={lead ? 'ARR by license utilization' : 'License utilization'}
      sub={`Live accounts by share of purchased seats active in the last 30 days${lead ? ', weighted by ARR' : ''}. Click a band to see the accounts.`}
      table={{ head: ['Utilization', lead ? 'ARR' : 'Accounts'], rows: bands.map((b) => [b.bucket, fmtBand(b.value)]) }}
    >
      <BarList
        rows={bands.map((b) => ({ label: <button className="link-btn" onClick={() => bucketList(b.bucket)}>{b.bucket}</button>, value: b.value }))}
        max={Math.max(...bands.map((b) => b.value), 1)}
        format={fmtBand}
        color="var(--series-1)"
      />
    </Card>
  )

  return (
    <div className="stack">
      <div className="tiles">
        <Tile label="License utilization" value={fmtPct(M.median(utils))} foot={`Median across ${plural(live.length, 'live account')}`} />
        {lead ? (
          <Tile
            label="ARR under 40% utilization"
            value={fmtMoney(M.totalArr(under40))}
            danger={under40.length > 0}
            foot={`${plural(under40.length, 'account')}, ${fmtPct(M.ratio(M.totalArr(under40), M.totalArr(live)))} of live ARR`}
            onClick={() => openList({ title: 'Under 40% license utilization', subtitle: 'Paying for seats they do not use: the strongest early churn signal', accounts: under40, note: adoptionNote })}
          />
        ) : (
          <>
            <Tile
              label="Under 40% utilization"
              value={under40.length}
              danger={under40.length > 0}
              foot={`${fmtPct(M.ratio(under40.length, live.length))} of live accounts`}
              onClick={() => openList({ title: 'Under 40% license utilization', subtitle: 'Paying for seats they do not use: the strongest early churn signal', accounts: under40, note: adoptionNote })}
            />
            <Tile
              label="Seats falling fast"
              value={falling.length}
              foot="Active seats down 10+ pts in 4 weeks"
              onClick={() => openList({ title: 'Active seats falling', subtitle: 'Down 10 or more points of purchased seats in 4 weeks', accounts: falling, note: adoptionNote })}
            />
            <Tile label="Feature breadth" value={`${breadth} of ${FEATURES.length}`} foot="Median features in regular use" />
            <Tile
              label="Near license cap"
              value={nearCap.length}
              foot="90%+ of seats active: expansion lead"
              onClick={() => openList({ title: 'Near license cap', subtitle: '90% or more of purchased seats active', accounts: nearCap, note: adoptionNote })}
            />
          </>
        )}
      </div>

      {lead ? (
        utilCard
      ) : (
        <>
          <div className="grid grid-2">
            {utilCard}
            <Card
              title="Feature adoption"
              sub="Share of live accounts using each feature regularly"
              table={{ head: ['Feature', 'Accounts using'], rows: features.map((f) => [f.feature, fmtPct(f.pct)]) }}
            >
              <BarList rows={features.map((f) => ({ label: f.feature, value: f.pct }))} format={(v) => fmtPct(v)} color="var(--series-1)" />
            </Card>
          </div>
          <Card title="Lowest adoption" sub="Live accounts with the lowest license utilization. These are the first adoption-recovery calls.">
            <AccountTable
              accounts={[...live].sort((a, b) => M.utilization(a) - M.utilization(b)).slice(0, 25)}
              limit={10}
              defaultSort="given"
              noteLabel="Adoption"
              note={adoptionNote}
            />
          </Card>
        </>
      )}
    </div>
  )
}
