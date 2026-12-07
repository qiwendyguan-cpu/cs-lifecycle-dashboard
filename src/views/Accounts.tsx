// Accounts (SPEC §11): every account in one searchable, sortable table. The header filters
// (segment, region, CSM) still apply; this tab adds search, health band and stage.
import { useMemo, useState } from 'react'
import { healthBand, type Account, type HealthBand, type Stage } from '../data/generate.ts'
import * as M from '../data/metrics.ts'
import { useAppState } from '../state.tsx'
import { fmtMoney, plural } from '../format.ts'
import { Card, Segmented, Select } from '../components/ui.tsx'
import { AccountTable } from '../components/AccountTable.tsx'

type Band = HealthBand | 'All' | 'Churned'
const STAGES: Stage[] = ['Contract signed', 'Onboarding', 'Adopting', 'Mature', 'Renewal window', 'Churned']

export function AccountsView() {
  const { accounts, signals, filters, setFilters } = useAppState()
  const [q, setQ] = useState('')
  const [band, setBand] = useState<Band>('All')
  const [stage, setStage] = useState<Stage | 'All'>('All')

  const openByAccount = useMemo(() => {
    const m = new Map<string, number>()
    for (const s of signals) if (s.status === 'Open') m.set(s.accountId, (m.get(s.accountId) ?? 0) + 1)
    return m
  }, [signals])

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return accounts.filter((a) => {
      if (needle && ![a.name, a.csm, a.industry, a.champion].some((x) => x.toLowerCase().includes(needle))) return false
      if (stage !== 'All' && a.stage !== stage) return false
      if (band === 'Churned') return a.stage === 'Churned'
      if (band !== 'All') return a.stage !== 'Churned' && healthBand(a.health) === band
      return true
    })
  }, [accounts, q, band, stage])

  const note = (a: Account) => {
    if (a.stage === 'Churned') return `Churned: ${a.churnReason ?? 'reason not recorded'}`
    const n = openByAccount.get(a.id) ?? 0
    return [a.industry, a.forecast ? `forecast ${a.forecast.toLowerCase()}` : null, n ? plural(n, 'open signal') : null].filter(Boolean).join(' · ')
  }

  // Leadership sees only the largest accounts; the full searchable list is the manager's.
  if (filters.persona === 'leadership') {
    const top = [...M.activeAccounts(accounts)].sort((a, b) => b.arr - a.arr).slice(0, 10)
    return (
      <Card
        title="Largest accounts"
        sub={
          <>
            The 10 largest accounts by ARR, {fmtMoney(M.totalArr(top))} together. For every account, with search and filters,{' '}
            <button type="button" className="link-btn" onClick={() => setFilters({ persona: 'manager' })}>
              switch to the CS manager view
            </button>
            .
          </>
        }
      >
        <AccountTable accounts={top} limit={10} defaultSort="arr" noteLabel="Notes" note={note} />
      </Card>
    )
  }

  return (
    <Card
      title="All accounts"
      sub={`${plural(rows.length, 'account')}, ${fmtMoney(M.totalArr(rows.filter((a) => a.stage !== 'Churned')))} ARR. Search by account, CSM, industry or champion. Click a column to sort, a row to open the account.`}
    >
      <div className="filters" style={{ marginBottom: 12 }}>
        <input
          className="input"
          type="search"
          placeholder="Search accounts"
          aria-label="Search accounts"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Segmented<Band>
          label="Health band"
          value={band}
          onChange={setBand}
          options={(['All', 'Healthy', 'Watch', 'At risk', 'Churned'] as Band[]).map((b) => ({ value: b, label: b }))}
        />
        <Select<Stage | 'All'>
          label="Stage"
          value={stage}
          onChange={setStage}
          options={[{ value: 'All', label: 'All stages' }, ...STAGES.map((s) => ({ value: s, label: s }))]}
        />
      </div>
      <AccountTable accounts={rows} limit={50} defaultSort="arr" noteLabel="Notes" note={note} />
    </Card>
  )
}
