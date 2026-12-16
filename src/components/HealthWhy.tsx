// Account panel, under the health score (RUBRIC C2): why the score moved in 4 weeks, and the CSM's own
// read of the account next to the system score. The read is saved in this browser only.
import { HEALTH_PART_LABELS, healthBand, type Account } from '../data/generate.ts'
import { healthChange4w } from '../data/metrics.ts'
import { scoreWithRead, whyHealthMoved, type CsmRead } from '../data/healthWhy.ts'
import { useLocalState } from '../localState.ts'
import { Pill, Segmented, healthTone } from './ui.tsx'

type ReadChoice = CsmRead | 'Not set'
const READ_BAND: Record<CsmRead, string> = { Healthy: 'Healthy', Concerned: 'Watch', 'At risk': 'Poor' }

export function HealthWhy({ a }: { a: Account }) {
  const d = healthChange4w(a)
  const moves = whyHealthMoved(a).slice(0, 3)
  const rest = d - moves.reduce((s, m) => s + m.effect, 0)
  const [reads, setReads] = useLocalState<Record<string, { read: CsmRead; at: number }>>('csm-read', {})
  const read = (reads[a.id]?.read ?? 'Not set') as ReadChoice
  const withRead = read === 'Not set' ? null : scoreWithRead(a, read)
  const disagrees = read !== 'Not set' && READ_BAND[read] !== healthBand(a.health)

  const choose = (v: ReadChoice) =>
    setReads((prev) => {
      const next = { ...prev }
      if (v === 'Not set') delete next[a.id]
      else next[a.id] = { read: v, at: Date.now() }
      return next
    })

  return (
    <div className="health-why">
      <div className="small">
        <strong>Last 4 weeks: {d === 0 ? `no change, still ${a.health}` : `${d > 0 ? 'up' : 'down'} ${Math.abs(d)} (${a.healthWeekly[8]} → ${a.health})`}</strong>{' '}
        <span className="muted">
          {d === 0 ? 'New risk signals, if any, are listed above; they feed the score over the coming weeks.' : moves.length === 0 ? 'Spread across all six parts, none standing out.' : 'The parts that moved it most (estimated split):'}
        </span>
        {/* Round 70: one line per part; it was one sentence with six numbers. Score points are after the part's weight. */}
        {d !== 0 && moves.length > 0 && (
          <ul className="why-list">
            {moves.map((m) => (
              <li key={m.part}>
                <span>{HEALTH_PART_LABELS[m.part]}</span>
                <span className="num">{m.change > 0 ? '+' : '−'}{Math.abs(m.change)}</span>
                <span className="muted">{m.effect > 0 ? 'added' : 'cost'} {Math.abs(m.effect).toFixed(1)} score points</span>
              </li>
            ))}
            {Math.abs(rest) >= 0.5 && <li><span>Other parts</span><span /><span className="muted">{rest > 0 ? 'added' : 'cost'} {Math.abs(rest).toFixed(1)} score points</span></li>}
          </ul>
        )}
      </div>

      <div className="health-read">
        <span className="small"><strong>Your read of this account</strong></span>
        <Segmented<ReadChoice>
          label="Your read of this account"
          value={read}
          onChange={choose}
          options={[{ value: 'Not set', label: 'No read' }, { value: 'Healthy', label: 'Healthy' }, { value: 'Concerned', label: 'Concerned' }, { value: 'At risk', label: 'At risk' }]}
        />
      </div>
      {read !== 'Not set' && (
        <div className="small">
          {withRead !== null ? (
            <>
              System score <strong>{a.health}</strong>; with your read in place of survey sentiment:{' '}
              <Pill tone={healthTone(withRead)} dot={false}>{withRead}</Pill>
            </>
          ) : (
            <span className="muted">This score uses partial data, so your read is shown but not blended in.</span>
          )}
          {disagrees && <div className="warn-text">Your read and the score disagree: worth raising with your manager.</div>}
        </div>
      )}
    </div>
  )
}
