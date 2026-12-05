import { lazy, Suspense, type ComponentType, type KeyboardEvent } from 'react'
import { StateProvider, useAppState, TABS, PERIODS, type Persona, type TabId } from './state.tsx'
import { AS_OF, CSMS, HEAD_OF_CS, CS_MANAGER } from './data/generate.ts'
import { Segmented, Select } from './components/ui.tsx'
import { Drawer } from './components/Drawer.tsx'
import { Overview } from './views/Overview.tsx'

// Overview ships in the first load; the other tabs (and the chart library) load when opened.
const view = <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) =>
  lazy(() => load().then((m) => ({ default: m[name] })))

const VIEWS: Record<TabId, ComponentType> = {
  overview: Overview,
  handoff: view(() => import('./views/Handoff.tsx'), 'HandoffView'),
  adoption: view(() => import('./views/Adoption.tsx'), 'AdoptionView'),
  health: view(() => import('./views/Health.tsx'), 'HealthView'),
  signals: view(() => import('./views/Signals.tsx'), 'SignalsView'),
  renewals: view(() => import('./views/Renewals.tsx'), 'RenewalsView'),
  expansion: view(() => import('./views/Expansion.tsx'), 'ExpansionView'),
  accounts: view(() => import('./views/Accounts.tsx'), 'AccountsView'),
  about: view(() => import('./views/About.tsx'), 'AboutView'),
}

const PERSONA_NOTE: Record<Persona, string> = {
  leadership: `Head of CS view (${HEAD_OF_CS}): are we keeping and growing revenue, and are handoffs getting better?`,
  manager: `CS Manager view (${CS_MANAGER}): which CSMs, senders, and accounts need help this week?`,
  csm: 'My book: what needs doing today.',
}

function Shell() {
  const { tab, setTab, filters, setFilters } = useAppState()
  const View = VIEWS[tab]
  // Standard tab-list keys: arrows move between tabs, Home and End jump to the ends.
  const onTabKey = (e: KeyboardEvent) => {
    const i = TABS.findIndex((t) => t.id === tab)
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key]
    if (next === undefined) return
    e.preventDefault()
    const id = TABS[(next + TABS.length) % TABS.length].id
    setTab(id)
    document.getElementById(`tab-${id}`)?.focus()
  }
  return (
    <div className="app">
      <header className="topbar">
        <h1>Customer lifecycle</h1>
        <Segmented<Persona>
          label="View as"
          value={filters.persona}
          onChange={(persona) => setFilters({ persona })}
          options={[
            { value: 'leadership', label: 'Leadership' },
            { value: 'manager', label: 'CS manager' },
            { value: 'csm', label: 'My book' },
          ]}
        />
        <div className="filters">
          {filters.persona === 'csm' ? (
            <Select label="CSM" value={filters.csm} onChange={(csm) => setFilters({ csm })} options={CSMS.map((c) => ({ value: c.name, label: c.name }))} />
          ) : (
            <Select
              label="CSM"
              value={filters.csm}
              onChange={(csm) => setFilters({ csm })}
              options={[{ value: 'All', label: 'All CSMs' }, ...CSMS.map((c) => ({ value: c.name, label: c.name }))]}
            />
          )}
          <Select
            label="Segment"
            value={filters.segment}
            onChange={(segment) => setFilters({ segment })}
            options={[
              { value: 'All', label: 'All segments' },
              { value: 'Enterprise', label: 'Enterprise' },
              { value: 'Mid-Market', label: 'Mid-Market' },
              { value: 'SMB', label: 'SMB' },
            ]}
          />
          <Select
            label="Region"
            value={filters.region}
            onChange={(region) => setFilters({ region })}
            options={[
              { value: 'All', label: 'All regions' },
              { value: 'North America', label: 'North America' },
              { value: 'EMEA', label: 'EMEA' },
              { value: 'APAC', label: 'APAC' },
            ]}
          />
          <Select label="Period" value={filters.period} onChange={(period) => setFilters({ period })} options={PERIODS.map((p) => ({ value: p, label: `Last ${p} days` }))} />
        </div>
      </header>

      <nav className="tabs" role="tablist" aria-label="Dashboard sections" onKeyDown={onTabKey}>
        {TABS.map((t) => (
          <button
            key={t.id}
            id={`tab-${t.id}`}
            role="tab"
            aria-selected={tab === t.id}
            aria-controls="tabpanel"
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>
      {tab !== 'about' && <p className="persona-note">{PERSONA_NOTE[filters.persona]}</p>}

      <main id="tabpanel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        <Suspense fallback={<div className="card"><div className="empty">Loading…</div></div>}>
          <View />
        </Suspense>
      </main>

      <footer className="footer">
        <span>All data is synthetic, generated for a fictional B2B SaaS company.</span>
        <span>Data as of {AS_OF.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</span>
        <span>Sources: CRM, product analytics, help desk, billing (simulated)</span>
      </footer>
      <Drawer />
    </div>
  )
}

export default function App() {
  return (
    <StateProvider>
      <Shell />
    </StateProvider>
  )
}
