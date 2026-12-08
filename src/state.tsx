// Global view state: persona, filters and tab live in the URL hash, so any view can be
// shared as a link (e.g. #/handoff?persona=manager&segment=SMB). The account drawer is
// in-memory only.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ACCOUNTS, SIGNALS, CSMS, type Account, type Segment, type Region, type Signal } from './data/generate.ts'
import { useLocalState } from './localState.ts'

// Two views: the CS manager (who is also the Head of CS at this size) reviews every CSM's book;
// My book is one CSM's day. Old "leadership" links open the manager view.
export type Persona = 'manager' | 'csm'
export const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'handoff', label: 'Handoff and onboarding' },
  { id: 'adoption', label: 'Adoption' },
  { id: 'health', label: 'Health' },
  { id: 'signals', label: 'Risk signals' },
  { id: 'renewals', label: 'Renewals' },
  { id: 'expansion', label: 'Expansion' },
  { id: 'accounts', label: 'Accounts' },
  { id: 'about', label: 'About' },
] as const
export type TabId = (typeof TABS)[number]['id']
export const PERIODS = [30, 90, 180, 365] as const
export type Period = (typeof PERIODS)[number]

export interface Filters {
  persona: Persona
  segment: Segment | 'All'
  region: Region | 'All'
  csm: string // 'All' or a CSM name; required for the My book persona
  period: Period
}
const DEFAULTS: Filters = { persona: 'manager', segment: 'All', region: 'All', csm: 'All', period: 90 }
export const DEFAULT_CSM = CSMS[0].name

function readHash(): { tab: TabId; filters: Filters; missing: string | null } {
  const raw = window.location.hash.replace(/^#\/?/, '')
  const [path, query = ''] = raw.split('?')
  const p = new URLSearchParams(query)
  const tab = (TABS.some((t) => t.id === path) ? path : 'overview') as TabId
  const persona: Persona = p.get('persona') === 'csm' ? 'csm' : 'manager'
  const period = Number(p.get('period'))
  let csm = p.get('csm') ?? 'All'
  if (csm !== 'All' && !CSMS.some((c) => c.name === csm)) csm = 'All'
  if (persona === 'csm' && csm === 'All') csm = DEFAULT_CSM
  return {
    missing: path && !TABS.some((t) => t.id === path) ? path : null,
    tab,
    filters: {
      persona,
      segment: (['Enterprise', 'Mid-Market', 'SMB'].includes(p.get('segment') ?? '') ? p.get('segment') : 'All') as Filters['segment'],
      region: (['North America', 'EMEA', 'APAC'].includes(p.get('region') ?? '') ? p.get('region') : 'All') as Filters['region'],
      csm,
      period: (PERIODS as readonly number[]).includes(period) ? (period as Period) : DEFAULTS.period,
    },
  }
}
function writeHash(tab: TabId, f: Filters) {
  const p = new URLSearchParams()
  if (f.persona !== DEFAULTS.persona) p.set('persona', f.persona)
  if (f.segment !== 'All') p.set('segment', f.segment)
  if (f.region !== 'All') p.set('region', f.region)
  if (f.csm !== 'All') p.set('csm', f.csm)
  if (f.period !== DEFAULTS.period) p.set('period', String(f.period))
  const q = p.toString()
  const next = `#/${tab}${q ? `?${q}` : ''}`
  if (window.location.hash !== next) window.history.replaceState(null, '', next)
}

export type DrawerView =
  | { kind: 'list'; title: string; subtitle?: string; accounts: Account[]; note?: (a: Account) => ReactNode; keepOrder?: boolean /* show in the order given, not by ARR */ }
  | { kind: 'account'; id: string }

interface Ctx {
  tab: TabId
  setTab: (t: TabId) => void
  filters: Filters
  setFilters: (patch: Partial<Filters>) => void
  /** Accounts after segment / region / CSM filters (churned accounts included, for retention math). */
  accounts: Account[]
  /** Signals on the filtered accounts. */
  signals: Signal[]
  drawer: DrawerView[]
  openList: (v: Omit<Extract<DrawerView, { kind: 'list' }>, 'kind'>) => void
  openAccount: (id: string) => void
  back: () => void
  closeDrawer: () => void
  /** A hash route that matched no tab (say #/risk); Overview shows with a note. Cleared on the next tab change. */
  notFound: string | null
}
const StateContext = createContext<Ctx | null>(null)

export function StateProvider({ children }: { children: ReactNode }) {
  const [initial] = useState(readHash)
  const [tab, setTabState] = useState<TabId>(initial.tab)
  const [filters, setFiltersState] = useState<Filters>(initial.filters)
  const [drawer, setDrawer] = useState<DrawerView[]>([])
  const [notFound, setNotFound] = useState<string | null>(initial.missing)

  useEffect(() => writeHash(tab, filters), [tab, filters])
  useEffect(() => {
    const onHash = () => {
      const h = readHash()
      setTabState(h.tab)
      setFiltersState(h.filters)
      setDrawer([])
      setNotFound(h.missing)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const setFilters = useCallback((patch: Partial<Filters>) => {
    if (patch.persona) setDrawer([]) // the open panel belonged to the old view
    setFiltersState((f) => {
      const next = { ...f, ...patch }
      if (patch.persona === 'csm' && next.csm === 'All') next.csm = DEFAULT_CSM
      if (patch.persona && patch.persona !== 'csm' && f.persona === 'csm') next.csm = 'All'
      return next
    })
  }, [])
  const setTab = useCallback((t: TabId) => {
    setTabState(t)
    setNotFound(null)
    setDrawer([])
    window.scrollTo({ top: 0 })
  }, [])

  const accounts = useMemo(
    () =>
      ACCOUNTS.filter(
        (a) =>
          (filters.segment === 'All' || a.segment === filters.segment) &&
          (filters.region === 'All' || a.region === filters.region) &&
          (filters.csm === 'All' || a.csm === filters.csm),
      ),
    [filters.segment, filters.region, filters.csm],
  )
  // An outcome recorded in this browser (Saved, Lost, Resolved) closes the signal everywhere: feed, tiles,
  // counts and the work queue all read this one list.
  const [plays] = useLocalState<Record<string, { outcome?: 'Saved' | 'Lost' | 'Resolved' }>>('playbooks', {})
  const signals = useMemo(() => {
    const ids = new Set(accounts.map((a) => a.id))
    return SIGNALS.filter((s) => ids.has(s.accountId)).map((s) => {
      const o = plays[s.id]?.outcome
      return o ? { ...s, status: o, respondedDay: s.respondedDay ?? 0 } : s
    })
  }, [accounts, plays])

  const value: Ctx = {
    tab,
    setTab,
    filters,
    setFilters,
    accounts,
    signals,
    drawer,
    openList: (v) => setDrawer([{ kind: 'list', ...v }]),
    openAccount: (id) => setDrawer((d) => [...d, { kind: 'account', id }]),
    back: () => setDrawer((d) => d.slice(0, -1)),
    closeDrawer: () => setDrawer([]),
    notFound,
  }
  return <StateContext.Provider value={value}>{children}</StateContext.Provider>
}

export function useAppState() {
  const ctx = useContext(StateContext)
  if (!ctx) throw new Error('useAppState must be used inside StateProvider')
  return ctx
}

export const ACCOUNT_BY_ID = new Map(ACCOUNTS.map((a) => [a.id, a]))
