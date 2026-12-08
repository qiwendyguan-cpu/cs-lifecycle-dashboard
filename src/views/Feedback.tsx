// Feedback board: the most common feature requests, grouped by request, with who asked, the ARR
// behind each ask and how each customer's version differs. Sorted by ARR, not by vote count.
import { requestBoard, type RoadmapStatus } from '../data/requests.ts'
import * as M from '../data/metrics.ts'
import { useAppState } from '../state.tsx'
import { fmtMoney, fmtRelDays, plural } from '../format.ts'
import { Card, Pill, Tile, type Tone } from '../components/ui.tsx'

const STATUS_TONE: Record<RoadmapStatus, Tone> = { 'Shipped (beta)': 'good', 'Planned next quarter': 'accent', 'Under review': 'warning', 'Not planned': 'neutral' }

export function FeedbackView() {
  const { accounts, openView, openAccount, openList } = useAppState()
  const board = requestBoard(accounts)
  const asks = board.flatMap((g) => g.asks)
  const blockers = asks.filter((x) => x.blocker)
  const blockerAccts = [...new Map(blockers.map((x) => [x.account.id, x.account])).values()]
  const open = (g: (typeof board)[number]) =>
    openView({
      title: g.def.title,
      subtitle: `${g.def.area} · ${g.def.status} · ${plural(g.accounts, 'customer')} · ${fmtMoney(g.arr)} ARR`,
      wide: true,
      body: () => (
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Customer</th><th className="right">ARR</th><th>Their version of the ask</th><th>Asked by</th><th>Renewal</th></tr></thead>
            <tbody>
              {g.asks.map((x) => (
                <tr key={x.account.id} className="clickable" tabIndex={0} onClick={() => openAccount(x.account.id)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), openAccount(x.account.id))}>
                  <td><div className="acct-name">{x.account.name}</div><div className="acct-sub">{x.account.segment} · {x.account.csm}</div></td>
                  <td className="right num">{fmtMoney(x.account.arr)}</td>
                  <td>{x.detail}{x.blocker && <> <Pill tone="critical" dot={false}>Renewal blocker</Pill></>}</td>
                  <td className="small">{x.who} · {fmtRelDays(x.day)}</td>
                  <td className="small">{x.account.renewalDay !== null ? fmtRelDays(x.account.renewalDay) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ),
    })
  return (
    <div className="stack">
      <div className="tiles">
        <Tile label="Requests logged" value={asks.length} foot={`${board.length} distinct requests, from ${plural(new Set(asks.map((x) => x.account.id)).size, 'customer')}`} />
        <Tile label="Top request, by ARR" value={board[0] ? fmtMoney(board[0].arr) : '—'} foot={board[0] ? `${board[0].def.title} · ${plural(board[0].accounts, 'customer')}` : ''} onClick={board[0] ? () => open(board[0]) : undefined} />
        <Tile label="Called a renewal blocker" value={blockerAccts.length} foot={`${fmtMoney(M.totalArr(blockerAccts))} ARR · the customer says they may not renew without it`} onClick={() => openList({ title: 'Requests called a renewal blocker', accounts: blockerAccts, note: (a) => blockers.filter((x) => x.account === a).map((x) => board.find((g) => g.def.id === x.requestId)!.def.title).join(', ') })} />
      </div>
      <Card
        title="Feature requests, grouped"
        sub="Each request once, with every customer who asked for it. Sorted by the ARR behind it, not by votes, so one large customer counts for what they pay. Click a request to see each customer's own version of the ask."
      >
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Request</th><th>Roadmap</th><th className="right">Customers</th><th className="right">ARR</th><th>How the asks differ</th></tr></thead>
            <tbody>
              {board.map((g) => {
                const variants = [...new Set(g.asks.map((x) => x.detail))]
                return (
                  <tr key={g.def.id} className="clickable" tabIndex={0} onClick={() => open(g)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), open(g))}>
                    <td><div className="acct-name">{g.def.title}</div><div className="acct-sub">{g.def.area}{g.renewing ? ` · ${g.renewing} renewing in 120 days` : ''}</div></td>
                    <td><Pill tone={STATUS_TONE[g.def.status]}>{g.def.status}</Pill></td>
                    <td className="right num">{g.accounts}{g.blockers ? <div className="small danger-text">{g.blockers} blocker{g.blockers > 1 ? 's' : ''}</div> : null}</td>
                    <td className="right num">{fmtMoney(g.arr)}</td>
                    <td className="small">{variants.slice(0, 2).join(' · ')}{variants.length > 2 ? ` · +${variants.length - 2} more` : ''}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
