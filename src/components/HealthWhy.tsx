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
        <strong>Why it moved in the last 4 weeks</strong> (hollow dot on the chart):{' '}
        {d === 0 ? (
          <span className="muted">the score held at {a.health}. New risk signals, if any, are listed above; they feed the score over the coming weeks.</span>
        ) : moves.length === 0 ? (
          // A small change spread thinly: no single part moved enough to name.
          <>
            {d > 0 ? 'up' : 'down'} {Math.abs(d)} ({a.healthWeekly[8]} → {a.health}), spread across all six parts with none standing out.
          </>
        ) : (
          <>
            {d > 0 ? 'up' : 'down'} {Math.abs(d)} ({a.healthWeekly[8]} → {a.health}), mostly{' '}
            {moves.map((m, i) => (
              <span key={m.part}>
                {i > 0 && (i === moves.length - 1 ? ' and ' : ', ')}
                {/* Round 26: the score points each part moved, after its weight, beside its own change. */}
                {HEALTH_PART_LABELS[m.part].toLowerCase()} {m.change > 0 ? '+' : '−'}{Math.abs(m.change)}{' '}
                <span className="muted">({m.effect > 0 ? '+' : '−'}{Math.abs(m.effect).toFixed(1)} on the score)</span>
              </span>
            ))}
            .
          </>
        )}
      </div>

      <div className="health-read">
        <span className="small"><strong>Your read</strong> <span className="muted">(saved in this browser only)</span></span>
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
