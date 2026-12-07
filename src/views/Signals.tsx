// Risk signals (SPEC §8, §11): every signal has an owner, a deadline and an action. This tab shows
// whether people act on them in time, and which actions actually save accounts.
import { useState } from 'react'
import { SIGNAL_RULES, type Signal, type SignalType } from '../data/generate.ts'
import * as M from '../data/metrics.ts'
import { ACCOUNT_BY_ID, useAppState } from '../state.tsx'
import { fmtMoney, fmtPct, fmtRelDays, plural, signalDeadline } from '../format.ts'
import { BarList, Card, MiniBar, Pill, Segmented, Select, SimpleTable, Tile } from '../components/ui.tsx'
import { SIGNAL_TONE, sortForAttention } from '../components/signals.tsx'
import { AccountTable } from '../components/AccountTable.tsx'

type View = 'open' | 'overdue' | 'recent'
const STATUS_TONE = { Open: 'warning', Responded: 'accent', Saved: 'good', Resolved: 'good', Lost: 'critical' } as const

export function SignalsView() {
  const { signals, accounts, filters, openList } = useAppState()
  const p = filters.period
  const stats = M.signalStats(signals, accounts)
  const windowed = signals.filter((s) => s.createdDay >= -p)
  const winStats = M.signalStats(windowed, accounts)
  const open = signals.filter((s) => s.status === 'Open')
  const overdue = open.filter(M.isOverdue)
  const covered = accounts.filter((a) => signals.some((s) => s.accountId === a.id && (s.status === 'Open' || s.status === 'Responded')))

  if (filters.persona === 'leadership') {
    const overdueAccts = accountsOf(overdue)
    return (
      <div className="stack">
        <div className="tiles">
          <Tile
            label="ARR with an overdue signal"
            value={fmtMoney(M.totalArr(overdueAccts))}
            danger={overdue.length > 0}
            foot={`${plural(overdueAccts.length, 'account')} past the response deadline`}
            onClick={() => openList({ title: 'Overdue signals', subtitle: 'Past the response deadline with no answer', accounts: overdueAccts, note: (a) => noteFor(a.id, overdue) })}
          />
          <Tile label="Answered on time" value={fmtPct(winStats.onTime)} foot={`Signals raised in the last ${p} days`} />
          <Tile label="Save rate" value={fmtPct(stats.saveRate)} foot="Save actions closed in 12 months" />
        </div>
        <Card title="Largest overdue accounts" sub="Top 5 by ARR, with the signal, the action and who owns it">
          <AccountTable accounts={overdueAccts} limit={5} defaultSort="arr" compact noteLabel="Overdue signal" note={(a) => overdue.filter((s) => s.accountId === a.id).map((s) => `${s.type} · ${s.action.toLowerCase()} (${s.owner}), ${signalDeadline(s).text.toLowerCase()}`).join('; ')} />
        </Card>
      </div>
    )
  }

  return (
    <div className="stack">
      <div className="tiles">
        <Tile
          label="Open signals"
          value={stats.open}
          foot={`On ${plural(new Set(open.map((s) => s.accountId)).size, 'account')}`}
          onClick={() => openList({ title: 'Accounts with open signals', subtitle: 'Not yet answered', accounts: accountsOf(open), note: (a) => noteFor(a.id, open) })}
        />
        <Tile
          label="Overdue"
          value={stats.overdue}
          danger={stats.overdue > 0}
          foot="Past the response deadline"
          onClick={() => openList({ title: 'Overdue signals', subtitle: 'Past the response deadline with no answer', accounts: accountsOf(overdue), note: (a) => noteFor(a.id, overdue) })}
        />
        <Tile label="Answered on time" value={fmtPct(winStats.onTime)} foot={`Signals raised in the last ${p} days`} />
        <Tile label="Save rate" value={fmtPct(stats.saveRate)} foot="Save actions closed in 12 months" />
        <Tile
          label="ARR covered"
          value={fmtMoney(stats.arrCovered)}
          foot="Accounts with an action under way"
          onClick={() => openList({ title: 'ARR covered by an action', subtitle: 'Accounts with an open or answered signal', accounts: covered, note: (a) => noteFor(a.id, signals.filter((s) => s.status === 'Open' || s.status === 'Responded')) })}
        />
      </div>

      <Feed />

      <div className="grid grid-2">
        <SaveRateCard />
        <OnTimeCard />
      </div>
      <RulesCard />
    </div>
  )
}

const accountsOf = (xs: Signal[]) => [...new Set(xs.map((s) => s.accountId))].map((id) => ACCOUNT_BY_ID.get(id)!)
const noteFor = (id: string, xs: Signal[]) =>
  xs.filter((s) => s.accountId === id).map((s) => `${s.type} (${signalDeadline(s).text.toLowerCase()})`).join('; ')

function Feed() {
  const { signals, filters, openAccount } = useAppState()
  const [view, setView] = useState<View>('open')
  const [type, setType] = useState<SignalType | 'All'>('All')
  const p = filters.period

  const base =
    view === 'open'
      ? sortForAttention(signals)
      : view === 'overdue'
        ? sortForAttention(signals).filter(M.isOverdue)
        : signals.filter((s) => s.createdDay >= -p).sort((a, b) => b.createdDay - a.createdDay)
  const rows = base.filter((s) => type === 'All' || s.type === type)
  const [showAll, setShowAll] = useState(false)
  const shown = showAll ? rows : rows.slice(0, 20)

  return (
    <Card
      title="Signal feed"
      sub="Each signal names an owner, a deadline and the action to take. Click a row to open the account."
      actions={
        <>
          <Segmented<View>
            label="Signals to show"
            value={view}
            onChange={setView}
            options={[{ value: 'open', label: 'Open' }, { value: 'overdue', label: 'Overdue' }, { value: 'recent', label: `All, last ${p} days` }]}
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
                      </td>
                      <td className="small">{s.owner}</td>
                      <td className="small">{s.action}</td>
                      <td className="small">{fmtRelDays(s.createdDay)}</td>
                      <td>{s.status === 'Open' ? <Pill tone={d.tone} dot={false}>{d.text}</Pill> : <Pill tone={STATUS_TONE[s.status]} dot={false}>{s.status}</Pill>}</td>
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
