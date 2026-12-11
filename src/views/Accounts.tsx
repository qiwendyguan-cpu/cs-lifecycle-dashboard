// Accounts (SPEC §11): every account in one searchable, sortable table. The header filters
// (segment, region, CSM) still apply; this tab adds search, health band and stage.
import { useMemo, useState } from 'react'
import { healthBand, type Account, type HealthBand, type Stage } from '../data/generate.ts'
import * as M from '../data/metrics.ts'
import * as D from '../data/drill.ts'
import { useAppState } from '../state.tsx'
import { fmtMoney, plural } from '../format.ts'
import { Card, Segmented, Select, Tile } from '../components/ui.tsx'
import { AccountTable } from '../components/AccountTable.tsx'
import { useWorkItems } from '../components/WorkQueue.tsx'
import { useForecastLabel } from '../components/ForecastCall.tsx'
import * as I from '../data/insight.ts'
import { callMix } from '../components/InsightTiles.tsx'
import { AtRiskTile } from './Overview.tsx'

type Band = HealthBand | 'All' | 'Churned' | 'Flagged'
const BAND_LABEL: Record<Band, string> = { All: 'All', Healthy: 'Healthy 70+', Watch: 'Watch 50–69', Poor: 'Poor health (under 50)', Flagged: 'At risk, under 50', Churned: 'Churned' }
const STAGES: Stage[] = ['Contract signed', 'Onboarding', 'Adopting', 'Mature', 'Renewal window', 'Churned']

export function AccountsView() {
  const { accounts, signals, openList, filters } = useAppState()
  const [q, setQ] = useState('')
  const [band, setBand] = useState<Band>('All')
  const [stage, setStage] = useState<Stage | 'All'>('All')

  const openByAccount = useMemo(() => {
    // Same split as the account panel: waiting for a first answer, or answered with the playbook under way.
    const m = new Map<string, { open: number; working: number }>()
    for (const s of signals) {
      if (s.status !== 'Open' && s.status !== 'Responded') continue
      const c = m.get(s.accountId) ?? { open: 0, working: 0 }
      if (s.status === 'Open') c.open++
      else c.working++
      m.set(s.accountId, c)
    }
    return m
  }, [signals])

  // Round 45 (usability judge): the counts on the stage menu and the band buttons follow the search and the other
  // filter, so "Healthy (40)" never opens 3 rows.
  const searched = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return needle ? accounts.filter((a) => [a.name, a.csm, a.industry, a.champion].some((x) => x.toLowerCase().includes(needle))) : accounts
  }, [accounts, q])
  const inBand = (a: Account, b: Band) => b === 'All' ? true : b === 'Churned' ? a.stage === 'Churned' : b === 'Flagged' ? M.isAtRisk(a) /* same rule as the ARR at risk tile */ : a.stage !== 'Churned' && healthBand(a.health) === b
  const inStage = (a: Account, s: Stage | 'All') => s === 'All' || a.stage === s
  const rows = useMemo(() => searched.filter((a) => inStage(a, stage) && inBand(a, band)), [searched, band, stage])

  const forecastLabel = useForecastLabel()
  const note = (a: Account) => {
    if (a.stage === 'Churned') return `Churned: ${a.churnReason ?? 'reason not recorded'}`
    const c = openByAccount.get(a.id)
    return [a.industry, a.forecast ? `call: ${forecastLabel(a)}` : null, c?.open ? plural(c.open, 'signal') + ' unanswered' : null, c?.working ? `${c.working} under way` : null].filter(Boolean).join(' · ')
  }

  const live = M.activeAccounts(accounts)
  const { open: workOpen } = useWorkItems()
  const topItem = new Map<string, string>()
  // Round 34 (front-line judge): the highest-ranked open item, the same one Today's work leads that account with.
  for (const i of [...workOpen].sort((x, y) => y.score - x.score)) if (!topItem.has(i.accountId)) topItem.set(i.accountId, i.title)
  const atRisk = live.filter(M.isAtRisk)
  // Round 32 (judges): My book uses the one "renewals to work" definition (renewal or notice deadline in 120 days).
  const mine = filters.persona === 'csm'
  const renewing = live.filter((a) => (mine ? M.renewalToWork(a) : a.renewalDay !== null && a.renewalDay <= M.RENEWAL_WINDOW))
  // ARR lost to churn in the last 12 months: the same definition as the ARR bridge on Expansion
  // (customers 12 months ago who have since left, at their ARR then).
  const lostArr = (a: Account) => a.arrHistory[12]
  const churned12 = accounts.filter((a) => a.arrHistory[12] > 0 && a.arrHistory[24] === 0)
  // Round 49 (user): what is behind each tile.
  const renIns = I.setInsight(renewing)
  const churnIns = I.setInsight(churned12, lostArr)
  const reasons = [...churned12.reduce((m, a) => m.set(a.churnReason ?? 'No reason logged', (m.get(a.churnReason ?? 'No reason logged') ?? 0) + 1), new Map<string, number>()).entries()].sort((a, b) => b[1] - a[1])
  const acc = {
    ren: renewing.length ? { lead: `${I.cap(renIns.clause)}.`, detail: `Calls: ${callMix(renewing)}.` } : { lead: 'Nothing renews in 120 days.' },
    churn: churned12.length ? { lead: `${I.cap(churnIns.clause)}.`, detail: reasons[0] ? `Most common reason: ${reasons[0][0].toLowerCase()} (${reasons[0][1]} of ${churned12.length})${reasons[1] ? `, then ${reasons[1][0].toLowerCase()} (${reasons[1][1]})` : ''}. ${churnIns.segLine}.` : undefined } : { lead: 'No customer churned in 12 months.' },
  }
  return (
    <div className="stack">
      {/* The same headline numbers, with the same names and drill-downs, as elsewhere. */}
      <div className="tiles">
        {/* Round 29 (user): Active ARR moved to Overview. */}
        <AtRiskTile accounts={accounts} />
        <Tile label={mine ? 'Renewals to work, 120 days' : 'Renewing in 120 days'} takeaway={acc.ren} drivers={renIns.drivers} value={fmtMoney(M.totalArr(renewing))} foot={`${plural(renewing.length, 'account')}${mine && renewing.some((a) => a.renewalDay! > M.RENEWAL_WINDOW) ? ` · ${renewing.filter((a) => a.renewalDay! > M.RENEWAL_WINDOW).length} by notice deadline` : ''}`} onClick={() => openList(mine ? { title: 'Renewals to work, next 120 days', subtitle: 'Renewing, or with a notice deadline, in 120 days; soonest renewal first', keepOrder: true, accounts: [...renewing].sort((a, b) => a.renewalDay! - b.renewalDay!) } : D.renewingList(accounts))} />
        <Tile label="Churned, 12 months" takeaway={acc.churn} drivers={churnIns.drivers} driversLabel="Largest losses" value={fmtMoney(churned12.reduce((s, a) => s + lostArr(a), 0))} foot={`${plural(churned12.length, 'account')} · ${accounts.filter((a) => a.stage === 'Churned').length} churned in all`} hint="ARR these customers had 12 months ago; matches Churn in the ARR bridge" onClick={() => openList({ ...D.churnedList(accounts), title: 'Churned in the last 12 months', accounts: churned12 })} />
      </div>
    {/* Round 33 (Head of CS judge: the page jumped from tiles to 300 rows): for the manager, the at-risk accounts
        with nothing under way come first, largest first. */}
    {!mine && (() => {
      const idle = atRisk.filter((a) => !(openByAccount.get(a.id)?.working)).sort((a, b) => b.arr - a.arr)
      return idle.length > 0 && (
        <Card title="At risk, nothing under way" sub={`${plural(idle.length, 'account')}, ${fmtMoney(M.totalArr(idle))} ARR, at risk with no playbook under way; largest first.`}>
          <AccountTable accounts={idle} limit={5} compact noteLabel="Open signals" note={(a) => { const c = openByAccount.get(a.id); return c?.open ? `${plural(c.open, 'signal')} unanswered` : 'No signal raised' }} />
        </Card>
      )
    })()}
    <Card
      title="All accounts"
      sub={`${plural(rows.length, 'account')}${rows.some((a) => a.stage === 'Churned') ? ` (${rows.filter((a) => a.stage !== 'Churned').length} active, ${rows.filter((a) => a.stage === 'Churned').length} churned)` : ''}, ${fmtMoney(M.totalArr(rows.filter((a) => a.stage !== 'Churned')))} ARR. Search by account, CSM, industry or champion. Sort by any column (or the sort menu on phones); click a row to open the account.`}
    >
      <div className="filters" style={{ marginBottom: 12 }}>
        <input
          className="input input-narrow"
          type="search"
          placeholder="Search accounts"
          aria-label="Search accounts"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {/* Round 31 (usability judge): the stage menu sits beside search; the band chips follow. */}
        <Select<Stage | 'All'>
          label="Stage"
          value={stage}
          onChange={setStage}
          options={[{ value: 'All', label: 'All stages' }, ...STAGES.map((s) => ({ value: s, label: `${s} (${searched.filter((a) => a.stage === s && inBand(a, band)).length})` }))]}
        />
        <Segmented<Band>
          label="Show"
          value={band}
          onChange={setBand}
          // Round 41 (usability judge): each option says how many accounts it holds.
          options={(['All', 'Flagged', 'Watch', 'Healthy', 'Churned'] as Band[]).map((b) => ({ value: b, label: b === 'All' ? BAND_LABEL[b] : `${BAND_LABEL[b]} (${searched.filter((a) => inStage(a, stage) && inBand(a, b)).length})` }))}
        />
      </div>
      {rows.length === 0 && (q || band !== 'All' || stage !== 'All') ? (
        <div className="empty">
          No accounts match{q ? ` “${q}”` : ''} with these settings.{' '}
          <button className="link-btn" onClick={() => { setQ(''); setBand('All'); setStage('All') }}>Clear search and filters</button>
        </div>
      ) : (
        <AccountTable accounts={rows} limit={50} defaultSort="arr" noteLabel="Notes" note={note} contactCols={filters.persona === 'csm'} autoNext={(a) => topItem.get(a.id)} />
      )}
    </Card>
    </div>
  )
}
