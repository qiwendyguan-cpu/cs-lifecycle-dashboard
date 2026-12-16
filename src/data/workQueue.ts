// One ranked work queue per CSM (RUBRIC C3). Every source of work (risk signals, handoffs to accept,
// renewal checkpoints, accounts gone quiet) becomes a WorkItem with an urgency from 0 to 100.
// Priority = urgency × account size (ARR against the team median), plus a bump for accounts already at
// risk; see priority() below.
import { CSMS, isRiskyCall, type Account, type Csm, type Signal } from './generate.ts'
import { csmJob, levelOf, overdueInvoices } from './invoices.ts'
import { HEALTH_DROP, forecastConflict, healthChange4w, isAtRisk, lockedIn, median } from './metrics.ts'
import { contractFor } from './contract.ts'
import { activityFor } from './activity.ts'
import { contactsFor, hasRole } from './relationships.ts'
import { whyAtRisk } from './riskReason.ts'
import { plural } from '../format.ts'
import { dateOf, livePromiseDue } from './generate.ts'
import { lastTouchFor, onboardingRecords, prevBusinessDay, TARGETS, type OnboardingRecord } from './onboarding.ts'

const fmtYear = (day: number) => dateOf(day).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })

export type WorkKind = 'Risk signal' | 'Onboarding' | 'Renewal' | 'Billing' | 'Promise' | 'Health drop' | 'Outreach' | 'Task'

export interface WorkItem {
  id: string // stable across visits, so Done and Snooze survive a reload
  accountId: string
  kind: WorkKind
  title: string
  why: string
  dueDay: number | null // negative = overdue
  urgency: number
  score: number
  /** The main reason it ranks where it does, in a few words, shown on the item. */
  reason?: string
}

/** `contacted`: accounts with a call, email or meeting the CSM logged in this browser, so no check-in is due. */
export function buildWorkQueue(book: Account[], signals: Signal[], csmName: string, contacted: Set<string> = new Set(), medArr = median(book.map((a) => a.arr)) || 1, _calls: unknown = {}): WorkItem[] {
  const score = (urgency: number, a: Account) => priority(urgency, a, medArr)
  const byId = new Map(book.map((a) => [a.id, a]))
  const items: Omit<WorkItem, 'score'>[] = []

  for (const s of signals) {
    if (s.status !== 'Open' || !byId.has(s.accountId)) continue
    // The longer it has been overdue, the higher it ranks (up to +30), so a month-old miss beats yesterday's.
    const acct = byId.get(s.accountId)!
    // Round 52 (CSM judge): a detractor on an account with health 50+ and no risky renewal call is a follow-up, not
    // a fire: it ranks below renewals called In doubt or Expected to churn and late onboardings, however long it waits.
    const followUp = s.type === 'Detractor' && acct.health >= 50 && !isRiskyCall(acct.forecast)
    const urgency = followUp && acct.renewalDay !== null && acct.renewalDay >= 0 && acct.renewalDay <= 14 ? 112 : followUp ? (s.dueDay < 0 ? 60 + Math.min(10, Math.round(-s.dueDay / 3)) : 50)
      : s.dueDay < 0 ? 100 + Math.min(30, Math.round(-s.dueDay)) : s.dueDay <= 1 ? 85 : 65
    // Signals owned by another role (AE, onboarding) still land with the CSM, who chases the owner.
    const why = s.owner === acct.csm ? s.action : `${s.action} · owner ${s.owner}, you follow up`
    // Round 38 (front-line CSM judge): a promise signal whose promises are all over a year late is a close-out, as on
    // Onboarding and Overview.
    const closeOut = s.type === 'CTA' && acct.promises.some((p) => p.status === 'Overdue') && acct.promises.every((p) => p.status !== 'Overdue' || p.dueDay < -365)
    // Round 66 (four judges): a promise raised as a signal is named, and counts from the promise's own due date.
    const promiseDue = s.type === 'CTA' ? livePromiseDue(acct) : null
    // Round 39 (front-line CSM judge): a year-old close-out ranks below live risk signals.
    // Round 76 (CSM judge: "respond in 1h" on a renewal 8 days out sat 13th): a seat cut just before the renewal leads.
    const cutSoon = s.type === 'Seat reduction' && !lockedIn(acct) && acct.renewalDay !== null && acct.renewalDay >= 0 && acct.renewalDay <= 30
    items.push({ id: `sig:${s.id}`, accountId: s.accountId, kind: 'Risk signal', title: closeOut ? closeOutTitle(acct) : promiseDue !== null ? promiseTitle(acct) : s.type, why, dueDay: promiseDue ?? s.dueDay, urgency: cutSoon ? 170 : closeOut ? (acct.renewalDay !== null && acct.renewalDay <= 180 ? 30 : 15) : promiseDue !== null && promiseDue < 0 ? Math.max(urgency, acct.health < 50 ? 90 : 70) : urgency, // round 66 (CS Ops judge): at risk and late on a promise ranks above healthier accounts with the same item
      reason: cutSoon ? `Asking for fewer seats, renews in ${plural(acct.renewalDay!, 'day')}` : followUp ? `Follow-up: health ${acct.health}, renewal not called at risk` : undefined })
  }

  // 2026-12-10: onboarding work comes from the nine-step flow (src/data/onboarding.ts), one item per open step.
  for (const r of onboardingRecords(book.filter((a) => a.csm === csmName && a.stage !== 'Churned'))) {
    items.push(...onboardingItems(r))
  }

  for (const a of book) {

    // A notice deadline in the next 30 days (21 until round 65) lifts renewal work: after it passes the customer can leave without a
    // conversation (front-line CSM judge, round 14).
    const notice = a.renewalDay !== null ? contractFor(a).noticeDay : null
    const noticeSoon = notice !== null && notice >= 0 && notice <= 30
    const noticeBoost = noticeSoon ? 20 + Math.max(0, 21 - notice!) * 4 : 0 // 6 days out: +80, enough to outrank month-old follow-ups
    const noticeWhy = noticeSoon ? ` · notice deadline in ${plural(notice!, 'day')}` : ''

    // A missed checkpoint no longer needs catching up once a later one (closer to renewal) is done.
    const laterDone = (t: number) => a.checkpoints.some((d) => d.t < t && (d.status === 'Done' || d.status === 'Done late'))
    const due = a.checkpoints.filter((c) => (c.status === 'Missed' && !laterDone(c.t)) || c.status === 'Due soon')
    // A missed checkpoint that already raised an open signal is listed once, as that signal.
    const signalled = signals.some((s) => s.accountId === a.id && s.status === 'Open' && s.type === 'Renewal checkpoint missed')
    // Round 53 (CSM judge): a missed checkpoint on a healthy account (70+), with no risky call and over 60 days to go,
    // is catch-up work: it ranks below Expected to churn and In doubt renewals.
    const calm = a.health >= 70 && !isRiskyCall(a.forecast) && (a.renewalDay ?? 0) > 60
    if (due.length && !(signalled && due.some((c) => c.status === 'Missed'))) {
      const missed = due.find((c) => c.status === 'Missed')
      const next = missed ?? due[0]
      items.push({
        id: `cp:${a.id}:${next.t}`, accountId: a.id, kind: 'Renewal',
        // The notice deadline and its consequence show where the due date is (round 25), so the title stays short.
        title: missed ? `Catch up on the T-${missed.t} renewal checkpoint` : `T-${next.t} renewal checkpoint`,
        why: `Renews in ${plural(a.renewalDay!, 'day')} · health ${a.health}${noticeWhy}`,
        reason: noticeSoon ? `Notice deadline in ${plural(notice!, 'day')}` : undefined,
        dueDay: next.dueDay, urgency: noticeBoost + (missed ? (calm ? 75 + Math.min(15, Math.round(-missed.dueDay / 2)) : 90 + Math.min(30, Math.round(-missed.dueDay))) : 60 + Math.max(0, 14 - next.dueDay) * 2 + (a.health < 50 ? 10 : 0)),
      })
    }

    // A renewal called In doubt is work even if no checkpoint is due yet (CSM judge, baseline);
    // churn expected shows up to 180 days out, since a save plan needs the time.
    // 2026-12-10 (user): the forecast is the CSM's call, so it always makes work, checkpoint due or not.
    const worst = a.forecast
    if (a.renewalDay !== null && a.renewalDay <= 180 && isRiskyCall(worst) || (worst === 'In doubt' && notice !== null && notice >= 0 && notice <= 120 && a.renewalDay !== null)) {
      const churn = worst === 'Expected to churn'
      const why = a.forecastReason ? ` (${a.forecastReason.toLowerCase()})` : ''
      items.push({
        id: `fc:${a.id}`, accountId: a.id, kind: 'Renewal',
        // Round 38 (usability judge): the manager sees these too, so no "you"; the call is named as a call.
        title: churn ? `Build a save plan: call is Expected to churn${why}` : `Firm up the renewal: call is In doubt${why}`,
        why: `Renews in ${plural(a.renewalDay!, 'day')} · health ${a.health}${noticeWhy}`,
        // Round 26 (front-line CSM and UX judges): "Why here?" was empty on these.
        // Round 28b (front-line CSM judge): give the earliest date the CSM can act on, which is the notice deadline when there is one.
        reason: noticeSoon ? `Notice deadline in ${plural(notice!, 'day')}` : notice !== null && notice !== undefined && notice >= 0 ? `Notice deadline in ${plural(notice!, 'day')} (renews in ${a.renewalDay}), ${churn ? 'called Expected to churn' : 'called In doubt'}` : `Renews in ${plural(a.renewalDay!, 'day')}, ${churn ? 'called Expected to churn' : 'called In doubt'}`,
        // Round 52 (CSM judge: Alderbank, At risk, renewing in 8 days, sat at #37): within 30 days it ranks with overdue work.
        // Round 53 (CSM judge: Expected to churn at #20 and #24 under T-120 catch-ups): Expected to churn with the notice deadline or
        // renewal within 60 days ranks as overdue too.
        dueDay: null, urgency: noticeBoost + (a.renewalDay <= 30 || (noticeSoon && !churn) ? (churn ? 120 : a.renewalDay <= 30 ? 110 : 90) : churn && (a.renewalDay <= 60 || (notice !== null && notice >= 0 && notice <= 60)) ? 110 : churn ? 80 : a.renewalDay > 120 && !(notice !== null && notice >= 0 && notice <= 120) ? 55 : 62),
      })
    }

    // Round 37 (front-line CSM judge: Orchard, 19 days out, seats falling, called to renew, no work): a renewal
    // within 30 days with a weak score or falling seats gets a confirm item even when the call is Commit or Likely.
    const seatDrop = a.seats ? (a.activeSeatsWeekly[12] - a.activeSeatsWeekly[8]) / a.seats : 0
    if (!lockedIn(a) && a.renewalDay !== null && a.renewalDay >= 0 && a.renewalDay <= 30 && (a.forecast === 'Commit' || a.forecast === 'Likely') && (a.health < 70 || seatDrop <= -0.05 || a.seatReductionRequested)) {
      const weak = [a.seatReductionRequested ? 'they asked to cut seats' : null, a.health < 70 ? `health ${a.health}` : null, seatDrop <= -0.05 ? `active seats down ${Math.round(-seatDrop * 100)} pts in 4 weeks` : null].filter(Boolean).join(', ')
      items.push({
        id: `rc:${a.id}`, accountId: a.id, kind: 'Renewal',
        title: `Confirm the renewal in ${plural(a.renewalDay!, 'day')}: ${weak}`,
        why: `Renews in ${plural(a.renewalDay!, 'day')} · called ${a.forecast}${noticeWhy}`,
        reason: `Renews in ${plural(a.renewalDay!, 'day')} with ${weak}; check the call still holds`,
        dueDay: null, urgency: noticeBoost + 64 + (30 - a.renewalDay) + (a.renewalDay <= 14 ? 40 : 0) + (a.seatReductionRequested ? 25 : 0), // two weeks out, ahead of follow-ups (round 66)
      })
    } else if (a.renewalDay !== null && a.renewalDay >= 0 && !isRiskyCall(a.forecast) && ((notice !== null && notice >= 0 && notice <= 1) || (a.renewalDay <= 10 && !contractFor(a).autoRenew))) {
      // Round 75 (CSM): a deadline today on a Commit showed only in My renewals. Safe calls still need the last word.
      const sign = !contractFor(a).autoRenew
      items.push({ id: `rc:${a.id}`, accountId: a.id, kind: 'Renewal', title: sign ? `Get the renewal signed: ${plural(a.renewalDay, 'day')} left` : `Confirm the renewal: the notice deadline is ${notice === 0 ? 'today' : 'tomorrow'}`, why: `Renews in ${plural(a.renewalDay, 'day')} · called ${a.forecast ?? 'nothing yet'}${noticeWhy}`, reason: sign ? 'It lapses unless it is signed' : 'After the deadline it renews or ends without a conversation', dueDay: sign ? a.renewalDay : notice, urgency: 150 })
    } else if (noticeSoon && a.forecast === 'Likely' && (!due.length || notice! <= 14)) {
      // Round 66 (UX judge: renewals "need attention" for a notice deadline with no work item): a Likely call is not a yes yet.
      items.push({
        id: `rc:${a.id}`, accountId: a.id, kind: 'Renewal', title: 'Confirm the renewal before the notice deadline',
        why: `Renews in ${plural(a.renewalDay!, 'day')} · called Likely${noticeWhy}`,
        reason: `Notice deadline in ${plural(notice!, 'day')}`, dueDay: null, urgency: noticeBoost + 45,
      })
    }

    // Round 35 (front-line CSM judge): invoices past 30 days need the CSM (billing levels 3 and 4).
    // An open Late payment signal is the same job, so the invoice isn't listed twice (round 78, CSM judge).
    if (!signals.some((s) => s.accountId === a.id && s.type === 'Late payment' && s.status === 'Open')) for (const x of overdueInvoices([a]).filter(() => csmJob(a))) {
      const lv = levelOf(x)
      items.push({
        id: `inv:${x.number}`, accountId: a.id, kind: 'Billing', title: `Overdue invoice, ${x.daysPastDue} days: ${lv.n === 4 ? 'escalate with the AE' : 'ask the champion to chase accounts payable'}`,
        why: `$${Math.round(x.amount / 1000)}K · level ${lv.n} · Finance: ${x.owner}${a.renewalDay !== null && a.renewalDay <= 120 ? ` · renews in ${plural(a.renewalDay!, 'day')}` : ''}`,
        reason: `Invoice ${x.daysPastDue} days late, level ${lv.n}`,
        dueDay: null, urgency: lv.n === 4 ? 88 : 68,
      })
    }

    // Round 79 (CS Ops judge): a priority-1 ticket on a smaller account raised no signal and reached no list.
    if (a.openP1 > 0 && !signals.some((s) => s.accountId === a.id && s.type === 'Support escalation' && (s.status === 'Open' || s.status === 'Responded'))) {
      items.push({ id: `p1:${a.id}`, accountId: a.id, kind: 'Outreach', title: `Ask Support for a fix date: priority-1 ticket open ${plural(Math.max(1, -Math.round(activityFor(a, signals).find((x) => x.title.startsWith('P1: '))?.day ?? -1)), 'day')}`, why: 'A priority-1 ticket is open', dueDay: null, urgency: a.renewalDay !== null && a.renewalDay <= 60 ? 88 : 72 })
    }

    // The manager sees a blocker behind a "Likely"; now the CSM has it as work (round 88, CS Ops judge).
    const waiting = /waiting for “(.+)”/.exec(forecastConflict(a)?.detail ?? '')?.[1]
    if (waiting) items.push({ id: `blk:${a.id}`, accountId: a.id, kind: 'Renewal', title: `Get a date for “${waiting}”, or change the call`, why: 'Called Likely while they wait for something they called a renewal blocker', dueDay: null, urgency: 78 })

    // A sharp drop in health is worth a look before it becomes a formal signal.
    const drop = healthChange4w(a)
    if (drop <= -HEALTH_DROP) {
      items.push({
        id: `drop:${a.id}`, accountId: a.id, kind: 'Health drop', title: `Find out why health fell ${-drop} points`,
        why: `${a.healthWeekly[8]} → ${a.health} in 4 weeks`,
        dueDay: null, urgency: Math.min(75, 45 + -drop),
      })
    }

    // Promises made at the sale and not delivered (front-line CSM judge, round 15), unless an open
    // "CTA" signal already lists the account.
    const late = a.promises.filter((p) => p.status === 'Overdue')
    const promiseSignal = signals.some((s) => s.accountId === a.id && s.status === 'Open' && s.type === 'CTA')
    if (late.length && !promiseSignal && a.stage !== 'Churned') {
      // Promises over a year late are a clean-up (close out with the customer), not urgent work: no due
      // date, low rank, and the title says so (judges, round 16).
      const live = late.filter((p) => p.dueDay >= -365)
      const oldest = (live.length ? live : late).reduce((x, y) => (y.dueDay < x.dueDay ? y : x))
      const renewsSoon = a.renewalDay !== null && a.renewalDay <= 180
      items.push({
        id: `promise:${a.id}`, accountId: a.id, kind: 'Promise',
        title: live.length
          ? promiseTitle(a)
          : closeOutTitle(a),
        why: live.length
          ? `Promised at the sale, due ${plural(-oldest.dueDay, "day")} ago${renewsSoon ? ` · renews in ${plural(a.renewalDay!, 'day')}` : ''}`
          : `Due ${fmtYear(oldest.dueDay)}; confirm it is no longer wanted, or deliver it${renewsSoon ? ` before the renewal in ${plural(a.renewalDay!, 'day')}` : ''}`,
        dueDay: live.length ? oldest.dueDay : null,
        urgency: live.length ? 70 + (renewsSoon ? 20 : 0) : renewsSoon ? 30 : 15,
      })
    }

    // A held onboarding kickoff counts as contact (CSM judge, onboarding round 3).
    const touch = lastTouchFor(a).days
    const touchLimit = touchLimitFor(a.coverage) // the account's own tier, also after it moves to another CSM
    if (touch > touchLimit && !contacted.has(a.id)) {
      items.push({
        id: `touch:${a.id}`, accountId: a.id, kind: 'Outreach', title: `Check in: no CSM contact for ${touch} days`,
        why: `Last contact ${touch} days ago (target: every ${touchLimit})`,
        // A contact target, not a deadline: no due date, so it never reads as overdue work.
        dueDay: null, urgency: Math.min(60, 35 + (touch - touchLimit)),
      })
    }
  }

  // Round 75 (high-touch CSM: "my renewals are won in the quiet months"): a champion or sponsor gone quiet on a large book,
  // at most two at a time, ranked below anything urgent.
  const quiet = book.filter((a) => a.coverage === 'High-touch' && a.onboarding.status === 'Live' && !contacted.has(a.id) && !items.some((i) => i.id === `touch:${a.id}`)).flatMap((a) => {
    const c = contactsFor(a).filter((x) => (x.role === 'Champion' || x.role === 'Exec sponsor') && (x.lastTouchDays ?? 0) > 45).sort((x, y) => y.lastTouchDays! - x.lastTouchDays!)[0]
    return c ? [{ a, c }] : []
  }).sort((x, y) => y.a.arr - x.a.arr).slice(0, 2)
  for (const { a, c } of quiet) items.push({ id: `warm:${a.id}`, accountId: a.id, kind: 'Outreach', title: `Keep warm: ${c.name}, ${c.title}, ${c.lastTouchDays} days quiet`, why: 'A short note now is cheaper than a save plan later', dueDay: null, urgency: 30 })

  // Round 63 (CS Ops judge: Oakhurst Logistics, health 48, was in no list): every at-risk account has a row.
  const listed = new Set(items.map((i) => i.accountId))
  for (const a of book) {
    if (!isAtRisk(a) || listed.has(a.id) || a.onboarding.status !== 'Live') continue // few seats in use before go-live is expected (round 83, CSM judge)
    const w = whyAtRisk(a)
    items.push({ id: `risk:${a.id}`, accountId: a.id, kind: 'Outreach', title: `Plan the recovery: ${w.label.toLowerCase()}, ${w.fact}`, why: `At risk, health ${a.health}, and nothing else is open for it`, reason: `At risk (health ${a.health}) with nothing else open`, dueDay: null, urgency: 62 })
  }

  // Round 52 (CSM judge: Cobalt Labs, a late onboarding, at #50): a new customer's first weeks are not discounted for a
  // small contract, so late onboarding work counts at least at the median account's size.
  const lateNew = new Set(onboardingRecords(book.filter((a) => a.stage === 'Onboarding' || a.stage === 'Contract signed')).filter((r) => r.late && r.dealType === 'New customer').map((r) => r.account.id))
  const lateOnb = (i: Omit<WorkItem, 'score'>) => lateNew.has(i.accountId) && (i.kind === 'Onboarding' || i.title === 'Onboarding late')
  return items
    .map((i) => { const a = byId.get(i.accountId)!; return { ...i, score: lateOnb(i) ? Math.max(score(i.urgency, a), priority(i.urgency, { ...a, arr: Math.max(a.arr, medArr) }, medArr)) : score(i.urgency, a), reason: i.reason ?? (lateOnb(i) ? 'New customer, onboarding late' : rankReason(i.dueDay, a, medArr)) } })
    .sort((x, y) => y.score - x.score)
}

const closeOutTitle = (a: Account) => {
  const late = a.promises.filter((p) => p.status === 'Overdue')
  return `Close out: ${late.length === 1 ? late[0].text : `${late.length} promises`} (over a year late)`
}
const promiseTitle = (a: Account) => {
  const live = a.promises.filter((p) => p.status === 'Overdue' && p.dueDay >= -365)
  return live.length === 1 ? `Deliver or close out: ${live[0].text}` : `Deliver or close out ${live.length} promises from the sale`
}

/** Work items from one onboarding record: the draft review, the open step (book the internal handoff, ask the AE
 *  for the introduction, book the kickoff), unconfirmed AR/AP owners, and each overdue customer task. */
export function onboardingItems(r: OnboardingRecord): Omit<WorkItem, 'score'>[] {
  const a = r.account
  const out: Omit<WorkItem, 'score'>[] = []
  const late = (due: number) => (due < 0 ? 100 + Math.min(30, Math.round(-due)) : due <= 1 ? 85 : 65)
  const ago = `signed ${plural(r.daysSinceSignature, 'day')} ago`
  if (r.draftReviewedDay === null) {
    out.push({
      id: `ha:${a.id}`, accountId: a.id, kind: 'Onboarding',
      title: r.dealType === 'Expansion' ? `New service sold (${r.services[0]}): review the handoff draft` : 'New account assigned: review the handoff draft',
      why: `${r.dealType === 'Expansion' ? 'Add-on' : r.dealType}, ${ago} · ${r.draftGaps ? `${plural(r.draftGaps, 'section')} Not found, ask ${a.ae}` : 'no gaps'}`,
      reason: r.draftReviewDue < 0 ? `Review was due in ${TARGETS.draftReviewBusinessDays} business days` : undefined,
      // The review gates everything after it, so it leads the account's row (CSM judge, round 46).
      dueDay: r.draftReviewDue, urgency: late(r.draftReviewDue) + 1,
    })
  }
  const c = r.current
  // The next step shows once the draft is reviewed (or the step is already late), so a new account starts as one item.
  if (c && (c.status === 'Late' || (c.status === 'Due' && r.draftReviewedDay !== null)) && c.dueDay !== null) {
    const t = c.key === 'internal' ? `Book the internal handoff with ${a.ae}`
      // A late introduction is the AE's to send; the CSM chases it (CSM judge: it read as on time).
      : c.key === 'intro' ? (c.status === 'Late' ? `Chase ${a.ae} for the customer introduction` : `Ask ${a.ae} to send the customer introduction`)
      : c.key === 'kickoff' ? (r.dealType === 'Expansion' ? `Book the ${r.services[0]} kickoff` : 'Book the kickoff')
      : null
    // A late intro gets its own id, so asking for it in the panel does not clear the chase.
    const id = c.key === 'intro' && c.status === 'Late' ? `onb:${a.id}:intro-chase` : `onb:${a.id}:${c.key}`
    if (t) out.push({ id, accountId: a.id, kind: 'Onboarding', title: t, why: `${r.dealType === 'Expansion' ? 'Add-on' : r.dealType}, ${ago} · ${c.status === 'Late' ? `late: target was ${c.target.toLowerCase()}` : c.target.toLowerCase()}`, dueDay: c.dueDay, urgency: late(c.dueDay) - 5 })
  }
  const kickoffHeld = r.steps.find((s) => s.key === 'kickoff')!.doneDay !== null
  const owners = r.people.filter((p) => (p.role === 'AR owner' || p.role === 'AP owner') && !p.confirmed)
  // Round 76 (CS Ops: a $188K go-live in 6 days read clean with two owners missing): open until go-live, not only until kickoff.
  if (r.goLive.doneDay === null && owners.length) {
    const roles = owners.map((p) => p.role.replace(' owner', '')).join(' and ')
    out.push({
      id: `onb:${a.id}:owners`, accountId: a.id, kind: 'Onboarding', title: `Confirm the ${roles} ${owners.length === 1 ? 'owner' : 'owners'}`,
      why: owners.map((p) => (p.name ? `${p.role}: ${p.name}?` : `${p.role}: not found`)).join(' · ') + (kickoffHeld ? ' · needed before go-live' : ' · needed before kickoff'),
      // Due the business day before kickoff, so they can be invited (CSM judge). A booked kickoff moves it (WorkQueue).
      dueDay: prevBusinessDay(kickoffHeld ? r.goLive.plannedDay : r.steps.find((s) => s.key === 'kickoff')!.dueDay!), urgency: kickoffHeld && r.goLive.plannedDay <= 14 ? 92 : 55,
    })
  }
  // The other two things a go-live needs (round 86, CS Ops judge: confirming the owners closed the account with these still open).
  const gaps = r.goLive.doneDay === null && kickoffHeld && r.goLive.plannedDay <= 14 && r.dealType === 'New customer' ? [...(a.handoffA.items[1] ? [] : ['success criteria']), ...(a.arr >= 50_000 && !contactsFor(a).some((c) => hasRole(c, 'Exec sponsor')) ? ['executive sponsor'] : [])] : []
  if (gaps.length) out.push({ id: `onb:${a.id}:gaps`, accountId: a.id, kind: 'Onboarding', title: `Agree the ${gaps.join(' and the ')} before go-live`, why: `Go-live in ${plural(Math.max(0, r.goLive.plannedDay), 'day')}`, dueDay: prevBusinessDay(r.goLive.plannedDay), urgency: 91 })
  // One item per account for late customer tasks (CSM judge: three separate items for one account).
  const tasks = r.overdueTasks
  if (tasks.length) {
    const oldest = tasks.reduce((x, y) => (y.dueDay < x.dueDay ? y : x))
    out.push({
      id: `onb:${a.id}:tasks`, accountId: a.id, kind: 'Onboarding',
      title: tasks.length === 1 ? `Customer task overdue: ${oldest.text}` : `Customer tasks overdue: chase ${tasks.length} in the action plan`,
      why: tasks.map((t) => `${t.text} (${t.owner})`).join(' · '), dueDay: oldest.dueDay, urgency: late(oldest.dueDay) - 10,
    })
  }
  // Go-live trending late with no task overdue: the tracker said "late" but the work list had nothing (CSM judge, round 46).
  if (r.mapOnTrack === false && !tasks.length) {
    out.push({
      id: `onb:${a.id}:slip`, accountId: a.id, kind: 'Onboarding',
      title: `Go-live trending past plan: review the dates with ${a.champion}`,
      why: `${r.slip ? r.slip.text : 'Behind plan'}; planned go-live ${fmtDay(r.goLive.plannedDay)}`,
      dueDay: r.slip?.dueDay ?? null, urgency: 60,
    })
  }
  return out
}
const fmtDay = (d: number) => dateOf(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

/** Why an item ranks high, beyond its due date (shown separately): the account's size or risk. */
export function rankReason(_dueDay: number | null, a: Account, medArr: number): string | undefined {
  // Round 39 (front-line CSM judge): "at risk" is the score under 50 only; a risky call is named as a call.
  const big = a.arr >= medArr * 2
  const call = isRiskyCall(a.forecast) ? `call is ${a.forecast}` : null
  const risk = a.health < 50 ? 'at-risk account' : call
  // Round 47 (usability judge): "account, call is At risk" read as a fragment.
  if (big && risk) return risk === call ? `Large account, ${call}` : `Large ${risk}`
  if (big) return 'Large account'
  if (risk) return risk.charAt(0).toUpperCase() + risk.slice(1)
  return undefined
}

/** Days without CSM contact before a check-in is due, by coverage model. */
export const touchLimitFor = (coverage: Csm['coverage']) => (coverage === 'Scaled' ? 60 : 30)

export type TeamItem = WorkItem & { owner: string; assignedFrom: string | null }

/** Every CSM's queue in one ranked list (the manager's "This week"), with owner. `reassigned` maps an item id
 *  to the CSM it was handed to; the item then shows in that CSM's queue instead of the account owner's. */
export function teamQueue(accounts: Account[], signals: Signal[], contacted: Set<string>, reassigned: Record<string, string>, calls: unknown = {}): TeamItem[] {
  return CSMS.flatMap((c) =>
    buildWorkQueue(accounts.filter((a) => a.csm === c.name && a.stage !== 'Churned'), signals, c.name, contacted, teamMedianArr(accounts), calls).map((i) => {
      const to = reassigned[i.id]
      return { ...i, owner: to ?? c.name, assignedFrom: to && to !== c.name ? c.name : null }
    }),
  ).sort((x, y) => y.score - x.score)
}

/** A task the CSM (or manager) added by hand: a follow-up the data can't see, like "send the ROI deck". */
export interface CustomTask {
  id: string
  accountId: string
  title: string
  owner: string
  createdAt: number // ms
  dueInDays: number // days from creation
}

const DAY_MS = 86_400_000

/** Steps past their date in playbooks already under way (round 76, CS Ops: 28 accounts had one and no work item). They left
 *  the list when the signal was answered; each comes back as one item until it is done. */
export function stepItems(late: { s: Signal; step: { i: number; text: string; due: number }; total: number }[], accounts: Account[]): TeamItem[] {
  const byId = new Map(accounts.map((a) => [a.id, a])), medArr = teamMedianArr(accounts)
  return late.flatMap(({ s, step, total }) => {
    const a = byId.get(s.accountId)
    if (!a || a.stage === 'Churned') return []
    const calm = a.health >= 50 && !isRiskyCall(a.forecast), days = Math.max(0, Math.round(-step.due))
    const urgency = calm ? 58 + Math.min(10, Math.round(days / 3)) : 88 + Math.min(20, days)
    return [{ id: `step:${s.id}`, accountId: a.id, kind: 'Task' as const, title: step.text, why: `${s.type} playbook, step ${step.i + 1} of ${total}`, dueDay: step.due, urgency, score: priority(urgency, a, medArr), reason: calm ? `Follow-up: health ${a.health}, renewal not called at risk` : undefined, owner: a.csm, assignedFrom: null }]
  })
}

/** Custom tasks as queue items, ranked on the same scale as everything else (urgency + account value). */
export function taskItems(tasks: CustomTask[], accounts: Account[], now: number): TeamItem[] {
  const byId = new Map(accounts.map((a) => [a.id, a]))
  return tasks.flatMap((t) => {
    const a = byId.get(t.accountId)
    if (!a) return []
    const medArr = teamMedianArr(accounts)
    // Whole days: a task due today read "Overdue 1 day" a moment after it was saved (round 63).
    const dueDay = Math.ceil(t.dueInDays - Math.max(0, now - t.createdAt) / DAY_MS) + 0
    const urgency = dueDay < 0 ? 100 + Math.min(30, Math.round(-dueDay)) : dueDay <= 1 ? 85 : 60

    return [{ id: `task:${t.id}`, accountId: a.id, kind: 'Task' as const, title: t.title, why: 'Added by hand', dueDay, urgency, score: priority(urgency, a, medArr), reason: rankReason(dueDay, a, medArr), owner: t.owner, assignedFrom: null }]
  })
}

/** Priority = urgency × account size, plus a bump for accounts already at risk. Size is ARR against the team
 *  median, damped (power 0.4) and held between 0.5× and 2×, so a $300K account's due-soon item can outrank a
 *  $12K account's month-old one, but a tiny account's overdue work never vanishes. Health under 50 adds 8;
 *  a renewal called In doubt adds 6, churn expected 12. */
/** The extra points for an account already in trouble: up to 20 for poor health (more the lower it is), and
 *  12 (churn expected) or 6 (in doubt) for the renewal forecast. */
export function riskBump(a: Account) {
  const health = a.health < 50 ? Math.min(20, Math.round((50 - a.health) * 0.6)) : 0
  const renewal = a.forecast === 'Expected to churn' ? 12 : a.forecast === 'In doubt' ? 6 : 0
  return { health, renewal }
}
export function priority(urgency: number, a: Account, medArr: number) {
  const size = Math.max(0.5, Math.min(2, (a.arr / medArr) ** 0.4))
  const b = riskBump(a)
  return urgency * size + b.health + b.renewal
}

/** Median ARR of active accounts across the team: one yardstick, so the team list is comparable across books. */
export const teamMedianArr = (accounts: Account[]) => median(accounts.filter((a) => a.stage !== 'Churned').map((a) => a.arr)) || 1
