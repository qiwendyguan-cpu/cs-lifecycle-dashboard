// Adoption, defined explicitly, in two versions: seat-based (licenses) and usage-based
// (committed credits: rows processed, pipeline runs). The thresholds are settings, saved in this browser.
import { FEATURES, WEEK_LABELS, type Account } from '../data/generate.ts'
import * as M from '../data/metrics.ts'
import { CREDIT_PRICE, usageFor } from '../data/usage.ts'
import { useAppState } from '../state.tsx'
import { useLocalState } from '../localState.ts'
import { fmtMoney, fmtPct, fmtRelDays, plural } from '../format.ts'
import { Card, Pill, Segmented, Select, Tile } from './ui.tsx'
import type { ReactNode } from 'react'
import { TrendLine } from './charts.tsx'
import { AccountTable } from './AccountTable.tsx'
import * as I from '../data/insight.ts'
import { SetTile } from './InsightTiles.tsx'

export type Model = 'seats' | 'usage'
export const MODEL_KEY = 'adoption-model'
interface Def { seatPct: number; features: number; pacePct: number; pipelines: number }
const DEF_KEY = 'adoption-definition'
const DEFAULT_DEF: Def = { seatPct: 70, features: 6, pacePct: 70, pipelines: 3 }
type Level = 'Adopted' | 'Partly adopted' | 'Not adopted'
const LEVELS: Level[] = ['Adopted', 'Partly adopted', 'Not adopted']

export function useAdoptionDef() {
  return useLocalState<Def>(DEF_KEY, DEFAULT_DEF)
}

function levelOf(a: Account, model: Model, d: Def): Level {
  const [x, y] =
    model === 'seats'
      ? [M.utilization(a) * 100 >= d.seatPct, M.featureBreadth(a) >= d.features]
      : [usageFor(a).pace * 100 >= d.pacePct, usageFor(a).pipelines >= d.pipelines]
  return x && y ? 'Adopted' : x || y ? 'Partly adopted' : 'Not adopted'
}

export function ModelSwitch({ model, setModel }: { model: Model; setModel: (m: Model) => void }) {
  return (
    <div className="model-switch">
      <Segmented<Model> label="Pricing model" value={model} onChange={setModel} options={[{ value: 'seats', label: 'Seat-based' }, { value: 'usage', label: 'Usage-based' }]} />
      <span className="small muted">
        {model === 'seats' ? 'Customers buy licenses; adoption = seats in use and breadth of features.' : 'Customers commit to credits (rows processed, pipeline runs); adoption = burning the commit on pace. Common for newer, usage-priced companies.'}
      </span>
    </div>
  )
}

/** The definition, stated and adjustable, with the accounts in each level. */
export function AdoptionDefinition({ model }: { model: Model }) {
  const { accounts, openList } = useAppState()
  const [d, setD] = useAdoptionDef()
  const live = M.liveAccounts(accounts)
  const by = (l: Level) => live.filter((a) => levelOf(a, model, d) === l)
  const note = (a: Account) => {
    if (model === 'seats') return `${fmtPct(M.utilization(a))} of seats · ${M.featureBreadth(a)} of ${FEATURES.length} features`
    const u = usageFor(a)
    return `${fmtPct(u.pace)} of committed pace · ${plural(u.pipelines, 'active pipeline')}`
  }
  return (
    <Card
      title="What counts as adopted"
      sub={
        model === 'seats'
          ? `Adopted: at least ${d.seatPct}% of purchased seats active in the last 30 days and at least ${d.features} of ${FEATURES.length} features in regular use. Partly adopted: one of the two. Above 90% of seats is still adopted, and an expansion signal.`
          : `Adopted: using credits at ${d.pacePct}% or more of the even pace needed to use the commit by term end, with ${d.pipelines} or more active pipelines. Partly adopted: one of the two. Over 100% means they run out early: a true-up or expansion conversation.`
      }
      actions={
        model === 'seats' ? (
          <>
            <Select<number> label="Seats active at least" value={d.seatPct} onChange={(seatPct) => setD({ ...d, seatPct })} options={[60, 70, 80, 90].map((v) => ({ value: v, label: `Seats ≥ ${v}%` }))} />
            <Select<number> label="Features in use at least" value={d.features} onChange={(features) => setD({ ...d, features })} options={[4, 5, 6, 7].map((v) => ({ value: v, label: `${v}+ of ${FEATURES.length} features` }))} />
          </>
        ) : (
          <>
            <Select<number> label="Committed pace at least" value={d.pacePct} onChange={(pacePct) => setD({ ...d, pacePct })} options={[50, 60, 70, 80, 90].map((v) => ({ value: v, label: `Pace ≥ ${v}%` }))} />
            <Select<number> label="Active pipelines at least" value={d.pipelines} onChange={(pipelines) => setD({ ...d, pipelines })} options={[1, 2, 3, 5].map((v) => ({ value: v, label: `${v}+ pipelines` }))} />
          </>
        )
      }
    >
      {/* A split, not a second row of headline tiles: one bar, three clickable groups. */}
      <div className="level-bar" aria-hidden="true">
        {LEVELS.map((l) => <span key={l} className={`level-${LEVELS.indexOf(l)}`} style={{ flexGrow: Math.max(by(l).length, 0.001) }} />)}
      </div>
      <div className="forecast-cats" role="group" aria-label="Accounts by adoption level" style={{ marginTop: 8 }}>
        {LEVELS.map((l) => {
          const xs = by(l)
          return (
            <button key={l} type="button" className="chip" onClick={() => openList({ title: l, subtitle: 'Live accounts, by the definition above', accounts: xs, note })}>
              <Pill tone={l === 'Adopted' ? 'good' : l === 'Partly adopted' ? 'warning' : 'critical'} dot={false}>{l}</Pill> {xs.length} ({fmtPct(M.ratio(xs.length, live.length))}) · {fmtMoney(M.totalArr(xs))}
            </button>
          )
        })}
      </div>
    </Card>
  )
}

/** The usage-based version of the Adoption sub-tab. */
export function UsageAdoption({ definition }: { definition: ReactNode }) {
  const { accounts, openList } = useAppState()
  const live = M.liveAccounts(accounts)
  const us = new Map(live.map((a) => [a.id, usageFor(a)]))
  const u = (a: Account) => us.get(a.id)!
  const slow = live.filter((a) => u(a).pace < 0.5)
  const runOut = live.filter((a) => u(a).runOutDay !== null && a.renewalDay !== null && u(a).runOutDay! < a.renewalDay)
  const overage = runOut.map((a) => (u(a).projected - u(a).commit) * CREDIT_PRICE).reduce((x, y) => x + y, 0)
  const unused = live.map((a) => Math.max(0, u(a).commit - u(a).projected) * CREDIT_PRICE).reduce((x, y) => x + y, 0)
  const trend = WEEK_LABELS.map((week, w) => ({ week, pace: M.median(live.map((a) => u(a).weekly[w] / u(a).even)) }))
  const note = (a: Account) => {
    const x = u(a)
    return `${fmtPct(x.pace)} of pace · ${fmtPct(M.ratio(x.usedToDate, x.commit))} of commit used · ${plural(x.pipelines, 'pipeline')}${x.runOutDay !== null ? ` · runs out ${fmtRelDays(x.runOutDay)}` : ''}`
  }
  const fmtRows = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : `${Math.round(n / 1e6)}M`)
  const totalRows = live.reduce((s, a) => s + u(a).rows30d, 0)
  return (
    <>
      <div className="tiles">
        {(() => {
          const over = live.filter((a) => u(a).pace > 1.1)
          const med = M.median(live.map((a) => u(a).pace))
          return (
            <Tile
              label="Commit pace, median" value={fmtPct(med)}
              foot="Recent run-rate vs the even pace to use the commit"
              takeaway={{
                lead: `${med < 0.9 ? 'The typical customer is behind pace' : med > 1.1 ? 'The typical customer is ahead of pace' : 'The typical customer is on pace'}: ${slow.length} under half, ${over.length} over 110%.`,
                detail: `Under half pace is ${fmtMoney(M.totalArr(slow))} ARR (${fmtPct(M.ratio(M.totalArr(slow), M.totalArr(live)))} of live). ${I.cap(I.setInsight(slow).clause)}.`,
              }}
              drivers={[...slow].sort((a, b) => b.arr - a.arr).slice(0, 3).map((a) => ({ name: a.name, value: `${fmtPct(u(a).pace)} · ${fmtMoney(a.arr)}` }))}
              driversLabel="Largest under half pace"
              onClick={() => openList({ title: 'Commit pace', subtitle: 'Slowest first', keepOrder: true, accounts: [...live].sort((a, b) => u(a).pace - u(b).pace), note })}
            />
          )
        })()}
        <SetTile
          label="Burning under half the pace" value={slow.length} accounts={slow}
          amount={(a) => Math.max(0, u(a).commit - u(a).projected) * CREDIT_PRICE}
          foot={`${fmtMoney(M.totalArr(slow))} ARR · unused commit is the usage-model churn signal`}
          detail={`Shares are of the commit they will leave unused (${fmtMoney(M.sum(slow.map((a) => Math.max(0, u(a).commit - u(a).projected) * CREDIT_PRICE)))}). ${plural(slow.filter((a) => a.renewalDay !== null && a.renewalDay <= 120).length, 'account')} renew within 120 days.`}
          empty="No account is under half its committed pace."
          driversLabel="Most unused commit"
          onClick={() => openList({ title: 'Under 50% of committed pace', subtitle: 'Will leave credits unused at renewal', accounts: slow, note })}
        />
        <SetTile
          label="Run out before renewal" value={runOut.length} accounts={runOut}
          amount={(a) => (u(a).projected - u(a).commit) * CREDIT_PRICE}
          foot={`≈${fmtMoney(overage)} of extra usage at list: true-up or expansion`}
          detail={`Shares are of the extra usage. ${plural(runOut.filter((a) => !a.opportunities.length).length, 'account')} with no open expansion deal yet.`}
          empty="No account runs out of credits before renewal."
          driversLabel="Most extra usage"
          onClick={() => openList({ title: 'Credits run out before renewal', subtitle: 'At the last 4 weeks’ run-rate; soonest first', keepOrder: true, accounts: [...runOut].sort((a, b) => u(a).runOutDay! - u(b).runOutDay!), note })}
        />
        <SetTile
          label="Rows processed, 30 days" value={fmtRows(totalRows)} accounts={live}
          amount={(a) => u(a).rows30d} fmt={fmtRows}
          foot={`${fmtMoney(unused)} of commit projected unused at term end`}
          detail={`Shares are of rows processed across ${plural(live.length, 'live account')}.`}
          driversLabel="Most rows"
        />
      </div>
      {definition}
      <div className="grid grid-2">
        <Card title="Lowest burn" sub="Live accounts using their commit most slowly, largest ARR first: the first adoption calls in a usage model.">
          <AccountTable accounts={[...live].sort((a, b) => u(a).pace - u(b).pace).slice(0, 25)} limit={10} compact defaultSort="arr" noteLabel="Usage" note={note} />
        </Card>
        <Card title="Commit pace over time" sub="Median weekly credits used against the even weekly pace, across live accounts" table={{ head: ['Week', 'Median pace'], rows: trend.map((t) => [t.week, fmtPct(t.pace)]) }}>
          <TrendLine data={trend} x="week" y="pace" label="Median pace" format={(v) => fmtPct(v)} height={200} />
        </Card>
      </div>
    </>
  )
}
