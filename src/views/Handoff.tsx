// Handoff and onboarding (SPEC §11): are the two handoffs complete, does that matter, and which
// onboarding projects need help right now.
import { HANDOFF_A_ITEMS, HANDOFF_B_ITEMS, MONTH_LABELS, REQUIRED_FIELDS_DAY, monthStartDay, type Account, type Handoff } from '../data/generate.ts'
import * as M from '../data/metrics.ts'
import { useAppState } from '../state.tsx'
import { fmtDate, fmtMoney, fmtPct, fmtRelDays, plural } from '../format.ts'
import { BarList, Card, Delta, MiniBar, Pill, SimpleTable, Tile, type Tone } from '../components/ui.tsx'
import { TrendLine } from '../components/charts.tsx'
import { AccountTable } from '../components/AccountTable.tsx'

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
  const kickoff = M.medianTimeToKickoff(accounts, p)
  const onTime = M.onTimeGoLive(accounts, p)
  const recentIncomplete = M.handoffsInWindow(accounts, p).filter((x) => x.handoff.completeness < 1)
  const lead = filters.persona === 'leadership'

  return (
    <div className="stack">
      <div className="tiles">
        <Tile
          label="Complete handoffs"
          value={now.n ? fmtPct(now.rate) : '—'}
          foot={prev.n ? <Delta value={(now.rate - prev.rate) * 100} suffix={`vs prior ${p} days`} /> : `${plural(now.n, 'handoff')}`}
          onClick={() =>
            openList({
              title: 'Incomplete handoffs',
              subtitle: `Handoffs accepted in the last ${p} days with at least one required item missing`,
              accounts: [...new Set(recentIncomplete.map((x) => x.account))],
              note: (a) => [a.handoffA, a.handoffB].filter((h): h is Handoff => !!h && h.sentDay >= -p && h.completeness < 1).map((h) => `${h.kind}: ${missing(h).join(', ')}`).join(' · '),
            })
          }
        />
        {!lead && (
          <>
            <Tile label="Time to accept, Handoff A" value={Number.isFinite(acceptA) ? `${acceptA.toFixed(1)} days` : '—'} foot="Sales → Onboarding, median" />
            <Tile label="Time to accept, Handoff B" value={Number.isFinite(acceptB) ? `${acceptB.toFixed(1)} days` : '—'} foot="Onboarding → CSM, median" />
            <Tile label="Time to kickoff" value={Number.isFinite(kickoff) ? `${Math.round(kickoff)} days` : '—'} foot="Signature → kickoff, median" />
          </>
        )}
        <Tile
          label="Time to value"
          value={ttv.n ? `${Math.round(ttv.days)} days` : '—'}
          foot={ttvPrev.n && ttv.n ? <Delta value={ttv.days - ttvPrev.days} unit="days" goodWhen="down" suffix={`vs prior ${p} days`} /> : 'Signature → go-live, median'}
        />
        <Tile label="On-time go-live" value={fmtPct(onTime)} foot={`Go-lives in the last ${p} days`} />
      </div>

      <CompletenessTrend />
      {lead ? (
        <HandoffProof />
      ) : (
        <>
          <div className="grid grid-2">
            <ItemCard kind="A" />
            <ItemCard kind="B" />
          </div>
          <div className="grid grid-2">
            <OutcomeCard />
            <SenderCard />
          </div>
          <OnboardingProjects />
          <PromisesCard />
        </>
      )}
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
      sub="Accounts whose handoffs were both complete, against those with anything missing"
    >
      <SimpleTable
        head={['', 'Complete', 'Incomplete']}
        rows={[
          ['Accounts', o.complete.accounts, o.incomplete.accounts],
          ['Median time to value', `${o.complete.medianTtv} days`, `${o.incomplete.medianTtv} days`],
          ['At risk 90 days after go-live', fmtPct(o.complete.atRiskAt90), fmtPct(o.incomplete.atRiskAt90)],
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
              title: 'At risk 90 days after go-live, incomplete handoff',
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

const ONB_TONE: Record<Account['onboarding']['status'], Tone> = { 'On track': 'good', 'At risk': 'warning', Stalled: 'critical', Live: 'neutral' }

function OnboardingProjects() {
  const { accounts, openAccount } = useAppState()
  const order = { Stalled: 0, 'At risk': 1, 'On track': 2, Live: 3 }
  const live = accounts
    .filter((a) => a.stage === 'Onboarding' || a.stage === 'Contract signed')
    .sort((a, b) => order[a.onboarding.status] - order[b.onboarding.status] || b.arr - a.arr)
  const stalled = live.filter((a) => a.onboarding.status === 'Stalled').length
  return (
    <Card
      title="Onboarding projects in flight"
      sub={`${plural(live.length, 'project')}, ${stalled} stalled. Enterprise stalls when no integration is live by day 30; others by day 14 or when a milestone is late.`}
    >
      {live.length === 0 ? (
        <div className="empty">No onboarding projects for this filter.</div>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr><th>Account</th><th className="right">ARR</th><th>Specialist</th><th>Progress</th><th>Status</th><th>Next milestone</th></tr>
            </thead>
            <tbody>
              {live.map((a) => {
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
                      <div className="acct-sub">{a.segment} · day {day} of {a.onboarding.plannedGoLiveDay}</div>
                    </td>
                    <td className="right num">{fmtMoney(a.arr)}</td>
                    <td className="small">{a.onboardingSpecialist}</td>
                    <td><MiniBar value={done} max={ms.length} label={`${done}/${ms.length}`} width={70} /></td>
                    <td><Pill tone={ONB_TONE[a.onboarding.status]}>{a.onboarding.status}</Pill></td>
                    <td className="small">
                      {a.onboarding.stallReason ?? (next ? `${next.name}, ${fmtRelDays(a.closeDay + next.plannedDay)}` : 'Go-live')}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

function PromisesCard() {
  const { accounts } = useAppState()
  const xs = M.activeAccounts(accounts).filter((a) => a.promises.some((p) => p.status === 'Overdue'))
  return (
    <Card title="Overdue promises" sub={`Commitments made during the sale that are past due: ${plural(xs.length, 'account')}, ${fmtMoney(M.totalArr(xs))} ARR`}>
      <AccountTable
        accounts={xs}
        limit={10}
        noteLabel="Overdue"
        note={(a) => a.promises.filter((p) => p.status === 'Overdue').map((p) => `${p.text} (due ${fmtDate(p.dueDay)})`).join('; ')}
      />
    </Card>
  )
}

/** Leadership version of "does a complete handoff matter?": two numbers, no table. */
function HandoffProof() {
  const { accounts } = useAppState()
  const o = M.outcomeByHandoffQuality(accounts)
  return (
    <Card title="Why complete handoffs matter" sub={`${o.complete.accounts} accounts with both handoffs complete, against ${o.incomplete.accounts} with something missing`}>
      <div className="grid grid-2">
        <ProofStat label="At risk 90 days after go-live" good={o.complete.atRiskAt90} bad={o.incomplete.atRiskAt90} fmt={(v) => fmtPct(v)} />
        <ProofStat label="Median time to value" good={o.complete.medianTtv} bad={o.incomplete.medianTtv} fmt={(v) => `${v} days`} />
      </div>
    </Card>
  )
}

function ProofStat({ label, good, bad, fmt }: { label: string; good: number; bad: number; fmt: (v: number) => string }) {
  return (
    <div className="proof-stat">
      <div className="tile-label">{label}</div>
      <div className="proof-row">
        <span><span className="tile-value num">{fmt(good)}</span> <span className="muted small">complete handoff</span></span>
        <span><span className="tile-value num danger">{fmt(bad)}</span> <span className="muted small">incomplete</span></span>
      </div>
    </div>
  )
}
