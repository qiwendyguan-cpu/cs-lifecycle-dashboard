// Move a CSM's whole book to another CSM (user, 2026-12-15: when a CSM leaves). Opened from Book of business.
import { useEffect, useRef, useState } from 'react'
import { CSMS, isRiskyCall } from '../data/generate.ts'
import * as M from '../data/metrics.ts'
import { fmtMoney, fmtRelDays, plural } from '../format.ts'
import { usePlayedSignals } from './Playbook.tsx'
import { bookOf, moveBook, undoBookMove, useLastBookMove } from './csmMoves.ts'

export function BookMove() {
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
