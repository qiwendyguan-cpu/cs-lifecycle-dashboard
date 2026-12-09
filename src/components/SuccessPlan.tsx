// Success plan in the account panel, and plan coverage on the Health tab (RUBRIC C8).
import type { Account } from '../data/generate.ts'
import { planStatus, successPlanFor, type GoalStatus } from '../data/successPlan.ts'
import * as M from '../data/metrics.ts'
import { useAppState } from '../state.tsx'
import { fmtDate, fmtPct, fmtRelDays, plural } from '../format.ts'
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
          No success plan agreed{a.coverage === 'Pooled' ? ' (pooled accounts get one when they ask for a review)' : ''}. Agree goals with {a.champion} at the next call.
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
  const renewing = live
    .filter((a) => a.renewalDay !== null && a.renewalDay <= M.RENEWAL_WINDOW && planStatus(a) !== 'On track')
    .sort((x, y) => y.arr - x.arr)
  return (
    <Card
      title="Success plans"
      sub={`${fmtPct(M.ratio(M.totalArr(withPlan), M.totalArr(live)))} of live ARR has a plan with customer goals; ${fmtPct(M.ratio(M.totalArr(onTrack), M.totalArr(withPlan)))} of that is on track. Below: the ${plural(renewing.length, 'account')} renewing in ${M.RENEWAL_WINDOW} days whose plan is behind or missing.`}
      actions={
        <button className="btn" onClick={() => openList({ title: 'No success plan', subtitle: 'Live accounts with no customer goals agreed', accounts: live.filter((a) => !successPlanFor(a)) })}>
          All {live.length - withPlan.length} with no plan (any renewal date)
        </button>
      }
    >
      <AccountTable
        accounts={renewing}
        limit={6}
        compact
        showRenewal={false}
        noteLabel="Plan"
        note={(a) => {
          const p = successPlanFor(a)
          const behind = p?.goals.filter((g) => g.status === 'Behind').map((g) => g.goal.toLowerCase())
          return `${p ? `Behind: ${behind!.join('; ')}` : 'No plan'} · renews ${fmtRelDays(a.renewalDay!)}`
        }}
      />
    </Card>
  )
}
