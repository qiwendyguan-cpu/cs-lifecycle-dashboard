// Round 49 (user): every tile explains its own number. These helpers answer, from the data behind a tile, whether a
// total comes from one account, a few, or many, and name the accounts that make up most of it. No scores or invented
// terms: only shares of the total and plain counts.
import { type Account, type Segment } from './generate.ts'
import { fmtMoney, fmtPct, sum } from './metrics.ts'

export interface Mover { name: string; value: number; segment?: Segment }

/** How a total is split across the accounts (or people, or requests) behind it. */
export interface Split {
  total: number
  count: number
  /** Largest first. */
  movers: Mover[]
  topShare: number
  top3Share: number
  /** one: a single item. led: the largest is half or more. few: the top 3 are 70% or more. spread: neither. */
  shape: 'none' | 'one' | 'led' | 'big' | 'few' | 'spread'
}

export function split(xs: Mover[]): Split {
  const movers = xs.filter((x) => x.value > 0).sort((a, b) => b.value - a.value)
  const total = sum(movers.map((x) => x.value))
  const topShare = total ? movers[0].value / total : 0
  const top3Share = total ? sum(movers.slice(0, 3).map((x) => x.value)) / total : 0
  const shape = !movers.length ? 'none' : movers.length === 1 ? 'one' : topShare >= 0.5 ? 'led' : topShare >= 0.35 ? 'big' : movers.length > 3 && top3Share >= 0.7 ? 'few' : 'spread'
  return { total, count: movers.length, movers, topShare, top3Share, shape }
}

const seg = (m: Mover) => (m.segment ? `${m.segment} ` : '')

/**
 * One sentence on where a total comes from, e.g. "62% is one Enterprise account, Acme" or "spread across 14
 * accounts; the largest is 12%". `noun` names what is counted.
 */
export function shapeText(s: Split, noun = 'account', nouns = `${noun}s`): string {
  const top = s.movers[0]
  switch (s.shape) {
    case 'none': return ''
    case 'one': return `all from one ${seg(top)}${noun}, ${top.name}`
    case 'led': return `${fmtPct(s.topShare)} from one ${seg(top)}${noun}, ${top.name}`
    case 'big': return `led by one ${seg(top)}${noun}, ${top.name} (${fmtPct(s.topShare)})`
    case 'few': return `${fmtPct(s.top3Share)} from 3 ${nouns}`
    case 'spread': return `spread across ${s.count} ${nouns}; the largest is ${fmtPct(s.topShare)}`
  }
}

/** Short word for the headline: "one account", "3 accounts", "many accounts". */
export function shapeWord(s: Split, noun = 'account', nouns = `${noun}s`): string {
  return s.shape === 'one' || s.shape === 'led' ? `one ${seg(s.movers[0])}${noun}` : s.shape === 'few' ? `3 ${nouns}` : s.count ? `${s.count} ${nouns}` : `no ${nouns}`
}

/** The top lines shown under a tile: name and amount, largest first. */
export function topLines(s: Split, fmt: (n: number) => string = fmtMoney, n = 3): { name: string; value: string }[] {
  return s.movers.slice(0, n).map((m) => ({ name: m.name, value: fmt(m.value) }))
}

export const moverOf = (a: Account, value: number): Mover => ({ name: a.name, value, segment: a.segment })

/** Total ARR by segment, largest first: "Enterprise 52%". */
export function segmentSplit(xs: Account[], value: (a: Account) => number = (a) => a.arr) {
  const by = new Map<Segment, number>()
  for (const a of xs) by.set(a.segment, (by.get(a.segment) ?? 0) + value(a))
  const total = sum([...by.values()])
  return [...by.entries()].map(([segment, v]) => ({ segment, value: v, share: total ? v / total : 0, n: xs.filter((a) => a.segment === segment).length })).sort((a, b) => b.value - a.value)
}

/** ARR movement per account between two history months (12 months ago = 12, now = 24). */
export function arrMoves(accts: Account[], from: number, to = 24) {
  const lost: Mover[] = []
  const gained: Mover[] = []
  let churned = 0, churnedN = 0, down = 0, downN = 0, up = 0, upN = 0
  for (const a of accts) {
    const then = a.arrHistory[from]
    const now = a.arrHistory[to]
    if (then <= 0) continue
    if (now === 0) { lost.push(moverOf(a, then)); churned += then; churnedN++ }
    else if (now < then) { lost.push(moverOf(a, then - now)); down += then - now; downN++ }
    else if (now > then) { gained.push(moverOf(a, now - then)); up += now - then; upN++ }
  }
  return { lost: split(lost), gained: split(gained), churned, churnedN, down, downN, up, upN }
}

/** Points with one decimal and a real minus sign: "−0.6 pts". */
export const fmtPts = (p: number) => `${p < 0 ? '−' : p > 0 ? '+' : ''}${Math.abs(p).toFixed(1)} pts`

/**
 * The change in NRR (or GRR, with `gross`) between `back` months ago and now, split exactly by account. NRR is
 * 1 + Σ(ARR change over 12 months) / starting ARR, so each account's share of the change is the difference between
 * its term now and its term then. The parts add up to the change shown on the tile.
 */
export function retentionChange(accts: Account[], back: number, gross = false) {
  const terms = (m: number) => {
    const base = accts.filter((a) => a.arrHistory[m - 12] > 0)
    const start = sum(base.map((a) => a.arrHistory[m - 12]))
    const out = new Map<Account, number>()
    for (const a of base) { const ch = a.arrHistory[m] - a.arrHistory[m - 12]; out.set(a, (gross ? Math.min(0, ch) : ch) / start * 100) }
    return out
  }
  const now = terms(24)
  const then = terms(24 - back)
  const rows = [...new Set([...now.keys(), ...then.keys()])].map((a) => {
    const h0 = a.arrHistory[24 - back], h1 = a.arrHistory[24]
    const kind = h0 > 0 && h1 === 0 ? 'churned' as const : h1 < h0 ? 'downsized' as const : h1 > h0 ? 'grew' as const : 'unchanged' as const
    return { a, pts: (now.get(a) ?? 0) - (then.get(a) ?? 0), kind }
  })
  const group = (k: (typeof rows)[number]['kind']) => { const xs = rows.filter((r) => r.kind === k); return { n: xs.length, pts: sum(xs.map((r) => r.pts)) } }
  const net = sum(rows.map((r) => r.pts))
  // The accounts that moved the number the way it went, largest first.
  const movers = rows.filter((r) => (net < 0 ? r.pts < 0 : r.pts > 0)).sort((x, y) => Math.abs(y.pts) - Math.abs(x.pts))
  const share = (n: number) => (net ? sum(movers.slice(0, n).map((r) => Math.abs(r.pts))) / Math.abs(net) : 0)
  const shape = Math.abs(net) < 0.05 ? 'flat' as const : share(1) >= 0.5 ? 'led' as const : share(3) >= 0.7 ? 'few' as const : 'spread' as const
  return { rows, net, churned: group('churned'), downsized: group('downsized'), grew: group('grew'), unchanged: group('unchanged'), movers, shape, top3Pts: sum(movers.slice(0, 3).map((r) => r.pts)) }
}

/** A change split by account: the accounts that moved it the way it went, and how concentrated that is. */
export function netSplit<T extends { name: string; segment?: Segment; delta: number }>(rows: T[], flatBelow = 0.05) {
  const net = sum(rows.map((r) => r.delta))
  const movers = rows.filter((r) => (net < 0 ? r.delta < 0 : r.delta > 0)).sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta))
  const share = (n: number) => (net ? sum(movers.slice(0, n).map((r) => Math.abs(r.delta))) / Math.abs(net) : 0)
  const shape = Math.abs(net) < flatBelow ? 'flat' as const : share(1) >= 0.5 ? 'led' as const : movers.length > 3 && share(3) >= 0.7 ? 'few' as const : 'spread' as const
  return { net, movers, shape, share1: share(1), share3: share(3) }
}

/** "mostly one Mid-Market account, Jasperline" / "mostly 3 accounts (72%)" / "spread out: the largest account is 17%". */
export function netClause(ns: ReturnType<typeof netSplit>): string {
  const top = ns.movers[0]
  if (!top) return ''
  if (ns.shape === 'led') return `mostly one ${top.segment ? `${top.segment} ` : ''}account, ${top.name} (${fmtPct(Math.min(1, ns.share1))} of it)`
  if (ns.shape === 'few') return `mostly 3 accounts (${fmtPct(Math.min(1, ns.share3))} of it)`
  return `spread out: the largest single account is ${fmtPct(Math.min(1, ns.share1))} of it`
}

/**
 * For a tile that totals ARR (or another amount) over a set of accounts: is it one account, a few, or many, and
 * does one segment hold most of it? Returns the clause for the lead, a segment line, and the top accounts.
 */
export function setInsight(xs: Account[], value: (a: Account) => number = (a) => a.arr, fmt: (n: number) => string = fmtMoney) {
  const s = split(xs.map((a) => moverOf(a, value(a))))
  const segs = segmentSplit(xs, value)
  const lead = segs[0]
  // A segment "holds most of it" only when it is 60%+ of the amount with fewer than half of the accounts.
  const segHeavy = lead && xs.length > 3 && lead.share >= 0.6 && lead.n < xs.length / 2
  const clause = segHeavy
    ? `mostly ${lead.segment}: ${plural(lead.n, 'account')} hold ${fmtPct(lead.share)} of it`
    : s.shape === 'one' ? `one account, ${s.movers[0].name}`
    : s.shape === 'led' ? `mostly one ${s.movers[0].segment} account, ${s.movers[0].name} (${fmtPct(s.topShare)})`
    : s.shape === 'big' ? `led by one ${s.movers[0].segment} account, ${s.movers[0].name} (${fmtPct(s.topShare)})`
    : s.shape === 'few' ? `mostly 3 accounts (${fmtPct(s.top3Share)} of it)`
    : s.count ? `spread across ${s.count} accounts; the largest is ${fmtPct(s.topShare)}` : ''
  const segLine = segs.filter((g) => g.value > 0).map((g) => `${g.segment} ${fmtPct(g.share)}`).join(' · ')
  return { split: s, clause, segLine, drivers: topLines(s, fmt), segs }
}

export const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`
export const cap = (t: string) => (t ? t[0].toUpperCase() + t.slice(1) : t)

/**
 * Is a backlog one person's? Compares their share of it with their share of the base it comes from, so a CSM with
 * the largest book is not singled out just for having the most accounts. E.g. "40 of 75 are Sofia Rossi's (53%),
 * against 48% of all open signals: in line with that share".
 */
export function ownerShare(name: string, k: number, n: number, baseK: number, baseN: number, baseNoun: string) {
  const s = n ? k / n : 0
  const b = baseN ? baseK / baseN : 0
  const verdict = s - b >= 0.15 ? 'well above that share' : s - b <= -0.15 ? 'below that share' : 'in line with that share'
  return `${k} of ${n} are ${name}'s (${fmtPct(s)}), against ${fmtPct(b)} of ${baseNoun}: ${verdict}`
}
/** Counts per name, most first. */
export const tally = (xs: string[]) => [...xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<string, number>()).entries()].sort((a, b) => b[1] - a[1])
