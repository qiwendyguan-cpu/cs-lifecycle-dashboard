// My book → Onboarding: the new-accounts tracker (nine steps in three stages) and the onboarding panel per account.
// The manager view gets the same flow as numbers only (OnboardingRollup). Data: src/data/onboarding.ts.
import { useState } from 'react'
import {
  STAGE_GROUPS, STEP_LABEL, TARGETS, addBusinessDays, onboardingRecords, shortDate, sourceLabel,
  type Confidence, type OnboardingRecord, type Person, type Step, type StepStatus, type TaskStatus,
} from '../data/onboarding.ts'
import { CSMS, AES, type Account } from '../data/generate.ts'
import * as M from '../data/metrics.ts'
import { useAppState } from '../state.tsx'
import { useLocalState } from '../localState.ts'
import { fmtMoney, fmtPct, plural } from '../format.ts'
import { BarList, Card, MiniBar, Pill, type Tone } from './ui.tsx'

// Late is amber, never red: red is reserved for accounts at risk (round 42).
const STEP_TONE: Record<StepStatus, Tone> = { Done: 'good', 'Done late': 'good', Late: 'warning', Behind: 'warning', Due: 'accent', Waiting: 'neutral', Skipped: 'neutral' }
const CONF_TONE: Record<Confidence, Tone> = { High: 'good', Medium: 'neutral', Low: 'warning' }
const TASK_TONE: Record<TaskStatus, Tone> = { Done: 'good', 'In progress': 'accent', 'Not started': 'neutral', Overdue: 'warning' }

const stepText = (s: Step) => {
  if (s.status === 'Skipped') return 'Skipped (expansion)'
  if (s.key === 'map') return s.status === 'Done' ? 'On track' : s.status === 'Behind' ? 'Behind' : 'Starts at kickoff'
  if (s.doneDay !== null) return `${s.status === 'Done late' ? 'Done late' : 'Done'} ${shortDate(s.doneDay)}${s.at ? `, ${s.at}` : ''}`
  if (s.status === 'Late') return `Late: was due ${shortDate(s.dueDay!)}`
  if (s.status === 'Due') return `Due ${shortDate(s.dueDay!)}`
  return 'Waiting on the step before'
}

/** Nine segments in three groups. The text beside it says the same, so color is never the only cue. */
function StepBar({ r }: { r: OnboardingRecord }) {
  const by = new Map(r.steps.map((s) => [s.key, s]))
  return (
    <div className="onb-bar" role="img" aria-label={r.steps.map((s) => `${STEP_LABEL[s.key]}: ${stepText(s)}`).join('; ')}>
      {STAGE_GROUPS.map((g) => (
        <span className="onb-group" key={g.name} title={g.name}>
          {g.steps.map((k) => {
            const s = by.get(k)!
            return <span key={k} className={`stage-dot tone-${STEP_TONE[s.status]} st-${s.status.replace(/ /g, '-').toLowerCase()}`} title={`${STEP_LABEL[k]}: ${stepText(s)}`} />
          })}
        </span>
      ))}
    </div>
  )
}

function currentText(r: OnboardingRecord) {
  const c = r.current
  if (!c) return 'All steps done'
  const n = r.steps.indexOf(c) + 1
  return `Step ${n} of 9: ${STEP_LABEL[c.key]}${c.key === 'map' ? (r.mapOnTrack ? ', on track' : ', behind') : ''}`
}

export function NewAccountsTracker() {
  const { accounts, openView } = useAppState()
  const records = onboardingRecords(accounts.filter((a) => a.stage !== 'Churned'))
  const late = records.filter((r) => r.late)
  const unreviewed = records.filter((r) => r.dealType === 'New customer' && r.draftReviewedDay === null).length
  const [showAll, setShowAll] = useState(false)
  // Live projects that are on track stay one click away; anything not yet kicked off or late shows.
  const focus = records.filter((r) => r.late || r.mapOnTrack === null)
  const rows = showAll || focus.length === 0 ? records : focus
  const open = (r: OnboardingRecord) => openOnboarding(openView, r)
  return (
    <Card
      title="New accounts"
      sub={`${plural(records.length, 'account')} in onboarding or with a new service this month: ${late.length} late, ${unreviewed} ${unreviewed === 1 ? 'handoff draft' : 'handoff drafts'} not yet reviewed (as on Overview). Steps 1–5 run automatically at signature; you own steps 6–8 and the customer owns the action plan. Click a row to open the onboarding panel.`}
    >
      {records.length === 0 ? (
        <div className="empty">No new accounts or new services in your book right now.</div>
      ) : (
        <div className="table-wrap">
          <table className="data onb-table">
            <thead>
              <tr><th>Account</th><th>Progress</th><th className="right">Since signature</th><th>Status</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.account.id} className="clickable" tabIndex={0} onClick={() => open(r)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), open(r))}>
                  <td>
                    <div className="acct-name">{r.account.name}</div>
                    <div className="acct-sub">{r.dealType === 'Expansion' ? `Expansion: ${r.services[0]}` : `New customer · ${plural(r.services.length, 'service')}`} · {fmtMoney(r.dealArr)}</div>
                  </td>
                  <td>
                    <StepBar r={r} />
                    <div className="small stage-text">{currentText(r)}</div>
                  </td>
                  <td className="right num">{plural(r.daysSinceSignature, 'day')}</td>
                  <td>
                    {r.late
                      ? <><Pill tone="warning">Late</Pill><div className="small muted">{r.lateReasons[0]}{r.lateReasons.length > 1 ? ` +${r.lateReasons.length - 1} more` : ''}</div></>
                      : r.mapOnTrack ? <Pill tone="good">On track</Pill> : <Pill tone="accent">{r.current ? `${r.current.owner === 'CSM' ? 'You' : r.current.owner} · due ${shortDate(r.current.dueDay ?? 0)}` : 'In progress'}</Pill>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {focus.length > 0 && records.length > focus.length && (
        <button className="link-btn" style={{ marginTop: 8 }} aria-expanded={showAll} onClick={() => setShowAll((x) => !x)}>
          {showAll ? 'Show only late and not yet kicked off' : `Show all ${records.length}, including ${records.length - focus.length} kicked off and on track`}
        </button>
      )}
    </Card>
  )
}

type OpenView = ReturnType<typeof useAppState>['openView']
export function openOnboarding(openView: OpenView, r: OnboardingRecord) {
  openView({
    title: r.account.name,
    subtitle: `${r.dealType} · signed ${shortDate(r.signedDay)} · AE ${r.account.ae} → CSM ${r.account.csm}`,
    body: () => <OnboardingPanel id={r.account.id} />,
  })
}

// ---------- The onboarding panel ----------
type SectionState = { state: 'confirmed' | 'edited' | 'question'; text?: string }
type PanelStore = Record<string, {
  draft?: Record<string, SectionState>
  meetings?: Record<string, { day?: number; notes?: string }>
  people?: Record<string, boolean>
  names?: Record<string, string>
  extra?: string[]
}>
const PANEL_KEY = 'onboarding-panel'

export function OnboardingPanel({ id }: { id: string }) {
  const { accounts, openAccount } = useAppState()
  const a = accounts.find((x) => x.id === id) as Account | undefined
  const [store, setStore] = useLocalState<PanelStore>(PANEL_KEY, {})
  if (!a) return <div className="empty">This account is outside the current filters.</div>
  const r = onboardingRecords([a])[0]
  if (!r) return <div className="empty">{a.name} is not in onboarding.</div>
  const mine = store[a.id] ?? {}
  const update = (fn: (x: PanelStore[string]) => PanelStore[string]) => setStore((prev) => ({ ...prev, [a.id]: fn(prev[a.id] ?? {}) }))
  return (
    <div className="stack onb-panel">
      <DealHighlights r={r} />
      <DraftSection r={r} mine={mine} update={update} />
      <Meetings r={r} mine={mine} update={update} />
      <KickoffPeople r={r} mine={mine} update={update} />
      <ActionPlan r={r} />
      <div className="small muted">
        Simulated: DocuSign, the CRM, Gong, email and meeting booking. Nothing connects to a real system, and every source is labelled. Your confirmations, notes and bookings are saved in this browser only.
      </div>
      <button className="btn" onClick={() => openAccount(a.id)}>Open the full account</button>
    </div>
  )
}

type Upd = (fn: (x: PanelStore[string]) => PanelStore[string]) => void

function Section({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="onb-section">
      <div className="onb-section-head"><h3>{title}</h3>{aside}</div>
      {children}
    </section>
  )
}

function DealHighlights({ r }: { r: OnboardingRecord }) {
  const a = r.account
  return (
    <Section title="Deal highlights">
      <dl className="onb-dl">
        <dt>ARR</dt><dd className="num">{fmtMoney(r.dealArr)}{r.dealType === 'Expansion' ? ` added (account now ${fmtMoney(a.arr)})` : ''}</dd>
        <dt>Deal type</dt><dd>{r.dealType === 'Expansion' ? 'Expansion: one added service, a lighter kickoff for that service only' : 'New customer: full kickoff'}</dd>
        <dt>Services</dt><dd>{r.services.join(', ')}</dd>
        <dt>AE</dt><dd>{a.ae}</dd>
        <dt>Solutions engineer</dt><dd>{r.se}</dd>
        <dt>Signed</dt><dd>{shortDate(r.signedDay)}, {r.steps[0].at} (DocuSign) · Closed Won {r.steps[1].at}</dd>
        <dt>Why you</dt><dd>{r.assignment.why}. <span className="muted">Rule: {r.assignment.rule}; {r.assignment.employees.toLocaleString()} employees.</span></dd>
      </dl>
      <details className="onb-steps">
        <summary className="link-btn">Nine steps: {currentText(r).toLowerCase()}</summary>
        <ol>
          {r.steps.map((s) => (
            <li key={s.key}>
              <span>{STEP_LABEL[s.key]}</span>
              <span className="small muted">{s.owner} · {s.target}</span>
              <Pill tone={STEP_TONE[s.status]}>{stepText(s)}</Pill>
            </li>
          ))}
        </ol>
      </details>
    </Section>
  )
}

function DraftSection({ r, mine, update }: { r: OnboardingRecord; mine: PanelStore[string]; update: Upd }) {
  const [editing, setEditing] = useState<{ key: string; mode: 'edited' | 'question' } | null>(null)
  const [text, setText] = useState('')
  const states = mine.draft ?? {}
  const reviewed = r.draftReviewedDay !== null
  const handled = r.draft.filter((s) => reviewed || states[s.key]).length
  const set = (key: string, v: SectionState | null) => update((x) => {
    const d = { ...(x.draft ?? {}) }
    if (v) d[key] = v
    else delete d[key]
    return { ...x, draft: d }
  })
  return (
    <Section
      title="Handoff draft: implementation plan"
      aside={<Pill tone={reviewed ? 'good' : r.draftReviewDue < 0 ? 'warning' : 'accent'}>{reviewed ? `Reviewed ${shortDate(r.draftReviewedDay!)}${r.draftReviewedDay! > r.draftReviewDue ? ', late' : ''}` : `${handled} of ${r.draft.length} reviewed · due ${shortDate(r.draftReviewDue)}`}</Pill>}
    >
      <div className="small muted">Drafted automatically from calls, CRM notes and email {r.steps[3].at ? `at ${r.steps[3].at}` : ''} on {shortDate(r.signedDay)}. Confirm or edit each section, or ask {r.account.ae} a question. Review due within {TARGETS.draftReviewBusinessDays} business days.</div>
      {r.draft.map((s) => {
        const st = states[s.key]
        return (
          <div key={s.key} className={`onb-draft${s.gaps.length ? ' has-gap' : ''}`}>
            <div className="onb-draft-head">
              <strong>{s.title}</strong>
              <Pill tone={CONF_TONE[s.confidence]}>{s.confidence} confidence</Pill>
            </div>
            <ul>
              {s.facts.map((f, i) => <li key={i}>{f.text} <span className="src-chip">{sourceLabel(f.source)}</span></li>)}
              {s.gaps.map((g) => <li key={g} className="gap">{g}</li>)}
            </ul>
            {st?.state === 'edited' && <div className="small">Your edit: {st.text}</div>}
            {st?.state === 'question' && <div className="small">Question for {r.account.ae}: {st.text}</div>}
            {editing?.key === s.key ? (
              <div className="note-row">
                <input className="input" autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={editing.mode === 'edited' ? 'Corrected text' : `Question for ${r.account.ae}`} aria-label={editing.mode === 'edited' ? `Edit ${s.title}` : `Question about ${s.title}`} />
                <button className="btn" disabled={!text.trim()} onClick={() => { set(s.key, { state: editing.mode, text: text.trim() }); setEditing(null); setText('') }}>Save</button>
                <button className="btn" onClick={() => setEditing(null)}>Cancel</button>
              </div>
            ) : (
              <div className="onb-actions">
                {st || reviewed ? (
                  <>
                    <span className="small">{reviewed && !st ? 'Confirmed at review' : st!.state === 'confirmed' ? 'Confirmed' : st!.state === 'edited' ? 'Edited' : `Asked ${r.account.ae}`}</span>
                    {st && <button className="link-btn" onClick={() => set(s.key, null)}>Undo</button>}
                  </>
                ) : (
                  <>
                    {!s.gaps.length && <button className="btn" onClick={() => set(s.key, { state: 'confirmed' })}>Confirm</button>}
                    <button className="btn" onClick={() => { setEditing({ key: s.key, mode: 'edited' }); setText(s.facts.map((f) => f.text).join('; ')) }}>{s.gaps.length ? 'Fill in' : 'Edit'}</button>
                    <button className="btn" onClick={() => { setEditing({ key: s.key, mode: 'question' }); setText('') }}>Ask {r.account.ae.split(' ')[0]}</button>
                  </>
                )}
              </div>
            )}
          </div>
        )
      })}
    </Section>
  )
}

function Meetings({ r, mine, update }: { r: OnboardingRecord; mine: PanelStore[string]; update: Upd }) {
  if (r.dealType === 'Expansion') {
    return (
      <Section title="Meetings">
        <div className="small">Skipped for expansions: same customer, same CSM. The next step is the service kickoff for {r.services[0]}.</div>
      </Section>
    )
  }
  const steps = { internal: r.steps.find((s) => s.key === 'internal')!, intro: r.steps.find((s) => s.key === 'intro')! }
  const meta = {
    internal: { title: `Internal handoff with ${r.account.ae}`, who: `${r.account.ae} (AE), ${r.se} (SE) and you`, defaultNotes: `Walked through the draft; ${r.draftGaps ? `${plural(r.draftGaps, 'gap')} to close` : 'no gaps'}.` },
    intro: { title: 'Customer introduction', who: `${r.account.ae} introduces you to ${r.account.champion}`, defaultNotes: `Intro email sent; ${r.account.champion} replied and proposed kickoff times.` },
  }
  return (
    <Section title="Meetings">
      {(['internal', 'intro'] as const).map((k) => {
        const s = steps[k]
        const m = mine.meetings?.[k]
        const booked = m?.day
        const setM = (v: { day?: number; notes?: string }) => update((x) => ({ ...x, meetings: { ...(x.meetings ?? {}), [k]: { ...(x.meetings?.[k] ?? {}), ...v } } }))
        return (
          <div key={k} className="onb-meeting">
            <div className="onb-draft-head">
              <strong>{meta[k].title}</strong>
              <Pill tone={STEP_TONE[s.doneDay !== null ? s.status : booked !== undefined ? 'Due' : s.status]}>
                {s.doneDay !== null ? `Held ${shortDate(s.doneDay)}` : booked !== undefined ? `Booked ${shortDate(booked)}` : s.status === 'Late' ? `Not booked, was due ${shortDate(s.dueDay!)}` : `Not booked, due ${shortDate(s.dueDay!)}`}
              </Pill>
            </div>
            <div className="small muted">{meta[k].who} · target: {s.target}</div>
            {s.doneDay === null && booked === undefined && (
              <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => setM({ day: addBusinessDays(0, 1) })}>{k === 'intro' ? `Ask ${r.account.ae.split(' ')[0]} to send it` : 'Book'}</button>
            )}
            <textarea className="input onb-notes" rows={2} placeholder="Notes" aria-label={`Notes: ${meta[k].title}`} value={m?.notes ?? (s.doneDay !== null ? meta[k].defaultNotes : '')} onChange={(e) => setM({ notes: e.target.value })} />
          </div>
        )
      })}
      <div className="small muted">Book and Ask are simulated: they set a date in this browser, nothing is sent.</div>
    </Section>
  )
}

function KickoffPeople({ r, mine, update }: { r: OnboardingRecord; mine: PanelStore[string]; update: Upd }) {
  const [extra, setExtra] = useState('')
  const key = (p: Person, i: number) => `${p.role}:${i}`
  const confirmed = (p: Person, i: number) => mine.people?.[key(p, i)] ?? p.confirmed
  const open = r.people.filter((p, i) => !confirmed(p, i)).length
  return (
    <Section title="Kickoff people" aside={<Pill tone={open ? 'warning' : 'good'}>{open ? `${open} to confirm` : 'All confirmed'}</Pill>}>
      <ul className="onb-people">
        {r.people.map((p, i) => {
          const k = key(p, i)
          const name = p.name ?? mine.names?.[k]
          const cid = `pp-${r.account.id}-${i}`
          return (
            <li key={k}>
              <input type="checkbox" id={cid} checked={confirmed(p, i)} disabled={!name} onChange={(e) => update((x) => ({ ...x, people: { ...(x.people ?? {}), [k]: e.target.checked } }))} />
              <label htmlFor={cid}>
                <span className="onb-role">{p.role}</span>{' '}
                {name ? <>{name} <span className="muted">· {p.title}</span></> : <span className="gap">Not found</span>}
                {p.source && <span className="src-chip">{sourceLabel(p.source)}</span>}
              </label>
              {!name && (
                <input className="input input-sm" placeholder="Add a name" aria-label={`Name of the ${p.role}`} onKeyDown={(e) => {
                  const v = (e.target as HTMLInputElement).value.trim()
                  if (e.key === 'Enter' && v) update((x) => ({ ...x, names: { ...(x.names ?? {}), [k]: v } }))
                }} />
              )}
            </li>
          )
        })}
        {(mine.extra ?? []).map((n) => <li key={n}><span className="onb-role">Also invited</span> {n}</li>)}
      </ul>
      <div className="note-row">
        <input className="input" placeholder="Who else to loop in?" aria-label="Who else to loop in?" value={extra} onChange={(e) => setExtra(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && extra.trim()) { update((x) => ({ ...x, extra: [...(x.extra ?? []), extra.trim()] })); setExtra('') } }} />
        <button className="btn" disabled={!extra.trim()} onClick={() => { update((x) => ({ ...x, extra: [...(x.extra ?? []), extra.trim()] })); setExtra('') }}>Add</button>
      </div>
      <div className="small muted">Tick a name once the customer confirms that person owns the area.</div>
    </Section>
  )
}

function ActionPlan({ r }: { r: OnboardingRecord }) {
  const aside = r.mapOnTrack === null
    ? <Pill tone="neutral">Starts at kickoff, {shortDate(r.startDay)}</Pill>
    : r.mapOnTrack ? <Pill tone="good">On track</Pill> : <Pill tone="warning">{r.overdueTasks.length ? `${plural(r.overdueTasks.length, 'task')} overdue` : 'Behind: go-live trending late'}</Pill>
  return (
    <Section title="Mutual action plan" aside={aside}>
      <div className="small muted">
        Start {shortDate(r.startDay)} (kickoff). Go-live planned {shortDate(r.goLive.plannedDay)}{r.goLive.doneDay !== null ? `, went live ${shortDate(r.goLive.doneDay)}` : ''}. Tasks are owned by the customer; you chase them.
      </div>
      <ol className="onb-map">
        {r.map.map((m) => (
          <li key={m.label}>
            <div className="onb-draft-head"><strong>{m.label}</strong><span className="small muted">by {shortDate(m.dueDay)}</span></div>
            {m.tasks.length === 0 && <div className="small muted">No customer tasks fall due in this window.</div>}
            {m.tasks.length > 0 && <table className="data compact">
              <tbody>
                {m.tasks.map((t) => (
                  <tr key={t.id} className={t.status === 'Overdue' ? 'row-warn' : ''}>
                    <td>{t.text}</td>
                    <td className="small">{t.owner}<div className="muted">{t.ownerRole}</div></td>
                    <td className="small nowrap">{shortDate(t.dueDay)}</td>
                    <td><Pill tone={TASK_TONE[t.status]}>{t.status}</Pill></td>
                  </tr>
                ))}
              </tbody>
            </table>}
          </li>
        ))}
      </ol>
    </Section>
  )
}

// ---------- Manager view: the same flow as numbers ----------
export function OnboardingRollup() {
  const { accounts, filters, openList, openView } = useAppState()
  const p = filters.period
  // Median days from signature to kickoff: kickoffs held in the period.
  const kicked = accounts.filter((a) => {
    const k = a.onboarding.milestones.find((m) => m.name === 'Kickoff')
    return k?.actualDay != null && a.closeDay + k.actualDay <= 0 && a.closeDay + k.actualDay >= -p
  })
  const kickDays = (a: Account) => a.onboarding.milestones.find((m) => m.name === 'Kickoff')!.actualDay!
  const medKick = M.median(kicked.map(kickDays))
  const overTarget = kicked.filter((a) => kickDays(a) > TARGETS.kickoffDays)
  // Draft gaps by AE: handoffs sent in the period with at least one section "Not found".
  const sent = M.handoffsInWindow(accounts, p).filter((x) => x.handoff.kind === 'A')
  const byAe = AES.map((ae) => {
    const xs = sent.filter((x) => x.handoff.sender === ae.name)
    const withGap = xs.filter((x) => x.handoff.items.some((v) => !v))
    return { ae: ae.name, n: xs.length, gaps: withGap.length, accounts: withGap.map((x) => x.account) }
  }).filter((x) => x.n > 0)
  // Assignment balance: active accounts per CSM, grouped by segment.
  const active = M.activeAccounts(accounts)
  const books = CSMS.map((c) => ({ csm: c.name, segment: c.segment, n: active.filter((a) => a.csm === c.name).length, onb: active.filter((a) => a.csm === c.name && (a.stage === 'Onboarding' || a.stage === 'Contract signed')).length })).filter((b) => b.n > 0)
  // Action plans on track: kicked-off onboarding records.
  const records = onboardingRecords(active)
  const started = records.filter((r) => r.mapOnTrack !== null)
  const onTrack = started.filter((r) => r.mapOnTrack)
  const behind = started.filter((r) => !r.mapOnTrack)
  return (
    <Card
      title="Onboarding flow"
      sub={`Signature to kickoff, draft quality, assignment balance and action plans, last ${p} days. Each CSM works the detail in My book.`}
    >
      <div className="onb-rollup">
        <button className="tile" onClick={() => openList({ title: 'Kickoff later than 10 days', subtitle: `Kickoffs in the last ${p} days, slowest first`, keepOrder: true, accounts: [...overTarget].sort((x, y) => kickDays(y) - kickDays(x)), note: (a) => `Kickoff ${kickDays(a)} days after signature` })}>
          <span className="tile-label">Signature to kickoff</span>
          <span className="tile-value num">{kicked.length ? `${Math.round(medKick)} days` : '—'}</span>
          <span className="tile-foot">Median of {plural(kicked.length, 'kickoff')}; target {TARGETS.kickoffDays}. {overTarget.length} over target.</span>
          <span className="tile-more" aria-hidden="true">Details ›</span>
        </button>
        <button className="tile" onClick={() => openView({ title: 'Action plans behind', subtitle: 'Kicked off, with a customer task overdue or go-live trending late', body: () => <BehindList records={behind} /> })}>
          <span className="tile-label">Action plans on track</span>
          <span className="tile-value num">{started.length ? fmtPct(onTrack.length / started.length) : '—'}</span>
          <span className="tile-foot">{onTrack.length} of {plural(started.length, 'plan')} kicked off; {behind.length} behind.</span>
          <span className="tile-more" aria-hidden="true">Details ›</span>
        </button>
        <div>
          <div className="flow-title">Handoff draft gaps by AE</div>
          <BarList
            max={1}
            format={(v) => fmtPct(v)}
            rows={byAe.map((x) => ({ label: <button className="link-btn" onClick={() => openList({ title: `Draft gaps: ${x.ae}`, subtitle: `Drafts with a section marked Not found, last ${p} days`, accounts: [...new Set(x.accounts)], note: (a) => `Not found: ${a.handoffA.items.map((v, i) => (v ? null : ['goals', 'success criteria', 'stakeholders', 'promises', 'risks', 'technical requirements'][i])).filter(Boolean).join(', ')}` })}>{x.ae} <span className="muted">({x.gaps}/{x.n})</span></button>, value: x.n ? x.gaps / x.n : 0, color: 'var(--warning)' }))}
          />
          <div className="small muted">Share of drafts with at least one section Not found.</div>
        </div>
        <div>
          <div className="flow-title">Assignment balance</div>
          <table className="data compact">
            <tbody>
              {books.map((b) => {
                // Bars compare CSMs within a segment (an SMB book of 130 and an Enterprise book of 10 are both full).
                const segMax = Math.max(...books.filter((x) => x.segment === b.segment).map((x) => x.n), 1)
                return (
                  <tr key={b.csm}>
                    <td className="small">{b.csm}<div className="muted">{b.segment}{b.onb ? ` · ${b.onb} onboarding` : ''}</div></td>
                    <td><MiniBar value={b.n} max={segMax} label={String(b.n)} width={60} /></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <div className="small muted">Active accounts per CSM; bars compare within a segment. New accounts go to the smallest book in the segment.</div>
        </div>
      </div>
    </Card>
  )
}

function BehindList({ records }: { records: OnboardingRecord[] }) {
  const { openView } = useAppState()
  if (!records.length) return <div className="empty">Every kicked-off action plan is on track.</div>
  return (
    <ul className="onb-behind">
      {records.map((r) => (
        <li key={r.account.id}>
          <button className="link-btn" onClick={() => openOnboarding(openView, r)}>{r.account.name}</button>
          <span className="small muted"> · {r.account.csm} · {r.lateReasons.join('; ')}</span>
          {r.overdueTasks.map((t) => <div key={t.id} className="small">{t.text}: {t.owner}, due {shortDate(t.dueDay)}</div>)}
        </li>
      ))}
    </ul>
  )
}

/** The process in one collapsed card at the bottom of the page. */
export function OnboardingProcess() {
  return (
    <Card title="How onboarding works" sub="Signature starts it. Steps 1–5 run on their own in minutes; people own the rest.">
      <details>
        <summary className="link-btn">Show the nine steps and targets</summary>
        <ol className="process" style={{ marginTop: 8 }}>
          <li><b>1–5 · Automated on signature</b><span>DocuSign completes, the deal moves to Closed Won, the segment rule assigns the CSM with the smallest book, the handoff draft is written from calls, CRM notes and email, and the CSM is notified. Target: minutes.</span></li>
          <li><b>Draft review · CSM</b><span>Confirm or edit each section, or ask the AE. Gaps are marked Not found. Target: {TARGETS.draftReviewBusinessDays} business days.</span></li>
          <li><b>6 · Internal handoff · CSM books it</b><span>AE, SE and CSM walk through the draft. Target: {TARGETS.internalDays} days from signature.</span></li>
          <li><b>7 · Customer introduction · AE</b><span>The AE introduces the CSM to the champion. Target: {TARGETS.introDays} days.</span></li>
          <li><b>8 · Kickoff · CSM</b><span>With the champion, primary users and the controller, AR and AP owners. Target: {TARGETS.kickoffDays} days.</span></li>
          <li><b>9 · Mutual action plan · customer</b><span>Milestones at 2 weeks, 1 month and 3 months from kickoff; each task has a customer owner and a due date.</span></li>
        </ol>
        <div className="small muted" style={{ marginTop: 8 }}>Expansions (one added service, same customer) skip steps 6 and 7 and go straight to a service kickoff.</div>
      </details>
    </Card>
  )
}
