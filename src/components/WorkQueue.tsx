// "Today's work" for one CSM (RUBRIC C3): a single list ranked by urgency × ARR, where each item can be
// marked done or snoozed. Those choices live in this browser only (see localState.ts).
import { useEffect, useState } from 'react'
import type { Account, Signal } from '../data/generate.ts'
import { buildWorkQueue, type WorkItem, type WorkKind } from '../data/workQueue.ts'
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

function dueText(i: WorkItem): { text: string; overdue: boolean } | null {
  if (i.dueDay === null) return null
  if (i.dueDay < 0) {
    const d = Math.max(1, Math.round(-i.dueDay))
    return { text: `Overdue ${d} ${d === 1 ? 'day' : 'days'}`, overdue: true }
  }
  if (i.dueDay < 1) return { text: 'Due today', overdue: false }
  return { text: `Due ${fmtRelDays(i.dueDay)}`, overdue: false }
}

export function WorkQueue({ book, signals, csmName, touchLimit }: { book: Account[]; signals: Signal[]; csmName: string; touchLimit: number }) {
  const { openAccount } = useAppState()
  const [marks, setMarks] = useLocalState<Record<string, Mark>>('work-queue', {})
  const [filter, setFilter] = useState<Filter>('All')
  const [showAll, setShowAll] = useState(false)
  const [showCleared, setShowCleared] = useState(false)
  const [now] = useState(() => Date.now())

  const [plays] = usePlays()
  const signalById = new Map(signals.map((s) => [s.id, s]))
  // Risk-signal items show their playbook progress, and leave the queue once an outcome is recorded.
  const outcomeOf = (i: WorkItem) => (i.kind === 'Risk signal' ? plays[i.id.slice(4)]?.outcome : undefined)
  const [touches] = useLocalState<Touches>(TOUCHES_KEY, {})
  const all = buildWorkQueue(book, signals, csmName, touchLimit, new Set(Object.keys(touches))).map((i) => {
    const s = i.kind === 'Risk signal' ? signalById.get(i.id.slice(4)) : undefined
    if (!s) return i
    const p = playProgress(s, plays)
    return { ...i, why: `Playbook: ${s.action.toLowerCase()} · ${p.done} of ${p.total} steps done` }
  })
  const isCleared = (i: WorkItem) => {
    if (outcomeOf(i)) return true
    const m = marks[i.id]
    return !!m && (m.status === 'done' || (m.until ?? 0) > now)
  }
  const open = all.filter((i) => !isCleared(i))
  const cleared = all.filter(isCleared)
  const rows = open.filter((i) => filter === 'All' || i.kind === filter)
  const shown = showAll ? rows : rows.slice(0, 10)
  const count = (k: WorkKind) => open.filter((i) => i.kind === k).length

  const [toast, setToast] = useState<{ id: string; text: string } | null>(null)
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 8000)
    return () => clearTimeout(t)
  }, [toast])

  const mark = (id: string, m: Mark | null) => {
    setMarks((prev) => {
      const next = { ...prev }
      if (m) next[id] = m
      else delete next[id]
      return next
    })
    // Say what happened and offer Undo right there, since the row disappears from the list.
    const item = all.find((i) => i.id === id)
    const acct = item && ACCOUNT_BY_ID.get(item.accountId)
    setToast(m && item ? { id, text: `${m.status === 'done' ? 'Marked done' : 'Snoozed for 3 days'}: ${item.title}${acct ? `, ${acct.name}` : ''}` } : null)
  }

  return (
    <Card
      title="Today's work"
      sub="Everything that needs you, highest priority first. Priority = urgency (overdue work starts at 100 and rises the longer it waits; due soon 85; the rest lower) plus up to ±15 for account size. Done and snoozed items are saved in this browser only."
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
        <div className="empty">{open.length ? 'Nothing of this type right now.' : 'All clear. Nothing needs you right now.'}</div>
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
                  <span className="acct-sub">{i.why}</span>
                </button>
                <span className="queue-side">
                  {due && <span className={`small ${due.overdue ? 'danger' : 'muted'}`}>{due.text}</span>}
                  <span className="small muted" title={`Urgency ${i.urgency}, account size ${i.score - i.urgency >= 0 ? '+' : '−'}${Math.abs(Math.round(i.score - i.urgency))}`}>Priority {Math.round(i.score)}</span>
                  <span className="queue-actions">
                    <button className="btn" onClick={() => mark(i.id, { status: 'done', at: Date.now() })} aria-label={`Mark done: ${i.title}, ${a.name}`}>Done</button>
                    <button className="btn" onClick={() => mark(i.id, { status: 'snoozed', until: Date.now() + 3 * DAY_MS, at: Date.now() })} aria-label={`Snooze for 3 days: ${i.title}, ${a.name}`}>Snooze 3d</button>
                  </span>
                </span>
              </li>
            )
          })}
        </ol>
      )}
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
                <button className="link-btn" onClick={() => mark(i.id, null)} aria-label={`Put back in the queue: ${i.title}, ${a.name}`}>Undo</button>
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
            <button type="button" onClick={() => mark(toast.id, null)}>Undo</button>
          </div>
        )}
      </div>
    </Card>
  )
}
