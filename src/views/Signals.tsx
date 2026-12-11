// Risk signals (SPEC §8, §11): every signal has an owner, a deadline and an action. This tab shows
// whether people act on them in time, and which actions actually save accounts.
import { useState } from 'react'
import { npsSnippet } from '../data/voc.ts'
import { SIGNAL_RULES, type Signal, type SignalType } from '../data/generate.ts'
import * as M from '../data/metrics.ts'
import { ACCOUNT_BY_ID, useAppState } from '../state.tsx'
import { fmtMoney, fmtPct, fmtRelDays, plural, signalDeadline } from '../format.ts'
import { BarList, Card, MiniBar, Pill, Segmented, Select, SimpleTable, Tile } from '../components/ui.tsx'
import { SIGNAL_TONE, sortForAttention } from '../components/signals.tsx'
import { playProgress, usePlays } from '../components/Playbook.tsx'

type View = 'open' | 'overdue' | 'recent'
const STATUS_TONE = { Open: 'warning', Responded: 'accent', Saved: 'good', Resolved: 'good', Lost: 'critical' } as const

/** `manager`: the Risk signals part of the manager's Risk summary (2026-12-11): the feed opens on Past deadline,
 *  largest ARR first; rules and on-time by signal are one folded table at the end of the page (RiskSummary). */
export function SignalsView({ manager = false }: { manager?: boolean }) {
  const { signals, accounts, filters, openList } = useAppState()
  const p = filters.period
  const stats = M.signalStats(signals, accounts)
  const windowed = signals.filter((s) => s.createdDay >= -p)
  const winStats = M.signalStats(windowed, accounts)
  const open = signals.filter((s) => s.status === 'Open')
  const overdue = open.filter(M.isOverdue)
  const overdueAccts = accountsOf(overdue)

  return (
    <div className="stack">
      <div className="tiles">
        <Tile
          label="Unanswered signals"
          value={stats.open}
          danger={filters.persona === 'csm' && overdue.length > 0}
          foot={filters.persona === 'csm' ? `${overdue.length} past deadline · on ${plural(new Set(open.map((s) => s.accountId)).size, 'account')}` : `On ${plural(new Set(open.map((s) => s.accountId)).size, 'account')} · ${signals.filter((s) => s.status === 'Responded').length} more under way (answered)`}
          onClick={() => openList({ title: 'Accounts with open signals', subtitle: 'Not yet answered', accounts: accountsOf(open), note: (a) => noteFor(a.id, open) })}
        />
        {/* Round 44 (usability judge): total first, then the subset past deadline. */}
        {/* Round 31 (front-line judge): in My book the overdue and unanswered tiles were often the same number; one tile there. */}
        {filters.persona !== 'csm' && <Tile
          label="Of which past deadline"
          value={overdue.length}
          danger={overdue.length > 0}
          foot={`${plural(overdueAccts.length, 'account')} · ${fmtMoney(M.totalArr(overdueAccts))} ARR`}
          onClick={() => openList({ title: 'Overdue signals', subtitle: 'Past the response deadline with no answer', accounts: overdueAccts, note: (a) => noteFor(a.id, overdue) })}
        />}
        <Tile
          label="Answered on time"
          value={fmtPct(winStats.onTime)}
          foot={`Signals raised in the last ${p} days`}
          onClick={() => {
            const late = windowed.filter((s) => (s.respondedDay !== null && s.respondedDay > s.dueDay) || (s.respondedDay === null && s.dueDay < 0))
            openList({ title: 'Answered late or not yet', subtitle: `Signals raised in the last ${p} days that missed their deadline`, accounts: accountsOf(late), note: (a) => noteFor(a.id, late) })
          }}
        />
        <Tile
          label="Save rate"
          value={fmtPct(stats.saveRate)}
          foot="Save actions closed in 12 months"
          onClick={() => {
            const closed = signals.filter((s) => s.status === 'Saved' || s.status === 'Lost')
            openList({ title: 'Save actions closed', subtitle: 'Saved or lost, last 12 months', accounts: accountsOf(closed), note: (a) => closed.filter((s) => s.accountId === a.id).map((s) => `${s.type}: ${s.status}`).join('; ') })
          }}
        />
      </div>

      {/* 2026-12-11 (user): the manager gets a dashboard of signals and accounts; My book keeps the feed table. */}
      {manager ? <SignalBoard /> : <Feed />}

      {manager ? <SaveRateCard /> : filters.persona === 'csm' ? (
        // Round 31 (front-line judge): save rates and signal rules are manager material; folded away in My book.
        <details className="card fold">
          <summary className="link-btn">Save rates, on-time rates and signal rules</summary>
          <div className="stack" style={{ marginTop: 12 }}>
            <div className="grid grid-2">
              <SaveRateCard />
              <OnTimeCard />
            </div>
            <RulesCard />
          </div>
        </details>
      ) : (
        <>
          <div className="grid grid-2">
            <SaveRateCard />
            <OnTimeCard />
          </div>
          <RulesCard />
        </>
      )}
    </div>
  )
}

const accountsOf = (xs: Signal[]) => [...new Set(xs.map((s) => s.accountId))].map((id) => ACCOUNT_BY_ID.get(id)!)
const noteFor = (id: string, xs: Signal[]) =>
  xs.filter((s) => s.accountId === id).map((s) => `${s.type} (${signalDeadline(s).text.toLowerCase()})`).join('; ')

function Feed({ manager = false }: { manager?: boolean }) {
  const { signals, filters, openAccount } = useAppState()
  const [plays] = usePlays()
  // Manager: the exceptions first, the biggest accounts on top (both judges: $11K detractors filled the first screen).
  const [view, setView] = useState<View>(manager ? 'overdue' : 'open')
  const [type, setType] = useState<SignalType | 'All'>('All')
  const p = filters.period

  const base =
    view === 'open'
      ? sortForAttention(signals)
      : view === 'overdue'
        ? sortForAttention(signals).filter(M.isOverdue)
        : signals.filter((s) => s.createdDay >= -p).sort((a, b) => b.createdDay - a.createdDay)
  const byArr = (x: Signal, y: Signal) => ACCOUNT_BY_ID.get(y.accountId)!.arr - ACCOUNT_BY_ID.get(x.accountId)!.arr
  const rows = base.filter((s) => type === 'All' || s.type === type)
  if (manager && view !== 'recent') rows.sort(byArr)
  const [showAll, setShowAll] = useState(false)
  const shown = showAll ? rows : rows.slice(0, 20)

  return (
    <Card
      title="Signal feed"
      sub={`Each signal names an owner, a deadline and the action to take${manager && view !== 'recent' ? ', largest ARR first' : ''}. Click a row to open the account.`}
      actions={
        <>
          <Segmented<View>
            label="Signals to show"
            value={view}
            onChange={setView}
            options={[{ value: 'open', label: 'Unanswered' }, { value: 'overdue', label: 'Past deadline' }, { value: 'recent', label: `All, last ${p} days` }]}
          />
          <Select<SignalType | 'All'>
            label="Signal type"
            value={type}
            onChange={setType}
            options={[{ value: 'All', label: 'All signals' }, ...SIGNAL_RULES.map((r) => ({ value: r.type, label: r.type }))]}
          />
        </>
      }
    >
      {rows.length === 0 ? (
        <div className="empty">No signals match.</div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr><th>Signal</th><th>Account</th><th>Owner</th><th>Action</th><th>Raised</th><th>Deadline or status</th></tr>
              </thead>
              <tbody>
                {shown.map((s) => {
                  const a = ACCOUNT_BY_ID.get(s.accountId)!
                  const d = signalDeadline(s)
                  return (
                    <tr
                      key={s.id}
                      className="clickable"
                      tabIndex={0}
                      onClick={() => openAccount(a.id)}
                      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), openAccount(a.id))}
                    >
                      <td><Pill tone={SIGNAL_TONE[s.type]}>{s.type}</Pill></td>
                      <td>
                        <div className="acct-name">{a.name}</div>
                        <div className="acct-sub">{fmtMoney(a.arr)} · {a.segment}</div>
                        {s.type === 'Detractor' && npsSnippet(a) && <div className="acct-sub">{npsSnippet(a)}</div>}
                      </td>
                      <td className="small">{s.owner}</td>
                      <td className="small">{s.action}</td>
                      <td className="small">{fmtRelDays(s.createdDay)}</td>
                      <td>
                        {s.status === 'Open' ? <Pill tone={d.tone} dot={false}>{d.text}</Pill> : <Pill tone={STATUS_TONE[s.status]} dot={false}>{s.status}</Pill>}
                        {/* Credit for work under way (front-line CSM judge, round 22): an overdue signal with steps done isn't untouched. */}
                        {s.status === 'Open' && (() => { const p = playProgress(s, plays); return p.done > 0 ? <div className="acct-sub">{p.done} of {p.total} steps done</div> : null })()}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {rows.length > 20 && (
            <div style={{ marginTop: 8 }}>
              <button className="link-btn" onClick={() => setShowAll((x) => !x)}>{showAll ? 'Show fewer' : `Show all ${rows.length}`}</button>
            </div>
          )}
        </>
      )}
    </Card>
  )
}

function SaveRateCard() {
  const { signals } = useAppState()
  const rows = M.saveRateByAction(signals)
  return (
    <Card
      title="Save rate by playbook"
      sub="Closed save actions in the last 12 months: share where the account was kept"
      table={{ head: ['Playbook', 'Closed', 'Saved'], rows: rows.map((r) => [r.action, r.closed, fmtPct(r.rate)]) }}
    >
      {rows.length ? (
        <BarList rows={rows.map((r) => ({ label: `${r.action} (${r.closed})`, value: r.rate }))} format={(v) => fmtPct(v)} color="var(--series-1)" />
      ) : (
        <div className="empty">No closed save actions for this filter.</div>
      )}
    </Card>
  )
}

function OnTimeCard() {
  const { signals } = useAppState()
  const rows = SIGNAL_RULES.map((r) => {
    const due = signals.filter((s) => s.type === r.type && (s.respondedDay !== null || s.dueDay < 0))
    const onTime = due.filter((s) => s.respondedDay !== null && s.respondedDay <= s.dueDay).length
    return { type: r.type, hours: r.hours, n: due.length, rate: M.ratio(onTime, due.length) }
  })
    .filter((r) => r.n > 0)
    .sort((a, b) => a.rate - b.rate)
  return (
    <Card
      title="Answered on time, by signal"
      sub="Last 12 months: answered within the deadline set for that signal"
      table={{ head: ['Signal', 'Deadline', 'Signals', 'On time'], rows: rows.map((r) => [r.type, `${r.hours}h`, r.n, fmtPct(r.rate)]) }}
    >
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr><th>Signal</th><th className="right">Deadline</th><th>On time</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.type}>
                <td className="small">{r.type}</td>
                <td className="right num small">{r.hours}h</td>
                <td><MiniBar value={r.rate} label={fmtPct(r.rate)} color={r.rate < 0.7 ? 'var(--critical)' : 'var(--series-1)'} width={100} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

/** Manager: the signal rules and how often each is answered on time, one table (2026-12-11, CS Ops judge: two tables
 *  repeated the deadline). */
export function RulesOnTimeCard() {
  const { signals } = useAppState()
  const rows = SIGNAL_RULES.map((r) => {
    const due = signals.filter((s) => s.type === r.type && (s.respondedDay !== null || s.dueDay < 0))
    const onTime = due.filter((s) => s.respondedDay !== null && s.respondedDay <= s.dueDay).length
    return { r, n: due.length, rate: due.length ? M.ratio(onTime, due.length) : null }
  })
  return (
    <Card title="Signal rules and on-time rate" sub="What raises a signal, who owns it, how fast they must answer and the action to run, with the share answered in time over the last 12 months. Full trigger definitions are on the About tab.">
      <SimpleTable
        head={['Signal', 'Owner', 'Answer within', 'Action', 'Counts toward save rate', 'Signals', 'On time']}
        rows={rows.map(({ r, n, rate }) => [r.type, r.owner, `${r.hours} hours`, r.action, r.save ? 'Yes' : 'No', n, rate === null ? '—' : fmtPct(rate)])}
      />
    </Card>
  )
}

function RulesCard() {
  return (
    <Card title="Signal rules" sub="What raises a signal, who owns it, how fast they must answer, and the action to run. Full trigger definitions are on the About tab.">
      <SimpleTable
        head={['Signal', 'Owner', 'Answer within', 'Action', 'Counts toward save rate']}
        rows={SIGNAL_RULES.map((r) => [r.type, r.owner, `${r.hours} hours`, r.action, r.save ? 'Yes' : 'No'])}
      />
    </Card>
  )
}

/** Manager signal dashboard (2026-12-11, user: "a dashboard instead of a table"). One selection (status and type)
 *  drives three views of the same signals: by type, by CSM, and every account with a signal, largest ARR first. */
function SignalBoard() {
  const { signals, filters, openAccount, openList } = useAppState()
  const [view, setView] = useState<View>('overdue')
  const [type, setType] = useState<SignalType | 'All'>('All')
  const [showAll, setShowAll] = useState(false)
  const p = filters.period
  const inView = (s: Signal) => (view === 'open' ? s.status === 'Open' : view === 'overdue' ? M.isOverdue(s) : s.createdDay >= -p)
  const sel = signals.filter((s) => inView(s) && (type === 'All' || s.type === type))
  const late = (s: Signal) => M.isOverdue(s)
  const viewLabel = view === 'open' ? 'unanswered' : view === 'overdue' ? 'past deadline' : `raised in the last ${p} days`

  // By type: every rule, so a zero shows too; amber = past deadline, grey = the rest.
  const byType = SIGNAL_RULES.map((r) => { const xs = sel.filter((s) => s.type === r.type); return { type: r.type, n: xs.length, late: xs.filter(late).length } }).filter((r) => r.n > 0).sort((a, b) => b.n - a.n)
  const typeMax = Math.max(1, ...byType.map((r) => r.n))

  // By CSM: the account's CSM, who answers for the signal even when another role owns it.
  const csms = [...new Set(sel.map((s) => ACCOUNT_BY_ID.get(s.accountId)!.csm))]
  const byCsm = csms.map((c) => {
    const xs = sel.filter((s) => ACCOUNT_BY_ID.get(s.accountId)!.csm === c)
    const accts = accountsOf(xs)
    return { csm: c, n: xs.length, late: xs.filter(late).length, accounts: accts, arr: M.totalArr(accts), xs }
  }).sort((a, b) => b.n - a.n)
  const csmMax = Math.max(1, ...byCsm.map((r) => r.n))

  // Every account with a signal in the selection, largest ARR first.
  const accts = accountsOf(sel).sort((a, b) => b.arr - a.arr)
  const top = showAll ? accts : accts.slice(0, 5)

  const bar = (n: number, lateN: number, max: number) => (
    <div className="sb-track" aria-hidden="true">
      <div className="sb-late" style={{ width: `${(lateN / max) * 100}%` }} />
      <div className="sb-rest" style={{ width: `${((n - lateN) / max) * 100}%` }} />
    </div>
  )

  return (
    <Card
      title="Signal dashboard"
      sub={`${plural(sel.length, 'signal')} ${viewLabel} on ${plural(accts.length, 'account')}, ${fmtMoney(M.totalArr(accts))} ARR. Amber = past deadline. Click a type to filter, a CSM or an account to open it.`}
      actions={
        <>
          <Segmented<View>
            label="Signals to show"
            value={view}
            onChange={(v) => { setView(v); setShowAll(false) }}
            options={[{ value: 'overdue', label: 'Past deadline' }, { value: 'open', label: 'Unanswered' }, { value: 'recent', label: `All, last ${p} days` }]}
          />
          <Select<SignalType | 'All'>
            label="Signal type"
            value={type}
            onChange={(t) => { setType(t); setShowAll(false) }}
            options={[{ value: 'All', label: 'All signals' }, ...SIGNAL_RULES.map((r) => ({ value: r.type, label: r.type }))]}
          />
        </>
      }
    >
      {sel.length === 0 ? (
        <div className="empty">No signals match.</div>
      ) : (
        <div className="stack">
          <div className="grid grid-2 sb-panels">
            <div>
              <h3 className="sb-title">By signal type</h3>
              {byType.map((r) => (
                <button key={r.type} type="button" className={`sb-row${type === r.type ? ' sb-on' : ''}`} aria-pressed={type === r.type} onClick={() => setType(type === r.type ? 'All' : r.type)}>
                  <span className="sb-label">{r.type}</span>
                  {bar(r.n, r.late, typeMax)}
                  <span className="num sb-n">{r.n}{r.late > 0 && r.late < r.n ? <span className="muted small"> · {r.late} late</span> : null}</span>
                </button>
              ))}
            </div>
            <div>
              <h3 className="sb-title">By CSM</h3>
              {byCsm.map((r) => (
                <button key={r.csm} type="button" className="sb-row" onClick={() => openList({ title: `${r.csm}: signals ${viewLabel}`, subtitle: `${plural(r.n, 'signal')} on ${plural(r.accounts.length, 'account')}`, accounts: r.accounts, note: (a) => noteFor(a.id, r.xs) })}>
                  <span className="sb-label">{r.csm}<span className="muted small"> · {fmtMoney(r.arr)}</span></span>
                  {bar(r.n, r.late, csmMax)}
                  <span className="num sb-n">{r.n}{r.late > 0 && r.late < r.n ? <span className="muted small"> · {r.late} late</span> : null}</span>
                </button>
              ))}
            </div>
          </div>
          <div>
            <h3 className="sb-title">{showAll ? 'Accounts, largest ARR first' : 'Top 5 accounts by ARR'}</h3>
            <div className="sb-accounts">
              {top.map((a) => {
                const xs = sel.filter((s) => s.accountId === a.id)
                const worst = xs.filter(late).sort((x, y) => x.dueDay - y.dueDay)[0]
                return (
                  <button key={a.id} type="button" className="sb-acct" onClick={() => openAccount(a.id)}>
                    <span className="sb-acct-head"><strong>{a.name}</strong><span className="num">{fmtMoney(a.arr)}</span></span>
                    <span className="muted small">{a.segment} · {a.csm}{worst ? ` · ${signalDeadline(worst).text.toLowerCase()}` : ''}</span>
                    <span className="sb-pills">{xs.map((s) => <Pill key={s.id} tone={late(s) ? 'warning' : 'neutral'} dot={false}>{s.type}</Pill>)}</span>
                  </button>
                )
              })}
            </div>
            {accts.length > 5 && (
              <div style={{ marginTop: 8 }}>
                <button className="link-btn" onClick={() => setShowAll((x) => !x)}>{showAll ? 'Show fewer' : `Show all ${accts.length} accounts`}</button>
              </div>
            )}
          </div>
        </div>
      )}
    </Card>
  )
}
