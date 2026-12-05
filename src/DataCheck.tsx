// Phase 2 review page: headline totals from the synthetic data, next to the benchmarks
// they should sit near. Temporary; replaced by the dashboard in phase 3.
import { ACCOUNTS as A, SIGNALS as S, AS_OF } from './data/generate.ts'
import * as M from './data/metrics.ts'

const pct = (x: number) => M.fmtPct(x, 1)

function Table({ rows, head }: { rows: (string | number)[][]; head: string[] }) {
  return (
    <table>
      <thead>
        <tr>{head.map((h) => <th key={h}>{h}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>
        ))}
      </tbody>
    </table>
  )
}

export default function DataCheck() {
  const active = M.activeAccounts(A)
  const r = M.retentionAt(A)
  const b = M.arrBridge(A)
  const sig = M.signalStats(S, A)
  const out = M.outcomeByHandoffQuality(A)
  const f = M.renewalForecast(A)
  const e = M.expansionPipeline(A)
  const bt = M.healthBacktest(A)
  const bands = M.healthTrend(A).at(-1)!

  return (
    <main className="check">
      <h1>Data check (phase 2)</h1>
      <p className="muted">
        Synthetic data as of {AS_OF.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}. Review
        these totals before any screens are built. Benchmarks are from the research report and are directional.
      </p>

      <h2>Company and retention</h2>
      <Table
        head={['Metric', 'Value', 'Target or benchmark']}
        rows={[
          ['Active accounts', active.length, '~250 (spec)'],
          ['ARR', M.fmtMoney(M.totalArr(A)), '~$14–15M (spec)'],
          ...(['Enterprise', 'Mid-Market', 'SMB'] as const).map((s) => {
            const xs = active.filter((a) => a.segment === s)
            return [`  ${s}`, `${xs.length} accounts · ${M.fmtMoney(M.totalArr(xs))} · avg ${M.fmtMoney(M.totalArr(xs) / xs.length)}`, s === 'Enterprise' ? '~30, avg ~$200K' : s === 'Mid-Market' ? '~90, avg ~$60K' : '~130, avg ~$15K']
          }),
          ['NRR (trailing 12 months)', pct(r.nrr), 'Median ~101–102%; healthy startup above'],
          ['GRR (trailing 12 months)', pct(r.grr), 'Median 84–91% depending on source'],
          ['Logo churn (12 months)', pct(M.logoChurn(A)), 'SMB-heavy books run higher'],
          ['ARR at risk', M.fmtMoney(M.arrAtRisk(A)), '—'],
        ]}
      />

      <h2>ARR bridge, last 12 months</h2>
      <Table
        head={['Start', '+ New logos', '+ Expansion', '− Contraction', '− Churn', 'End']}
        rows={[[b.start, b.newLogo, b.expansion, b.contraction, b.churn, b.end].map(M.fmtMoney)]}
      />

      <h2>Handoffs</h2>
      <Table
        head={['Metric', 'Value']}
        rows={[
          ['Complete handoffs, last 90 days (A and B)', pct(M.completeHandoffRate(A))],
          ['  Handoff A (Sales → Onboarding)', pct(M.completeHandoffRate(A, 90, 'A'))],
          ['  Handoff B (Onboarding → CSM)', pct(M.completeHandoffRate(A, 90, 'B'))],
          ['Complete handoffs, 6–12 months ago (before fields were required)', pct(M.completeHandoffRateBetween(A, -365, -182).rate)],
          ['Complete handoffs, last 6 months (after fields were required)', pct(M.completeHandoffRateBetween(A, -182, 1).rate)],
          ['Median time to accept (days)', M.medianTimeToAccept(A)],
          ['Median time to kickoff (days)', M.medianTimeToKickoff(A)],
          ['Median time to value, go-lives in last 180 days (days)', M.medianTtv(A)],
          ['On-time go-live', pct(M.onTimeGoLive(A))],
          ['Accounts with overdue promises', `${M.overduePromises(A).accounts} · ${M.fmtMoney(M.overduePromises(A).arr)} ARR`],
        ]}
      />
      <Table
        head={['Month', 'Complete handoffs', 'Handoffs']}
        rows={M.handoffCompletenessTrend(A).map((t) => [t.month, `${t.complete}%`, t.n])}
      />
      <Table
        head={['Outcome', 'Complete handoffs', 'Incomplete handoffs']}
        rows={[
          ['Accounts', out.complete.accounts, out.incomplete.accounts],
          ['Median time to value (days)', out.complete.medianTtv, out.incomplete.medianTtv],
          ['At risk 90 days after go-live', pct(out.complete.atRiskAt90), pct(out.incomplete.atRiskAt90)],
          ['Churn at first renewal', `${pct(out.complete.firstRenewalChurn)} (n=${out.complete.firstRenewals})`, `${pct(out.incomplete.firstRenewalChurn)} (n=${out.incomplete.firstRenewals})`],
        ]}
      />
      <Table
        head={['Sender', 'Role', 'Handoffs (12 months)', 'Complete']}
        rows={M.completenessBySender(A).map((s) => [s.sender, s.role, s.handoffs, pct(s.complete)])}
      />

      <h2>Health</h2>
      <Table
        head={['Band', 'Accounts now']}
        rows={[['Healthy (≥70)', bands.Healthy], ['Watch (50–69)', bands.Watch], ['At risk (<50)', bands['At risk']]]}
      />
      <Table
        head={['Signal red 90 days before renewal', `Churned or downsold (n=${bt.lost})`, `Renewed or expanded (n=${bt.kept})`]}
        rows={bt.rows.map((x) => [x.signal, pct(x.lost), pct(x.kept)])}
      />

      <h2>Risk signals</h2>
      <Table
        head={['Metric', 'Value']}
        rows={[
          ['Signals, last 12 months', sig.total],
          ['Open now', sig.open],
          ['Open and past deadline', sig.overdue],
          ['Answered on time', pct(sig.onTime)],
          ['Save rate (closed signals)', pct(sig.saveRate)],
        ]}
      />
      <Table head={['Action', 'Closed signals', 'Save rate']} rows={M.saveRateByAction(S).map((x) => [x.action, x.closed, pct(x.rate)])} />

      <h2>Renewals and expansion</h2>
      <Table
        head={['Metric', 'Value']}
        rows={[
          ['ARR renewing in next 180 days', `${M.fmtMoney(f.renewing)} (${f.accounts} accounts)`],
          ['Risk-adjusted forecast', M.fmtMoney(f.riskAdjusted)],
          ['Renewal checkpoints done on time', pct(M.checkpointOnTime(A))],
          ['Expansion pipeline', `${M.fmtMoney(e.total)} (${e.count} opportunities)`],
          ...e.bySource.map((s) => [`  ${s.source}`, M.fmtMoney(s.amount)]),
        ]}
      />

      <h2>CSM books</h2>
      <Table
        head={['CSM', 'Coverage', 'Accounts', 'Benchmark', 'ARR', 'Avg health', 'At risk', 'Overdue signals']}
        rows={M.csmBooks(A, S).map((c) => [c.csm, c.coverage, c.accounts, c.benchmark, M.fmtMoney(c.arr), c.avgHealth, c.atRisk, c.overdueSignals])}
      />
    </main>
  )
}
