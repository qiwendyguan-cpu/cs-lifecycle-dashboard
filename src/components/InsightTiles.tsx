// Round 49 (user): tiles that explain their own number. Shared by the tabs so the same number reads the same way.
import type { ReactNode } from 'react'
import { type Account, type Signal } from '../data/generate.ts'
import * as M from '../data/metrics.ts'
import * as I from '../data/insight.ts'
import { ACCOUNT_BY_ID, useAppState } from '../state.tsx'
import { fmtMoney, fmtPct, plural } from '../format.ts'
import { Delta, Tile, type Driver } from './ui.tsx'

/**
 * A tile that totals an amount (ARR by default) over a set of accounts. The lead says whether it is one account, a
 * few or many (or mostly one segment); `detail` adds the context only the caller knows.
 */
export function SetTile({
  label, value, foot, accounts, amount = (a) => a.arr, lead, detail, empty, onClick, hint, danger, drivers, driversLabel, fmt = fmtMoney,
}: {
  label: string; value: ReactNode; foot?: ReactNode; accounts: Account[]; amount?: (a: Account) => number
  lead?: string; detail?: ReactNode; empty?: string; onClick?: () => void; hint?: string; danger?: boolean
  drivers?: Driver[]; driversLabel?: string; fmt?: (n: number) => string
}) {
  const ins = I.setInsight(accounts, amount, fmt)
  return (
    <Tile
      label={label} value={value} foot={foot} onClick={onClick} hint={hint} danger={danger}
      takeaway={accounts.length ? { lead: lead ?? `${I.cap(ins.clause)}.`, detail } : { lead: empty ?? 'None right now.' }}
      drivers={drivers ?? ins.drivers}
      driversLabel={driversLabel}
    />
  )
}

/** "Will renew $1.2M · At risk $300K · Will churn $80K · no call $40K" for a set of renewals. */
export function callMix(xs: Account[]) {
  const by = (f: Account['forecast'] | null) => xs.filter((a) => (a.forecast ?? null) === f)
  const parts: [string, Account[]][] = [['Will renew', by('Will renew')], ['At risk', by('At risk')], ['Will churn', by('Will churn')], ['no call yet', by(null)]]
  return parts.filter(([, ys]) => ys.length).map(([k, ys]) => `${k} ${fmtMoney(M.totalArr(ys))} (${ys.length})`).join(' · ')
}

/** Where a set of signals sits: one account, one signal type, or spread out. */
export function signalInsight(xs: Signal[]) {
  const byAcct = new Map<string, number>()
  const byType = new Map<string, number>()
  for (const s of xs) { byAcct.set(s.accountId, (byAcct.get(s.accountId) ?? 0) + 1); byType.set(s.type, (byType.get(s.type) ?? 0) + 1) }
  const accts = [...byAcct.entries()].sort((a, b) => b[1] - a[1])
  const types = [...byType.entries()].sort((a, b) => b[1] - a[1])
  const n = xs.length
  const topAcct = accts[0], topType = types[0]
  const lead = !n ? ''
    : topAcct && topAcct[1] >= Math.max(2, n * 0.4) ? `${topAcct[1]} of ${n} are on one account, ${ACCOUNT_BY_ID.get(topAcct[0])?.name ?? topAcct[0]}`
    : topType && topType[1] >= n * 0.5 && n >= 3 ? `mostly ${topType[0]} signals (${topType[1]} of ${n}), on ${plural(accts.length, 'account')}`
    : `spread across ${plural(accts.length, 'account')} and ${plural(types.length, 'signal type')}; no type is more than ${fmtPct(M.ratio(topType?.[1] ?? 0, n))}`
  const typeLine = types.slice(0, 3).map(([t, k]) => ({ name: t, value: String(k) }))
  return { lead, typeLine, accounts: accts.length }
}

/** Average health now vs the Trends period ago, with the change split by account (round 49). */
export function HealthAvgTile({ accounts, label = 'Average health', onClick }: { accounts: Account[]; label?: string; onClick: () => void }) {
  const { filters } = useAppState()
  const live = M.activeAccounts(accounts)
  const wk = 12 - M.weeksBack(filters.period)
  const n = live.length || 1
  const avg = Math.round(M.sum(live.map((a) => a.health)) / n)
  const then = Math.round(M.sum(live.map((a) => a.healthWeekly[wk])) / n)
  const ns = I.netSplit(live.map((a) => ({ name: a.name, segment: a.segment, delta: (a.health - a.healthWeekly[wk]) / n, raw: a.health - a.healthWeekly[wk] })), 0.5)
  const bands = { risk: live.filter((a) => a.health < 50).length, watch: live.filter((a) => a.health >= 50 && a.health < 70).length, healthy: live.filter((a) => a.health >= 70).length }
  const down = live.filter((a) => a.health - a.healthWeekly[wk] <= -5).length
  const up = live.filter((a) => a.health - a.healthWeekly[wk] >= 5).length
  const since = M.weeklyTrendSuffix(filters.period)
  return (
    <Tile
      label={label}
      value={avg}
      foot={<Delta value={avg - then} suffix={M.weeklyTrendSuffix(filters.period)} />}
      takeaway={{
        lead: ns.shape === 'flat' ? `About flat ${since}: ${up} accounts rose 5+ points and ${down} fell 5+, and they cancel out.` : `${avg < then ? 'Down' : 'Up'} ${plural(Math.abs(avg - then), 'point')} ${since}, ${I.netClause(ns)}.`,
        detail: `${bands.risk} at risk (under 50), ${bands.watch} watch, ${bands.healthy} healthy. ${up} rose 5+ points, ${down} fell 5+.`,
      }}
      drivers={ns.shape === 'flat' ? undefined : ns.movers.slice(0, 3).map((m) => ({ name: m.name, value: `${m.raw > 0 ? '+' : '−'}${Math.abs(m.raw)} points` }))}
      driversLabel="Moved the average most"
      onClick={onClick}
    />
  )
}

/** Top accounts for a set as driver lines, with a custom value. */
export const accountLines = (xs: Account[], value: (a: Account) => string, n = 3): Driver[] => xs.slice(0, n).map((a) => ({ name: a.name, value: value(a) }))
