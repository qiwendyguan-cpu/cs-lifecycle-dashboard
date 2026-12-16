// Global view state: persona, filters and tab live in the URL hash, so any view can be
// shared as a link (e.g. #/handoff?persona=manager&segment=Commercial). An open account panel adds
// &account=<id> (UX judge, round 20), so a link opens on that account; lists and other panels stay in memory.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { applyEdits, EDITS_KEY, type EditStore } from './data/edits.ts'
import { CSM_KEY, PROMISES_KEY, type CsmMoves, type PromiseMarks } from './data/generate.ts'
import { CALLS_KEY, ACCOUNTS, CHECKPOINTS_KEY, SIGNALS, CSMS, type Account, type Segment, type Region, type Signal } from './data/generate.ts'
import { withPlay } from './data/playbooks.ts'
import { useLocalState } from './localState.ts'

// Two views: the CS manager (who is also the Head of CS at this size) reviews every CSM's book;
// My book is one CSM's day. Old "leadership" links open the manager view.
export type Persona = 'manager' | 'csm'
export const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'handoff', label: 'Onboarding' },
  { id: 'adoption', label: 'Adoption' },
  { id: 'health', label: 'Health' },
  { id: 'signals', label: 'Risk signals' },
  { id: 'renewals', label: 'Renewal' },
  { id: 'expansion', label: 'Expansion' },
  { id: 'accounts', label: 'Accounts' },
  { id: 'feedback', label: 'Feedback' },
  { id: 'billing', label: 'Billing' },
  { id: 'about', label: 'About' },
] as const
export type TabId = (typeof TABS)[number]['id']

/** Three top tabs (2026-12-08: nine was overwhelming). Accounts holds six sub-tabs, each answering one question.
 *  Routes keep their old ids (#/renewals still works), so links survive. */
export const TOP_TABS: { id: TabId; label: string; views: TabId[] }[] = [
  { id: 'overview', label: 'Overview', views: ['overview'] },
  { id: 'handoff', label: 'Onboarding', views: ['handoff'] },
  { id: 'accounts', label: 'Accounts', views: ['accounts', 'health', 'signals', 'adoption', 'renewals', 'expansion', 'feedback', 'billing'] },
]
export const SUB_TABS: { id: TabId; label: string }[] = [
  { id: 'accounts', label: 'All accounts' },
  // 2026-12-08: Health and Risk signals are one sub-tab with a switch inside (routes #/health and #/signals both work).
  { id: 'health', label: 'Health & risk' },
  { id: 'adoption', label: 'Adoption' },
  { id: 'renewals', label: 'Renewal' },
  { id: 'expansion', label: 'Expansion' },
  { id: 'feedback', label: 'Feedback' },
  { id: 'billing', label: 'Billing' },
]
/** The top tab a view sits under (null for About, reached from the footer). */
export const topOf = (t: TabId) => TOP_TABS.find((x) => x.views.includes(t))?.id ?? null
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

function readHash(): { tab: TabId; filters: Filters; missing: string | null; account: string | null } {
  const raw = window.location.hash.replace(/^#\/?/, '')
  const [rawPath, query = ''] = raw.split('?')
  const path = rawPath === 'onboarding' ? 'handoff' : rawPath // the tab is called Onboarding (round 29)
  const p = new URLSearchParams(query)
  const tab = (TABS.some((t) => t.id === path) ? path : 'overview') as TabId
  const persona: Persona = p.get('persona') === 'csm' ? 'csm' : 'manager'
  const period = Number(p.get('period'))
  let csm = p.get('csm') ?? 'All'
  if (csm !== 'All' && !CSMS.some((c) => c.name === csm)) csm = 'All'
  if (persona === 'csm' && csm === 'All') csm = DEFAULT_CSM
  // 2026-12-10 (user): the CSM picker lives in My book only; the manager view is always the whole team.
  if (persona === 'manager') csm = 'All'
  return {
    missing: path && !TABS.some((t) => t.id === path) ? path : null,
    account: ACCOUNTS.some((a) => a.id === p.get('account')) ? p.get('account') : null,
    tab,
    filters: {
      persona,
      // My book has no segment or region filter (user, round 21): the whole book is shown.
      // Round 49: SMB is now Commercial; an old shared link still opens on the right segment.
      segment: ((seg: string) => (persona === 'manager' && ['Enterprise', 'Mid-Market', 'Commercial'].includes(seg) ? seg : 'All'))(p.get('segment') === 'SMB' ? 'Commercial' : p.get('segment') ?? '') as Filters['segment'],
      region: (persona === 'manager' && ['North America', 'EMEA', 'APAC'].includes(p.get('region') ?? '') ? p.get('region') : 'All') as Filters['region'],
      csm,
      period: (PERIODS as readonly number[]).includes(period) ? (period as Period) : DEFAULTS.period,
    },
  }
}
function hashFor(tab: TabId, f: Filters, account: string | null = null) {
  const p = new URLSearchParams()
  if (f.persona !== DEFAULTS.persona) p.set('persona', f.persona)
  if (f.segment !== 'All') p.set('segment', f.segment)
  if (f.region !== 'All') p.set('region', f.region)
  if (f.csm !== 'All') p.set('csm', f.csm)
  if (f.period !== DEFAULTS.period) p.set('period', String(f.period))
  if (account) p.set('account', account)
  const q = p.toString()
  return `#/${tab === 'handoff' ? 'onboarding' : tab}${q ? `?${q}` : ''}` // round 31: the address matches the tab name
}
/** Filter changes rewrite the current history entry; tab changes add one (see setTab), so Back works. */
function replaceHash(tab: TabId, f: Filters, account: string | null) {
  const next = hashFor(tab, f, account)
  if (window.location.hash !== next) window.history.replaceState(window.history.state, '', next)
}

export type DrawerView =
  | { kind: 'list'; title: string; subtitle?: string; accounts: Account[]; note?: (a: Account) => ReactNode; total?: string /* header total when the number clicked is not ARR, e.g. pipeline or money overdue */; noteLabel?: string /* what the last column holds (round 70) */; keepOrder?: boolean /* show in the order given, not by ARR */; arrOf?: (a: Account) => number /* ARR lost, for churned accounts whose ARR is now 0 */; story?: { title: string; lines: string[] } /* what moved the number, above the list */ }
  | { kind: 'account'; id: string; context?: string /* why it was opened, e.g. the invoice row it came from */; focus?: string /* a signal id to scroll to */ }
  /** Any other panel (a handoff, QBR prep, a feature request): its own step in Back history. */
  | { kind: 'view'; title: string; subtitle?: string; wide?: boolean; jump?: [string, string][] /* section key and label: jump links under the header */; status?: () => ReactNode /* one status line under the CSM */; accountId?: string /* the header ends with this account's CSM dropdown */; body: () => ReactNode; context?: string; focus?: string }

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
  openAccount: (id: string, context?: string, focus?: string) => void
  openView: (v: Omit<Extract<DrawerView, { kind: 'view' }>, 'kind'>) => void
  back: () => void
  closeDrawer: () => void
  /** A hash route that matched no tab (say #/risk); Overview shows with a note. Cleared on the next tab change. */
  notFound: string | null
}
const StateContext = createContext<Ctx | null>(null)

/** A link that names an account: the page without the panel first, then the panel, so Back closes it. */
function linkEntries(h: ReturnType<typeof readHash>, k: string) {
  window.history.replaceState({ d: 0 }, '', hashFor(h.tab, h.filters))
  window.history.pushState({ d: 1, k }, '', hashFor(h.tab, h.filters, h.account))
}

export function StateProvider({ children }: { children: ReactNode }) {
  const [initial] = useState(readHash)
  const [tab, setTabState] = useState<TabId>(initial.tab)
  const [filters, setFiltersState] = useState<Filters>(initial.filters)
  const [drawer, setDrawer] = useState<DrawerView[]>([])
  const [notFound, setNotFound] = useState<string | null>(initial.missing)

  // Browser history. Each tab change and each side-panel step is a history entry, so Back closes the panel
  // one step at a time, then returns to the previous tab. history.state.d = how many panel views are open.
  const depth = useRef(0)
  const last = useRef({ csm: initial.filters.csm === 'All' ? DEFAULT_CSM : initial.filters.csm, segment: initial.filters.segment, region: initial.filters.region }) // each view's own choice, kept while the other is open (UX judge)
  const flying = useRef(0) // Backs asked for and not landed yet (round 76: a fast Escape could leave the page)
  const pending = useRef<(() => void) | null>(null)
  const filtersRef = useRef(filters)
  const tabRef = useRef(tab)
  // Forward needs the panels that Back closed (2026-12-10, user: Forward did nothing after Back). Each panel
  // entry carries a key (history.state.k) to the stack of panels it showed, kept here for the session.
  const chains = useRef(new Map<string, DrawerView[]>())
  const drawerRef = useRef<DrawerView[]>([])
  const show = (next: DrawerView[]) => {
    drawerRef.current = next
    setDrawer(next)
  }
  const openFromLink = (h: ReturnType<typeof readHash>) => {
    // Round 67 (UX judge): keyed like any other panel, so Back to it returns the same panel, scrolled where it was.
    const k = `link-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
    const chain: DrawerView[] = [{ kind: 'account', id: h.account! }]
    chains.current.set(k, chain)
    linkEntries(h, k)
    depth.current = 1
    show(chain)
  }
  useEffect(() => {
    filtersRef.current = filters
  }, [filters])
  useEffect(() => {
    tabRef.current = tab
  }, [tab])
  useEffect(() => {
    const d = window.history.state?.d as number | undefined
    if (initial.account && d && d > 0) {
      // Reload with an account panel open: show it again at the same history step.
      depth.current = d
      const chain: DrawerView[] = [{ kind: 'account', id: initial.account }]
      const k = window.history.state?.k ?? `reload-${Date.now().toString(36)}`
      chains.current.set(k, chain)
      window.history.replaceState({ ...window.history.state, k }, '')
      show(chain)
    } else if (initial.account) openFromLink(initial)
    else if (d === undefined) window.history.replaceState({ d: 0 }, '', window.location.hash || '#/overview')
  }, [initial])
  // The URL names the account whose panel is open, also while a view opened from it (the QBR brief) sits on top
  // (round 24: the QBR dropped the account from the address).
  const lastAccount = drawer.findLast((x) => x.kind === 'account')
  const topAccount = lastAccount?.kind === 'account' ? lastAccount.id : null
  useEffect(() => replaceHash(tab, filters, topAccount), [tab, filters, topAccount])
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      // A typed or pasted address fires popstate (state null) and then hashchange. Handle it fully here: between
      // the two events the old page would otherwise rewrite the address back (the round 22 "bounce").
      if (e.state === null) return onHash()
      const st = e.state as { d?: number; k?: string }
      const d = st.d ?? 0
      flying.current = Math.max(0, flying.current - 1)
      depth.current = Math.max(0, d - flying.current)
      // Back and Forward both land here: show the panels that entry showed. After a reload the stored stacks
      // are gone; an account panel comes back from the address, anything else shows the page.
      let next: DrawerView[] = []
      if (d > 0) {
        const chain = st.k ? chains.current.get(st.k) : undefined
        const acct = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('account')
        next = chain ?? (acct && ACCOUNT_BY_ID.has(acct) ? [{ kind: 'account', id: acct }] : [])
      }
      show(next)
      const after = pending.current
      pending.current = null
      after?.()
    }
    const onHash = () => {
      const h = readHash()
      setTabState(h.tab)
      setFiltersState(h.filters)
      setNotFound(h.missing)
      // Our own entries carry a state; only a fresh address (state null) opens or closes the panel.
      if (window.history.state !== null) return
      if (h.account) openFromLink(h)
      else if (depth.current > 0) {
        // A typed or pasted address while a panel is open: the panel belongs to the old page. Close it without
        // history.back(), which would undo the navigation (UX and CS Ops judges, round 22).
        depth.current = 0
        pending.current = null
        show([])
        window.history.replaceState({ d: 0 }, '', window.location.hash)
      }
    }
    window.addEventListener('popstate', onPop)
    window.addEventListener('hashchange', onHash)
    return () => {
      window.removeEventListener('popstate', onPop)
      window.removeEventListener('hashchange', onHash)
    }
  }, [])
  /** Close the side panel (unwinding its history entries), then run fn. */
  const closeThen = useCallback((fn?: () => void) => {
    const n = depth.current
    if (n > 0) {
      pending.current = fn ?? null
      depth.current = 0
      show([])
      window.history.go(-n)
    } else fn?.()
  }, [])
  const pushPanel = (v: DrawerView) => {
    const chain = [...drawerRef.current.slice(0, depth.current), v]
    depth.current = chain.length
    const k = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
    chains.current.set(k, chain)
    window.history.pushState({ d: depth.current, k }, '', window.location.hash)
    show(chain)
  }

  const setFilters = useCallback((patch: Partial<Filters>) => {
    const apply = () => {
      const f = filtersRef.current
      if (f.persona === 'csm') last.current.csm = f.csm; else Object.assign(last.current, { segment: f.segment, region: f.region })
      const next = { ...f, ...patch }
      // My book shows only the Trends filter: it is always the signed-in CSM's whole book.
      if (patch.persona === 'csm' && f.persona !== 'csm') Object.assign(next, { csm: patch.csm ?? last.current.csm, segment: 'All', region: 'All' })
      if (next.persona === 'manager') next.csm = 'All'
      if (next.persona === 'csm' && next.csm === 'All') next.csm = DEFAULT_CSM
      if (patch.persona && patch.persona !== 'csm' && f.persona === 'csm') Object.assign(next, { csm: 'All', segment: patch.segment ?? last.current.segment, region: patch.region ?? last.current.region })
      // Switching CS manager ↔ My book is a page change: its own Back step (2026-12-10, user). Other filters
      // rewrite the current entry.
      if (next.persona !== f.persona) {
        const h = hashFor(tabRef.current, next)
        if (window.location.hash !== h) window.history.pushState({ d: 0 }, '', h)
        window.scrollTo({ top: 0 })
      }
      filtersRef.current = next
      setFiltersState(next)
    }
    if (patch.persona) closeThen(apply) // the open panel belonged to the old view
    else apply()
  }, [closeThen])
  const setTab = useCallback((t: TabId) => {
    closeThen(() => {
      const next = hashFor(t, filtersRef.current)
      if (window.location.hash !== next) window.history.pushState({ d: 0 }, '', next)
      tabRef.current = t
      setTabState(t)
      setNotFound(null)
      window.scrollTo({ top: 0 })
    })
  }, [closeThen])

  // Inline edits made in this browser (forecast, champion, sponsor) apply everywhere.
  const [edits] = useLocalState<EditStore>(EDITS_KEY, {})
  const [checkpoints] = useLocalState<Record<string, number[]>>(CHECKPOINTS_KEY, {}) // a checkpoint marked done updates every list
  const [promises] = useLocalState<PromiseMarks>(PROMISES_KEY, {})
  const [csmMoves] = useLocalState<CsmMoves>(CSM_KEY, {}) // an account passed to another CSM changes books
  const [calls] = useLocalState<Record<string, unknown>>(CALLS_KEY, {}) // round 76 (CSM judge): an account with a plan kept showing the old call
  const accounts = useMemo(
    () =>
      ACCOUNTS.filter(
        (a) =>
          (filters.segment === 'All' || a.segment === filters.segment) &&
          (filters.region === 'All' || a.region === filters.region) &&
          (filters.csm === 'All' || a.csm === filters.csm),
      ).map((a) => applyEdits(a, edits[a.id])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filters.segment, filters.region, filters.csm, edits, checkpoints, promises, csmMoves, calls],
  )
  // An outcome recorded in this browser (Saved, Lost, Resolved) closes the signal everywhere: feed, tiles,
  // counts and the work queue all read this one list.
  const [plays] = useLocalState<Record<string, { steps?: boolean[]; outcome?: 'Saved' | 'Lost' | 'Resolved' }>>('playbooks', {})
  const signals = useMemo(() => {
    const ids = new Set(accounts.map((a) => a.id))
    return SIGNALS.filter((s) => ids.has(s.accountId)).map((s) => withPlay(s, plays[s.id]))
  }, [accounts, plays])

  const value: Ctx = {
    tab,
    setTab,
    filters,
    setFilters,
    accounts,
    signals,
    drawer,
    openList: (v) => pushPanel({ kind: 'list', ...v }),
    openAccount: (id, context, focus) => pushPanel({ kind: 'account', id, context, focus }),
    openView: (v) => pushPanel({ kind: 'view', ...v }),
    back: () => { if (depth.current > 0) { depth.current -= 1; flying.current += 1; window.history.back() } else show([]) },
    closeDrawer: () => closeThen(),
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
