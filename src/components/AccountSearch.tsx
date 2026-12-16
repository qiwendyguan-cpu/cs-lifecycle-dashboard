// Find any account from anywhere (the header). Searches every account, whatever the filters,
// so a name someone mentions can always be opened.
import { useId, useMemo, useState } from 'react'
import { ACCOUNTS } from '../data/generate.ts'
import { useAppState } from '../state.tsx'
import { fmtMoney } from '../format.ts'

export function AccountSearch() {
  const { openAccount, filters } = useAppState()
  const mine = filters.persona === 'csm' ? filters.csm : null // a CSM's own accounts come first (round 76)
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const listId = useId()

  const matches = useMemo(() => {
    const n = q.trim().toLowerCase()
    if (!n) return []
    return ACCOUNTS.filter((a) => a.name.toLowerCase().includes(n))
      .sort((a, b) => (mine ? Number(a.csm !== mine) - Number(b.csm !== mine) : 0) || Number(!a.name.toLowerCase().startsWith(n)) - Number(!b.name.toLowerCase().startsWith(n)) || b.arr - a.arr)
      .slice(0, 8)
  }, [q, mine])

  const pick = (id: string) => {
    setQ('')
    setOpen(false)
    openAccount(id)
  }
  const shown = open && q.trim() !== ''

  return (
    <div className="acct-search">
      <input
        className="input"
        type="search"
        role="combobox"
        aria-label="Find an account"
        aria-expanded={shown}
        aria-controls={listId}
        aria-activedescendant={shown && matches[active] ? `${listId}-${active}` : undefined}
        placeholder="Find an account"
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(0) }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, matches.length - 1)) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)) }
          else if (e.key === 'Enter' && matches[active]) { e.preventDefault(); pick(matches[active].id) }
          else if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) }
        }}
      />
      {shown && (
        <ul className="acct-search-list" role="listbox" id={listId}>
          {matches.length === 0 && <li className="muted">No account matches “{q.trim()}”</li>}
          {matches.map((a, i) => (
            <li
              key={a.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => { e.preventDefault(); pick(a.id) }}
              onMouseEnter={() => setActive(i)}
            >
              <span>{a.name}</span>
              <span className="muted small">{a.stage === 'Churned' ? 'Churned' : fmtMoney(a.arr)} · {a.csm}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
