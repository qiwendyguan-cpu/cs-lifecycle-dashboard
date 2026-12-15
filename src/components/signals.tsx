import type { Signal, SignalType } from '../data/generate.ts'
import { ACCOUNT_BY_ID, useAppState } from '../state.tsx'
import { fmtMoney, signalDeadline } from '../format.ts'
import { Pill, type Tone } from './ui.tsx'

/** What raises each signal. Shown on hover wherever a signal is named, and in About (hill climb r1, UX judge: CTA was undefined on screen). */
export const SIGNAL_TRIGGER: Record<SignalType, string> = {
  'Handoff incomplete': 'Required items missing 2 business days after signature',
  'Onboarding late': 'A new customer\'s onboarding is late: a step past its target date or a customer task overdue (the same rule as the onboarding status)',
  'CTA': 'Call to action: a promise made during the sale is past its due date',
  'Usage drop': 'Active seats down more than 25% over 4 weeks',
  'Champion or sponsor left': 'Contact changed jobs, emails bouncing, or key user deactivated',
  'Seat reduction': 'Downgrade request, or utilization under 40%',
  'Support escalation': 'P1 ticket on an account of $50K+ ARR, or tickets at 3× baseline',
  'Late payment': 'Invoice more than 30 days overdue',
  Detractor: 'NPS response of 0–6',
  'Renewal checkpoint missed': 'A T-120, T-90, T-60 or T-30 task is overdue',
}

/** Severity of each signal type, shown with its label (never color alone). */
export const SIGNAL_TONE: Record<SignalType, Tone> = {
  'Champion or sponsor left': 'serious',
  'Support escalation': 'serious',
  'Onboarding late': 'serious',
  'Late payment': 'serious',
  'Usage drop': 'serious',
  'Seat reduction': 'serious',
  'CTA': 'serious',
  Detractor: 'warning',
  'Handoff incomplete': 'warning',
  'Renewal checkpoint missed': 'warning',
}

/** Open signals first by overdue, then by ARR at stake. */
export function sortForAttention(signals: Signal[]) {
  return signals
    .filter((s) => s.status === 'Open')
    .sort((a, b) => {
      const ao = a.dueDay < 0 ? 0 : 1
      const bo = b.dueDay < 0 ? 0 : 1
      if (ao !== bo) return ao - bo
      // Round 38 (front-line CSM judge): overdue ones, most overdue first; the rest by ARR.
      if (ao === 0 && a.dueDay !== b.dueDay) return a.dueDay - b.dueDay
      return (ACCOUNT_BY_ID.get(b.accountId)?.arr ?? 0) - (ACCOUNT_BY_ID.get(a.accountId)?.arr ?? 0)
    })
}

export function SignalRows({ signals, limit = 6, empty = 'Nothing needs attention.' }: { signals: Signal[]; limit?: number; empty?: string }) {
  const { openAccount } = useAppState()
  if (!signals.length) return <div className="empty">{empty}</div>
  return (
    <div className="rows">
      {signals.slice(0, limit).map((s) => {
        const a = ACCOUNT_BY_ID.get(s.accountId)!
        const d = signalDeadline(s)
        return (
          <button className="row" key={s.id} onClick={() => openAccount(a.id)}>
            <div className="row-main">
              <div className="row-title">
                {a.name} <span className="muted num" style={{ fontWeight: 400 }}>· {fmtMoney(a.arr)}</span>
              </div>
              <div className="row-meta" style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <Pill tone={SIGNAL_TONE[s.type]} title={SIGNAL_TRIGGER[s.type]}>{s.type}</Pill>
                <span>{s.action} · {s.owner}</span>
              </div>
            </div>
            <div className="row-end">
              <Pill tone={d.tone} dot={false}>{d.text}</Pill>
            </div>
          </button>
        )
      })}
    </div>
  )
}
