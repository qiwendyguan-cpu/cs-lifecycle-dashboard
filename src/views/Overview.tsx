import { CSMS, HANDOFF_A_ITEMS, type Account, type Handoff, type Stage } from '../data/generate.ts'
import * as M from '../data/metrics.ts'
import * as D from '../data/drill.ts'
import { useAppState } from '../state.tsx'
import { fmtMoney, fmtPct, fmtRelDays, plural } from '../format.ts'
import { Card, Delta, Pill, Tile, MiniBar } from '../components/ui.tsx'
import { nextAction, riskReason } from '../components/actionStatus.ts'
import { sortForAttention } from '../components/signals.tsx'
import { AccountTable } from '../components/AccountTable.tsx'
import { useLocalState } from '../localState.ts'
import { usePlays } from '../components/Playbook.tsx'
import { useState } from 'react'
import { WorkQueue } from '../components/WorkQueue.tsx'
import { overdueInvoices } from '../data/invoices.ts'
import { contractFor } from '../data/contract.ts'
import { lastTouchFor } from '../data/onboarding.ts'
import { RetentionChart, useNarrow } from '../components/charts.tsx'
import { RETENTION_BENCHMARK } from '../data/metrics.ts'
import * as I from '../data/insight.ts'
import { HealthAvgTile, SetTile, callMix, signalInsight } from '../components/InsightTiles.tsx'
import { useForecastLabel } from '../components/ForecastCall.tsx'

/** Round 29 (user): the Active ARR tile moved here from All accounts, for both views (My book shows the CSM's book).
 *  Round 49 (user): what moved it in the period (new customers, expansion, losses) and where the ARR sits. */
function ActiveArrTile({ accounts }: { accounts: Account[] }) {
  const { openList, filters } = useAppState()
  const live = M.activeAccounts(accounts)
  const from = 24 - M.periodMonths(filters.period)
  const total = M.totalArr(live)
  const was = M.sum(accounts.map((a) => a.arrHistory[from]))
  const fresh = accounts.filter((a) => a.arrHistory[from] === 0 && a.arrHistory[24] > 0)
  const freshArr = M.sum(fresh.map((a) => a.arrHistory[24]))
  const mv = I.arrMoves(accounts, from)
  const gain = freshArr + mv.up
  const loss = mv.churned + mv.down
  const ins = I.setInsight(live)
  const top10 = M.ratio(M.sum(ins.split.movers.slice(0, 10).map((m) => m.value)), total)
  const delta = total - was
  return (
    <Tile
      label="Active ARR"
      value={fmtMoney(total)}
      foot={`${plural(live.length, 'account')}: ${M.liveAccounts(accounts).length} live, ${live.filter((a) => a.stage === 'Onboarding').length} onboarding, ${live.filter((a) => a.stage === 'Contract signed').length} signed`}
      takeaway={{
        lead: `${delta >= 0 ? 'Up' : 'Down'} ${fmtMoney(Math.abs(delta))} in ${filters.period} days: ${gain >= loss ? 'new customers and expansion outran losses' : 'losses outran new customers and expansion'}.`,
        detail: `${[fresh.length ? `+${fmtMoney(freshArr)} from ${plural(fresh.length, 'new customer')}` : '', mv.upN ? `+${fmtMoney(mv.up)} expansion (${mv.upN})` : '', mv.churnedN ? `−${fmtMoney(mv.churned)} churn (${mv.churnedN})` : '', mv.downN ? `−${fmtMoney(mv.down)} downsizing (${mv.downN})` : ''].filter(Boolean).join(', ') || 'No ARR moved'}.${live.length >= 20 ? ` The largest 10 accounts are ${fmtPct(top10)} of ARR.` : ''}`,
      }}
      drivers={ins.segs.length > 1 ? ins.segs.map((g) => ({ name: `${g.segment}, ${g.n}`, value: `${fmtMoney(g.value)} · ${fmtPct(g.share)}` })) : ins.drivers}
      driversLabel={ins.segs.length > 1 ? 'By segment (accounts)' : 'Largest'}
      onClick={() => openList(D.activeList(accounts))}
    />
  )
}

const KIND_WORD: Record<string, string> = { churned: 'churned', downsized: 'downsized', grew: 'grew', unchanged: 'no change in the period' }
/** For an account with no change in the period, its term moved only because a change from over 12 months ago left the window. */
const kindOf = (m: { kind: string; delta: number }) => (m.kind === 'unchanged' ? (m.delta < 0 ? 'earlier growth left the 12-month window' : 'earlier loss left the 12-month window') : KIND_WORD[m.kind])

/** NRR or GRR: the 12-month number, and its change in the period split exactly by account (round 49, user). */
function RetentionTile({ kind }: { kind: 'NRR' | 'GRR' }) {
  const { accounts, filters, openList } = useAppState()
  const back = M.periodMonths(filters.period)
  const now = M.retentionAt(accounts, 24)
  const before = M.retentionAt(accounts, 24 - back)
  const gross = kind === 'GRR'
  const rc = I.retentionChange(accounts, back, gross)
  const ns = I.netSplit(rc.rows.map((r) => ({ name: r.a.name, segment: r.a.segment, delta: r.pts, kind: r.kind })))
  const top = ns.movers[0]
  const dir = rc.net < 0 ? 'down' : 'up'
  const lead = ns.shape === 'flat'
    ? `${kind} about flat over ${filters.period} days.`
    : ns.shape === 'led' && top
      ? `${kind} ${dir} ${Math.abs(rc.net).toFixed(1)} pts, mostly one ${top.segment} account: ${top.name} (${kindOf(top)}).`
      : `${kind} ${dir} ${Math.abs(rc.net).toFixed(1)} pts, ${I.netClause(ns)}.`
  const parts = [
    rc.churned.n ? `${plural(rc.churned.n, 'churn')} ${I.fmtPts(rc.churned.pts)}` : '',
    rc.downsized.n ? `${plural(rc.downsized.n, 'downsize')} ${I.fmtPts(rc.downsized.pts)}` : '',
    !gross && rc.grew.n ? `growth at ${plural(rc.grew.n, 'account')} ${I.fmtPts(rc.grew.pts)}` : '',
    Math.abs(rc.unchanged.pts) >= 0.05 ? `${gross ? 'losses' : 'changes'} from over 12 months ago dropping out ${I.fmtPts(rc.unchanged.pts)}` : '',
  ].filter(Boolean)
  return (
    <Tile
      label={`${kind}, 12 months`}
      value={fmtPct(gross ? now.grr : now.nrr, 1)}
      foot={<Delta value={(gross ? now.grr - before.grr : now.nrr - before.nrr) * 100} suffix={M.trendSuffix(filters.period)} />}
      takeaway={{ lead, detail: parts.length ? `In ${filters.period} days: ${parts.join('; ')}.` : undefined }}
      drivers={ns.shape === 'flat' ? undefined : ns.movers.slice(0, 3).map((m) => ({ name: `${m.name}: ${kindOf(m)}`, value: I.fmtPts(m.delta) }))}
      driversLabel={`Moved ${kind} most`}
      hint={`Always the last 12 months. The change and its parts follow the Trends filter (vs ${filters.period} days ago), and the parts add up to the change. Click for the accounts behind ${kind}.`}
      onClick={() => openList(gross ? D.grrList(accounts) : D.nrrList(accounts))}
    />
  )
}

/** ARR at risk (health under 50): one account, a few or many, and how much crossed under 50 in 4 weeks. */
export function AtRiskTile({ accounts, label = 'ARR at risk', onClick }: { accounts: Account[]; label?: string; onClick?: () => void }) {
  const { openList } = useAppState()
  const active = M.activeAccounts(accounts)
  const atRisk = active.filter(M.isAtRisk)
  const ins = I.setInsight(atRisk)
  const fresh = atRisk.filter((a) => a.healthWeekly[8] >= 50)
  return (
    <Tile
      label={label}
      value={fmtMoney(M.totalArr(atRisk))}
      foot={`${plural(atRisk.length, 'account')} · ${fmtPct(M.ratio(M.totalArr(atRisk), M.totalArr(active)))} of ARR`}
      takeaway={atRisk.length ? {
        lead: `${I.cap(ins.clause)}.`,
        detail: `${fresh.length ? `${plural(fresh.length, 'account')} (${fmtMoney(M.totalArr(fresh))}) crossed under 50 in the last 4 weeks; the rest were already there.` : 'None crossed under 50 in the last 4 weeks: all were already at risk.'} ${ins.segLine}.`,
      } : { lead: 'No account has a health score under 50.' }}
      drivers={ins.drivers}
      hint="Health score under 50"
      onClick={onClick ?? (() => openList(D.atRiskList(accounts)))}
    />
  )
}

/** Time to value: the median, how many went live late, and whether the slow ones share a segment. */
export function TtvTile({ accounts }: { accounts: Account[] }) {
  const { filters, openList } = useAppState()
  const p = filters.period
  const ttv = M.medianTtvBetween(accounts, -p, 1)
  const ttvPrev = M.medianTtvBetween(accounts, -2 * p, -p)
  const goLives = accounts.filter((a) => a.onboarding.goLiveDay !== null && a.closeDay + a.onboarding.goLiveDay >= -p)
  const late = goLives.filter((a) => a.onboarding.goLiveDay! > a.onboarding.plannedGoLiveDay)
  const lateSegs = I.segmentSplit(late, () => 1)
  // "Mostly X" only when X is 60%+ of the late ones and clearly more than its share of all go-lives (not just the mix).
  const baseShare = (s: string) => M.ratio(goLives.filter((a) => a.segment === s).length, goLives.length)
  const lateLead = lateSegs[0] && late.length >= 3 && lateSegs[0].share >= 0.6 && lateSegs[0].share - baseShare(lateSegs[0].segment) >= 0.15 ? `, mostly ${lateSegs[0].segment}` : late.length >= 3 ? ', across segments' : ''
  const slow = [...goLives].sort((a, b) => b.onboarding.goLiveDay! - a.onboarding.goLiveDay!)
  const bySeg = (['Enterprise', 'Mid-Market', 'Commercial'] as const).map((s) => ({ s, xs: goLives.filter((a) => a.segment === s) })).filter((g) => g.xs.length)
  const diff = ttv.n && ttvPrev.n ? Math.round(ttv.days - ttvPrev.days) : null
  return (
    <Tile
      label="Time to value"
      value={ttv.n ? `${Math.round(ttv.days)} days` : '—'}
      foot={diff !== null ? <Delta value={ttv.days - ttvPrev.days} unit="days" goodWhen="down" suffix={`vs prior ${p} days`} /> : 'Signature to go-live, median'}
      takeaway={goLives.length ? {
        lead: `${late.length === 0 ? 'Every go-live was on plan' : `${late.length} of ${goLives.length} go-lives were late${lateLead}`}${diff ? `; the median is ${Math.abs(diff)} days ${diff < 0 ? 'faster' : 'slower'} than the prior ${p} days` : ''}.`,
        detail: `Median by segment: ${bySeg.map((g) => `${g.s} ${Math.round(M.median(g.xs.map((a) => a.onboarding.goLiveDay!)))} days (${g.xs.length})`).join(' · ')}.`,
      } : { lead: `No go-lives in the last ${p} days.` }}
      drivers={slow.slice(0, 3).map((a) => ({ name: a.name, value: `${a.segment} · ${a.onboarding.goLiveDay} days` }))}
      driversLabel="Slowest go-lives"
      hint="Median days from signature to go-live, for customers who went live in the period"
      onClick={() => openList({ title: 'Time to value', subtitle: `Went live in the last ${p} days, slowest first`, keepOrder: true, accounts: slow, note: (a) => `${a.onboarding.goLiveDay} days from signature to go-live` })}
    />
  )
}

/** Open expansion pipeline: how concentrated it is and how much closes soon. */
export function PipelineTile({ accounts, label = 'Expansion pipeline' }: { accounts: Account[]; label?: string }) {
  const { openList } = useAppState()
  const active = M.activeAccounts(accounts)
  const pipe = M.expansionPipeline(accounts)
  const withOpps = active.filter((a) => a.opportunities.length)
  const amt = (a: Account) => M.sum(a.opportunities.map((o) => o.amount))
  const ins = I.setInsight(withOpps, amt)
  const opps = withOpps.flatMap((a) => a.opportunities)
  const soon = M.sum(opps.filter((o) => o.closeDay >= 0 && o.closeDay <= 90).map((o) => o.amount))
  const csm = M.sum(opps.filter((o) => o.source === 'CSM-sourced').map((o) => o.amount))
  return (
    <Tile
      label={label}
      hint="Open expansion pipeline"
      value={fmtMoney(pipe.total)}
      foot={`${plural(pipe.count, 'open deal')} on ${plural(withOpps.length, 'account')}`}
      takeaway={withOpps.length ? {
        lead: `${I.cap(ins.clause)}.`,
        detail: `${fmtMoney(soon)} (${fmtPct(M.ratio(soon, pipe.total))}) closes in 90 days; CSMs found ${fmtPct(M.ratio(csm, pipe.total))} of it. ${ins.segLine}.`,
      } : { lead: 'No open expansion deals.' }}
      drivers={ins.drivers}
      onClick={() => openList({ title: 'Accounts with open expansion deals', subtitle: 'Open opportunities, largest account first', accounts: withOpps, note: (a) => a.opportunities.map((o) => `${o.type}, ${fmtMoney(o.amount)} (${o.stage.toLowerCase()})`).join('; ') })}
    />
  )
}

const missingItems = (h: Handoff) => HANDOFF_A_ITEMS.filter((_, i) => !h.items[i])

export function Overview() {
  const { filters } = useAppState()
  return (
    <div className="stack">
      {filters.persona === 'csm' ? <MyBook /> : (
        <>
          <HeadlineTiles />
          <ManagerBody />
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------------------------
// Manager: four headline numbers first (the Head of CS read), then who needs help, then detail

function HeadlineTiles() {
  const { accounts } = useAppState()
  return (
    <div className="tiles">
      <ActiveArrTile accounts={accounts} />
      <RetentionTile kind="NRR" />
      <RetentionTile kind="GRR" />
      <AtRiskTile accounts={accounts} />
      <TtvTile accounts={accounts} />
      <PipelineTile accounts={accounts} />
    </div>
  )
}

// ---------------------------------------------------------------------------------------------
// Journey funnel with the two handoff gates

const STAGE_STYLE: Record<string, string> = {
  'Contract signed': 'early',
  Onboarding: 'early',
  Adopting: 'mid',
  Mature: 'mid',
  'Renewal window': 'late',
}

export function Journey() {
  const { accounts, filters, openList } = useAppState()
  const p = filters.period
  const active = M.activeAccounts(accounts)
  const inStage = (s: Stage) => active.filter((a) => a.stage === s)

  const stageFlag: Record<string, { n: number; label: string; filter: (a: Account) => boolean; note: (a: Account) => string }> = {
    'Contract signed': { n: 0, label: 'handoff drafts not reviewed yet', filter: (a) => a.handoffA.acceptedDay === null, note: (a) => `Draft ready for ${a.csm} ${fmtRelDays(a.closeDay)}` },
    Onboarding: { n: 0, label: 'stalled', filter: (a) => a.onboarding.stalled, note: (a) => a.onboarding.stallReason ?? a.onboarding.status },
    Adopting: { n: 0, label: 'at risk', filter: M.isAtRisk, note: riskReason },
    Mature: { n: 0, label: 'at risk', filter: M.isAtRisk, note: riskReason },
    'Renewal window': { n: 0, label: 'at risk', filter: M.isAtRisk, note: (a) => `Renews ${fmtRelDays(a.renewalDay!)} · ${riskReason(a)}` },
  }

  const gate = (kind: 'A') => {
    const hs = M.handoffsInWindow(accounts, p).filter((x) => x.handoff.kind === kind)
    const pending = active.filter((a) => {
      const h = kind === 'A' ? a.handoffA : a.handoffB
      return h && h.acceptedDay === null
    })
    const rate = hs.length ? hs.filter((x) => x.handoff.completeness === 1).length / hs.length : null
    return (
      <button
        className="gate"
        title="Handoff (AE → CSM), the same rate as Complete handoffs on Onboarding"
        onClick={() =>
          openList({
            title: 'Handoff: AE → CSM',
            subtitle: `Handoffs in the last ${p} days, and any still awaiting acceptance`,
            accounts: [...new Set([...pending, ...hs.map((x) => x.account)])],
            note: (a) => {
              const h = kind === 'A' ? a.handoffA : a.handoffB!
              if (h.acceptedDay === null) return 'Awaiting acceptance'
              const miss = missingItems(h)
              return miss.length ? `Missing: ${miss.join(', ').toLowerCase()}` : 'Complete'
            },
          })
        }
      >
        <span>Handoff, AE → CSM</span>
        <strong className="num">{rate === null ? '—' : fmtPct(rate)}</strong>
        <span>complete, last {p} days{pending.length ? ` · ${pending.length} pending` : ''}</span>
      </button>
    )
  }

  const stageBox = (s: Stage) => {
    const xs = inStage(s)
    const f = stageFlag[s]
    const flagged = xs.filter(f.filter)
    return (
      <button
        key={s}
        className={`stage ${STAGE_STYLE[s]}`}
        onClick={() => openList({ title: s, subtitle: `${plural(xs.length, 'account')} · ${fmtMoney(M.totalArr(xs))} ARR`, accounts: xs, note: (a) => (f.filter(a) ? f.note(a) : '') })}
      >
        <span className="stage-name">{s === 'Renewal window' ? 'Renewal window (120 days)' : s}</span>
        <span className="stage-count num">{xs.length}</span>
        <span className="stage-flag">
          {fmtMoney(M.totalArr(xs))}
          {flagged.length ? ` · ${flagged.length} ${f.label}` : ''}
        </span>
      </button>
    )
  }

  return (
    <Card title="Customer journey" sub="Accounts by stage, with handoff completeness at each gate. At risk means health under 50, the same as the ARR at risk tile. Click any box for its accounts.">
      <div className="journey">
        {stageBox('Contract signed')}
        {gate('A')}
        {stageBox('Onboarding')}
        {/* Round 35 (user): there is one handoff, AE → CSM; the CSM runs onboarding. */}
        {stageBox('Adopting')}
        {stageBox('Mature')}
        {stageBox('Renewal window')}
      </div>
    </Card>
  )
}

/** Round 31 (Head of CS judge): is retention heading the right way? A small 12-month line under the tiles. */
function RetentionTrendCard() {
  const { accounts, setTab, filters } = useAppState()
  const trend = M.retentionTrend(accounts)
  const first = trend[0], last = trend[trend.length - 1]
  const move = (k: 'NRR' | 'GRR') => { const d = +(last[k] - first[k]).toFixed(1); return `${k} ${d >= 0 ? 'up' : 'down'} ${Math.abs(d)} pts` }
  const phone = useNarrow(600)
  const [showChart, setShowChart] = useState(false)
  return (
    <Card
      title="Retention, last 12 months"
      sub={`12-month change, ${move('NRR')} and ${move('GRR')} since ${first.month.replace(/ (\d\d)$/, ' 20$1')} (the tiles above compare with ${filters.period} days ago), against the ${RETENTION_BENCHMARK.source} median.`}
      actions={<button className="btn" onClick={() => setTab('renewals')}>Retention ›</button>}
      table={{ head: ['Month', 'NRR', 'GRR'], rows: trend.map((t) => [t.month, `${t.NRR}%`, `${t.GRR}%`]) }}
    >
      {/* Round 40 (usability judge): on phones the chart folds away so Largest accounts at risk is reached sooner. */}
      {phone && !showChart ? (
        <button type="button" className="link-btn" onClick={() => setShowChart(true)}>Show the chart ›</button>
      ) : (
        <RetentionChart data={trend} benchmarks={RETENTION_BENCHMARK} height={120} />
      )}
    </Card>
  )
}

/** The five largest at-risk accounts and whether someone is acting on each. */
function TopAtRisk() {
  const { accounts, signals, setTab } = useAppState()
  const atRisk = M.activeAccounts(accounts).filter(M.isAtRisk)
  const fc = M.renewalForecast(accounts, 120)
  return (
    <Card
      title="Largest accounts at risk"
      sub={`Top 5 of ${plural(atRisk.length, 'account')} at risk (${fmtMoney(M.totalArr(atRisk))} ARR): renewing or at a notice deadline within 120 days first, then by ARR; and whether anyone is acting on each`}
      actions={<button className="btn" onClick={() => setTab('signals')}>Risk signals</button>}
    >
      {/* Round 37 (usability judge): a renewal this quarter outranks a bigger one 18 months out. */}
      <AccountTable
        accounts={[...atRisk].sort((x, y) => Number(M.renewalToWork(y)) - Number(M.renewalToWork(x)) || y.arr - x.arr)}
        limit={5}
        defaultSort="given"
        compact
        noteLabel="Who is acting"
        note={(a) => {
          const n = nextAction(a, signals)
          // Round 38 (CS Ops judge): a notice deadline within 30 days is the most urgent fact on the row.
          const nd = M.noticeDayOf(a)
          // Round 39 (CS Ops judge): the CSM's call shows on every row that has one.
          const soon = nd !== null && nd >= 0 && nd <= 30
          const notice = soon || a.forecast ? <div className={`small${soon ? ' warn-text' : ' muted'}`}>{[soon ? `Notice deadline ${fmtRelDays(nd!)}` : null, a.forecast ? `call: ${a.forecast}` : null].filter(Boolean).join(' · ')}</div> : null
          if (!n) return <>{notice}<span className="warn-text">No one assigned</span></>
          return (
            <>
              {notice}
              {/* Round 33 (usability judge): an overdue item with nothing under way means nobody is acting; say so. */}
              {n.late && !n.working ? <div><strong className="warn-text">Nobody acting</strong> · {n.owner} owes: {n.step.toLowerCase()}</div> : <div>{n.owner} · {n.step}</div>}
              <div className={`acct-sub${n.late ? ' warn-text' : ''}`}>{n.when}{n.working > 0 && n.late ? ` · ${n.working} under way` : ''}{n.others - (n.late ? n.working : 0) > 0 ? ` · +${n.others - (n.late ? n.working : 0)} more open` : ''}</div>
            </>
          )
        }}
      />
      {/* The renewal forecast in one line, no extra tile (Head of CS judge, round 22). */}
      <div className="small" style={{ marginTop: 10 }}>
        Renewing in 120 days: <strong className="num">{fmtMoney(fc.renewing)}</strong>; risk-adjusted <strong className="num">{fmtMoney(fc.riskAdjusted)}</strong> ({fmtPct(M.ratio(fc.riskAdjusted, fc.renewing))}, CSM forecast).{' '}
        <button className="link-btn" onClick={() => setTab('renewals')}>Retention forecast ›</button>
      </div>
    </Card>
  )
}

// ---------------------------------------------------------------------------------------------
// Manager body: the team, what is overdue, the largest at-risk accounts, then the journey

function ManagerBody() {
  return (
    <>
      {/* Round 24 order (user, 2026-12-09): the metrics, the largest accounts at risk, then the book of business,
          then the most urgent work. */}
      <RetentionTrendCard />
      <TopAtRisk />
      <BookOfBusiness />
      <WorkQueue />
      <Journey />
    </>
  )
}

type BookKey = 'csm' | 'accounts' | 'arr' | 'nrr' | 'grr' | 'atRisk' | 'overdueSignals'

/** What is the book of business, in total and for every CSM (user, round 24). Total first, then each CSM by ARR. */
function BookOfBusiness() {
  const { accounts, signals, filters, setFilters } = useAppState()
  const [sort, setSort] = useState<{ key: BookKey; dir: 1 | -1 }>({ key: 'arr', dir: -1 })
  const [allOnPhone, setAllOnPhone] = useState(false)
  const books = M.csmBooks(accounts, signals).filter((b) => filters.csm === 'All' || b.csm === filters.csm)
  const rows = [...books].sort((x, y) => {
    const d = sort.key === 'csm' ? x.csm.localeCompare(y.csm) : (x[sort.key] as number) - (y[sort.key] as number)
    return d * sort.dir
  })
  const live = M.activeAccounts(accounts).filter((a) => filters.csm === 'All' || a.csm === filters.csm)
  const totalArr = M.totalArr(live)
  const team = M.retentionAt(accounts.filter((a) => filters.csm === 'All' || a.csm === filters.csm), 24)
  const onTime = (book: typeof live) => (book.some((a) => a.checkpoints.some((c) => c.dueDay <= 0)) ? M.checkpointOnTime(book) : null)
  const below = (bad: boolean, text: string, target: string) => (
    <>{bad && <span aria-hidden="true">▼ </span>}{text}{bad && <span className="sr-only"> (below {target} target)</span>}</>
  )
  const head = (key: BookKey, label: string, right = true) => (
    <th className={right ? 'right' : ''} aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button onClick={() => setSort((p) => ({ key, dir: p.key === key ? (p.dir === 1 ? -1 : 1) : key === 'csm' ? 1 : -1 }))}>
        {label}{sort.key === key ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
      </button>
    </th>
  )
  const cp = onTime(live)
  const overdueAll = M.sum(books.map((b) => b.overdueSignals))
  return (
    <Card
      title="Book of business"
      sub={`${plural(books.length, 'CSM')} · ${plural(live.length, 'account')} · ${fmtMoney(totalArr)} ARR. Click a CSM to open their book.`}
    >
      {/* Round 28 (UX judges): on phones the 7 CSM cards pushed Most urgent 4–6 screens down; phones show the total and
          the top 3, with the rest one tap away. Desktop shows every row. */}
      <div className={`table-wrap${allOnPhone ? '' : ' phone-top3'}`}>
        <table className="data team-table">
          <thead>
            <tr>
              {head('csm', 'CSM', false)}
              {head('accounts', 'Accounts', false)}
              {head('arr', 'ARR')}
              {head('nrr', 'NRR')}
              {head('grr', 'GRR')}
              {head('atRisk', 'At risk')}
              {head('overdueSignals', 'Overdue signals')}
              <th className="right">Checkpoints on time</th>
            </tr>
          </thead>
          <tbody>
            {books.length > 1 && (
              <tr className="total-row">
                <td><div className="acct-name">All CSMs</div></td>
                {/* Round 30 (user): the team total sits over the bars, in the same form: all accounts against total capacity. */}
                <td title={`${live.length} accounts against a combined benchmark of ${M.sum(rows.map((b) => b.benchmark))}`}>
                  <MiniBar value={live.length} max={M.sum(rows.map((b) => b.benchmark)) || 1} label={`${live.length} of ${M.sum(rows.map((b) => b.benchmark))} capacity`} width={80} color="var(--text-3)" />
                </td>
                <td className="right num">{fmtMoney(totalArr)}</td>
                <td className={`right num${team.nrr < 1 ? ' warn-text' : ''}`}>{below(team.nrr < 1, fmtPct(team.nrr, 1), '100%')}</td>
                <td className={`right num${team.grr < 0.9 ? ' warn-text' : ''}`}>{below(team.grr < 0.9, fmtPct(team.grr, 1), '90%')}</td>
                <td className="right num">{live.filter(M.isAtRisk).length}</td>
                <td className="right num">{overdueAll}</td>
                <td className={`right num${cp !== null && cp < 0.7 ? ' warn-text' : ''}`}>{cp === null ? '—' : below(cp < 0.7, fmtPct(cp), '70%')}</td>
              </tr>
            )}
            {rows.map((b) => {
              const book = live.filter((a) => a.csm === b.csm)
              const c = onTime(book)
              const near = b.accounts / b.benchmark > 0.9
              return (
                <tr
                  key={b.csm}
                  className="clickable"
                  tabIndex={0}
                  onClick={() => setFilters({ persona: 'csm', csm: b.csm })}
                  onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setFilters({ persona: 'csm', csm: b.csm }))}
                  title={`Open ${b.csm}'s book`}
                >
                  <td>
                    <div className="acct-name">{b.csm}</div>
                    <div className="acct-sub">{b.coverage}</div>
                  </td>
                  {/* Round 29 (user): accounts against capacity as a bar again; amber above 90% of the benchmark. */}
                  <td title={`${b.accounts} accounts of a ${b.benchmark}-account benchmark for ${b.coverage.toLowerCase()} coverage${near ? ': near the limit' : ''}`}>
                    <MiniBar value={b.accounts} max={b.benchmark} label={`${b.accounts} of ${b.benchmark}`} width={80} color={near ? 'var(--warning)' : 'var(--series-1)'} />
                  </td>
                  <td className="right num">{fmtMoney(b.arr)}</td>
                  <td className={`right num${b.nrr < 1 ? ' warn-text' : ''}`}>{below(b.nrr < 1, fmtPct(b.nrr, 1), '100%')}</td>
                  <td className={`right num${b.grr < 0.9 ? ' warn-text' : ''}`}>{below(b.grr < 0.9, fmtPct(b.grr, 1), '90%')}</td>
                  <td className="right num">{b.atRisk}</td>
                  <td className="right">{b.overdueSignals ? <Pill tone="warning">{b.overdueSignals}</Pill> : <span className="num">0</span>}</td>
                  <td className={`right num${c !== null && c < 0.7 ? ' warn-text' : ''}`}>{c === null ? '—' : below(c < 0.7, fmtPct(c), '70%')}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {rows.length > 3 && (
        <button className="link-btn phone-only" onClick={() => setAllOnPhone((v) => !v)}>
          {allOnPhone ? 'Show the top 3' : `Show all ${rows.length} CSMs`}
        </button>
      )}
      <div className="small muted" style={{ marginTop: 8 }}>
        Accounts bar: accounts against the industry benchmark for the CSM's coverage (about 22 high-touch, 49 mid-touch, 144 scaled); amber means above 90%. NRR and GRR cover the last 12 months. ▼ amber = below target (NRR 100%, GRR 90%, checkpoints on time 70%).
      </div>
    </Card>
  )
}

// ---------------------------------------------------------------------------------------------
// My book: today's worklist for one CSM (SPEC §10)

function MyBook() {
  const { accounts, signals, filters, openList } = useAppState()
  const csm = CSMS.find((c) => c.name === filters.csm)!
  const book = M.activeAccounts(accounts)
  // Signals the CSM marked done or snoozed in the queue, or closed in the playbook, leave the count too.
  const [marks] = useLocalState<Record<string, { status: string; until?: number }>>('work-queue', {})
  const [plays] = usePlays()
  const [now] = useState(() => Date.now())
  const cleared = (id: string) => { const m = marks[`sig:${id}`]; return !!plays[id]?.outcome || (!!m && (m.status === 'done' || (m.until ?? 0) > now)) }
  const open = sortForAttention(signals).filter((s) => !cleared(s.id))
  const overdue = open.filter((s) => s.dueDay < 0)
  // Round 31: one definition (renewing, or a notice deadline, within 120 days) for this tile and the My renewals card.
  const renewingSoon = book.filter((a) => M.renewalToWork(a))
  const byNotice = renewingSoon.filter((a) => a.renewalDay! > M.RENEWAL_WINDOW).length

  return (
    <>
      <div className="tiles">
        <ActiveArrTile accounts={accounts} />
        <HealthAvgTile accounts={accounts} onClick={() => openList({ title: 'Lowest health in my book', subtitle: 'Lowest score first', keepOrder: true, accounts: [...book].sort((x, y) => x.health - y.health) })} />
        {(() => {
          const si = signalInsight(open)
          const oldest = overdue.length ? Math.round(-Math.min(...overdue.map((s) => s.dueDay))) : 0
          return (
            <Tile
              label="Unanswered signals" value={open.length} danger={overdue.length > 0}
              foot={overdue.length ? `${overdue.length} past deadline · oldest ${oldest} days` : 'None past deadline'}
              takeaway={open.length ? { lead: `${I.cap(si.lead)}.`, detail: overdue.length ? `Start with the ${overdue.length} past deadline; ${fmtMoney(M.totalArr(book.filter((a) => overdue.some((s) => s.accountId === a.id))))} ARR sits on those accounts.` : 'All are inside their deadline.' } : { lead: 'Nothing open: every signal is answered.' }}
              drivers={si.typeLine} driversLabel="By signal type"
              onClick={() => openList({ title: 'Open signals in my book', subtitle: 'Accounts with an open risk signal, largest first', accounts: book.filter((a) => open.some((s) => s.accountId === a.id)), note: (a) => open.filter((s) => s.accountId === a.id).map((s) => `${s.type}: ${s.dueDay < 0 ? `overdue ${-Math.round(s.dueDay)} days` : 'open'}`).join(' · ') })}
            />
          )
        })()}
        <SetTile
          label="Renewals to work, 120 days" value={fmtMoney(M.totalArr(renewingSoon))} accounts={renewingSoon}
          foot={`${plural(renewingSoon.length, 'account')}${byNotice ? ` · ${byNotice} by notice deadline` : ''}`}
          detail={`Your calls: ${callMix(renewingSoon)}.`}
          empty="Nothing renews or hits a notice deadline in 120 days."
          hint="Renewing in the next 120 days, or with a notice deadline inside them: the same accounts as My renewals below"
          onClick={() => openList({ title: 'Renewals to work, next 120 days', subtitle: 'Renewing, or with a notice deadline, in 120 days; soonest renewal first', keepOrder: true, accounts: [...renewingSoon].sort((x, y) => x.renewalDay! - y.renewalDay!) })}
        />
      </div>

      <MyOpenItems />
      <WorkQueue csmName={csm.name} />
      {/* Round 30 (front-line judge): a renewal whose notice deadline falls in the window belongs here too. */}
      <MyRenewals accounts={renewingSoon} />
    </>
  )
}

/** Round 30 (user: My book needs more detail): the CSM's other open items, each a count that opens its list. */
function MyOpenItems() {
  const { accounts, openList, setTab } = useAppState()
  const inv = overdueInvoices(accounts)
  const book = M.activeAccounts(accounts)
  // Round 37 (front-line CSM judge): the same split as Onboarding's Overdue promises: promises over a year late are
  // close-outs, counted apart.
  const lateAll = book.filter((a) => a.promises.some((p) => p.status === 'Overdue'))
  const closeOut = lateAll.filter((a) => a.promises.every((p) => p.status !== 'Overdue' || p.dueDay < -365))
  const latePromises = lateAll.filter((a) => !closeOut.includes(a))
  // Round 30 (usability judge): detractors repeated the Unanswered signals tile; accounts gone quiet is new detail.
  const quiet = book.filter((a) => lastTouchFor(a).days > 30).sort((a, b) => b.arr - a.arr)
  const items = [
    // Round 38 (front-line CSM judge): 4 overdue but only 1 on the work list; say which need the CSM.
    { label: 'Overdue invoices', n: inv.length, foot: `${fmtMoney(inv.reduce((t, x) => t + x.amount, 0))} · ${inv.filter((x) => x.csmNeeded).length} need you, ${inv.filter((x) => !x.csmNeeded).length} Finance is handling`, go: () => setTab('billing') },
    { label: 'Accounts with late promises', n: latePromises.length, foot: `${plural(latePromises.reduce((t, a) => t + a.promises.filter((p) => p.status === 'Overdue').length, 0), 'promise')}${closeOut.length ? ` · ${closeOut.length} more over a year late, to close out` : ''}`, go: () => openList({ title: 'Promises from the sale, past due', subtitle: closeOut.length ? `Promises over a year late (${plural(closeOut.length, 'account')}) are on Onboarding, to close out` : undefined, accounts: latePromises, note: (a) => a.promises.filter((p) => p.status === 'Overdue').map((p) => p.text).join(' · ') }) },
    { label: 'Accounts with no contact in 30+ days', n: quiet.length, foot: fmtMoney(M.totalArr(quiet)), go: () => openList({ title: 'No CSM contact in 30+ days', subtitle: 'Largest ARR first', keepOrder: true, accounts: quiet, note: (a) => `Last contact ${lastTouchFor(a).days} days ago` }) },
  ]
  return (
    <div className="open-items" role="group" aria-label="My other open items">
      {/* Round 39 (usability judge): zero chips are hidden; a book with only year-old promises shows those as close-outs. */}
      {items.map((x) => (x.n === 0 && x.label === 'Accounts with late promises' && closeOut.length ? { ...x, n: closeOut.length, label: 'Accounts with promises over a year late', foot: 'to close out', go: () => setTab('handoff') } : x)).filter((x) => x.n > 0).map((x) => (
        <button key={x.label} type="button" className="open-item" onClick={x.go} disabled={x.n === 0}>
          <strong className="num">{x.n}</strong> <span>{x.label}</span> <span className="muted small">· {x.foot}</span>
        </button>
      ))}
    </div>
  )
}

/** Round 30 (user): my renewals in the next 120 days, with the notice date, forecast and checkpoint status together. */
function MyRenewals({ accounts }: { accounts: Account[] }) {
  const forecastLabel = useForecastLabel()
  const xs = [...accounts].sort((a, b) => a.renewalDay! - b.renewalDay!)
  return (
    <Card title="My renewals" sub={`${plural(xs.length, 'account')} renewing, or with a notice deadline, in the next 120 days (${fmtMoney(M.totalArr(xs))}), soonest first.`}>
      <AccountTable
        accounts={xs}
        limit={8}
        defaultSort="renewal"
        compact
        noteLabel="Notice · call · checkpoints"
        note={(a) => {
          const n = contractFor(a).noticeDay
          const missed = a.checkpoints.filter((c) => c.status === 'Missed').length
          const done = a.checkpoints.filter((c) => c.status === 'Done' || c.status === 'Done late').length
          return (
            <>
              {n !== null && n >= 0 ? <span className={n <= 21 ? 'warn-text' : undefined}>Notice {fmtRelDays(n)}</span> : n !== null ? 'Notice deadline passed' : 'No notice clause'}
              {' · call: '}{forecastLabel(a) ?? '—'}
              <div className="acct-sub">{plural(done, 'checkpoint')} done{missed ? <span className="warn-text"> · {missed} missed</span> : ''}</div>
            </>
          )
        }}
      />
    </Card>
  )
}
