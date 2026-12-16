// The manager's two-minute brief before a 1:1 (round 75), and the Copy button it shares with the list summaries.
import { useCovers } from './covers.ts'
import { useState } from 'react'
import { ACCOUNTS, CSMS, isRiskyCall, type Account } from '../data/generate.ts'
import * as M from '../data/metrics.ts'
import { fmtMoney, fmtRelDays, plural } from '../format.ts'
import { readLocal, useLocalVersion } from '../localState.ts'
import { useAppState } from '../state.tsx'
import { overdueInvoices } from '../data/invoices.ts'
import { agreements, managerNeeds, noPlanText } from './managerList.ts'
import { dueWords } from './NextStep.tsx'
import { whyAtRisk } from '../data/riskReason.ts'
import { openStepsOf, lateStepOf, usePlayedSignals } from './Playbook.tsx'
import { MANAGER, dueIn, openSteps, ownSteps, planFor, type LogNote, type PlanStep } from './plan.ts'
import { Pill } from './ui.tsx'

/** This week, from the accounts' own record: how many were worked, and which planned steps are late. */
function weekOf(accounts: Account[]) {
  const from = Date.now() - 7 * 86_400_000
  return {
    done: accounts.filter((a) => readLocal<LogNote[]>(`notes:${a.id}`, []).some((n) => n.at >= from && !n.text.startsWith('CSM changed'))),
    late: accounts.flatMap((a) => openSteps(planFor(a.id)).filter((s) => (dueIn(s) ?? 0) < 0)),
  }
}

const asText = (title: string, parts: [string, string[]][]) => [title, ...parts.filter(([, xs]) => xs.length).map(([t, xs]) => `\n${t}\n${xs.map((x) => `- ${x}`).join('\n')}`)].join('\n')

async function copyText(text: string) { try { await navigator.clipboard.writeText(text); return true } catch { return false } }
export function CopyButton({ text, label }: { text: () => string; label: string }) {
  const [state, setState] = useState<'' | 'ok' | 'no'>('')
  return <>
    <button type="button" className="btn btn-primary" onClick={async () => setState((await copyText(text())) ? 'ok' : 'no')}>{state === 'ok' ? 'Copied' : label}</button>
    {state === 'no' && <textarea className="input" readOnly rows={8} aria-label="Select and copy" value={text()} ref={(e) => e?.select()} />}
  </>
}
/** Before a 1:1: what to praise, what slipped, the accounts to discuss, and what was agreed last time. */
export function OneOnOne({ csmName, self = false }: { csmName: string; self?: boolean /* the CSM reading their own */ }) {
  useLocalVersion()
  const { accounts, openAccount, setFilters, closeDrawer } = useAppState()
  const signals = usePlayedSignals()
  const book = M.activeAccounts(accounts).filter((a) => a.csm === csmName)
  const ids = new Set(book.map((a) => a.id))
  const mine = signals.filter((s) => ids.has(s.accountId))
  const needs = managerNeeds(book, signals, planFor, Math.min(100_000, 2 * M.median(book.map((a) => a.arr)))) // big for this book
  const callOf = (a: Account) => (isRiskyCall(a.forecast) && a.renewalDay !== null && a.renewalDay <= 180 ? `Called ${a.forecast}, ${ownSteps(planFor(a.id)).length ? 'plan under way' : noPlanText(a, signals)}. ` : '')
  const owes = (a: Account) => { const x = overdueInvoices([a]).sort((p, q) => q.daysPastDue - p.daysPastDue)[0]; return x && x.daysPastDue > 30 ? `, invoice ${plural(x.daysPastDue, 'day')} late` : '' }
  const open = (a: Account) => { const xs = [a.openP1 ? 'priority-1 ticket' : '', ...mine.filter((s) => s.accountId === a.id && s.status === 'Open' && s.dueDay < 0).sort((p, q) => p.dueDay - q.dueDay).slice(0, 2).map((s) => `${s.action.toLowerCase()} ${plural(Math.max(1, Math.round(-s.dueDay)), 'day')} late`), ...mine.filter((s) => s.accountId === a.id && s.status === 'Responded').flatMap((s) => { const l = lateStepOf(s, readLocal<Parameters<typeof lateStepOf>[1]>('playbooks', {})); return l ? [`${s.action.toLowerCase()}, step ${l.i + 1}, ${plural(Math.max(1, Math.round(-l.due)), 'day')} late`] : [] }).slice(0, 1)].filter(Boolean); return xs.length ? `. Also open: ${xs.join(', ')}` : '' }
  const dates = (a: Account) => { const n = M.noticeDayOf(a); return a.renewalDay === null ? '' : `${n !== null && n >= 0 ? `, notice deadline ${fmtRelDays(n)}` : ''}, ${M.lockedIn(a) ? 'renews by contract' : 'renews'} ${fmtRelDays(a.renewalDay)}` }
  const bare = (a: Account) => ({ a, why: `${callOf(a)}Health ${a.health}${M.healthChange4w(a) <= -5 ? `, down ${-M.healthChange4w(a)} in 4 weeks` : ''}${dates(a)}${M.isAtRisk(a) ? `. Main reason: ${whyAtRisk(a).label.toLowerCase()}, ${whyAtRisk(a).fact}` : ''}${open(a)}` })
  const [covers, setCovers] = useCovers()
  const coversFor = covers.filter((c) => !c.share && c.to === csmName)
  // Accounts they cover this week are theirs to discuss too (round 87, Head of CS).
  const covered = coversFor.filter((c) => !c.share).flatMap((c) => managerNeeds(M.activeAccounts(ACCOUNTS).filter((a) => c.accounts.includes(a.id)), signals, planFor).slice(0, 3).map((x) => ({ a: x.a, why: `Covering for ${c.from.split(' ')[0]}: ${x.why}` })))
  const reads = readLocal<Record<string, { read: string; at: number }>>('csm-read', {})
  // Doubtful or contested renewals in the window, and accounts whose CSM reads them worse than the score does (round 80).
  const doubtful = book.filter((a) => a.renewalDay !== null && a.renewalDay <= 120 && (isRiskyCall(a.forecast) || (a.seatReductionRequested && !!a.forecast))).sort((x, y) => y.arr - x.arr).slice(0, 4).map((a) => ({ a, why: a.seatReductionRequested && !isRiskyCall(a.forecast) ? `Asked to cut seats (${a.activeSeats} of ${a.seats} in use), called ${M.callText(a)}${dates(a)}` : `Called ${a.forecast}${dates(a)}, ${ownSteps(planFor(a.id)).length ? 'plan under way' : noPlanText(a, signals)}` }))
  // A large renewal within a month is worth a minute even when it is called safe (round 85, Head of CS).
  const near = book.filter((a) => a.arr >= 100_000 && a.renewalDay !== null && a.renewalDay >= 0 && a.renewalDay <= 30).map((a) => ({ a, why: `Called ${M.callText(a) ?? 'nothing yet'}, health ${a.health}${dates(a)}` }))
  const read = book.filter((a) => (reads[a.id]?.read === 'At risk' && a.health >= 50) || (reads[a.id]?.read === 'Concerned' && a.health >= 70)).sort((x, y) => y.arr - x.arr).map((a) => ({ a, why: `${csmName.split(' ')[0]} reads it as ${reads[a.id].read.toLowerCase()}, the score says ${a.health}${dates(a)}` }))
  // Round 76 (Head of CS): the accounts in Largest accounts at risk are always here, whatever else is.
  const largest = M.activeAccounts(ACCOUNTS).filter(M.isAtRisk).sort((x, y) => y.arr - x.arr).slice(0, 5).filter((a) => a.csm === csmName)
  const deadline = (a: Account) => (a.renewalDay === null || a.renewalDay > 180 ? 999 : M.nextDeadline(a))
  const atRisk = book.filter(M.isAtRisk).sort((x, y) => y.arr - x.arr)
  const discuss = [...largest.map((a) => needs.find((x) => x.a.id === a.id) ?? bare(a)), ...needs, ...read, ...doubtful, ...near, ...atRisk.map(bare)].filter((x, i, xs) => xs.findIndex((y) => y.a.id === x.a.id) === i).slice(0, 6)
    .concat(covered.filter((c) => !needs.some((n) => n.a.id === c.a.id)))
    .map((x) => ({ a: x.a, why: `${/^(Your step|Plan slipped)/.test(x.why) && isRiskyCall(x.a.forecast) ? `Called ${x.a.forecast}${dates(x.a)}. ` : ''}${x.why}${M.forecastConflict(x.a) && !/alled/.test(x.why) ? `, called ${M.callText(x.a)}` : ''}${M.isAtRisk(x.a) && !/ealth/.test(x.why) ? `, health ${x.a.health}` : ''}${/invoice/.test(x.why) ? '' : owes(x.a)}${/^(Your step|Plan slipped)/.test(x.why) ? open(x.a) : ''}` }))
    .sort((x, y) => deadline(x.a) - deadline(y.a) || y.a.arr - x.a.arr) // soonest deadline first (round 76, Head of CS)
  const up = book.filter((a) => M.healthChange4w(a) >= 5 && !needs.some((x) => x.a.id === a.id)).sort((x, y) => y.arr - x.arr)
  const down = book.filter(M.isHealthDrop).sort((x, y) => y.arr - x.arr)
  const kept = accounts.filter((a) => a.csm === csmName).flatMap((a) => a.renewals.filter((r) => r.day >= -30 && (r.outcome === 'Renewed' || r.outcome === 'Expanded')).map((r) => ({ a, r })))
  const gone = accounts.filter((a) => a.csm === csmName).flatMap((a) => a.renewals.filter((r) => r.day >= -30 && r.day <= 0 && (r.outcome === 'Churned' || r.outcome === 'Downsold')).map((r) => ({ a, r, lost: r.arrBefore - r.arrAfter }))).sort((x, y) => y.lost - x.lost)
  const lost12 = accounts.filter((a) => a.csm === csmName && a.arrHistory[12] > a.arrHistory[24]).map((a) => ({ a, lost: a.arrHistory[12] - a.arrHistory[24] })).sort((x, y) => y.lost - x.lost)
  const saved = mine.filter((s) => s.status === 'Saved' && (s.respondedDay ?? -999) >= -30)
  const week = weekOf(book)
  const onTime = M.checkpointOnTime(book), kr = M.retentionAt(accounts.filter((a) => a.csm === csmName), 24)
  const well = [
    ...(kr.nrr >= 1.05 ? [`NRR ${M.fmtPct(kr.nrr, 1)} over 12 months: the book grew after every loss`] : []),
    ...(kr.grr >= 0.95 ? [`GRR ${M.fmtPct(kr.grr, 1)} over 12 months (target 90%)`] : []),
    ...(Number.isFinite(onTime) && onTime >= 0.85 ? [`${Math.round(onTime * 100)}% of renewal checkpoints on time (target 70%)`] : []),
    ...(up.length ? [`Health is up on ${plural(up.length, 'account')}: ${up.slice(0, 2).map((a) => `${a.name} (+${M.healthChange4w(a)})`).join(', ')}${up.length > 2 ? `, and ${up.length - 2} more` : ''}`] : []),
    ...(kept.length && kept.length >= 0.9 * (kept.length + gone.length) ? [`Kept ${kept.length} of ${plural(kept.length + gone.length, 'renewal')} in 30 days: ${kept.slice(0, 2).map((x) => `${x.a.name} (${x.r.outcome.toLowerCase()})`).join(', ')}${kept.length > 2 ? `, and ${kept.length - 2} more` : ''}`] : []),
    ...(saved.length ? [`Closed ${plural(saved.length, 'risk')} as saved in 30 days`] : []),
    ...(week.done.length ? [`Worked ${plural(week.done.length, 'account')} this week`] : []),
  ]
  const late = mine.filter(M.isOverdue).sort((x, y) => x.dueDay - y.dueDay)
  const byType = [...late.reduce((m, s) => m.set(s.type, (m.get(s.type) ?? 0) + 1), new Map<string, number>())].sort((x, y) => y[1] - x[1])[0]
  const plays = readLocal<Parameters<typeof lateStepOf>[1]>('playbooks', {}), slow = mine.filter((s) => s.status === 'Responded' && lateStepOf(s, plays)).length
  const ofLate = (id: string) => { const a = book.find((x) => x.id === id)!; return `${a.name}, ${fmtMoney(a.arr)}` }
  const slipping = [
    ...(gone.length ? [`Renewed ${kept.length + gone.filter((x) => x.r.outcome !== 'Churned').length} of ${kept.length + gone.length} in 30 days${gone.some((x) => x.r.outcome !== 'Churned') ? `, ${gone.filter((x) => x.r.outcome !== 'Churned').length} smaller` : ''}; ${fmtMoney(M.sum(gone.map((x) => x.lost)))} less ARR: ${gone.slice(0, 3).map((x) => `${x.a.name} (${x.r.outcome === 'Churned' ? 'left' : 'renewed smaller'}, ${fmtMoney(x.lost)})`).join(', ')}${gone.length > 3 ? `, and ${gone.length - 3} more` : ''}`] : []),
    ...(late.length ? [`${plural(late.length, 'risk signal')} past deadline, the oldest ${plural(Math.round(-late[0].dueDay), 'day')} (${ofLate(late[0].accountId)})${byType && late.length > 2 ? `; ${byType[1]} are ${byType[0].toLowerCase()}s` : ''}`] : []),
    ...(byType && byType[0] === 'Detractor' && byType[1] >= 5 ? [`→ ${byType[1] >= late.length * 0.8 ? 'One cause' : `${byType[1]} of the ${late.length} share one cause`}: agree how to clear the survey follow-ups together, or share some with a CSM who has room`] : []),
    ...(down.length ? [`Health fell 10 or more points on ${plural(down.length, 'account')}: ${down.slice(0, 2).map((a) => `${a.name} (−${-M.healthChange4w(a)})`).join(', ')}${down.length > 2 ? `, and ${down.length - 2} more` : ''}`] : []),
    ...(atRisk.length ? [((idle) => `${plural(atRisk.length, 'account')} at risk (${fmtMoney(M.totalArr(atRisk))})${idle.length ? `, ${idle.length} with no playbook started: ${idle.slice(0, 3).map((a) => a.name).join(', ')}${idle.length > 3 ? `, and ${idle.length - 3} more` : ''}` : ''}`)(atRisk.filter((a) => a.onboarding.status === 'Live' && !mine.some((s) => s.accountId === a.id && s.status === 'Responded') && !ownSteps(planFor(a.id)).length))] : []),
    ...((xs) => { const bad = xs.filter((a) => M.forecastConflict(a)); return bad.length >= 2 && bad.length >= xs.length / 2 ? [`${bad.length} of ${xs.length} renewal calls in the next 120 days conflict with the facts (${fmtMoney(M.totalArr(bad))})`] : [] })(book.filter((a) => a.forecast && a.renewalDay !== null && a.renewalDay >= 0 && a.renewalDay <= 120)),
    ...(slow ? [`${plural(slow, 'playbook')} under way with a late step`] : []),
    ...(kr.grr < 0.9 ? [`GRR ${M.fmtPct(kr.grr, 1)} over 12 months (target 90%), ${((top, all) => `${M.sum(top.map((x) => x.lost)) >= all / 2 ? 'most of it' : `${fmtMoney(all)} lost across ${plural(lost12.length, 'account')}, the largest`} ${top.map((x) => `${x.a.name} (${fmtMoney(x.lost)})`).join(', ')}`)(lost12.slice(0, 3), M.sum(lost12.map((x) => x.lost)))}`] : []),
    ...(Number.isFinite(onTime) && onTime < 0.7 ? [`${Math.round(onTime * 100)}% of renewal checkpoints on time (target 70%)`] : []),
    ...(week.late.length ? [`${plural(week.late.length, 'planned step')} late`] : []),
  ]
  const agreed = agreements([...book, ...M.activeAccounts(ACCOUNTS).filter((a) => coversFor.some((c) => c.accounts.includes(a.id)))], planFor)
  const fromManager = self ? book.flatMap((a) => openSteps(planFor(a.id)).filter((s) => s.owner === MANAGER).map((s) => ({ a, s }))).concat(mine.filter((s) => s.status === 'Responded').flatMap((s) => openStepsOf(s, readLocal<Parameters<typeof openStepsOf>[1]>('playbooks', {})).filter((x) => x.owner === 'CS manager' && x.due <= 14).slice(0, 1).map((x) => ({ a: book.find((b) => b.id === s.accountId)!, s: { id: `${s.id}-${x.i}`, text: x.text, owner: MANAGER, at: Date.now(), due: Math.ceil(x.due) } })))) : [] // playbook steps that are the manager's (round 88, CSM judge)
  // Who could take some of the survey follow-ups: the most room, and nobody who is away.
  const shared = covers.find((c) => c.share && c.from === csmName)
  const room = (n: string) => { const x = CSMS.find((y) => y.name === n)!; return M.BOOK_BENCHMARK[x.coverage] - M.activeAccounts(ACCOUNTS).filter((a) => a.csm === n).length - covers.filter((c) => c.to === n).reduce((t, c) => t + c.accounts.length, 0) }
  const helper = CSMS.filter((x) => x.name !== csmName && !covers.some((c) => !c.share && c.from === x.name)).sort((x, y) => room(y.name) - room(x.name))[0]
  const lend = [...new Map(late.filter((s) => s.type === 'Detractor').map((s) => [s.accountId, book.find((a) => a.id === s.accountId)!])).values()].filter((a) => a && a.health >= 50 && !isRiskyCall(a.forecast) && (a.renewalDay === null || a.renewalDay > 30)).slice(0, Math.min(15, helper ? room(helper.name) : 0))
  const c = CSMS.find((x) => x.name === csmName)
  const status = (s: PlanStep, due: number | null) => (s.doneAt ? `done${s.result ? `: ${s.result}` : ''}` : s.ask ? `waiting for an answer, ${dueWords(due)}` : dueWords(due))
  const list = (xs: string[], none: string) => (xs.length ? <ul className="day-rows">{xs.map((x) => <li key={x}>{x}</li>)}</ul> : <p className="small muted" style={{ margin: 0 }}>{none}</p>)
  const awayNow = covers.find((c) => !c.share && c.from === csmName)
  return (
    <div className="stack">
      {coversFor.map((c) => <div key={c.from} className="saved-line">Covering {plural(c.accounts.length, 'account')} for {c.from} while they are away.</div>)}
      {awayNow && <div className="saved-line">{csmName.split(' ')[0]} is away; {awayNow.to} covers {plural(awayNow.accounts.length, 'account')}.</div>}
      <section>
        <h3 className="flow-title">{self ? 'Likely to come up' : 'Discuss'}</h3>
        {discuss.length ? <ul className="day-rows">{discuss.map((x) => <li key={x.a.id}><button type="button" className="link-btn" onClick={() => openAccount(x.a.id, `1:1 with ${csmName}: ${x.why}`)}>{x.a.name}</button> <span>{fmtMoney(x.a.arr)} · {self ? x.why.replace(/^Your step/, `${MANAGER.split(' ')[0]}'s step`) : x.why}</span></li>)}</ul> : <p className="small muted" style={{ margin: 0 }}>No account needs you right now.</p>}
      </section>
      <section><h3 className="flow-title">Going well</h3>{list(well, 'Nothing stands out in the last 30 days.')}</section>
      <section><h3 className="flow-title">Slipping</h3>{list(slipping, 'Nothing is past its deadline.')}
        {!self && (shared ? <div className="saved-line" role="status">{shared.to} shares {shared.accounts.length} of these for two weeks. The accounts stay with {csmName.split(' ')[0]}. <button type="button" className="link-btn" onClick={() => setCovers((p) => p.filter((c) => c !== shared))}>Undo</button></div>
          : byType?.[0] === 'Detractor' && lend.length >= 5 && helper && (
            <div className="share">
              <button type="button" className="btn" onClick={() => setCovers((p) => [...p, { from: csmName, to: helper.name, until: Date.now() + 14 * 86_400_000, accounts: lend.map((a) => a.id), share: true }])}>Share {lend.length} with {helper.name.split(' ')[0]}</button>
              <details className="small muted"><summary>{helper.name} has room for {room(helper.name)}. See which {lend.length}</summary>{lend.map((a) => a.name).join(', ')}. Only the survey follow-ups, for two weeks; no renewal within 30 days.</details>
            </div>
          ))}
      </section>
      <section>
        <h3 className="flow-title">Agreed steps</h3>
        {agreed.length ? <ul className="day-rows">{agreed.map(({ a, s, due }) => <li key={s.id}><button type="button" className="link-btn" onClick={() => openAccount(a.id)}>{a.name}</button> <span>{s.text}{s.owner !== a.csm ? <span className="muted"> ({s.owner})</span> : null}</span> <Pill tone={s.doneAt ? 'good' : (due ?? 0) < 0 ? 'warning' : 'neutral'} dot={false}>{status(s, due)}</Pill></li>)}</ul> : <p className="small muted" style={{ margin: 0 }}>Nothing yet. Open an account above and add a step: it comes back here next time.</p>}
      </section>
      {self && <section><h3 className="flow-title">You need from {MANAGER.split(' ')[0]}</h3>{fromManager.length ? <ul className="day-rows">{fromManager.map(({ a, s }) => <li key={s.id}><button type="button" className="link-btn" onClick={() => openAccount(a.id)}>{a.name}</button> <span>{s.text}, {dueWords(dueIn(s))}</span></li>)}</ul> : <p className="small muted" style={{ margin: 0 }}>Nothing. A plan step with {MANAGER.split(' ')[0]} as the owner shows here.</p>}</section>}
      <div className="plan-actions">
        <CopyButton label="Copy this brief" text={() => asText(`1:1 with ${csmName}`, [['Discuss', discuss.map((x) => `${x.a.name} (${fmtMoney(x.a.arr)}): ${x.why}`)], ['Going well', well], ['Slipping', slipping], ['Agreed steps', agreed.map(({ a, s, due }) => `${a.name}: ${s.text}, ${status(s, due)}`)]])} />
        {!self && <button type="button" className="btn" onClick={() => { closeDrawer(); setFilters({ persona: 'csm', csm: csmName }) }}>Open {csmName.split(' ')[0]}'s book</button>}
      </div>
      {c && !self && <div className="small muted">{plural(book.length, 'account')} · {fmtMoney(M.totalArr(book))} ARR · {c.coverage.toLowerCase()} coverage. Steps {MANAGER} adds on an account are kept as agreed.</div>}
    </div>
  )
}
