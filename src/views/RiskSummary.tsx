// Risk summary (2026-12-11, user): in the CS manager view, Health score and Risk signals are one page, with no switch.
// My book keeps "Health & risk" with its switch. Routes #/health and #/signals both open this page; #/signals starts
// at the Risk signals section.
// Layout after the CS Ops and Head of CS review (2026-12-11): health tiles → trend → top 5 drops; signal tiles →
// feed (past deadline, largest ARR first) → save rate by playbook; then one More analysis fold for the score model,
// the back-test and the signal rules with on-time rates. Biggest gains and success plans stay in My book; NPS is on
// the Feedback tab.
import { useEffect, useRef } from 'react'
import { useAppState } from '../state.tsx'
import { BacktestCard, HealthView, PartsCard } from './Health.tsx'
import { RulesOnTimeCard, SignalsView } from './Signals.tsx'

export function RiskSummaryView() {
  const { tab } = useAppState()
  const signalsRef = useRef<HTMLElement>(null)
  // After the shell's own scroll-to-top on a tab change (parent effects run after this one).
  useEffect(() => {
    if (tab !== 'signals') return
    const t = setTimeout(() => signalsRef.current?.scrollIntoView({ block: 'start' }), 50)
    return () => clearTimeout(t)
  }, [tab])
  return (
    <div className="stack">
      {/* 2026-12-11 (user): no "Health score" heading; the page opens on the tiles. */}
      <HealthView manager />
      <section aria-labelledby="risk-signals" className="stack" ref={signalsRef}>
        <h2 id="risk-signals" className="page-section-title">Risk signals</h2>
        <SignalsView manager />
      </section>
      <details className="more-analysis">
        <summary><span className="more-analysis-title">More analysis</span> <span className="muted small">What drives the score, how well it predicts churn, and the signal rules with on-time rates</span></summary>
        <div className="stack">
          <PartsCard />
          <BacktestCard />
          <RulesOnTimeCard />
        </div>
      </details>
    </div>
  )
}
