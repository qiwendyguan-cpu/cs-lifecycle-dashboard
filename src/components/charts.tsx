// Shared chart pieces. Marks are thin, grids recessive, and every chart has a hover tooltip
// plus a table view (via Card) so no value depends on hovering or on color alone.
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from 'recharts'

export const axisProps = {
  stroke: 'var(--axis)',
  tick: { fill: 'var(--text-2)', fontSize: 12 },
  tickLine: false,
} as const

export function ChartTooltip({ active, payload, label, format = (v: number) => String(v) }: Partial<TooltipContentProps<number, string>> & { format?: (v: number) => string }) {
  if (!active || !payload?.length) return null
  return (
    <div style={{ background: 'var(--surface)', boxShadow: '0 0 0 0.5px var(--border-strong), 0 4px 16px rgba(0,0,0,0.12)', borderRadius: 8, padding: '8px 10px', fontSize: 12 }}>
      <div style={{ color: 'var(--text-2)', marginBottom: 4 }}>{label}</div>
      {[...payload].reverse().map((p) => (
        <div key={String(p.dataKey)} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 10, height: 2, background: p.color, display: 'inline-block' }} aria-hidden="true" />
          <strong style={{ fontWeight: 500 }} className="num">{format(Number(p.value))}</strong>
          <span style={{ color: 'var(--text-2)' }}>{p.name}</span>
        </div>
      ))}
    </div>
  )
}

export function Legend({ items }: { items: { label: string; color: string; shape?: 'rect' | 'line' }[] }) {
  return (
    <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12, color: 'var(--text-2)', marginBottom: 8 }}>
      {items.map((i) => (
        <span key={i.label} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span
            aria-hidden="true"
            style={i.shape === 'line' ? { width: 14, height: 2, background: i.color } : { width: 10, height: 10, borderRadius: 2, background: i.color }}
          />
          {i.label}
        </span>
      ))}
    </div>
  )
}

const BANDS = [
  { key: 'Healthy', color: 'var(--good)', label: 'Healthy (70+)' },
  { key: 'Watch', color: 'var(--warning)', label: 'Watch (50–69)' },
  { key: 'At risk', color: 'var(--critical)', label: 'At risk (under 50)' },
] as const

/** Weekly count of accounts in each health band (stacked). */
export function HealthTrendChart({ data, height = 220 }: { data: { week: string; Healthy: number; Watch: number; 'At risk': number }[]; height?: number }) {
  return (
    <>
      <Legend items={BANDS.map((b) => ({ label: b.label, color: b.color }))} />
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -12 }} barCategoryGap="22%">
            <CartesianGrid vertical={false} stroke="var(--grid)" />
            <XAxis dataKey="week" {...axisProps} interval="preserveStartEnd" minTickGap={24} />
            <YAxis {...axisProps} axisLine={false} allowDecimals={false} />
            <Tooltip content={<ChartTooltip format={(v) => `${v} accounts`} />} cursor={{ fill: 'var(--hover)' }} />
            {[...BANDS].reverse().map((b, i) => (
              <Bar
                key={b.key}
                dataKey={b.key}
                name={b.label}
                stackId="h"
                fill={b.color}
                stroke="var(--surface)"
                strokeWidth={1}
                radius={i === BANDS.length - 1 ? [4, 4, 0, 0] : 0}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </>
  )
}
