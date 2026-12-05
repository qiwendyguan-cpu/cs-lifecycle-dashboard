import { useMemo } from 'react'
import { CSMS, HANDOFF_A_ITEMS, HANDOFF_B_ITEMS, type Account, type Handoff, type Stage } from '../data/generate.ts'
import * as M from '../data/metrics.ts'
import { useAppState } from '../state.tsx'
import { fmtMoney, fmtPct, fmtRelDays, plural } from '../format.ts'
import { Card, Delta, Pill, Tile, MiniBar } from '../components/ui.tsx'
import { actionStatus, riskReason } from '../components/actionStatus.ts'
import { SignalRows, sortForAttention } from '../components/signals.tsx'
import { AccountTable } from '../components/AccountTable.tsx'

const missingItems = (h: Handoff) => (h.kind === 'A' ? HANDOFF_A_ITEMS : HANDOFF_B_ITEMS).filter((_, i) => !h.items[i])

export function Overview() {
  const { filters } = useAppState()
  return (
    <div className="stack">
      {filters.persona === 'csm' ? <MyBook /> : <LeadershipTiles />}
      {filters.persona === 'csm' ? null : filters.persona === 'manager' ? <ManagerBody /> : <LeadershipBody />}
    </div>
  )
}

// ---------------------------------------------------------------------------------------------
// Leadership and Manager share the six headline tiles (SPEC §11)

function LeadershipTiles() {
  const { accounts, filters, openList } = useAppState()
  const p = filters.period
  const active = M.activeAccounts(accounts)

  const now = M.retentionAt(accounts, 24)
  const before = M.retentionAt(accounts, 21)
  const atRisk = active.filter(M.isAtRisk)
  const ttvNow = M.medianTtvBetween(accounts, -p, 1)
  const ttvPrev = M.medianTtvBetween(accounts, -2 * p, -p)
  const handoffNow = M.completeHandoffRateBetween(accounts, -p, 1)
  const handoffPrev = M.completeHandoffRateBetween(accounts, -2 * p, -p)
  const pipeline = M.expansionPipeline(accounts)

  const baseAccounts = accounts.filter((a) => a.arrHistory[12] > 0)
  const changeNote = (a: Account) => {
    const d = a.arrHistory[24] - a.arrHistory[12]
    return d === 0 ? 'No change' : `${d > 0 ? '+' : '−'}${fmtMoney(Math.abs(d))} (${fmtMoney(a.arrHistory[12])} → ${fmtMoney(a.arrHistory[24])})`
  }
  const windowHandoffs = M.handoffsInWindow(accounts, p).filter((x) => x.handoff.completeness < 1)

  return (
    <div className="tiles">
      <Tile
        label="NRR (last 12 months)"
        value={fmtPct(now.nrr, 1)}
        foot={<Delta value={(now.nrr - before.nrr) * 100} suffix="vs 3 months ago" />}
        onClick={() =>
          openList({
            title: 'Net revenue retention',
            subtitle: `${baseAccounts.length} accounts that were customers 12 months ago, by ARR change`,
            accounts: [...baseAccounts].sort((a, b) => b.arrHistory[24] - b.arrHistory[12] - (a.arrHistory[24] - a.arrHistory[12])),
            note: changeNote,
          })
        }
      />
      <Tile
        label="GRR (last 12 months)"
        value={fmtPct(now.grr, 1)}
        foot={<Delta value={(now.grr - before.grr) * 100} suffix="vs 3 months ago" />}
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
        danger
        foot={`${plural(atRisk.length, 'account')} · ${fmtPct(M.totalArr(atRisk) / Math.max(1, M.totalArr(active)))} of ARR`}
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
        label="Median time to value"
        value={ttvNow.n ? `${Math.round(ttvNow.days)}d` : '—'}
        foot={ttvPrev.n && ttvNow.n ? <Delta value={ttvNow.days - ttvPrev.days} unit="days" goodWhen="down" suffix="vs prior period" /> : `${plural(ttvNow.n, 'go-live')} in period`}
        onClick={() =>
          openList({
            title: 'Time to value',
            subtitle: `Accounts that went live in the last ${p} days (signature to go-live)`,
            accounts: accounts.filter((a) => a.onboarding.goLiveDay !== null && a.closeDay + a.onboarding.goLiveDay >= -p),
            note: (a) => `Day ${a.onboarding.goLiveDay} (planned ${a.onboarding.plannedGoLiveDay})`,
          })
        }
      />
      <Tile
        label="Expansion pipeline"
        value={fmtMoney(pipeline.total)}
        foot={`${plural(pipeline.count, 'open opportunity', 'open opportunities')}`}
        onClick={() =>
          openList({
            title: 'Expansion pipeline',
            accounts: active.filter((a) => a.opportunities.length),
            note: (a) => a.opportunities.map((o) => `${o.type} · ${fmtMoney(o.amount)} · ${o.source}`).join('; '),
          })
        }
      />
      <Tile
        label="Complete handoffs"
        value={handoffNow.n ? fmtPct(handoffNow.rate) : '—'}
        foot={
          handoffPrev.n && handoffNow.n ? (
            <Delta value={(handoffNow.rate - handoffPrev.rate) * 100} suffix="vs prior period" />
          ) : (
            `${plural(handoffNow.n, 'handoff')} in period`
          )
        }
        onClick={() =>
          openList({
            title: 'Incomplete handoffs',
            subtitle: `Handoffs accepted in the last ${p} days with required items missing`,
            accounts: [...new Set(windowHandoffs.map((x) => x.account))],
            note: (a) =>
              windowHandoffs
                .filter((x) => x.account === a)
                .map((x) => `${x.handoff.kind}: missing ${missingItems(x.handoff).join(', ').toLowerCase()}`)
                .join('; '),
          })
        }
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
    Adopting: { n: 0, label: 'at risk', filter: (a) => a.health < 50, note: (a) => `Health ${a.health}` },
    Mature: { n: 0, label: 'at risk', filter: (a) => a.health < 50, note: (a) => `Health ${a.health}` },
    'Renewal window': { n: 0, label: 'red', filter: (a) => a.forecast === 'At risk' || a.forecast === 'Churn expected', note: (a) => `Renews ${fmtRelDays(a.renewalDay!)} · ${a.forecast}` },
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
        <span className="stage-name">{s}</span>
        <span className="stage-count num">{xs.length}</span>
        <span className="stage-flag">
          {fmtMoney(M.totalArr(xs))}
          {flagged.length ? ` · ${flagged.length} ${f.label}` : ''}
        </span>
      </button>
    )
  }

  return (
    <Card title="Customer journey" sub="Accounts by stage, with handoff completeness at each gate. Click any box for its accounts.">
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

function NeedsAttention({ overdueOnly = false }: { overdueOnly?: boolean }) {
  const { signals, setTab } = useAppState()
  const list = sortForAttention(signals).filter((s) => !overdueOnly || s.dueDay < 0)
  const overdue = list.filter((s) => s.dueDay < 0).length
  return (
    <Card
      title="Needs attention"
      sub={`${plural(list.length, overdueOnly ? 'overdue signal' : 'open risk signal')}${!overdueOnly && overdue ? `, ${overdue} past deadline` : ''} · overdue first, then by ARR`}
      actions={<button className="btn" onClick={() => setTab('signals')}>All signals</button>}
    >
      <SignalRows signals={list} limit={6} />
    </Card>
  )
}

function LeadershipBody() {
  return (
    <>
      <Journey />
      <TopAtRisk />
    </>
  )
}

/** Leadership sees only the five largest at-risk accounts and whether someone is acting on each. */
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
// CS Manager: team comparison, handoff quality by sender, capacity (SPEC §10)

function ManagerBody() {
  const { accounts, signals, filters, setFilters, openList } = useAppState()
  const p = filters.period
  const books = M.csmBooks(accounts, signals).filter((b) => filters.csm === 'All' || b.csm === filters.csm)
  const senders = useMemo(() => {
    const hs = M.handoffsInWindow(accounts, Math.max(p, 90))
    const bySender = new Map<string, { role: string; items: typeof hs }>()
    for (const x of hs) {
      const role = x.handoff.kind === 'A' ? 'Account Executive' : 'Onboarding Specialist'
      if (!bySender.has(x.handoff.sender)) bySender.set(x.handoff.sender, { role, items: [] })
      bySender.get(x.handoff.sender)!.items.push(x)
    }
    return [...bySender.entries()]
      .map(([sender, { role, items }]) => {
        const counts = new Map<string, number>()
        for (const x of items) for (const m of missingItems(x.handoff)) counts.set(m, (counts.get(m) ?? 0) + 1)
        const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]
        return {
          sender, role, items,
          complete: items.filter((x) => x.handoff.completeness === 1).length / items.length,
          topMissing: top ? `${top[0]} (${top[1]})` : 'nothing',
        }
      })
      .sort((a, b) => a.complete - b.complete)
  }, [accounts, p])
  const senderWindow = Math.max(p, 90)

  return (
    <>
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
                  <tr key={b.csm} className="clickable" tabIndex={0} onClick={() => setFilters({ csm: b.csm })} onKeyDown={(e) => e.key === 'Enter' && setFilters({ csm: b.csm })}>
                    <td>
                      <div className="acct-name">{b.csm}</div>
                      <div className="acct-sub">{b.coverage}</div>
                    </td>
                    <td>
                      <MiniBar value={b.accounts} max={b.benchmark} label={`${b.accounts} / ${b.benchmark}`} width={100} color={b.accounts / b.benchmark > 0.9 ? 'var(--serious)' : 'var(--series-1)'} />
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
          Benchmarks: about 22 accounts per high-touch CSM, 49 mid-touch, 144 pooled (industry ratio research). Orange bars are above 90% of benchmark.
        </div>
      </Card>

      <div className="grid grid-2">
        <Card
          title="Handoff quality by sender"
          sub={`Last ${senderWindow} days · lowest completion first. Click a sender for their incomplete handoffs.`}
          table={{ head: ['Sender', 'Role', 'Handoffs', 'Complete', 'Most often missing'], rows: senders.map((s) => [s.sender, s.role, s.items.length, fmtPct(s.complete), s.topMissing]) }}
        >
          <div className="rows">
            {senders.map((s) => (
              <button
                className="row"
                key={s.sender}
                onClick={() =>
                  openList({
                    title: `Incomplete handoffs from ${s.sender}`,
                    subtitle: `${s.role} · last ${senderWindow} days`,
                    accounts: s.items.filter((x) => x.handoff.completeness < 1).map((x) => x.account),
                    note: (a) => {
                      const x = s.items.find((i) => i.account === a)!
                      return `Missing: ${missingItems(x.handoff).join(', ').toLowerCase()}`
                    },
                  })
                }
              >
                <div className="row-main">
                  <div className="row-title">{s.sender}</div>
                  <div className="row-meta">{s.role} · {plural(s.items.length, 'handoff')} · most often missing: {s.topMissing}</div>
                </div>
                <div className="row-end">
                  <MiniBar value={s.complete} label={fmtPct(s.complete)} color={s.complete < 0.5 ? 'var(--serious)' : 'var(--series-1)'} />
                </div>
              </button>
            ))}
          </div>
        </Card>
        <NeedsAttention overdueOnly />
      </div>
    </>
  )
}

// ---------------------------------------------------------------------------------------------
// My book: today's worklist for one CSM (SPEC §10)

function MyBook() {
  const { accounts, signals, filters } = useAppState()
  const csm = CSMS.find((c) => c.name === filters.csm)!
  const book = M.activeAccounts(accounts)
  const open = sortForAttention(signals)
  const overdue = open.filter((s) => s.dueDay < 0)
  const toAccept = book.filter((a) => a.handoffB && a.handoffB.receiver === csm.name && a.handoffB.acceptedDay === null)
  const checkpointsDue = book.filter((a) => a.checkpoints.some((c) => c.status === 'Due soon' || c.status === 'Missed'))
  const touchLimit = csm.coverage === 'Pooled' ? 60 : 30
  const noTouch = book.filter((a) => a.lastTouchDays > touchLimit)
  const renewing90 = book.filter((a) => a.renewalDay !== null && a.renewalDay <= 90)
  const avgHealth = book.length ? Math.round(M.sum(book.map((a) => a.health)) / book.length) : 0

  return (
    <>
      <div className="tiles">
        <Tile label="Book ARR" value={fmtMoney(M.totalArr(book))} foot={`${plural(book.length, 'account')} · ${csm.coverage}`} />
        <Tile label="Average health" value={avgHealth} foot={`${book.filter((a) => a.health < 50).length} under 50`} />
        <Tile label="Open signals" value={open.length} danger={overdue.length > 0} foot={overdue.length ? `${overdue.length} past deadline` : 'None past deadline'} />
        <Tile label="Renewing in 90 days" value={fmtMoney(M.totalArr(renewing90))} foot={plural(renewing90.length, 'account')} />
      </div>

      <div className="grid grid-2">
        <Card title="Signals to act on" sub="Overdue first, then by ARR. Each has an owner, a deadline, and an action.">
          <SignalRows signals={open} limit={8} empty="No open signals. Nice." />
        </Card>
        <div className="stack">
          <Card title="Handoffs to accept" sub="Onboarding → CSM handoffs waiting for you">
            {toAccept.length ? (
              <AccountTable accounts={toAccept} note={(a) => `Sent ${fmtRelDays(a.handoffB!.sentDay)} · ${fmtPct(a.handoffB!.completeness)} complete`} noteLabel="Handoff" compact />
            ) : (
              <div className="empty">Nothing waiting.</div>
            )}
          </Card>
          <Card title="Renewal checkpoints due" sub="Due in the next 14 days, or missed">
            {checkpointsDue.length ? (
              <AccountTable
                accounts={checkpointsDue}
                defaultSort="renewal"
                note={(a) =>
                  a.checkpoints
                    .filter((c) => c.status === 'Due soon' || c.status === 'Missed')
                    .map((c) => `T-${c.t} ${c.status === 'Missed' ? 'missed' : `due ${fmtRelDays(c.dueDay)}`}`)
                    .join(', ')
                }
                noteLabel="Checkpoint"
                compact
              />
            ) : (
              <div className="empty">All checkpoints are on track.</div>
            )}
          </Card>
        </div>
      </div>

      <Card title={`No CSM touch in ${touchLimit}+ days`} sub={csm.coverage === 'Pooled' ? 'Pooled accounts get automated outreach, so the threshold is 60 days' : 'High- and mid-touch accounts should hear from you monthly'}>
        {noTouch.length ? (
          <AccountTable accounts={noTouch} note={(a) => `${a.lastTouchDays} days`} noteLabel="Last touch" limit={8} compact />
        ) : (
          <div className="empty">Every account has been contacted recently.</div>
        )}
      </Card>
    </>
  )
}
