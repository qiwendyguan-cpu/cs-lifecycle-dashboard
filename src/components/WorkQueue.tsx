// The work queue (RUBRIC C3). One ranked list built from every CSM's work: a CSM sees their own
// ("Today's work"), the manager sees the whole team's with owners ("This week"). Items can be marked
// done, snoozed or reassigned to another CSM. Those choices live in this browser only (see localState.ts).
import { useEffect, useState } from 'react'
import { ACCOUNTS, CSMS, SIGNALS } from '../data/generate.ts'
import { teamQueue, type TeamItem, type WorkKind } from '../data/workQueue.ts'
import { ACCOUNT_BY_ID, useAppState } from '../state.tsx'
import { useLocalState } from '../localState.ts'
import { fmtMoney, fmtRelDays, plural } from '../format.ts'
import { Card, Pill, Segmented } from './ui.tsx'
import { playProgress, usePlays } from './Playbook.tsx'
import { TOUCHES_KEY, type Touches } from './AccountActivity.tsx'

type Mark = { status: 'done' | 'snoozed'; until?: number; at: number }
type Filter = 'All' | WorkKind
const DAY_MS = 86_400_000
const KIND_TONE = { 'Risk signal': 'critical', Handoff: 'accent', Renewal: 'warning', 'Health drop': 'serious', Outreach: 'neutral' } as const
const REASSIGN_KEY = 'reassigned'

function dueText(i: TeamItem): { text: string; overdue: boolean } | null {
  if (i.dueDay === null) return null
  if (i.dueDay < 0) {
    const d = Math.max(1, Math.round(-i.dueDay))
    return { text: `Overdue ${d} ${d === 1 ? 'day' : 'days'}`, overdue: true }
  }
  if (i.dueDay < 1) return { text: 'Due today', overdue: false }
  return { text: `Due ${fmtRelDays(i.dueDay)}`, overdue: false }
}

/** `csmName` set: that CSM's queue. Not set: the whole team's (narrowed by the CSM, segment and region filters). */
export function WorkQueue({ csmName }: { csmName?: string }) {
  const { openAccount, filters } = useAppState()
  const team = !csmName
  const [marks, setMarks] = useLocalState<Record<string, Mark>>('work-queue', {})
  const [reassigned, setReassigned] = useLocalState<Record<string, string>>(REASSIGN_KEY, {})
  const [filter, setFilter] = useState<Filter>('All')
  const [showAll, setShowAll] = useState(false)
  const [showCleared, setShowCleared] = useState(false)
  const [now] = useState(() => Date.now())

  const [plays] = usePlays()
  const signalById = new Map(SIGNALS.map((s) => [s.id, s]))
  // Risk-signal items show their playbook progress, and leave the queue once an outcome is recorded.
  const outcomeOf = (i: TeamItem) => (i.kind === 'Risk signal' ? plays[i.id.slice(4)]?.outcome : undefined)
  const [touches] = useLocalState<Touches>(TOUCHES_KEY, {})
  const inFilters = (i: TeamItem) => {
    const a = ACCOUNT_BY_ID.get(i.accountId)!
    const who = csmName ?? (filters.csm === 'All' ? null : filters.csm)
    return (!who || i.owner === who) && (filters.segment === 'All' || a.segment === filters.segment) && (filters.region === 'All' || a.region === filters.region)
  }
  const all = teamQueue(ACCOUNTS, SIGNALS, new Set(Object.keys(touches)), reassigned)
    .filter(inFilters)
    .map((i) => {
      const s = i.kind === 'Risk signal' ? signalById.get(i.id.slice(4)) : undefined
      if (!s) return i
      const p = playProgress(s, plays)
      return { ...i, why: `Playbook: ${s.action.toLowerCase()} · ${p.done} of ${p.total} steps done` }
    })
  const isCleared = (i: TeamItem) => {
    if (outcomeOf(i)) return true
    const m = marks[i.id]
    return !!m && (m.status === 'done' || (m.until ?? 0) > now)
  }
  const open = all.filter((i) => !isCleared(i))
  const cleared = all.filter(isCleared)
  const rows = open.filter((i) => filter === 'All' || i.kind === filter)
  const shown = showAll ? rows : rows.slice(0, 10)
  const count = (k: WorkKind) => open.filter((i) => i.kind === k).length
  const overdue = open.filter((i) => i.dueDay !== null && i.dueDay < 0).length

  const [toast, setToast] = useState<{ undo: () => void; text: string } | null>(null)
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 8000)
    return () => clearTimeout(t)
  }, [toast])

  const label = (i: TeamItem) => {
    const acct = ACCOUNT_BY_ID.get(i.accountId)
    return `${i.title}${acct ? `, ${acct.name}` : ''}`
  }
  const setMark = (id: string, m: Mark | null) =>
    setMarks((prev) => {
      const next = { ...prev }
      if (m) next[id] = m
      else delete next[id]
      return next
    })
  const mark = (item: TeamItem, m: Mark) => {
    setMark(item.id, m)
    // Say what happened and offer Undo right there, since the row disappears from the list.
    setToast({ undo: () => setMark(item.id, null), text: `${m.status === 'done' ? 'Marked done' : 'Snoozed for 3 days'}: ${label(item)}` })
  }
  const setOwner = (item: TeamItem, to: string) =>
    setReassigned((prev) => {
      const original = item.assignedFrom ?? item.owner
      const next = { ...prev }
      if (to === original) delete next[item.id]
      else next[item.id] = to
      return next
    })
  const reassign = (item: TeamItem, to: string) => {
    setOwner(item, to)
    setToast({ undo: () => setOwner(item, item.owner), text: `Reassigned to ${to}: ${label(item)}` })
  }

  return (
    <Card
      title={team ? 'This week: team work queue' : "Today's work"}
      sub={`${team ? "Every CSM's open work in one list" : 'Everything that needs you'}, highest priority first: ${plural(overdue, 'item')} overdue.`}
      actions={
        <Segmented<Filter>
          label="Show work of type"
          value={filter}
          onChange={(f) => { setFilter(f); setShowAll(false) }}
          options={[
            { value: 'All', label: `All ${open.length}` },
            { value: 'Risk signal', label: `Signals ${count('Risk signal')}` },
            { value: 'Handoff', label: `Handoffs ${count('Handoff')}` },
            { value: 'Renewal', label: `Renewals ${count('Renewal')}` },
            { value: 'Health drop', label: `Drops ${count('Health drop')}` },
            { value: 'Outreach', label: `Outreach ${count('Outreach')}` },
          ]}
        />
      }
    >
      {rows.length === 0 ? (
        <div className="empty">{open.length ? 'Nothing of this type right now.' : 'All clear. Nothing needs attention right now.'}</div>
      ) : (
        <ol className="queue">
          {shown.map((i, n) => {
            const a = ACCOUNT_BY_ID.get(i.accountId)!
            const due = dueText(i)
            return (
              <li key={i.id} className="queue-item">
                <span className="queue-rank num" aria-hidden="true">{n + 1}</span>
                <button className="queue-main" onClick={() => openAccount(a.id)} aria-label={`${i.title}, ${a.name}. Open the account.`}>
                  <span className="queue-line">
                    <Pill tone={KIND_TONE[i.kind]} dot={false}>{i.kind}</Pill>
                    <span className="acct-name">{a.name}</span>
                    <span className="acct-sub">{fmtMoney(a.arr)} · health {a.health}</span>
                  </span>
                  <span className="queue-title">{i.title}</span>
                  <span className="acct-sub">
                    {team && <strong>{i.owner} · </strong>}
                    {i.assignedFrom && `Reassigned from ${i.assignedFrom} · `}
                    {i.why}
                  </span>
                </button>
                <span className="queue-side">
                  {due && <span className={`small ${due.overdue ? 'danger' : 'muted'}`}>{due.text}</span>}
                  <span className="small muted">Priority {Math.round(i.score)}</span>
                  <span className="queue-actions">
                    <button className="btn" onClick={() => mark(i, { status: 'done', at: Date.now() })} aria-label={`Mark done: ${label(i)}`}>Done</button>
                    <button className="btn" onClick={() => mark(i, { status: 'snoozed', until: Date.now() + 3 * DAY_MS, at: Date.now() })} aria-label={`Snooze for 3 days: ${label(i)}`}>Snooze 3d</button>
                    <select className="select select-sm" aria-label={`Reassign to another CSM: ${label(i)}`} value="" onChange={(e) => e.target.value && reassign(i, e.target.value)}>
                      <option value="">Reassign…</option>
                      {CSMS.filter((c) => c.name !== i.owner).map((c) => (
                        <option key={c.name} value={c.name}>{c.name}</option>
                      ))}
                    </select>
                  </span>
                </span>
              </li>
            )
          })}
        </ol>
      )}
      <div className="small muted" style={{ marginTop: 8 }}>
        Priority = urgency (overdue work starts at 100 and rises the longer it waits; due soon 85; the rest lower) plus up to ±15 for account size. Done, snoozed and reassigned items are saved in this browser only.
      </div>
      <div className="queue-foot">
        {rows.length > 10 && (
          <button className="link-btn" onClick={() => setShowAll((x) => !x)}>{showAll ? 'Show top 10' : `Show all ${rows.length}`}</button>
        )}
        {cleared.length > 0 && (
          <button className="link-btn" onClick={() => setShowCleared((x) => !x)} aria-expanded={showCleared}>
            {showCleared ? 'Hide' : 'Show'} {plural(cleared.length, 'done or snoozed item')}
          </button>
        )}
      </div>
      {showCleared && cleared.length > 0 && (
        <ul className="queue-cleared">
          {cleared.map((i) => {
            const a = ACCOUNT_BY_ID.get(i.accountId)!
            const outcome = outcomeOf(i)
            if (outcome) {
              return (
                <li key={i.id}>
                  <span className="small">
                    <Pill tone={outcome === 'Lost' ? 'critical' : 'good'} dot={false}>{outcome}</Pill> {a.name}: {i.title}
                    <span className="muted"> · outcome recorded in the playbook</span>
                  </span>
                  <button className="link-btn" onClick={() => openAccount(a.id)}>Open</button>
                </li>
              )
            }
            const m = marks[i.id]
            return (
              <li key={i.id}>
                <span className="small">
                  <Pill tone={m.status === 'done' ? 'good' : 'neutral'} dot={false}>{m.status === 'done' ? 'Done' : 'Snoozed'}</Pill> {a.name}: {i.title}
                  {m.status === 'snoozed' && m.until ? <span className="muted"> · back {new Date(m.until).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span> : null}
                </span>
                <button className="link-btn" onClick={() => setMark(i.id, null)} aria-label={`Put back in the queue: ${label(i)}`}>Undo</button>
              </li>
            )
          })}
        </ul>
      )}
      {/* The live region is always present so screen readers announce the message when it appears. */}
      <div role="status" aria-live="polite">
        {toast && (
          <div className="toast">
            <span>{toast.text}</span>
            <button type="button" onClick={() => { toast.undo(); setToast(null) }}>Undo</button>
          </div>
        )}
      </div>
    </Card>
  )
}
