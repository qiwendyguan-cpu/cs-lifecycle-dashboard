import type { ReactNode } from 'react'
import { StateProvider, useAppState, TABS, PERIODS, type Persona, type TabId } from './state.tsx'
import { AS_OF, CSMS, HEAD_OF_CS, CS_MANAGER } from './data/generate.ts'
import { Segmented, Select } from './components/ui.tsx'
import { Drawer } from './components/Drawer.tsx'
import { Overview } from './views/Overview.tsx'
import { HandoffView } from './views/Handoff.tsx'
import { AdoptionView } from './views/Adoption.tsx'
import { HealthView } from './views/Health.tsx'
import { SignalsView } from './views/Signals.tsx'
import { RenewalsView } from './views/Renewals.tsx'
import { ExpansionView } from './views/Expansion.tsx'
import { AccountsView } from './views/Accounts.tsx'
import { AboutView } from './views/About.tsx'

const VIEWS: Partial<Record<TabId, ReactNode>> = {
  overview: <Overview />,
  handoff: <HandoffView />,
  adoption: <AdoptionView />,
  health: <HealthView />,
  signals: <SignalsView />,
  renewals: <RenewalsView />,
  expansion: <ExpansionView />,
  accounts: <AccountsView />,
  about: <AboutView />,
}

const PERSONA_NOTE: Record<Persona, string> = {
  leadership: `Head of CS view (${HEAD_OF_CS}): are we keeping and growing revenue, and are handoffs getting better?`,
  manager: `CS Manager view (${CS_MANAGER}): which CSMs, senders, and accounts need help this week?`,
  csm: 'My book: what needs doing today.',
}

function Shell() {
  const { tab, setTab, filters, setFilters } = useAppState()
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

      <nav className="tabs" role="tablist" aria-label="Dashboard sections">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </nav>
      {tab !== 'about' && <p className="persona-note">{PERSONA_NOTE[filters.persona]}</p>}

      <main>
        {VIEWS[tab] ?? (
          <div className="card">
            <div className="empty">This tab is being built.</div>
          </div>
        )}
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
