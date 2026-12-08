import { useMemo, useState, type ReactNode } from 'react'
import type { Account } from '../data/generate.ts'
import { useAppState } from '../state.tsx'
import { fmtMoney, fmtRelDays } from '../format.ts'
import { HealthPill, Pill, forecastTone } from './ui.tsx'

type SortKey = 'name' | 'arr' | 'health' | 'renewal'
/** "given" keeps the order the caller passed in until a column header is clicked. */
type DefaultSort = SortKey | 'given'

export function AccountTable({
  accounts, note, noteLabel = 'Why it is here', limit = 25, defaultSort = 'arr', compact = false, showRenewal = true,
}: { accounts: Account[]; note?: (a: Account) => ReactNode; noteLabel?: string; limit?: number; defaultSort?: DefaultSort; compact?: boolean; showRenewal?: boolean }) {
  const { openAccount, filters, setFilters } = useAppState()
  const [sort, setSort] = useState<{ key: DefaultSort; dir: 1 | -1 }>({ key: defaultSort, dir: defaultSort === 'name' || defaultSort === 'renewal' ? 1 : -1 })
  const [showAll, setShowAll] = useState(false)

  const sorted = useMemo(() => {
    if (sort.key === 'given') return accounts
    const val = (a: Account): number | string =>
      sort.key === 'name' ? a.name : sort.key === 'arr' ? a.arr : sort.key === 'health' ? a.health : (a.renewalDay ?? 99999)
    return [...accounts].sort((a, b) => {
      const x = val(a), y = val(b)
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir
    })
  }, [accounts, sort])
  const shown = showAll ? sorted : sorted.slice(0, limit)

  const header = (key: SortKey, label: string, right = false) => (
    <th className={right ? 'right' : ''} aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : key === 'name' || key === 'renewal' ? 1 : -1 }))}>
        {label}
        {sort.key === key ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
      </button>
    </th>
  )

  if (!accounts.length) {
    const filtered = filters.segment !== 'All' || filters.region !== 'All' || (filters.persona !== 'csm' && filters.csm !== 'All')
    return (
      <div className="empty">
        No accounts match{filtered ? ' with the current filters' : ''}.{' '}
        {filtered && (
          <button className="link-btn" onClick={() => setFilters({ segment: 'All', region: 'All', ...(filters.persona === 'csm' ? {} : { csm: 'All' }) })}>
            Clear filters
          </button>
        )}
      </div>
    )
  }
  return (
    <>
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              {header('name', 'Account')}
              {header('arr', 'ARR', true)}
              {header('health', 'Health')}
              {!compact && <th>Stage</th>}
              {showRenewal && header('renewal', 'Renewal')}
              {note && <th>{noteLabel}</th>}
            </tr>
          </thead>
          <tbody>
            {shown.map((a) => (
              <tr
                key={a.id}
                className="clickable"
                tabIndex={0}
                onClick={() => openAccount(a.id)}
                aria-label={`Open ${a.name}`}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), openAccount(a.id))}
              >
                <td>
                  <div className="acct-name">{a.name}</div>
                  {!compact && <div className="acct-sub">{a.segment} · {a.csm}</div>}
                </td>
                <td className="right num">{fmtMoney(a.arr)}</td>
                <td>
                  {a.stage === 'Churned' ? <Pill>Churned</Pill> : <HealthPill score={a.health} />}
                  {/* A risky forecast shows beside health, so an account listed as at risk never reads as only "Watch". */}
                  {(a.forecast === 'At risk' || a.forecast === 'Churn expected') && a.stage !== 'Churned' && (
                    <div style={{ marginTop: 4 }}><Pill tone={forecastTone(a.forecast)} dot={false}>Forecast: {a.forecast.toLowerCase()}</Pill></div>
                  )}
                </td>
                {!compact && <td className="small">{a.stage}</td>}
                {showRenewal && <td className="small">{a.renewalDay === null ? '—' : fmtRelDays(a.renewalDay)}</td>}
                {note && <td className="small">{note(a)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sorted.length > limit && (
        <div style={{ marginTop: 8 }}>
          <button className="link-btn" onClick={() => setShowAll((s) => !s)}>
            {showAll ? 'Show fewer' : `Show all ${sorted.length}`}
          </button>
        </div>
      )}
    </>
  )
}
