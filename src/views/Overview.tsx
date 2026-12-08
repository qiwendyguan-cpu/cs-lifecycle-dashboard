import { CSMS, HANDOFF_A_ITEMS, HANDOFF_B_ITEMS, type Account, type Handoff, type Stage } from '../data/generate.ts'
import * as M from '../data/metrics.ts'
import { useAppState } from '../state.tsx'
import { fmtMoney, fmtPct, fmtRelDays, plural } from '../format.ts'
import { Card, Delta, Pill, Tile, MiniBar } from '../components/ui.tsx'
import { actionStatus, riskReason } from '../components/actionStatus.ts'
import { sortForAttention } from '../components/signals.tsx'
import { AccountTable } from '../components/AccountTable.tsx'
import { useLocalState } from '../localState.ts'
import { usePlays } from '../components/Playbook.tsx'
import { useState } from 'react'
import { WorkQueue } from '../components/WorkQueue.tsx'

const missingItems = (h: Handoff) => (h.kind === 'A' ? HANDOFF_A_ITEMS : HANDOFF_B_ITEMS).filter((_, i) => !h.items[i])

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
  const { accounts, filters, openList, setTab } = useAppState()
  const active = M.activeAccounts(accounts)

  const now = M.retentionAt(accounts, 24)
  const back = M.periodMonths(filters.period) // the Period control sets how far back the comparison looks
  const before = M.retentionAt(accounts, 24 - back)
  const atRisk = active.filter(M.isAtRisk)
  const fc = M.renewalForecast(accounts)

  const baseAccounts = accounts.filter((a) => a.arrHistory[12] > 0)
  const changeNote = (a: Account) => {
    const d = a.arrHistory[24] - a.arrHistory[12]
    return d === 0 ? 'No change' : `${d > 0 ? '+' : '−'}${fmtMoney(Math.abs(d))} (${fmtMoney(a.arrHistory[12])} → ${fmtMoney(a.arrHistory[24])})`
  }

  return (
    <div className="tiles">
      <Tile
        label="NRR (last 12 months)"
        value={fmtPct(now.nrr, 1)}
        foot={<Delta value={(now.nrr - before.nrr) * 100} suffix={`vs ${plural(back, 'month')} ago`} />}
        onClick={() =>
          openList({
            title: 'Net revenue retention',
            subtitle: `${baseAccounts.length} accounts that were customers 12 months ago, biggest ARR growth first`, keepOrder: true,
            accounts: [...baseAccounts].sort((a, b) => b.arrHistory[24] - b.arrHistory[12] - (a.arrHistory[24] - a.arrHistory[12])),
            note: changeNote,
          })
        }
      />
      <Tile
        label="GRR (last 12 months)"
        value={fmtPct(now.grr, 1)}
        foot={<Delta value={(now.grr - before.grr) * 100} suffix={`vs ${plural(back, 'month')} ago`} />}
        onClick={() =>
          openList({
            title: 'Gross revenue lost',
            subtitle: 'Accounts that churned or downsized in the last 12 months',
            accounts: baseAccounts.filter((a) => a.arrHistory[24] < a.arrHistory[12]),
            note: (a) => (a.arrHistory[24] === 0 ? `Churned · ${a.churnReason}` : changeNote(a)),
          })
        }
      />
      <Tile
        label="ARR at risk"
        value={fmtMoney(M.totalArr(atRisk))}
        foot={`${plural(atRisk.length, 'account')} · ${fmtPct(M.totalArr(atRisk) / Math.max(1, M.totalArr(active)))} of ARR · health under 50 or forecast at risk`}
        onClick={() =>
          openList({
            title: 'ARR at risk',
            subtitle: 'Health under 50, or renewal forecast At risk / Churn expected',
            accounts: atRisk,
            note: (a) => [a.health < 50 ? `Health ${a.health}` : null, a.forecast && a.forecast !== 'Committed' && a.forecast !== 'Likely' ? `Forecast: ${a.forecast}` : null].filter(Boolean).join(' · '),
          })
        }
      />
      <Tile
        label="Risk-adjusted renewals"
        value={fmtMoney(fc.riskAdjusted)}
        foot={`System forecast: ${fmtPct(M.ratio(fc.riskAdjusted, fc.renewing))} of ${fmtMoney(fc.renewing)} renewing in ${M.RENEWAL_WINDOW} days`}
        onClick={() => setTab('renewals')}
        hint="Open Renewals"
      />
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

function Journey() {
  const { accounts, filters, openList } = useAppState()
  const p = filters.period
  const active = M.activeAccounts(accounts)
  const inStage = (s: Stage) => active.filter((a) => a.stage === s)

  const stageFlag: Record<string, { n: number; label: string; filter: (a: Account) => boolean; note: (a: Account) => string }> = {
    'Contract signed': { n: 0, label: 'awaiting acceptance', filter: (a) => a.handoffA.acceptedDay === null, note: (a) => `Handoff A sent ${fmtRelDays(a.handoffA.sentDay)}` },
    Onboarding: { n: 0, label: 'stalled', filter: (a) => a.onboarding.stalled, note: (a) => a.onboarding.stallReason ?? a.onboarding.status },
    Adopting: { n: 0, label: 'at risk', filter: M.isAtRisk, note: riskReason },
    Mature: { n: 0, label: 'at risk', filter: M.isAtRisk, note: riskReason },
    'Renewal window': { n: 0, label: 'at risk', filter: M.isAtRisk, note: (a) => `Renews ${fmtRelDays(a.renewalDay!)} · ${riskReason(a)}` },
  }

  const gate = (kind: 'A' | 'B') => {
    const hs = M.handoffsInWindow(accounts, p).filter((x) => x.handoff.kind === kind)
    const pending = active.filter((a) => {
      const h = kind === 'A' ? a.handoffA : a.handoffB
      return h && h.acceptedDay === null
    })
    const rate = hs.length ? hs.filter((x) => x.handoff.completeness === 1).length / hs.length : null
    return (
      <button
        className="gate"
        title={`Handoff ${kind}: ${kind === 'A' ? 'Sales → Onboarding' : 'Onboarding → CSM'}`}
        onClick={() =>
          openList({
            title: `Handoff ${kind}: ${kind === 'A' ? 'Sales → Onboarding' : 'Onboarding → CSM'}`,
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
        <span>Handoff {kind}</span>
        <strong className="num">{rate === null ? '—' : fmtPct(rate)}</strong>
        <span>complete{pending.length ? ` · ${pending.length} pending` : ''}</span>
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
    <Card title="Customer journey" sub="Accounts by stage, with handoff completeness at each gate. At risk means health under 50 or a renewal forecast of At risk or Churn expected, the same as the ARR at risk tile. Click any box for its accounts.">
      <div className="journey">
        {stageBox('Contract signed')}
        {gate('A')}
        {stageBox('Onboarding')}
        {gate('B')}
        {stageBox('Adopting')}
        {stageBox('Mature')}
        {stageBox('Renewal window')}
      </div>
    </Card>
  )
}

/** The five largest at-risk accounts and whether someone is acting on each. */
function TopAtRisk() {
  const { accounts, signals, setTab } = useAppState()
  const atRisk = M.activeAccounts(accounts).filter(M.isAtRisk)
  return (
    <Card
      title="Largest accounts at risk"
      sub={`Top 5 of ${plural(atRisk.length, 'account')} at risk (${fmtMoney(M.totalArr(atRisk))} ARR), and whether anyone is acting on each`}
      actions={<button className="btn" onClick={() => setTab('signals')}>Risk signals</button>}
    >
      <AccountTable accounts={atRisk} limit={5} defaultSort="arr" compact noteLabel="Action" note={(a) => `${riskReason(a)} · ${actionStatus(a, signals)}`} />
    </Card>
  )
}

// ---------------------------------------------------------------------------------------------
// Manager body: the team, what is overdue, the largest at-risk accounts, then the journey

function ManagerBody() {
  const { accounts, signals, filters, setFilters } = useAppState()
  const books = M.csmBooks(accounts, signals).filter((b) => filters.csm === 'All' || b.csm === filters.csm)

  return (
    <>
      {/* Who needs help this week: the five most urgent items across the team, then the team, then the largest at-risk accounts. */}
      <WorkQueue />
      <Card title="Team" sub="Book size against the coverage benchmark, health, and follow-through. Click a CSM to filter the whole dashboard to their book.">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>CSM</th>
                <th>Accounts vs benchmark</th>
                <th className="right">ARR</th>
                <th className="right">Avg health</th>
                <th className="right">At risk</th>
                <th className="right">Overdue signals</th>
                <th className="right">Checkpoints on time</th>
              </tr>
            </thead>
            <tbody>
              {books.map((b) => {
                const book = M.activeAccounts(accounts).filter((a) => a.csm === b.csm)
                const hasCheckpoints = book.some((a) => a.checkpoints.some((c) => c.dueDay <= 0))
                return (
                  <tr
                    key={b.csm}
                    className="clickable"
                    tabIndex={0}
                    onClick={() => setFilters({ csm: b.csm })}
                    onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setFilters({ csm: b.csm }))}
                  >
                    <td>
                      <div className="acct-name">{b.csm}</div>
                      <div className="acct-sub">{b.coverage}</div>
                    </td>
                    <td>
                      <MiniBar value={b.accounts} max={b.benchmark} label={`${b.accounts} / ${b.benchmark}${b.accounts / b.benchmark > 0.9 ? ' · near limit' : ''}`} width={100} color={b.accounts / b.benchmark > 0.9 ? 'var(--serious)' : 'var(--series-1)'} />
                    </td>
                    <td className="right num">{fmtMoney(b.arr)}</td>
                    <td className="right num">{b.avgHealth}</td>
                    <td className="right num">{b.atRisk}</td>
                    <td className="right">{b.overdueSignals ? <Pill tone="critical">{b.overdueSignals}</Pill> : <span className="num">0</span>}</td>
                    <td className="right num">{hasCheckpoints ? fmtPct(M.checkpointOnTime(book)) : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="small muted" style={{ marginTop: 8 }}>
          Benchmarks: about 22 accounts per high-touch CSM, 49 mid-touch, 144 pooled (industry ratio research). Orange bars marked “near limit” are above 90% of benchmark.
        </div>
      </Card>
      <TopAtRisk />
      <Journey />
    </>
  )
}

// ---------------------------------------------------------------------------------------------
// My book: today's worklist for one CSM (SPEC §10)

function MyBook() {
  const { accounts, signals, filters, openList, setTab } = useAppState()
  const csm = CSMS.find((c) => c.name === filters.csm)!
  const book = M.activeAccounts(accounts)
  // Signals the CSM marked done or snoozed in the queue, or closed in the playbook, leave the count too.
  const [marks] = useLocalState<Record<string, { status: string; until?: number }>>('work-queue', {})
  const [plays] = usePlays()
  const [now] = useState(() => Date.now())
  const cleared = (id: string) => { const m = marks[`sig:${id}`]; return !!plays[id]?.outcome || (!!m && (m.status === 'done' || (m.until ?? 0) > now)) }
  const open = sortForAttention(signals).filter((s) => !cleared(s.id))
  const overdue = open.filter((s) => s.dueDay < 0)
  const renewingSoon = book.filter((a) => a.renewalDay !== null && a.renewalDay <= M.RENEWAL_WINDOW)
  const avgHealth = book.length ? Math.round(M.sum(book.map((a) => a.health)) / book.length) : 0

  return (
    <>
      <div className="tiles">
        <Tile label="Book ARR" value={fmtMoney(M.totalArr(book))} foot={`${plural(book.length, 'account')} · ${csm.coverage}`} onClick={() => openList({ title: 'My book', subtitle: `${csm.name}'s active accounts, largest first`, accounts: book })} />
        <Tile label="Average health" value={avgHealth} foot={`${book.filter((a) => a.health < 50).length} in Poor health (under 50)`} onClick={() => openList({ title: 'Lowest health in my book', subtitle: 'Lowest score first', keepOrder: true, accounts: [...book].sort((x, y) => x.health - y.health) })} />
        <Tile label="Open signals" value={open.length} danger={overdue.length > 0} foot={overdue.length ? `${overdue.length} past deadline` : 'None past deadline'} onClick={() => setTab('signals')} hint="Open Risk signals" />
        <Tile label="Renewing in 120 days" value={fmtMoney(M.totalArr(renewingSoon))} foot={plural(renewingSoon.length, 'account')} onClick={() => openList({ title: 'Renewing in 120 days', subtitle: 'Soonest first', keepOrder: true, accounts: [...renewingSoon].sort((x, y) => x.renewalDay! - y.renewalDay!) })} />
      </div>

      <WorkQueue csmName={csm.name} />
    </>
  )
}
