// Move a CSM's whole book to another CSM (user, 2026-12-15: when a CSM leaves). Opened from Book of business.
import { useEffect, useRef, useState } from 'react'
import { ACCOUNTS, CSMS, dateOf, isRiskyCall } from '../data/generate.ts'
import { Segmented } from './ui.tsx'
import { accountRows, useCovers, useWorkItems } from './WorkQueue.tsx'
import * as M from '../data/metrics.ts'
import { fmtMoney, fmtRelDays, plural } from '../format.ts'
import { usePlayedSignals } from './Playbook.tsx'
import { bookOf, moveBook, undoBookMove, useLastBookMove } from './csmMoves.ts'

/** The nearest renewal or notice date, so the person covering sees the pressing ones first. */
const dateFor = (id: string) => { const a = ACCOUNTS.find((x) => x.id === id)!; return a.renewalDay !== null && a.renewalDay <= 120 ? M.nextDeadline(a) : 999 }
function CoverForm() {
  const [covers, setCovers] = useCovers()
  const [from, setFrom] = useState(''), [to, setTo] = useState(''), [days, setDays] = useState(7), [wait, setWait] = useState(0)
  const { open } = useWorkItems(from || 'nobody')
  const [now] = useState(() => Date.now())
  const urgent = from ? accountRows(open.filter((i) => !i.title.startsWith('Close out'))).slice(0, 10).sort((x, y) => dateFor(x.accountId) - dateFor(y.accountId)) : []
  const seg = CSMS.find((c) => c.name === from)?.segment
  const room = (n: string) => { const c = CSMS.find((x) => x.name === n)!; return M.BOOK_BENCHMARK[c.coverage] - bookOf(n).length }
  const others = CSMS.filter((c) => c.name !== from).sort((x, y) => Number(y.segment === seg) - Number(x.segment === seg) || room(y.name) - room(x.name))
  const nextMonday = 8 - (dateOf(0).getUTCDay() || 7)
  const date = (ms: number) => dateOf(Math.round((ms - now) / 86_400_000)).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  return (
    <div className="stack">
      {covers.map((c) => (
        <div key={`${c.from}${c.to}${c.until}`} className="notice" role="status" style={{ margin: 0 }}>{c.to} {c.share ? 'shares' : 'covers'} {c.from}'s {plural(c.accounts.length, c.share ? 'survey follow-up' : 'most urgent account')}{c.start && c.start > now ? ` from ${date(c.start)}` : ''} until {date(c.until)}. What gets done is in each account's Activity. <button type="button" className="link-btn" onClick={() => setCovers((p) => p.filter((x) => x.until !== c.until || x.from !== c.from))}>End now</button></div>
      ))}
      <div className="book-move">
        <label className="select-label">Who is away<select className="select" value={from} onChange={(e) => { setFrom(e.target.value); if (e.target.value === to) setTo('') }}><option value="" disabled>Choose a CSM</option>{CSMS.map((c) => <option key={c.name}>{c.name}</option>)}</select></label>
        <label className="select-label">Who covers<select className="select" value={to} disabled={!from} onChange={(e) => setTo(e.target.value)}><option value="" disabled>Choose a CSM</option>{others.map((c) => <option key={c.name} value={c.name}>{c.name} · {c.segment} · {room(c.name) > 0 ? `room for ${room(c.name)}` : 'full'}</option>)}</select></label>
        <label className="select-label">From<select className="select" value={wait} onChange={(e) => setWait(Number(e.target.value))}>{[[0, 'Today'], [1, 'Tomorrow'], [nextMonday, 'Next Monday']].map(([d, l]) => <option key={l} value={d}>{l}, {date(now + Number(d) * 86_400_000)}</option>)}</select></label>
        <label className="select-label">For<select className="select" value={days} onChange={(e) => setDays(Number(e.target.value))}>{[[3, '3 days'], [7, 'A week'], [14, '2 weeks']].map(([d, l]) => <option key={d} value={d}>{l}, back {date(now + (wait + Number(d)) * 86_400_000)}</option>)}</select></label>
      </div>
      {urgent.length > 0 && <div><strong>What gets covered</strong><ul className="day-rows small">{urgent.map((i) => <li key={i.accountId}>{((a) => <><strong>{a.name}</strong> ({fmtMoney(a.arr)}{a.renewalDay !== null && a.renewalDay <= 120 ? `, ${M.nextDeadline(a) !== a.renewalDay ? `notice deadline ${fmtRelDays(M.nextDeadline(a))}` : `renews ${fmtRelDays(a.renewalDay)}`}` : ''}): {i.title}{a.openP1 ? '. Priority-1 ticket open' : ''}</>)(ACCOUNTS.find((a) => a.id === i.accountId)!)}</li>)}</ul></div>}
      <div><button type="button" className="btn btn-primary" disabled={!from || !to || !urgent.length} onClick={() => { setCovers((p) => [...p, { from, to, start: wait ? Date.now() + wait * 86_400_000 : 0, until: Date.now() + (wait + days) * 86_400_000, accounts: urgent.map((i) => i.accountId) }]); setFrom(''); setTo('') }}>{from && to ? `${to.split(' ')[0]} covers ${plural(urgent.length, 'account')}` : 'Set cover'}</button></div>
      <div className="small muted">Only the most urgent accounts are covered. They stay in {from || 'the CSM'}'s book, and go back by themselves.</div>
    </div>
  )
}

export function BookMove() {
  const [mode, setMode] = useState<'Away' | 'Leaving'>('Away')
  return (
    <div className="stack">
      <Segmented label="What is happening" value={mode} onChange={setMode} options={[{ value: 'Away', label: 'Away for a while' }, { value: 'Leaving', label: 'Leaving for good' }]} />
      {mode === 'Away' ? <CoverForm /> : <BookLeave />}
    </div>
  )
}

function BookLeave() {
  const last = useLastBookMove()
  const signals = usePlayedSignals()
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const done = useRef<HTMLButtonElement>(null)
  const moved = useRef(false)
  // After the move its button is gone: focus goes to Undo.
  useEffect(() => { if (last && moved.current) { moved.current = false; done.current?.focus() } }, [last])
  const book = from ? bookOf(from) : []
  const atRisk = book.filter(M.isAtRisk).sort((x, y) => y.arr - x.arr)
  const shaky = book.filter((a) => isRiskyCall(a.forecast)).sort((x, y) => y.arr - x.arr)
  const renewing = book.filter((a) => a.renewalDay !== null && a.renewalDay <= M.RENEWAL_WINDOW).length
  const soonest = book.filter((a) => a.renewalDay !== null && a.renewalDay >= 0 && a.renewalDay <= M.RENEWAL_WINDOW).sort((x, y) => x.renewalDay! - y.renewalDay!).slice(0, 3)
  const [sure, setSure] = useState(false) // over the benchmark: asked once more
  const target = CSMS.find((c) => c.name === to)
  const ids = new Set(book.map((a) => a.id))
  const open = signals.filter((s) => ids.has(s.accountId) && s.status === 'Open').length
  const after = target ? bookOf(to).length + book.length : 0
  const limit = target ? M.BOOK_BENCHMARK[target.coverage] : 0
  const segment = CSMS.find((c) => c.name === from)?.segment
  const others = CSMS.filter((c) => c.name !== from).sort((x, y) => Number(y.segment === segment) - Number(x.segment === segment))
  const option = (name: string, seg: string) => <option key={name} value={name}>{name} · {seg} · {plural(bookOf(name).length, 'account')}</option>
  const go = () => { moved.current = true; moveBook(from, to); setFrom(''); setTo(''); setSure(false) }
  return (
    <div className="stack">
      {last && (
        <div className="notice" role="status" style={{ margin: 0 }}>
          Moved {plural(last.accounts.length, 'account')} from {last.from} to {last.to}. <button ref={done} type="button" className="link-btn" onClick={undoBookMove}>Undo</button>
        </div>
      )}
      <div className="book-move">
        <label className="select-label">CSM who is leaving
          <select className="select" value={from} onChange={(e) => { setSure(false); setFrom(e.target.value); if (e.target.value === to) setTo('') }}>
            <option value="" disabled>Choose a CSM</option>
            {CSMS.filter((c) => bookOf(c.name).length > 0).map((c) => option(c.name, c.segment))}
          </select>
        </label>
        <label className="select-label">CSM who takes over
          <select className="select" value={to} disabled={!from} onChange={(e) => { setSure(false); setTo(e.target.value) }}>
            <option value="" disabled>Choose a CSM</option>
            {others.map((c) => option(c.name, c.segment))}
          </select>
        </label>
      </div>
      {from && (
        <div>
          <strong>What moves</strong>
          <div>{plural(book.length, 'account')} · {fmtMoney(M.totalArr(book))} ARR · {plural(open, 'unanswered signal')}</div>
          {(atRisk.length > 0 || renewing > 0) && <div>{atRisk.length} at risk{atRisk.length ? ` (${atRisk.slice(0, 3).map((a) => a.name).join(', ')}${atRisk.length > 3 ? `, and ${atRisk.length - 3} more` : ''})` : ''} · {renewing} renewing in {M.RENEWAL_WINDOW} days</div>}
          {shaky.length > 0 && <div>Forecast in doubt or expected to churn: {shaky.slice(0, 3).map((a) => `${a.name} (${fmtMoney(a.arr)})`).join(', ')}{shaky.length > 3 ? `, and ${shaky.length - 3} more` : ''}</div>}
          {soonest.length > 0 && <div>Soonest renewals: {soonest.map((a) => `${a.name} (${fmtRelDays(a.renewalDay!)})`).join(', ')}</div>}
          <div className="small muted">Their work items, next steps and open handoffs move too. Past meetings and churned accounts stay under {from}.</div>
        </div>
      )}
      {target && (
        <div className={after > limit ? 'warn-text' : undefined}>
          {segment && target.segment !== segment && <div className="warn-text">{to} covers {target.segment}; {from}'s accounts are {segment}.</div>}
          {to} would have {plural(after, 'account')}. {after > limit ? `That is over the benchmark of ${limit} for ${target.coverage.toLowerCase()} coverage.` : `The benchmark for ${target.coverage.toLowerCase()} coverage is ${limit}.`}
        </div>
      )}
      <div>
        {sure && from && to ? (
          <div className="book-sure">
            <span>{to} would hold {after} accounts, over the benchmark of {limit}. Move them anyway?</span>
            <button type="button" className="btn btn-primary" autoFocus onClick={go}>Yes, move {book.length}</button>
            <button type="button" className="btn" onClick={() => setSure(false)}>Cancel</button>
          </div>
        ) : (
          <button type="button" className="btn btn-primary" disabled={!from || !to || !book.length} onClick={() => (after > limit ? setSure(true) : go())}>
            {from && to ? `Move ${plural(book.length, 'account')} to ${to}` : 'Move accounts'}
          </button>
        )}
      </div>
      <div className="small muted">In this demo the move is saved in this browser. To move a single account, open it and change its CSM.</div>
    </div>
  )
}
