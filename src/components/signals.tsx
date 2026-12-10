import type { Signal, SignalType } from '../data/generate.ts'
import { ACCOUNT_BY_ID, useAppState } from '../state.tsx'
import { fmtMoney, signalDeadline } from '../format.ts'
import { Pill, type Tone } from './ui.tsx'
import { playProgress, usePlays } from './Playbook.tsx'

/** Severity of each signal type, shown with its label (never color alone). */
export const SIGNAL_TONE: Record<SignalType, Tone> = {
  'Champion or sponsor left': 'critical',
  'Support escalation': 'critical',
  'Onboarding stalled': 'critical',
  'Late payment': 'serious',
  'Usage drop': 'serious',
  'Seat reduction': 'serious',
  'Promise overdue': 'serious',
  Detractor: 'warning',
  'Handoff A incomplete': 'warning',
  'Handoff B incomplete': 'warning',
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
      return (ACCOUNT_BY_ID.get(b.accountId)?.arr ?? 0) - (ACCOUNT_BY_ID.get(a.accountId)?.arr ?? 0)
    })
}

export function SignalRows({ signals, limit = 6, empty = 'Nothing needs attention.' }: { signals: Signal[]; limit?: number; empty?: string }) {
  const [plays] = usePlays()
  const { openAccount } = useAppState()
  if (!signals.length) return <div className="empty">{empty}</div>
  return (
    <div className="rows">
      {signals.slice(0, limit).map((s) => {
        const a = ACCOUNT_BY_ID.get(s.accountId)!
        const d = signalDeadline(s, playProgress(s, plays).steps[0] === true)
        return (
          <button className="row" key={s.id} onClick={() => openAccount(a.id)}>
            <div className="row-main">
              <div className="row-title">
                {a.name} <span className="muted num" style={{ fontWeight: 400 }}>· {fmtMoney(a.arr)}</span>
              </div>
              <div className="row-meta" style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <Pill tone={SIGNAL_TONE[s.type]}>{s.type}</Pill>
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
