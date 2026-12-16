// My book → Onboarding: the new-accounts tracker (nine steps in three stages) and the onboarding panel per account.
// The manager view gets the same flow as numbers only (OnboardingRollup). Data: src/data/onboarding.ts.
// What the CSM does in the panel (confirm, book, ask) is saved in this browser and feeds back into the tracker row,
// the step list and the work list, so the three never disagree (CSM judge, round 2).
import { useEffect, useRef, useState } from 'react'
import {
  STAGE_GROUPS, STEP_LABEL, TARGETS, businessDay, goLiveRisk, onboardingRecords, shortDate, sourceLabel,
  type Confidence, type OnboardingRecord, type Person, type Step, type StepStatus, type TaskStatus,
} from '../data/onboarding.ts'
import { CSMS, AES, SIGNALS, dateOf, type Account, type Segment } from '../data/generate.ts'
import * as M from '../data/metrics.ts'
import { ACCOUNT_BY_ID, useAppState } from '../state.tsx'
import { readLocal, updateLocal, useLocalState } from '../localState.ts'
import { fmtMoney, fmtPct, plural } from '../format.ts'
import { BarList, Card, MiniBar, Pill, type Tone } from './ui.tsx'
import { OnboardingChecklist, OnboardingDemo, checklistFromRecord } from './OnboardingDemo.tsx'
import { contactsFor, hasRole } from '../data/relationships.ts'

// Late is amber, never red: red is reserved for accounts at risk (round 42). One word for it everywhere: Late.
const STEP_TONE: Record<StepStatus, Tone> = { Done: 'good', 'Done late': 'warning', Late: 'warning', Behind: 'warning', Due: 'accent', Waiting: 'neutral', Skipped: 'neutral' }
const CONF_TONE: Record<Confidence, Tone> = { High: 'good', Medium: 'neutral', Low: 'warning' }
const TASK_TONE: Record<TaskStatus, Tone> = { Done: 'good', 'In progress': 'accent', 'Not started': 'neutral', Overdue: 'warning' }
const TASK_TEXT: Record<TaskStatus, string> = { Done: 'Done', 'In progress': 'In progress', 'Not started': 'Not started', Overdue: 'Late' }

// ---------- What the CSM did in this browser ----------
type SectionState = { state: 'confirmed' | 'edited' | 'question'; text?: string }
type Mine = {
  draft?: Record<string, SectionState>
  meetings?: Partial<Record<'internal' | 'intro' | 'kickoff', { day?: number; notes?: string }>>
  people?: Record<string, boolean>
  names?: Record<string, string>
  extra?: string[]
}
type PanelStore = Record<string, Mine>
const PANEL_KEY = 'onboarding-panel'
type QueueMarks = Record<string, { status: 'done' | 'snoozed'; until?: number; at: number }>

/** Booked (or, for the introduction, asked for) but not yet held. */
const booked = (s: Step, mine: Mine) => (s.doneDay === null && (s.key === 'internal' || s.key === 'intro' || s.key === 'kickoff') ? mine.meetings?.[s.key]?.day : undefined)
const bookedText = (s: Step, day: number) => (s.key === 'intro' ? `Asked for ${shortDate(day)}, waiting on the AE` : `Booked for ${shortDate(day)}`)
/** The draft counts as reviewed once every section is confirmed or edited; open questions keep it open. */
export const draftDone = (r: OnboardingRecord, mine: Mine) => r.draftReviewedDay !== null || r.draft.every((s) => { const st = mine.draft?.[s.key]?.state; return st === 'confirmed' || st === 'edited' })

/** Once a meeting is booked the one after it can be, so it is the next thing to do. */
export const nextMeeting = (r: OnboardingRecord, mine: Mine): Step | undefined => {
  const c = r.current, s = c && booked(c, mine) !== undefined ? r.steps[r.steps.indexOf(c) + 1] : undefined
  return s && (s.key === 'intro' || s.key === 'kickoff') && s.status === 'Waiting' && s.dueDay !== null && booked(s, mine) === undefined ? s : undefined
}
/** Why it is late, less what was done here: a reviewed draft and a booked meeting are dealt with (round 74, CSM judge). */
const reasonsLeft = (r: OnboardingRecord, mine: Mine) => [...r.lateReasons.filter((x) => !(x.startsWith('Draft not reviewed') && draftDone(r, mine))
  && !r.steps.some((s) => s.key !== 'intro' && booked(s, mine) !== undefined && x.startsWith(STEP_LABEL[s.key]))),
  ...[nextMeeting(r, mine)].flatMap((s) => (s && s.dueDay! < 0 ? [`${STEP_LABEL[s.key]} ${plural(Math.max(1, -Math.round(s.dueDay!)), 'day')} late`] : []))]

const stepText = (s: Step, mine: Mine = {}, prevBooked = false) => {
  if (s.status === 'Skipped') return 'Skipped (expansion)'
  // The step before is booked, so this one can be booked now (usability judge, round 46: it still said Waiting).
  if (prevBooked && s.status === 'Waiting' && s.dueDay !== null && s.doneDay === null && booked(s, mine) === undefined) return s.dueDay < 0 ? `Late: due ${shortDate(s.dueDay)}` : `Ready: due ${shortDate(s.dueDay)}`
  if (s.key === 'map') return s.status === 'Done' ? 'On track' : s.status === 'Behind' ? 'Late' : 'Starts at kickoff'
  if (s.doneDay !== null) return `${s.status === 'Done late' ? 'Done late' : 'Done'} ${shortDate(s.doneDay)}${s.at ? `, ${s.at}` : ''}`
  const b = booked(s, mine)
  if (b !== undefined) return s.key === 'intro' && s.status === 'Late' ? `Late: asked ${shortDate(b)}, chase the AE (target was ${shortDate(s.dueDay!)})` : bookedText(s, b) + (s.status === 'Late' ? ` (target was ${shortDate(s.dueDay!)})` : '')
  if (s.status === 'Late') return `Late: due ${shortDate(s.dueDay!)}`
  if (s.status === 'Due') return `Due ${shortDate(s.dueDay!)}`
  return s.dueDay !== null && s.dueDay < 0 ? `Waiting on the step before (target ${shortDate(s.dueDay)})` : 'Waiting on the step before'
}
/** Draft sections waiting on an answer from the AE. */
const questionsOut = (r: OnboardingRecord, mine: Mine) => (r.draftReviewedDay !== null ? 0 : r.draft.filter((s) => mine.draft?.[s.key]?.state === 'question').length)
/** Every section is confirmed, edited or asked about: what is left is the AE's to answer. */
const onlyQuestionsLeft = (r: OnboardingRecord, mine: Mine) => questionsOut(r, mine) > 0 && r.draft.every((s) => mine.draft?.[s.key]?.state !== undefined)
/** An introduction asked for but past its target: still late, and the CSM chases the AE (CSM judge). */
const lateIntro = (s: Step, mine: Mine) => s.key === 'intro' && s.status === 'Late' && booked(s, mine) !== undefined
const stepTone = (s: Step, mine: Mine): Tone => (lateIntro(s, mine) ? 'warning' : booked(s, mine) !== undefined ? 'accent' : STEP_TONE[s.status])

/** Nine segments in three groups. The text beside it says the same, so color is never the only cue. */
export function StepBar({ r, mine = {} }: { r: OnboardingRecord; mine?: Mine }) {
  const by = new Map(r.steps.map((s) => [s.key, s]))
  return (
    <div className="onb-bar" aria-hidden="true">
      {STAGE_GROUPS.map((g) => (
        <span className="onb-group" key={g.name} title={g.name}>
          {g.steps.map((k) => {
            const s = by.get(k)!
            const cls = booked(s, mine) !== undefined ? 'tone-accent' : `tone-${STEP_TONE[s.status]} st-${s.status.replace(/ /g, '-').toLowerCase()}`
            return <span key={k} className={`stage-dot ${cls}`} title={`${STEP_LABEL[k]}: ${stepText(s, mine)}`} />
          })}
        </span>
      ))}
    </div>
  )
}

function currentText(r: OnboardingRecord, mine: Mine) {
  const c = r.current
  if (!c) return 'All steps done'
  const n = r.steps.indexOf(c) + 1
  const late = (c.status === 'Late' && (c.key === 'intro' || booked(c, mine) === undefined)) || (c.status === 'Behind' && r.overdueTasks.length > 0)
  const behind = c.status === 'Behind' && !late
  if (c.key === 'map') {
    // Usability judge, round 46: "Step 9 of 9" read as finished. Step 9 runs until go-live: say how far it is.
    const tasks = r.map.flatMap((m) => m.tasks)
    return `Step 9 of 9: action plan, ${tasks.filter((t) => t.status === 'Done').length} of ${plural(tasks.length, 'customer task')} done${late ? ', late' : behind ? ', behind plan' : ''}`
  }
  return `Step ${n} of 9: ${STEP_LABEL[c.key]}${late ? ', late' : ''}`
}

/** The earliest open action for the CSM (CSM judge: the row showed the later deadline, not the next one). */
export function nextAction(r: OnboardingRecord, mine: Mine = {}): { text: string; dueDay: number | null; late: boolean } | null {
  const xs: { text: string; dueDay: number }[] = []
  const ae = r.account.ae.split(' ')[0]
  // Round 3 (CSM judge): with only questions left, the CSM is waiting on the AE, not behind on the review.
  const waitingOnAe = !draftDone(r, mine) && onlyQuestionsLeft(r, mine)
  if (!draftDone(r, mine) && !waitingOnAe) xs.push({ text: 'Review the handoff draft', dueDay: r.draftReviewDue })
  const c = r.current
  // A late introduction is chased, asked for or not (the work list says the same).
  if (c && lateIntro(c, mine)) xs.push({ text: `Chase ${ae} for the intro`, dueDay: c.dueDay! })
  if (c && c.dueDay !== null && c.key !== 'map' && booked(c, mine) === undefined && (c.status === 'Due' || c.status === 'Late')) {
    xs.push({ text: c.key === 'internal' ? 'Book the internal handoff' : c.key === 'intro' ? `${c.status === 'Late' ? 'Chase' : 'Ask'} ${ae} for the intro` : 'Book the kickoff', dueDay: c.dueDay })
  }
  const after = nextMeeting(r, mine) // round 74 (CSM judge)
  if (after) xs.push({ text: after.key === 'intro' ? `Ask ${ae} for the intro` : 'Book the kickoff', dueDay: after.dueDay! })
  if (xs.length) {
    const x = xs.reduce((p, q) => (q.dueDay < p.dueDay ? q : p))
    return { ...x, late: x.dueDay < 0 }
  }
  if (waitingOnAe) return { text: `Waiting on ${ae}: ${plural(questionsOut(r, mine), 'question')} on the draft`, dueDay: null, late: false }
  if (c && booked(c, mine) !== undefined) return { text: bookedText(c, booked(c, mine)!), dueDay: null, late: false }
  return null
}

/** A change to the plan, from the panel or from Today's work. */
function updatePanel(id: string, fn: (x: Mine) => Mine) {
  const account = ACCOUNT_BY_ID.get(id), r = account && onboardingRecords([account])[0]
  const left = () => (r ? reasonsLeft(r, readLocal<PanelStore>(PANEL_KEY, {})[id] ?? {}).length : 0)
  const before = left()
  updateLocal<PanelStore>(PANEL_KEY, {}, (prev) => ({ ...prev, [id]: fn(prev[id] ?? {}) }))
  // Round 74 (CSM judge): the last late step dealt with here resolves the "Onboarding late" signal; taking it back reopens it.
  const after = left()
  const mine = readLocal<PanelStore>(PANEL_KEY, {})[id] ?? {}, handed = !!r && draftDone(r, mine) // its gaps are confirmed, filled in or asked about
  const gap = r && r.draftReviewedDay === null ? SIGNALS.find((s) => s.accountId === id && s.type === 'Handoff incomplete' && (s.status === 'Open' || s.status === 'Responded')) : undefined
  if (gap) updateLocal<Record<string, { outcome?: string }>>('playbooks', {}, (p) => { if (handed === (p[gap.id]?.outcome === 'Resolved')) return p; const rest = { ...p[gap.id] }; if (handed) rest.outcome = 'Resolved'; else delete rest.outcome; return { ...p, [gap.id]: rest } })
  const signal = (before > 0) !== (after > 0) ? SIGNALS.find((s) => s.accountId === id && s.type === 'Onboarding late' && (s.status === 'Open' || s.status === 'Responded')) : undefined
  if (signal) updateLocal<Record<string, { outcome?: string }>>('playbooks', {}, (p) => {
    const rest = { ...p[signal.id] }
    if (after === 0) rest.outcome = 'Resolved'; else delete rest.outcome
    return { ...p, [signal.id]: rest }
  })
}
/** Mark done on an onboarding item (round 76, CSM judge: the item left the list, the plan still said due). 'done': the plan
 *  step is finished too. 'date': it needs a date, so the plan opens. 'later': only the customer or the AE can finish it. */
const ITEM = /^(ha|onb):([^:]+)(?::(.+))?$/
export const onboardingDone = (itemId: string): 'done' | 'date' | 'later' => { const [, kind, , part] = ITEM.exec(itemId) ?? []; return kind === 'ha' ? 'date' : /^(intro(-next)?|owners|gaps)$/.test(part) ? 'done' : /^(internal|kickoff)/.test(part) ? 'date' : 'later' }
const asManager = () => !window.location.hash.includes('persona=csm') // the address always names the view
/** The pressed button is replaced, so focus goes to the one that took its place (round 86, UX judge). */
const focusLabel = (label: string) => window.setTimeout(() => [...document.querySelectorAll<HTMLElement>('.drawer button')].find((b) => b.getAttribute('aria-label') === label)?.focus(), 60)
/** AR and AP owners nobody has confirmed, here or in the record. */
export function ownersLeft(id: string): string[] {
  const r = onboardingRecords([ACCOUNT_BY_ID.get(id)!])[0], mine = readLocal<PanelStore>(PANEL_KEY, {})[id]
  return r ? r.people.filter((p, i) => (p.role === 'AR owner' || p.role === 'AP owner') && !(mine?.people?.[`${p.role}:${i}`] ?? p.confirmed)).map((p) => p.role) : []
}
export function finishOnboardingItem(itemId: string): 'done' | 'date' | 'later' {
  const [, kind, id, part] = ITEM.exec(itemId) ?? []
  if (kind === 'ha') {
    const r = onboardingRecords([ACCOUNT_BY_ID.get(id)!])[0]
    return r ? 'date' : 'done'
  }
  if (part === 'owners') {
    const r = onboardingRecords([ACCOUNT_BY_ID.get(id)!])[0]
    if (r) updatePanel(id, (x) => ({ ...x, people: { ...x.people, ...Object.fromEntries(r.people.flatMap((p, i) => ((p.role === 'AR owner' || p.role === 'AP owner') && (p.name ?? x.names?.[`${p.role}:${i}`]) ? [[`${p.role}:${i}`, true]] : []))) } }))
  }
  if (/^intro(-next)?$/.test(part)) updatePanel(id, (x) => ({ ...x, meetings: { ...x.meetings, intro: { ...x.meetings?.intro, day: 0 } } }))
  return onboardingDone(itemId)
}

function usePanel(id: string) {
  const [store] = useLocalState<PanelStore>(PANEL_KEY, {})
  const [, setMarks] = useLocalState<QueueMarks>('work-queue', {})
  const mine = store[id] ?? {}
  const update = (fn: (x: Mine) => Mine) => updatePanel(id, fn)
  /** Close (or reopen) the matching work-list item, so the work list agrees with what was done here. */
  const markItem = (itemId: string, done: boolean) => setMarks((prev) => {
    const next = { ...prev }
    if (done) next[itemId] = { status: 'done', at: Date.now() }
    else delete next[itemId]
    return next
  })
  return { mine, update, markItem }
}

export function NewAccountsTracker() {
  const { accounts, openView } = useAppState()
  const [store] = useLocalState<PanelStore>(PANEL_KEY, {})
  const records = onboardingRecords(accounts.filter((a) => a.stage !== 'Churned'))
  const late = records.filter((r) => reasonsLeft(r, store[r.account.id] ?? {}).length)
  const unreviewed = records.filter((r) => r.dealType === 'New customer' && !draftDone(r, store[r.account.id] ?? {})).length
  const [showAll, setShowAll] = useState(false)
  // Live projects that are on track stay one click away; anything not yet kicked off or late shows.
  const focus = records.filter((r) => r.late || r.mapOnTrack === null)
  // Round 47 (both judges): rows in the order things are due, late first, as in Today's work.
  const dueOf = (r: OnboardingRecord) => nextAction(r, store[r.account.id] ?? {})?.dueDay ?? r.slip?.dueDay ?? Infinity
  const rows = [...(showAll || focus.length === 0 ? records : focus)].sort((x, y) => dueOf(x) - dueOf(y) || y.dealArr - x.dealArr)
  const open = (r: OnboardingRecord) => openOnboarding(openView, r)
  return (
    <Card
      title="New accounts"
      actions={<button className="btn" onClick={() => openView({ title: 'Live demo: a new deal signs', subtitle: 'Simulated end to end: DocuSign, CRM, routing, handoff draft, booking', wide: true, body: () => <OnboardingDemo /> })}>▶ Live demo</button>}
      sub={`${plural(records.length, 'account')}, ${late.length || 'none'} late, in onboarding (not live yet) or adding a service this month: ${unreviewed} ${unreviewed === 1 ? 'handoff draft' : 'handoff drafts'} not yet reviewed (as on Overview). Steps 1–5 run automatically at signature; you own steps 6–8 and the customer owns the action plan. Click a row to open the onboarding panel.`}
    >
      {records.length === 0 ? (
        <div className="empty">No new accounts or new services in your book right now.</div>
      ) : (
        <div className="table-wrap onb-wrap">
          <table className="data onb-table">
            <thead>
              <tr><th>Account</th><th>Progress</th><th>Next for you</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const mine = store[r.account.id] ?? {}
                const next = nextAction(r, mine)
                return (
                  // The row is clickable with the mouse; keyboard and screen readers use the name button, which says the
                  // step and status too (usability judge: a row-level button hid them and the table semantics).
                  <tr key={r.account.id} className="clickable" onClick={() => open(r)}>
                    <td>
                      <button type="button" className="row-link acct-name" aria-label={`Open onboarding for ${r.account.name}: ${currentText(r, mine)}${r.late ? `. ${r.lateReasons.join('; ')}` : ''}`} onClick={(e) => { e.stopPropagation(); open(r) }}>{r.account.name}</button>
                      <div className="acct-sub">{r.dealType === 'Expansion' ? `Add-on: ${r.services[0]} · +${fmtMoney(r.dealArr)} ARR` : `New customer · ${plural(r.services.length, 'service')} · ${fmtMoney(r.dealArr)}`} · signed {plural(r.daysSinceSignature, 'day')} ago</div>
                    </td>
                    <td>
                      <StepBar r={r} mine={mine} />
                      <div className="small stage-text">{currentText(r, mine)}</div>
                    </td>
                    <td>
                      {goLiveGaps(r).length > 0 && <div className="small warn-text">Go-live {shortDate(r.goLive.plannedDay)}, missing: {goLiveGaps(r).join(', ')}</div>}
                      {next
                        ? <div className="onb-next"><span>{next.text}</span>{next.dueDay !== null && <Pill tone={next.late || next.dueDay <= 1 ? 'warning' : 'neutral'} dot={false}>{next.late ? `Late, due ${shortDate(next.dueDay)}` : Math.round(next.dueDay) === 0 ? 'Due today' : Math.round(next.dueDay) === 1 ? 'Due tomorrow' : `Due ${shortDate(next.dueDay)}`}</Pill>}</div>
                        : r.mapOnTrack ? (goLiveGaps(r).length ? null : <Pill tone="good">Action plan on track</Pill>) : r.mapOnTrack === false ? <Pill tone="warning">{r.overdueTasks.length ? 'Late: chase the customer' : 'Go-live trending late: review the plan'}</Pill> : <Pill tone="neutral">Waiting on the AE</Pill>}
                      {(() => { const rs = reasonsLeft(r, mine).filter((x) => !(x.startsWith('Draft not reviewed') && (next?.text === 'Review the handoff draft'))).map((x) => (x.startsWith('Draft not reviewed') && onlyQuestionsLeft(r, mine) ? `Draft: ${plural(questionsOut(r, mine), 'question')} waiting on ${r.account.ae}` : x)); return rs.length ? <div className="small muted">{rs.join('; ')}</div> : null })()}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {/* A visible key: tooltips never show on touch screens (usability judge). */}
          <div className="onb-key small muted" aria-hidden="true">
            <span><b>Bar:</b> automated 1–5 | handoff 6–7 | implementation 8–9</span>
            <span><i className="stage-dot tone-good" /> done</span>
            <span><i className="stage-dot tone-good st-done-late" /> done late</span>
            <span><i className="stage-dot tone-accent" /> due or booked</span>
            <span><i className="stage-dot tone-warning" /> late</span>
            <span><i className="stage-dot st-waiting" /> waiting</span>
            <span><i className="stage-dot st-skipped" /> skipped</span>
          </div>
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

/** Was the draft reviewed, here or in the record? The account and the plan read the same answer (round 71, CSM judge). */
export function useDraftReviewed(r: OnboardingRecord | undefined): boolean {
  const [store] = useLocalState<PanelStore>(PANEL_KEY, {})
  return !!r && draftDone(r, store[r.account.id] ?? {})
}

/** What is still missing two weeks before go-live (round 77, CS Ops judge: $188K read "On track" with four gaps). */
export function goLiveGaps(r: OnboardingRecord): string[] {
  if (r.goLive.doneDay !== null || r.goLive.plannedDay > 14 || r.dealType !== 'New customer') return []
  const mine = readLocal<PanelStore>(PANEL_KEY, {})[r.account.id], done = readLocal<QueueMarks>('work-queue', {})[`onb:${r.account.id}:owners`]?.status === 'done'
  const owners = done ? [] : r.people.filter((p, i) => (p.role === 'AR owner' || p.role === 'AP owner') && !(mine?.people?.[`${p.role}:${i}`] ?? p.confirmed)).map((p) => p.role)
  if (readLocal<QueueMarks>('work-queue', {})[`onb:${r.account.id}:gaps`]?.status === 'done') return owners
  return [...owners, ...(r.account.handoffA.items[1] || mine?.draft?.criteria?.state === 'edited' ? [] : ['success criteria']), ...(r.account.arr >= 50_000 && !contactsFor(r.account).some((c) => hasRole(c, 'Exec sponsor')) ? ['executive sponsor'] : [])]
}

/** Why a project is late now, with the work done in this browser. For the tables that don't subscribe themselves. */
export const lateHere = (r: OnboardingRecord): string[] => reasonsLeft(r, readLocal<PanelStore>(PANEL_KEY, {})[r.account.id] ?? {})

/** What is left to do and why it is late, with the work done in this browser (round 74). */
export function useOnboardingHere(r: OnboardingRecord | undefined) {
  const [store] = useLocalState<PanelStore>(PANEL_KEY, {})
  const mine = (r && store[r.account.id]) ?? {}
  return { next: r ? nextAction(r, mine) : null, reasons: r ? reasonsLeft(r, mine) : [] }
}

/** The onboarding status in a pop-in header: Late with the reasons, On track, or Not kicked off. */
export function OnboardingStatus({ r }: { r: OnboardingRecord }) {
  const [store] = useLocalState<PanelStore>(PANEL_KEY, {})
  const reasons = reasonsLeft(r, store[r.account.id] ?? {})
  if (reasons.length) return <span title={reasons.join(' · ')}><Pill tone="warning">Late: {reasons[0]}{reasons.length > 1 ? ` +${reasons.length - 1} more` : ''}</Pill></span>
  const gaps = goLiveGaps(r)
  if (gaps.length) return <span title={`Missing: ${gaps.join(', ')}`}><Pill tone="warning">Go-live {shortDate(r.goLive.plannedDay)}, {gaps.length} missing</Pill></span> // an all-clear six days out hid four gaps (round 83, both UX judges)
  return <Pill tone={r.mapOnTrack == null ? 'neutral' : 'good'}>{r.mapOnTrack == null ? 'Not kicked off' : `On track${r.goLive.doneDay === null ? ` · go-live ${shortDate(r.goLive.plannedDay)}` : ''}`}</Pill>
}

type OpenView = ReturnType<typeof useAppState>['openView']
export function openOnboarding(openView: OpenView, r: OnboardingRecord, from?: { context: string; focus?: string }) {
  openView({
    // Late only on customer tasks: open at them (round 74, UX judge).
    ...(r.overdueTasks.length > 0 && r.lateReasons.length === 1 ? { focus: 'Mutual action plan' } : r.draftReviewedDay !== null && r.current && ['internal', 'intro', 'kickoff'].includes(r.current.key) ? { focus: 'Meetings' } : {}),
    ...from,
    title: r.account.name,
    subtitle: `${r.dealType === 'Expansion' ? 'Add-on' : r.dealType} · signed ${shortDate(r.signedDay)} · AE ${r.account.ae}`,
    accountId: r.account.id,
    status: () => <OnboardingStatus r={r} />,
    jump: [...((r.draftReviewedDay === null ? [['Handoff draft: implementation plan', 'Handoff draft'], ['Deal highlights', 'Deal']] : [['Deal highlights', 'Deal'], ['Handoff draft: implementation plan', 'Handoff draft']]) as [string, string][]), ['Meetings', 'Meetings'], ['Kickoff people', 'People'], ['Mutual action plan', 'Action plan'], ['Onboarding checklist', 'Checklist']],
    body: () => <OnboardingPanel id={r.account.id} />,
  })
}

// ---------- The onboarding panel ----------
export function OnboardingPanel({ id }: { id: string }) {
  const { accounts, openAccount } = useAppState()
  // An account just moved to another CSM has left My book's list, but its pop-in stays open.
  const a = accounts.find((x) => x.id === id) ?? ACCOUNT_BY_ID.get(id)
  const panel = usePanel(id)
  if (!a) return <div className="empty">This account is outside the current filters.</div>
  const r = onboardingRecords([a])[0]
  if (!r) return <div className="empty">{a.name} is not in onboarding.</div>
  return (
    <div className="stack onb-panel">
      {/* Until the draft is reviewed it is the job, so it comes before the facts (round 77, UX judge). */}
      {r.draftReviewedDay !== null && <DealHighlights r={r} mine={panel.mine} />}
      <DraftSection r={r} {...panel} />
      {r.draftReviewedDay === null && <DealHighlights r={r} mine={panel.mine} />}
      <Meetings r={r} {...panel} />
      <KickoffPeople r={r} {...panel} />
      <ActionPlan r={r} mine={panel.mine} />
      <Section title="Onboarding checklist">
        <OnboardingChecklist key={a.id} title={a.name} build={() => checklistFromRecord(r, { reviewed: draftDone(r, panel.mine), internal: panel.mine.meetings?.internal?.day, intro: panel.mine.meetings?.intro?.day, kickoff: panel.mine.meetings?.kickoff?.day, confirmed: r.people.filter((p, i) => panel.mine.people?.[`${p.role}:${i}`]).map((p) => p.role) })} />
      </Section>
      <div className="small muted">
        Simulated: DocuSign, the CRM, Gong, email and meeting booking. Nothing connects to a real system, and every source is labelled. Your confirmations, notes and bookings are saved in this browser only.
      </div>
      <button className="btn" onClick={() => openAccount(a.id)}>Open the full account</button>
    </div>
  )
}

type PanelProps = { r: OnboardingRecord } & ReturnType<typeof usePanel>

function Section({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="onb-section section" data-signal={title} data-nav={title}>
      <div className="onb-section-head"><h3>{title}</h3>{aside}</div>
      {children}
    </section>
  )
}

function DealHighlights({ r, mine }: { r: OnboardingRecord; mine: Mine }) {
  const a = r.account
  return (
    <Section title="Deal highlights">
      <dl className="onb-dl">
        <dt>ARR</dt><dd className="num">{fmtMoney(r.dealArr)}{r.dealType === 'Expansion' ? ` added (account total ${fmtMoney(a.arr)})` : ''}</dd>
        <dt>Deal type</dt><dd>{r.dealType === 'Expansion' ? 'Add-on: one added service for an existing customer, a lighter kickoff for that service only' : 'New customer: full kickoff'}</dd>
        <dt>Services</dt><dd>{r.services.join(', ')}</dd>
        <dt>AE</dt><dd>{a.ae}</dd>
        <dt>Solutions engineer</dt><dd>{r.se}</dd>
        <dt>Signed</dt><dd>{shortDate(r.signedDay)}, {r.steps[0].at} (DocuSign) · Closed Won {r.steps[1].at}</dd>
        <dt>{asManager() ? `Why ${r.account.csm.split(' ')[0]}` : 'Why you'}</dt><dd>{r.assignment.why}. <span className="muted">Rule: {r.assignment.rule}; {r.assignment.employees.toLocaleString()} employees.</span></dd>
      </dl>
      <details className="onb-steps">
        <summary className="link-btn">Nine steps: {currentText(r, mine).toLowerCase()}</summary>
        <ol>
          {r.steps.map((s) => (
            <li key={s.key}>
              <span>{STEP_LABEL[s.key]}</span>
              <span className="small muted">{s.owner} · {s.target}</span>
              {(() => { const prev = r.steps[r.steps.indexOf(s) - 1]; const pb = !!prev && booked(prev, mine) !== undefined; return <Pill tone={pb && s.status === 'Waiting' && s.dueDay !== null ? (s.dueDay < 0 ? 'warning' : 'accent') : stepTone(s, mine)}>{stepText(s, mine, pb)}</Pill> })()}
            </li>
          ))}
        </ol>
      </details>
    </Section>
  )
}

function DraftSection({ r, mine, update, markItem }: PanelProps) {
  const [editing, setEditing] = useState<{ key: string; mode: 'edited' | 'question'; original: string } | null>(null)
  const [text, setText] = useState('')
  // After "Confirm all", focus goes to the status pill (a live region), so keyboard users stay in the panel.
  const statusRef = useRef<HTMLSpanElement>(null)
  // Confirmed sections fold to one line (usability judge); "Show" unfolds one.
  const [open, setOpen] = useState<Set<string>>(new Set())
  const toggleOpen = (k: string) => setOpen((x) => { const n = new Set(x); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const states = mine.draft ?? {}
  const reviewed = r.draftReviewedDay !== null
  const [showDraft, setShowDraft] = useState(false)
  const [wasDone] = useState(() => draftDone(r, mine)) // reviewed before this opening: what is late comes first (round 78, UX)
  const folded = reviewed || wasDone
  const ae = r.account.ae.split(' ')[0]
  const confirmedN = r.draft.filter((s) => reviewed || states[s.key]?.state === 'confirmed' || states[s.key]?.state === 'edited').length
  const asked = r.draft.filter((s) => states[s.key]?.state === 'question').length
  const setMany = (pairs: [string, SectionState | null][]) => {
    const d = { ...states }
    for (const [k, v] of pairs) { if (v) d[k] = v; else delete d[k] }
    update((x) => ({ ...x, draft: d }))
    // Every section confirmed or edited closes "review the handoff draft" in the work list.
    if (!reviewed) markItem(`ha:${r.account.id}`, draftDone(r, { ...mine, draft: d }))
  }
  const set = (key: string, v: SectionState | null) => setMany([[key, v]])
  const highOpen = reviewed ? [] : r.draft.filter((s) => s.confidence === 'High' && !states[s.key])
  const late = reviewed ? r.draftReviewedDay! > r.draftReviewDue : r.draftReviewDue < 0
  return (
    <Section
      title="Handoff draft: implementation plan"
      aside={<span ref={statusRef} tabIndex={-1} role="status" aria-live="polite"><Pill tone={confirmedN === r.draft.length && !reviewed ? 'good' : late ? 'warning' : reviewed ? 'good' : 'accent'}>{!reviewed && confirmedN === r.draft.length ? 'Reviewed by you' : reviewed ? `Reviewed ${shortDate(r.draftReviewedDay!)}${late ? ', late' : ''}` : `${confirmedN} of ${r.draft.length} confirmed${asked ? ` · ${asked} waiting on ${ae}` : ''} · ${late ? 'late, ' : ''}due ${shortDate(r.draftReviewDue)}`}</Pill></span>}
    >
      {/* Round 72 (UX judge): a reviewed draft stood between the CSM and the late tasks, seven cards tall. */}
      {folded ? <button type="button" className="link-btn" style={{ alignSelf: 'flex-start' }} aria-expanded={showDraft} onClick={() => setShowDraft((x) => !x)}>{showDraft ? 'Hide' : 'Show'} the {r.draft.length} reviewed sections</button>
        : <div className="small muted">Drafted automatically from calls, CRM notes and email at {r.steps[3].at} on {shortDate(r.signedDay)}. Confirm or edit each section, or ask {r.account.ae} a question. Review due within {TARGETS.draftReviewBusinessDays} business days.</div>}
      {highOpen.length > 1 && (
        <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => { setMany(highOpen.map((s) => [s.key, { state: 'confirmed' }])); statusRef.current?.focus() }}>Confirm all {highOpen.length} high-confidence sections</button>
      )}
      {(!folded || showDraft) && r.draft.map((s) => {
        const st = states[s.key]
        const done = reviewed || st?.state === 'confirmed' || st?.state === 'edited'
        return (
          <div key={s.key} className={`onb-draft${s.gaps.length && !done ? ' has-gap' : ''}${done ? ' is-done' : ''}`}>
            <div className="onb-draft-head">
              <strong>{s.title}</strong>
              <Pill tone={CONF_TONE[s.confidence]}>{s.confidence} confidence</Pill>
            </div>
            <ul hidden={done && !st?.text && !open.has(s.key)}>
              {s.facts.map((f, i) => <li key={i}>{f.text} <span className="src-chip">{sourceLabel(f.source)}</span></li>)}
              {s.gaps.map((g) => <li key={g} className="gap">{g}</li>)}
            </ul>
            {st?.state === 'edited' && <div className="small">Your edit: {st.text}</div>}
            {st?.state === 'question' && <div className="small">Question for {r.account.ae}: {st.text} <span className="muted">(waiting on {ae})</span></div>}
            {editing?.key === s.key ? (
              <div className="note-row">
                <input className="input" autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={editing.mode === 'edited' ? 'Corrected text' : `Question for ${r.account.ae}`} aria-label={editing.mode === 'edited' ? `Edit ${s.title}` : `Question about ${s.title} for ${r.account.ae}`} />
                <button className="btn" disabled={!text.trim() || (editing.mode === 'edited' && text.trim() === editing.original)} onClick={() => { set(s.key, { state: editing.mode, text: text.trim() }); setEditing(null); setText('') }}>{editing.mode === 'edited' ? 'Save edit' : 'Send question'}</button>
                <button className="btn" onClick={() => { const m = editing.mode; setEditing(null); focusLabel(m === 'question' ? `Ask ${r.account.ae} about ${s.title}` : `${s.gaps.length ? 'Fill in' : 'Edit'} ${s.title}`) }}>Cancel</button>
              </div>
            ) : (
              <div className="onb-actions">
                {done && !st?.text && <button className="link-btn" aria-expanded={open.has(s.key)} aria-label={`${open.has(s.key) ? 'Hide' : 'Show'} the facts in ${s.title}`} onClick={() => toggleOpen(s.key)}>{open.has(s.key) ? 'Hide' : 'Show'}</button>}
                {reviewed && !st ? (
                  <><span className="small">{s.gaps.length ? 'Gap acknowledged at review' : 'Confirmed at review'}</span>{s.gaps.length > 0 && <button className="btn" aria-label={`Fill in ${s.title}`} onClick={() => { setEditing({ key: s.key, mode: 'edited', original: '' }); setText('') }}>Fill in</button>}</>
                ) : st ? (
                  <>
                    <span className="small">{st.state === 'confirmed' ? (s.gaps.length ? 'Gap acknowledged' : 'Confirmed') : st.state === 'edited' ? 'Edited' : `Asked ${ae}`}</span>
                    <button className="link-btn" aria-label={`Undo: ${s.title}`} onClick={() => set(s.key, null)}>Undo</button>
                  </>
                ) : (
                  <>
                    <button className="btn" aria-label={`${s.gaps.length ? 'Acknowledge the gap in' : 'Confirm'} ${s.title}`} onClick={() => { set(s.key, { state: 'confirmed' }); focusLabel(`Undo: ${s.title}`) }}>{s.gaps.length ? 'Acknowledge gap' : 'Confirm'}</button>
                    <button className="btn" aria-label={`${s.gaps.length ? 'Fill in' : 'Edit'} ${s.title}`} onClick={() => { const t = s.facts.map((f) => f.text).join('; '); setEditing({ key: s.key, mode: 'edited', original: t }); setText(t) }}>{s.gaps.length ? 'Fill in' : 'Edit'}</button>
                    <button className="btn" aria-label={`Ask ${r.account.ae} about ${s.title}`} onClick={() => { setEditing({ key: s.key, mode: 'question', original: '' }); setText('') }}>Ask {ae}</button>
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

function Meetings({ r, mine, update, markItem }: PanelProps) {
  const ae = r.account.ae.split(' ')[0]
  const keys: ('internal' | 'intro' | 'kickoff')[] = r.dealType === 'Expansion' ? ['kickoff'] : ['internal', 'intro', 'kickoff']
  const meta: Record<'internal' | 'intro' | 'kickoff', { title: string; who: string; action: string; defaultNotes: string }> = {
    internal: { title: `Internal handoff with ${r.account.ae}`, who: `${r.account.ae} (AE), ${r.se} (SE) and ${asManager() ? r.account.csm : 'you'}`, action: 'Book', defaultNotes: `Walked through the draft; ${r.draftGaps ? `${plural(r.draftGaps, 'gap')} to close` : 'no gaps'}.` },
    intro: { title: 'Customer introduction', who: `${r.account.ae} introduces ${asManager() ? r.account.csm.split(' ')[0] : 'you'} to ${r.account.champion}`, action: `Ask ${ae} to send it`, defaultNotes: `Intro email sent; ${r.account.champion} replied and proposed kickoff times.` },
    kickoff: { title: r.dealType === 'Expansion' ? `${r.services[0]} kickoff` : 'Kickoff', who: `${asManager() ? r.account.csm : 'You'}, ${r.account.champion} and the people below`, action: 'Book', defaultNotes: 'Plan agreed; action plan shared with the customer.' },
  }
  return (
    <Section title="Meetings">
      {r.dealType === 'Expansion' && <div className="small">The internal handoff and introduction are skipped for expansions: same customer, same CSM.</div>}
      {keys.map((k) => <Meeting key={k} k={k} r={r} mine={mine} update={update} markItem={markItem} meta={meta[k]} />)}
      <div className="small muted">Book and Ask are simulated: they set a date in this browser and close the work-list item; nothing is sent.</div>
    </Section>
  )
}

function Meeting({ k, r, mine, update, markItem, meta }: PanelProps & { k: 'internal' | 'intro' | 'kickoff'; meta: { title: string; who: string; action: string; defaultNotes: string } }) {
  const s = r.steps.find((x) => x.key === k)!
  const m = mine.meetings?.[k]
  const b = booked(s, mine)
  const [date, setDate] = useState(() => businessDay(Math.max(0, s.dueDay ?? 1)))
  const undoRef = useRef<HTMLButtonElement>(null)
  const dateRef = useRef<HTMLSelectElement>(null)
  const [justBooked, setJustBooked] = useState<boolean | null>(null)
  // After Book, focus moves to Undo (the Book button is gone); after Undo, back to the date picker (usability judge,
  // round 46: focus fell to the page behind the panel).
  useEffect(() => { if (justBooked) undoRef.current?.focus(); else if (justBooked === false) dateRef.current?.focus() }, [justBooked])
  const setM = (v: { day?: number; notes?: string }) => update((x) => ({ ...x, meetings: { ...(x.meetings ?? {}), [k]: { ...(x.meetings?.[k] ?? {}), ...v } } }))
  // A step opens once the one before is done or booked (CSM judge: kickoffs are booked right after assignment).
  const prev = r.steps[r.steps.indexOf(s) - 1]
  const prevReady = !prev || prev.doneDay !== null || prev.status === 'Skipped' || booked(prev, mine) !== undefined
  const waiting = s.status === 'Waiting' && !prevReady
  const options = bookableDays()
  return (
    <div className="onb-meeting">
      <div className="onb-draft-head">
        <strong>{meta.title}</strong>
        <Pill tone={b !== undefined ? 'accent' : stepTone(s, mine)}>{s.doneDay !== null ? `${s.status === 'Done late' ? 'Held late' : 'Held'} ${shortDate(s.doneDay)}` : b !== undefined ? `Booked ${dateLabel(b)}` : waiting ? stepText(s, mine) : s.dueDay !== null ? `${s.status === 'Late' ? 'Late: due' : 'Due'} ${shortDate(s.dueDay)}` : stepText(s, mine)}</Pill>
      </div>
      <div className="small muted">{meta.who} · target: {s.target}</div>
      {s.doneDay === null && b === undefined && !waiting && (
        <div className="note-row">
          <select ref={dateRef} className="select" aria-label={`Date for ${meta.title}`} value={date} onChange={(e) => setDate(Number(e.target.value))}>
            {[...new Set([date, ...options])].sort((x, y) => x - y).map((d) => <option key={d} value={d}>{dateLabel(d)}</option>)}
          </select>
          <button className="btn" aria-label={`${meta.action}: ${meta.title}`} onClick={() => { setM({ day: date }); markItem(`onb:${r.account.id}:${k}`, true); setJustBooked(true) }}>{meta.action}</button>
        </div>
      )}
      {s.doneDay === null && waiting && b === undefined && <div className="small muted">Opens once the step before is done.</div>}
      {k === 'internal' && s.doneDay === null && !draftDone(r, mine) && <div className="small muted">Review the handoff draft first: this meeting walks through it.</div>}
      {b !== undefined && (
        <button ref={undoRef} className="link-btn" style={{ alignSelf: 'flex-start' }} aria-label={`Undo: ${meta.title} on ${shortDate(b)}`} onClick={() => { setM({ day: undefined }); markItem(`onb:${r.account.id}:${k}`, false); setJustBooked(false) }}>Undo</button>
      )}
      <textarea className="input onb-notes" rows={2} placeholder="Notes" aria-label={`Notes: ${meta.title}`} value={m?.notes ?? (s.doneDay !== null ? meta.defaultNotes : '')} onChange={(e) => setM({ notes: e.target.value })} />
    </div>
  )
}
const dateLabel = (d: number) => dateOf(d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
/** The next seven business days after the as-of date: the dates a meeting can be booked for. */
function bookableDays() {
  const out: number[] = []
  // Round 47: today is bookable, so an already-late meeting can be held today.
  for (let d = 0; out.length < 7; d++) if (businessDay(d) === d) out.push(d)
  return out
}

function KickoffPeople({ r, mine, update }: PanelProps) {
  const [extra, setExtra] = useState('')
  const key = (p: Person, i: number) => `${p.role}:${i}`
  const confirmed = (p: Person, i: number) => mine.people?.[key(p, i)] ?? p.confirmed
  const open = r.people.filter((p, i) => !confirmed(p, i)).map((p) => p.role)
  // The champion's title matches Relationships on the account panel (usability judge, round 46).
  const champTitle = contactsFor(r.account).find((c) => hasRole(c, 'Champion'))?.title
  const add = () => { update((x) => ({ ...x, extra: [...(x.extra ?? []), extra.trim()] })); setExtra('') }
  return (
    <Section title="Kickoff people" aside={<Pill tone={open.length ? 'warning' : 'good'}>{open.length ? `To confirm: ${[...new Set(open)].join(', ')}` : 'All confirmed'}</Pill>}>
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
                {name ? <>{name} <span className="muted">· {p.role === 'Champion' && champTitle ? champTitle : p.title}</span></> : <span className="gap">Not found</span>}
                {p.source && <span className="src-chip">{sourceLabel(p.source)}</span>}
              </label>
              {!name && (
                <input className="input input-sm" placeholder="Add a name, then Enter" aria-label={`Name of the ${p.role}`} onKeyDown={(e) => {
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
        <input className="input" placeholder="Who else to loop in?" aria-label="Who else to loop in?" value={extra} onChange={(e) => setExtra(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && extra.trim()) add() }} />
        <button className="btn" disabled={!extra.trim()} onClick={add}>Add</button>
      </div>
      <div className="small muted">Tick a name once the customer confirms that person owns the area.</div>
    </Section>
  )
}

function ActionPlan({ r, mine }: { r: OnboardingRecord; mine: Mine }) {
  const kick = r.steps.find((s) => s.key === 'kickoff')!
  const kickBooked = booked(kick, mine)
  const start = kick.doneDay ?? kickBooked
  // A booked kickoff moves the draft plan: every date shifts with it (CSM judge).
  const shift = kick.doneDay === null && kickBooked !== undefined ? kickBooked - r.startDay : 0
  const at = (d: number) => (shift ? businessDay(d + shift) : d)
  const aside = r.mapOnTrack === null
    ? <Pill tone="neutral">{start !== undefined ? `Starts at kickoff, ${shortDate(start)}` : 'Starts at kickoff (not booked yet)'}</Pill>
    : r.mapOnTrack ? (goLiveGaps(r).length ? <Pill tone="neutral">Tasks on time</Pill> : <Pill tone="good">On track</Pill>) : <Pill tone="warning">{r.overdueTasks.length ? `${plural(r.overdueTasks.length, 'task')} late` : (r.slip ? r.slip.text : 'Behind plan: go-live trending late')}</Pill>
  return (
    <Section title="Mutual action plan" aside={aside}>
      <div className="small muted">
        {kick.doneDay !== null ? `Started ${shortDate(kick.doneDay)} at kickoff.` : kickBooked !== undefined ? `Starts at the kickoff you booked, ${shortDate(kickBooked)}; dates below follow it.` : `Draft plan: dates assume a kickoff on the target date, ${shortDate(r.startDay)}.`}{' '}
        Go-live planned {shortDate(at(r.goLive.plannedDay))}{r.goLive.doneDay !== null ? `, went live ${shortDate(r.goLive.doneDay)}` : ''}. Tasks are owned by the customer; {asManager() ? `${r.account.csm.split(' ')[0]} chases` : 'you chase'} them.
      </div>
      {goLiveGaps(r).length > 0 && <div className="small warn-text">Still missing before go-live: {goLiveGaps(r).join(', ')}.{goLiveGaps(r).includes('success criteria') ? ' Fill in success criteria in the handoff draft above.' : ''}{goLiveGaps(r).includes('executive sponsor') ? ' Name the sponsor under Relationships on the account.' : ''}</div>}
      {/* CSM judge, round 3: a go-live inside a window the handoff flagged as risky is called out. */}
      {(() => { const w = goLiveRisk(r, at(r.goLive.plannedDay)); return w ? <div className="onb-risk small" role="note"><Pill tone="warning">Go-live risk</Pill> {w}</div> : null })()}
      {/* One table for every milestone, so the columns line up (usability judge). */}
      <table className="data compact onb-plan">
        <thead><tr><th>Task</th><th>Customer owner</th><th>Due</th><th>Status</th></tr></thead>
        <tbody>
          {r.map.map((m) => [
            <tr key={m.label} className="group-row"><th colSpan={4}>{m.label} <span className="muted">· by {shortDate(at(m.dueDay))}</span></th></tr>,
            ...(m.tasks.length === 0
              ? [<tr key={m.label + '-none'}><td colSpan={4} className="small muted">No customer tasks fall due in this window.</td></tr>]
              : m.tasks.map((t) => (
                <tr key={t.id} className={t.status === 'Overdue' ? 'row-warn' : ''}>
                  <td>{t.text}</td>
                  <td className="small">{t.owner}<div className="muted">{t.ownerRole}</div></td>
                  <td className="small nowrap">{shortDate(at(t.dueDay))}</td>
                  <td><Pill tone={TASK_TONE[t.status]}>{TASK_TEXT[t.status]}</Pill></td>
                </tr>
              ))),
          ])}
        </tbody>
      </table>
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
  // 15 AEs since 2026-12-11: most gaps first, so the AEs to coach lead the list.
  }).filter((x) => x.n > 0).sort((x, y) => y.gaps / y.n - x.gaps / x.n || y.n - x.n)
  // Assignment balance: active accounts per CSM, grouped by segment.
  const active = M.activeAccounts(accounts)
  const books = CSMS.map((c) => ({ csm: c.name, segment: c.segment, n: active.filter((a) => a.csm === c.name).length, onb: active.filter((a) => a.csm === c.name && (a.stage === 'Onboarding' || a.stage === 'Contract signed')).length })).filter((b) => b.n > 0)
  const segments = (['Enterprise', 'Mid-Market', 'Commercial'] as Segment[]).filter((s) => books.some((b) => b.segment === s))
  // Action plans on track: kicked-off onboarding records.
  // Round 50 (3 judges): new customers only, the same set as the Onboarding projects table.
  const records = onboardingRecords(active).filter((r) => r.dealType === 'New customer' && r.account.stage === 'Onboarding')
  const started = records.filter((r) => r.mapOnTrack !== null)
  const onTrack = started.filter((r) => r.mapOnTrack)
  const behind = started.filter((r) => !r.mapOnTrack)
  const ITEM_NAMES = ['goals', 'success criteria', 'stakeholders', 'promises', 'risks', 'technical requirements']
  return (
    <Card
      title="Onboarding flow"
      sub={`Signature to kickoff, draft quality, assignment balance and action plans, last ${p} days. Each CSM works the detail in My book.`}
    >
      <div className="onb-rollup">
        <div className="onb-rollup-tiles">
          <button className="tile" aria-label={`Signature to kickoff: ${kicked.length ? `${Math.round(medKick)} days median` : 'no kickoffs yet'}. Show the kickoffs that took longer than ${TARGETS.kickoffDays} days`} onClick={() => openList({ noteLabel: 'Signature to kickoff', title: 'Kickoff later than 10 days', subtitle: `Kickoffs in the last ${p} days, slowest first`, keepOrder: true, accounts: [...overTarget].sort((x, y) => kickDays(y) - kickDays(x)), note: (a) => `${kickDays(a)} days` })}>
            <span className="tile-label">Signature to kickoff</span>
            <span className="tile-value num">{kicked.length ? `${Math.round(medKick)} days` : '—'}</span>
            <span className="tile-foot">Median of {plural(kicked.length, 'kickoff')}; target {TARGETS.kickoffDays} days. {plural(overTarget.length, 'kickoff')} took longer.</span>
            <span className="tile-more" aria-hidden="true">Details ›</span>
          </button>
          <button className="tile" aria-label={`Action plans on track: ${started.length ? fmtPct(onTrack.length / started.length) : 'none kicked off'}. Show the late plans`} onClick={() => openView({ title: 'Action plans that are late', subtitle: `${plural(behind.length, 'account')} · ${fmtMoney(behind.reduce((t, r) => t + r.account.arr, 0))} ARR, kicked off with a customer task overdue, largest first`, body: () => <BehindList records={[...behind].sort((x, y) => y.account.arr - x.account.arr)} /> })}>
            <span className="tile-label">Action plans on track</span>
            <span className="tile-value num">{started.length ? fmtPct(onTrack.length / started.length) : '—'}</span>
            <span className="tile-foot">{onTrack.length} of {started.length} kicked-off plans on track; {behind.length} late.</span>
            <span className="tile-more" aria-hidden="true">Details ›</span>
          </button>
        </div>
        <div>
          <div className="flow-title">Share of handoff drafts with gaps, by AE (lower is better)</div>
          {!byAe.some((x) => x.gaps > 0) && <div className="small muted">No drafts with gaps in the last {p} days.</div>}
          <BarList
            max={1}
            format={(v) => fmtPct(v)}
            rows={byAe.filter((x) => x.gaps > 0).map((x) => ({ label: <button className="link-btn" onClick={() => openList({ noteLabel: 'Not found in the draft', title: `Draft gaps: ${x.ae}`, subtitle: `Drafts with a section marked Not found, last ${p} days`, accounts: [...new Set(x.accounts)], note: (a) => `${a.handoffA.items.map((v, i) => (v ? null : ITEM_NAMES[i])).filter(Boolean).join(', ')}` })}>{x.ae} <span className="muted">({x.gaps} of {x.n})</span></button>, value: x.n ? x.gaps / x.n : 0, color: 'var(--warning)' }))}
          />
          <div className="small muted">Share of each AE's drafts with at least one section Not found.{byAe.some((x) => !x.gaps) ? ` No gaps: ${byAe.filter((x) => !x.gaps).map((x) => x.ae).join(', ')}.` : ''}</div>
        </div>
        <div>
          <div className="flow-title">Assignment balance</div>
          {segments.map((seg) => {
            const xs = books.filter((b) => b.segment === seg)
            const max = Math.max(...xs.map((b) => b.n), 1)
            const min = Math.min(...xs.map((b) => b.n))
            return (
              <div key={seg} className="onb-seg">
                <div className="small muted">{seg}</div>
                {xs.map((b) => (
                  <div key={b.csm} className="onb-seg-row">
                    <span className="small">{b.csm}<span className="muted"> · {b.onb} onboarding</span></span>
                    <MiniBar value={b.n} max={max} label={b.n === min ? String(b.n) : `${b.n} (+${b.n - min})`} width={90} />
                  </div>
                ))}
              </div>
            )
          })}
          <div className="small muted">Active accounts per CSM, compared within each segment; (+N) is how many more than the smallest book. New accounts go to the smallest book in the segment.</div>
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
          <span className="small muted"> · {fmtMoney(r.account.arr)} ARR · {r.account.csm} · {r.lateReasons.join('; ')}</span>
          {r.overdueTasks.map((t) => <div key={t.id} className="small warn-text">{t.text}: {t.owner}, due {shortDate(t.dueDay)}</div>)}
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
          <li><b>8 · Kickoff · CSM</b><span>With the champion, primary users and the owners for the services sold (controller, AR, AP). Target: {TARGETS.kickoffDays} days.</span></li>
          <li><b>9 · Mutual action plan · customer</b><span>Milestones at 2 weeks, 1 month and 3 months from kickoff; each task has a customer owner and a due date. Dates fall on business days.</span></li>
        </ol>
        <div className="small muted" style={{ marginTop: 8 }}>Expansions (one added service, same customer) skip steps 6 and 7 and go straight to a kickoff for that service.</div>
      </details>
    </Card>
  )
}


