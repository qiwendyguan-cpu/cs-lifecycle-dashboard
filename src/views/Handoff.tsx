// Handoff and onboarding (SPEC §11): are the two handoffs complete, does that matter, and which
// onboarding projects need help right now.
import { HANDOFF_A_ITEMS, HANDOFF_B_ITEMS, MONTH_LABELS, REQUIRED_FIELDS_DAY, monthStartDay, type Account, type Handoff } from '../data/generate.ts'
import * as M from '../data/metrics.ts'
import { useAppState } from '../state.tsx'
import { fmtDate, fmtMoney, fmtPct, fmtRelDays, plural } from '../format.ts'
import { useState } from 'react'
import { BarList, Card, Delta, MiniBar, Pill, SimpleTable, Tile, type Tone } from '../components/ui.tsx'
import { TrendLine } from '../components/charts.tsx'
import { AccountTable } from '../components/AccountTable.tsx'
import { HandoffProcess, PendingHandoffs } from '../components/HandoffFlow.tsx'

const missing = (h: Handoff) => (h.kind === 'A' ? HANDOFF_A_ITEMS : HANDOFF_B_ITEMS).filter((_, i) => !h.items[i])
const isComplete = (a: Account) => a.handoffA.completeness === 1 && (!a.handoffB || a.handoffB.completeness === 1)
/** Below this many first renewals per group, the churn comparison is labelled "too early to read". */
const MIN_SAMPLE = 30

// Month in which required fields started, for the marker on the trend line
const requiredMonth = MONTH_LABELS[Array.from({ length: 25 }, (_, m) => m).find((m) => monthStartDay(m + 1) > REQUIRED_FIELDS_DAY)!]

export function HandoffView() {
  const { accounts, filters, openList } = useAppState()
  const p = filters.period
  const now = M.completeHandoffRateBetween(accounts, -p, 1)
  const prev = M.completeHandoffRateBetween(accounts, -2 * p, -p)
  const ttv = M.medianTtvBetween(accounts, -p, 1)
  const ttvPrev = M.medianTtvBetween(accounts, -2 * p, -p)
  const acceptA = M.medianTimeToAcceptByKind(accounts, 'A', p)
  const acceptB = M.medianTimeToAcceptByKind(accounts, 'B', p)
  const onTime = M.onTimeGoLive(accounts, p)
  const recentIncomplete = M.handoffsInWindow(accounts, p).filter((x) => x.handoff.completeness < 1)
  const goLives = accounts.filter((a) => a.onboarding.goLiveDay !== null && a.closeDay + a.onboarding.goLiveDay >= -p)
  const accepted = M.handoffsInWindow(accounts, p).map((x) => ({ account: x.account, kind: x.handoff.kind, days: x.handoff.acceptedDay! - x.handoff.sentDay }))

  return (
    <div className="stack">
      {/* Work first (who is waiting on a handoff), then the process, then the reporting. */}
      <PendingHandoffs />
      <HandoffProcess />
      <div className="tiles">
        <Tile
          label="Complete handoffs, A and B together"
          value={now.n ? fmtPct(now.rate) : '—'}
          foot={prev.n ? <Delta value={(now.rate - prev.rate) * 100} suffix={`vs prior ${p} days`} /> : `${plural(now.n, 'handoff')}, A and B counted separately`}
          onClick={() =>
            openList({
              title: 'Incomplete handoffs',
              subtitle: `Handoffs accepted in the last ${p} days with at least one required item missing`,
              accounts: [...new Set(recentIncomplete.map((x) => x.account))],
              note: (a) => [a.handoffA, a.handoffB].filter((h): h is Handoff => !!h && h.sentDay >= -p && h.completeness < 1).map((h) => `${h.kind}: ${missing(h).join(', ')}`).join(' · '),
            })
          }
        />
        <Tile
          label="Time to value"
          value={ttv.n ? `${Math.round(ttv.days)} days` : '—'}
          foot={ttvPrev.n && ttv.n ? <Delta value={ttv.days - ttvPrev.days} unit="days" goodWhen="down" suffix={`vs prior ${p} days`} /> : 'Signature → go-live, median'}
          onClick={() => openList({ title: 'Time to value', subtitle: `Went live in the last ${p} days, slowest first`, keepOrder: true, accounts: [...goLives].sort((a, b) => b.onboarding.goLiveDay! - a.onboarding.goLiveDay!), note: (a) => `${a.onboarding.goLiveDay} days from signature to go-live` })}
        />
        <Tile
          label="On-time go-live"
          value={fmtPct(onTime)}
          foot={`Go-lives in the last ${p} days`}
          onClick={() => openList({ title: 'Late go-lives', subtitle: `Went live in the last ${p} days, after the planned date`, accounts: goLives.filter((a) => a.onboarding.goLiveDay! > a.onboarding.plannedGoLiveDay), note: (a) => `${a.onboarding.goLiveDay! - a.onboarding.plannedGoLiveDay} days late` })}
        />
        <Tile
          label="Time to accept"
          value={Number.isFinite(acceptA) ? `${acceptA.toFixed(1)} days` : '—'}
          foot={`Sales handoff, median${Number.isFinite(acceptB) ? `; onboarding handoff ${acceptB.toFixed(1)} days` : ''}`}
          onClick={() => openList({ title: 'Slowest handoff acceptance', subtitle: `Handoffs sent in the last ${p} days, slowest first`, keepOrder: true, accounts: [...new Set(accepted.sort((x, y) => y.days - x.days).map((x) => x.account))], note: (a) => accepted.filter((x) => x.account === a).map((x) => `${x.kind}: ${x.days} days`).join(' · ') })}
        />
      </div>

      {/* Stuck projects and broken promises first, then the trend (round 2 panel). */}
      <OnboardingProjects />
      <PromisesCard />
      <CompletenessTrend />
      <div className="grid grid-2">
        <ItemCard kind="A" />
        <ItemCard kind="B" />
      </div>
      <div className="grid grid-2">
        <OutcomeCard />
        <SenderCard />
      </div>
    </div>
  )
}

function CompletenessTrend() {
  const { accounts } = useAppState()
  const data = M.handoffCompletenessTrend(accounts)
  return (
    <Card
      title="Complete handoffs over time"
      sub={`Share of Handoff A and B accepted with every required item filled, 3-month rolling. Required fields started in ${requiredMonth}.`}
      table={{ head: ['Month (3 months ending)', 'Complete', 'Handoffs'], rows: data.map((d) => [d.month, `${d.complete}%`, d.n]) }}
    >
      <TrendLine data={data} x="month" y="complete" label="Complete handoffs" format={(v) => `${Math.round(v)}%`} domain={[0, 100]} marker={{ x: requiredMonth, label: 'Required fields on' }} />
    </Card>
  )
}

function ItemCard({ kind }: { kind: 'A' | 'B' }) {
  const { accounts, openList } = useAppState()
  const rows = M.completenessByItem(accounts, kind).sort((a, b) => a.pct - b.pct)
  const labels = kind === 'A' ? HANDOFF_A_ITEMS : HANDOFF_B_ITEMS
  const title = kind === 'A' ? 'Handoff A: Sales → Onboarding' : 'Handoff B: Onboarding → CSM'
  const showMissing = (item: string) => {
    const i = (labels as readonly string[]).indexOf(item)
    const hs = M.handoffsInWindow(accounts, 365).filter((x) => x.handoff.kind === kind && !x.handoff.items[i])
    openList({
      title: `Missing: ${item}`,
      subtitle: `Handoff ${kind}s in the last 12 months sent without this item`,
      accounts: hs.map((x) => x.account),
      note: (a) => `Sent by ${(kind === 'A' ? a.handoffA : a.handoffB)!.sender}`,
    })
  }
  return (
    <Card
      title={title}
      sub="How often each required item was filled, last 12 months. Click an item to see the accounts missing it."
      table={{ head: ['Item', 'Filled'], rows: rows.map((r) => [r.item, fmtPct(r.pct)]) }}
    >
      <BarList
        rows={rows.map((r) => ({ label: <button className="link-btn" onClick={() => showMissing(r.item)}>{r.item}</button>, value: r.pct }))}
        format={(v) => fmtPct(v)}
        color="var(--series-1)"
      />
    </Card>
  )
}

function OutcomeCard() {
  const { accounts, openList } = useAppState()
  const o = M.outcomeByHandoffQuality(accounts)
  const tooEarly = Math.min(o.complete.firstRenewals, o.incomplete.firstRenewals) < MIN_SAMPLE
  const churnCell = (g: typeof o.complete) =>
    g.firstRenewals ? `${fmtPct(g.firstRenewalChurn)} (n=${g.firstRenewals})` : '—'
  return (
    <Card
      title="Does a complete handoff matter?"
      sub="Every account since signature, grouped by whether both of its handoffs were complete. All time, so it differs from the last-period tiles above (which count each handoff on its own)."
    >
      <SimpleTable
        head={['', 'Complete', 'Incomplete']}
        rows={[
          ['Accounts', o.complete.accounts, o.incomplete.accounts],
          ['Median time to value', `${o.complete.medianTtv} days`, `${o.incomplete.medianTtv} days`],
          ['Poor health 90 days after go-live', fmtPct(o.complete.atRiskAt90), fmtPct(o.incomplete.atRiskAt90)],
          ['Churn at first renewal', churnCell(o.complete), churnCell(o.incomplete)],
        ]}
      />
      <p className="small muted" style={{ marginTop: 10 }}>
        {tooEarly
          ? `Churn at first renewal is too early to read: fewer than ${MIN_SAMPLE} first renewals in a group. Health 90 days after go-live is the leading indicator to watch until then.`
          : 'Both groups have enough first renewals to compare.'}{' '}
        <button
          className="link-btn"
          onClick={() =>
            openList({
              title: 'Poor health 90 days after go-live, incomplete handoff',
              subtitle: 'Health under 50 at day 90 after go-live',
              accounts: accounts.filter((a) => !isComplete(a) && a.healthAt90 !== null && a.healthAt90 < 50),
              note: (a) => `Health at day 90: ${a.healthAt90}`,
            })
          }
        >
          See the at-risk accounts
        </button>
      </p>
    </Card>
  )
}

function SenderCard() {
  const { accounts, openList } = useAppState()
  const rows = M.completenessBySender(accounts).filter((r) => r.handoffs > 0)
  return (
    <Card
      title="Completeness by sender"
      sub="Last 12 months. AEs send Handoff A; Onboarding Specialists send Handoff B."
      table={{ head: ['Sender', 'Role', 'Handoffs', 'Complete', 'Avg items filled'], rows: rows.map((r) => [r.sender, r.role, r.handoffs, fmtPct(r.complete), fmtPct(r.avgCompleteness)]) }}
    >
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr><th>Sender</th><th className="right">Handoffs</th><th>Complete</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.sender}
                className="clickable"
                tabIndex={0}
                onClick={() => openSender(r.sender)}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), openSender(r.sender))}
              >
                <td>
                  <div className="acct-name">{r.sender}</div>
                  <div className="acct-sub">{r.role}</div>
                </td>
                <td className="right num">{r.handoffs}</td>
                <td><MiniBar value={r.complete} label={fmtPct(r.complete)} color={r.complete < 0.5 ? 'var(--critical)' : 'var(--series-1)'} width={120} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
  function openSender(sender: string) {
    const hs = M.handoffsInWindow(accounts, 365).filter((x) => x.handoff.sender === sender && x.handoff.completeness < 1)
    openList({
      title: `${sender}: incomplete handoffs`,
      subtitle: 'Last 12 months',
      accounts: hs.map((x) => x.account),
      note: (a) => {
        const h = a.handoffA.sender === sender ? a.handoffA : a.handoffB!
        return `Missing: ${missing(h).join(', ')}`
      },
    })
  }
}

const ONB_TONE: Record<Account['onboarding']['status'], Tone> = { 'On track': 'good', Slipping: 'warning', Stalled: 'critical', Live: 'neutral' }

function OnboardingProjects() {
  const { accounts, openAccount } = useAppState()
  const order = { Stalled: 0, Slipping: 1, 'On track': 2, Live: 3 }
  const live = accounts
    .filter((a) => a.stage === 'Onboarding' || a.stage === 'Contract signed')
    .sort((a, b) => order[a.onboarding.status] - order[b.onboarding.status] || b.arr - a.arr)
  const stalled = live.filter((a) => a.onboarding.status === 'Stalled').length
  // Problems first: on-track projects stay one click away.
  const [showAll, setShowAll] = useState(false)
  const problems = live.filter((a) => a.onboarding.status === 'Stalled' || a.onboarding.status === 'Slipping')
  const rows = showAll ? live : problems
  return (
    <Card
      title="Onboarding projects in flight"
      sub={`${plural(live.length, 'project')} (${live.filter((a) => a.stage === 'Contract signed').length} signed, not yet kicked off): ${stalled} stalled, ${problems.length - stalled} slipping${showAll ? '' : ', shown below'}. Stalled: no integration live 30 days after kickoff (Enterprise) or 14 days (others), or a milestone 14+ days late. Slipping: behind plan, not yet stalled.`}
    >
      {rows.length === 0 ? (
        <div className="empty">{live.length ? 'No stalled or at-risk projects.' : 'No onboarding projects for this filter.'}</div>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr><th>Account</th><th className="right">ARR</th><th>Specialist</th><th>Progress</th><th>Status</th><th>Next milestone</th></tr>
            </thead>
            <tbody>
              {rows.map((a) => {
                const ms = a.onboarding.milestones
                const done = ms.filter((m) => m.status === 'Done').length
                const next = ms.find((m) => m.status !== 'Done')
                const day = -a.closeDay
                return (
                  <tr
                    key={a.id}
                    className="clickable"
                    tabIndex={0}
                    onClick={() => openAccount(a.id)}
                    onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), openAccount(a.id))}
                  >
                    <td>
                      <div className="acct-name">{a.name}</div>
                      <div className="acct-sub">{a.segment} · day {day}, go-live planned day {a.onboarding.plannedGoLiveDay}{day > a.onboarding.plannedGoLiveDay ? ` (${day - a.onboarding.plannedGoLiveDay} days past)` : ''}</div>
                    </td>
                    <td className="right num">{fmtMoney(a.arr)}</td>
                    <td className="small">{a.onboardingSpecialist}</td>
                    <td><MiniBar value={done} max={ms.length} label={`${done}/${ms.length}`} width={70} /></td>
                    <td><Pill tone={ONB_TONE[a.onboarding.status]}>{a.onboarding.status}</Pill></td>
                    <td className="small">
                      {a.onboarding.stallReason ?? (!next ? 'Go-live' : next.status === 'Late' ? `${next.name} ${day - next.plannedDay} days late (stalls at 14)` : `${next.name}, ${fmtRelDays(a.closeDay + next.plannedDay)}`)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {live.length > problems.length && (
        <button className="link-btn" style={{ marginTop: 8 }} onClick={() => setShowAll((x) => !x)} aria-expanded={showAll}>
          {showAll ? 'Show only stalled and slipping' : `Show all ${live.length}, including ${live.length - problems.length} on track`}
        </button>
      )}
    </Card>
  )
}

function PromisesCard() {
  const { accounts } = useAppState()
  // Promises more than a year overdue are no longer active work: count them, don't list them.
  const recent = (p: Account['promises'][number]) => p.status === 'Overdue' && p.dueDay >= -365
  const xs = M.activeAccounts(accounts).filter((a) => a.promises.some(recent))
  const stale = M.activeAccounts(accounts).filter((a) => a.promises.some((p) => p.status === 'Overdue' && p.dueDay < -365) && !a.promises.some(recent))
  return (
    <Card
      title="Overdue promises"
      sub={`Commitments made during the sale, due in the last 12 months and still not delivered: ${plural(xs.length, 'account')}, ${fmtMoney(M.totalArr(xs))} ARR.${stale.length ? ` ${plural(stale.length, 'more account')} only have promises over a year late; close those out with the customer.` : ''}`}
    >
      <AccountTable
        accounts={xs}
        limit={10}
        noteLabel="Overdue"
        note={(a) => a.promises.filter(recent).map((p) => `${p.text} (due ${fmtDate(p.dueDay)})`).join('; ')}
      />
    </Card>
  )
}
