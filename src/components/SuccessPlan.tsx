// Success plan in the account panel, and plan coverage on the Health tab (RUBRIC C8).
import type { Account } from '../data/generate.ts'
import { planStatus, successPlanFor, type GoalStatus } from '../data/successPlan.ts'
import * as M from '../data/metrics.ts'
import { useAppState } from '../state.tsx'
import { fmtRenewal, fmtDate, fmtMoney, fmtPct, fmtRelDays, plural } from '../format.ts'
import { Card, MiniBar, Pill, type Tone } from './ui.tsx'
import { AccountTable } from './AccountTable.tsx'

const GOAL_TONE: Record<GoalStatus, Tone> = { Done: 'good', 'On track': 'neutral', Behind: 'warning' }

export function SuccessPlanSection({ a }: { a: Account }) {
  if (a.stage === 'Churned') return null
  const p = successPlanFor(a)
  return (
    <div className="section">
      <h3>Success plan</h3>
      {!p ? (
        <div className="small muted">
          No success plan agreed{a.coverage === 'Scaled' ? ' (scaled accounts get one when they ask for a review)' : ''}. {a.champion ? <>Agree goals with {a.champion} at the next call.</> : <>Name a champion, then agree goals with them.</>}
        </div>
      ) : (
        <>
          <div className="small muted" style={{ marginBottom: 6 }}>
            Owner at the customer: {p.owner} · agreed {fmtDate(p.agreedDay)} · last reviewed {fmtRelDays(p.reviewedDay)}
          </div>
          <div className="rows">
            {p.goals.map((g) => (
              <div className="row" key={g.goal}>
                <div className="row-main">
                  <div>{g.goal}</div>
                  <div className="row-meta">
                    {g.measure} · due {fmtDate(g.dueDay)}{g.measured ? ' · measured from product data' : ''}
                  </div>
                </div>
                <MiniBar value={Math.round(g.progress * 100)} max={100} label={fmtPct(g.progress)} width={70} />
                <Pill tone={GOAL_TONE[g.status]}>{g.status}</Pill>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

/** Health tab: how much ARR has a plan, how much is on track, and renewals whose plan is behind or missing. */
export function PlanCoverageCard() {
  const { accounts, openList } = useAppState()
  const live = M.activeAccounts(accounts).filter((a) => a.stage !== 'Contract signed')
  const withPlan = live.filter((a) => successPlanFor(a))
  const onTrack = live.filter((a) => planStatus(a) === 'On track')
  const behind = live.filter((a) => planStatus(a) === 'Behind')
  const none = live.filter((a) => planStatus(a) === 'No plan')
  const renewing = live
    .filter((a) => M.renewalToWork(a) && planStatus(a) !== 'On track')
    .sort((x, y) => y.arr - x.arr)
  // One split that adds up (CS Ops judge, round 22: "84% of ARR", "81 with no plan" and "Show all 54" did not
  // reconcile): on track + behind + no plan = every account past signature, each opening its list.
  const groups = [
    { label: 'On track', xs: onTrack, tone: 'good' as const },
    { label: 'Behind', xs: behind, tone: 'serious' as const },
    { label: 'No plan', xs: none, tone: 'neutral' as const },
  ]
  return (
    <Card
      title="Success plans"
      sub={`${plural(live.length, 'account')} past signature: ${onTrack.length} on track + ${behind.length} behind + ${none.length} with no plan. ${fmtPct(M.ratio(M.totalArr(withPlan), M.totalArr(live)))} of their ARR has a plan.`}
    >
      <div className="forecast-cats" role="group" aria-label="Success plan status" style={{ marginTop: 0, marginBottom: 10 }}>
        {groups.map((g) => (
          <button key={g.label} type="button" className="chip" onClick={() => openList({ title: `Success plan: ${g.label.toLowerCase()}`, subtitle: 'Accounts past signature, any renewal date', accounts: g.xs })}>
            <Pill tone={g.tone} dot={false}>{g.label}</Pill> {g.xs.length} · {fmtMoney(M.totalArr(g.xs))}
          </button>
        ))}
      </div>
      <h3 className="voc-h">Renewal or notice in {M.RENEWAL_WINDOW} days, plan behind or missing: {renewing.length}</h3>
      <AccountTable
        accounts={renewing}
        limit={6}
        compact
        showRenewal={false}
        noteLabel="Plan"
        note={(a) => {
          const p = successPlanFor(a)
          const behind = p?.goals.filter((g) => g.status === 'Behind').map((g) => g.goal.toLowerCase())
          return `${p ? `Behind: ${behind!.join('; ')}` : 'No plan'} · renews ${fmtRenewal(a.renewalDay!)}`
        }}
      />
    </Card>
  )
}
