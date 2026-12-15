// "What moved this number?" for the Overview tiles that show a change (2026-12-11, user). A few short, numbers-first
// sentences at the top of the tile's pop-up: how much it moved, one account or a pool, real change vs timing, and
// where it sits. The tile itself stays as it is (round 49: analysis inside tiles was reverted).
import { HANDOFF_A_ITEMS, REQUIRED_FIELDS_DAY, dateOf, type Account } from './generate.ts'
import { handoffsInWindow, healthAgo, median } from './metrics.ts'
import { plural } from '../format.ts'

const pts = (n: number) => `${Math.abs(n).toFixed(1)} ${Math.abs(n).toFixed(1) === '1.0' ? 'point' : 'points'}`
const shortName = (a: Account) => a.name.split(' ')[0]
const nameList = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)

interface Part { a: Account; pts: number }

/** Where a change sits, by segment and region: "The drop sits in Commercial and Mid-Market, mostly EMEA; Enterprise is holding." */
function whereItSits(parts: Part[], total: number, word: { change: string; holding: string }): string | null {
  if (Math.abs(total) < 0.05) return null
  const sign = Math.sign(total)
  const group = (key: 'segment' | 'region') => {
    const g = new Map<string, number>()
    for (const p of parts) g.set(p.a[key], (g.get(p.a[key]) ?? 0) + p.pts)
    return [...g].sort((x, y) => (sign < 0 ? x[1] - y[1] : y[1] - x[1]))
  }
  const segs = group('segment')
  const regions0 = group('region')
  // Filtered to one segment: say where it sits by region only.
  if (segs.length <= 1) return regions0.length > 1 && Math.sign(regions0[0][1]) === sign && regions0[0][1] / total >= 0.5 ? `The ${word.change} sits mostly in ${regions0[0][0]}.` : null
  // Segments that carry the change, biggest first, until they cover at least 75% of it.
  const lead: string[] = []
  let covered = 0
  for (const [k, v] of segs) {
    if (Math.sign(v) !== sign || covered / total >= 0.75) break
    lead.push(k); covered += v
  }
  if (!lead.length) return null
  const holding = segs.filter(([k, v]) => !lead.includes(k) && (Math.sign(v) !== sign || Math.abs(v) < Math.abs(total) * 0.1)).map(([k]) => k)
  const regions = group('region')
  const topRegion = regions[0] && Math.sign(regions[0][1]) === sign && regions[0][1] / total >= 0.5 ? regions[0][0] : null
  if (lead.length === segs.length) return `The ${word.change} is spread across every segment${topRegion ? `, mostly ${topRegion}` : ''}.`
  return `The ${word.change} sits in ${nameList(lead)}${topRegion ? `, mostly ${topRegion}` : ''}${holding.length ? `; ${nameList(holding)} ${holding.length === 1 ? 'is' : 'are'} ${word.holding}` : ''}.`
}

/** NRR or GRR: the change over the period, split by account so the parts add up to the change. */
/** Each account's points of the NRR or GRR change over the period; the parts add up to the change. */
export function retentionParts(accounts: Account[], back: number, kind: 'NRR' | 'GRR'): Part[] {
  const m0 = 24 - back
  const start = (m: number) => accounts.filter((a) => a.arrHistory[m - 12] > 0).reduce((s, a) => s + a.arrHistory[m - 12], 0) || 1
  const Sn = start(24), Sb = start(m0)
  const end = (a: Account, m: number) => (kind === 'NRR' ? a.arrHistory[m] : Math.min(a.arrHistory[m], a.arrHistory[m - 12]))
  const net = (a: Account, m: number) => (a.arrHistory[m - 12] > 0 ? end(a, m) - a.arrHistory[m - 12] : 0)
  return accounts.map((a) => ({ a, pts: (net(a, 24) / Sn - net(a, m0) / Sb) * 100 })).filter((p) => p.pts !== 0)
}

/** The tile's pop-up list: accounts by their share of the change, biggest in the direction of the change first. */
export function retentionMovers(accounts: Account[], back: number, periodDays: number, kind: 'NRR' | 'GRR') {
  const parts = retentionParts(accounts, back, kind)
  const total = parts.reduce((s, p) => s + p.pts, 0)
  // Accounts under 0.01 points are left out of the list (they still count in the total).
  const sorted = parts.filter((p) => Math.abs(p.pts) >= 0.005).sort((x, y) => (total < 0 ? x.pts - y.pts : y.pts - x.pts))
  const pts = new Map(parts.map((p) => [p.a.id, p.pts]))
  const m0 = 24 - back
  const fmt = (n: number) => `$${Math.round(n / 1000)}K`
  return {
    accounts: sorted.map((p) => p.a),
    subtitle: `${sorted.length} accounts that moved ${kind} in the last ${periodDays} days, biggest share of the ${total < 0 ? 'drop' : 'rise'} first`,
    note: (a: Account) => {
      const p = pts.get(a.id) ?? 0
      const was = a.arrHistory[m0], now = a.arrHistory[24]
      const what = was > 0 && now === 0 ? `churned (${fmt(was)})` : was !== now ? `${fmt(was)} → ${fmt(now)} in the period` : 'no change in the period; older change left the 12-month window'
      return `${p > 0 ? '+' : '−'}${Math.abs(p).toFixed(2)} pts · ${what}`
    },
  }
}

export function retentionStory(accounts: Account[], back: number, periodDays: number, kind: 'NRR' | 'GRR'): string[] {
  const m0 = 24 - back
  const parts = retentionParts(accounts, back, kind)
  const total = parts.reduce((s, p) => s + p.pts, 0)
  const sum = (xs: Part[]) => xs.reduce((s, p) => s + p.pts, 0)
  const down = total < 0
  const out: string[] = []

  if (Math.abs(total) < 0.05) return [`${kind} held steady over ${periodDays} days (a change of under 0.1 points).`]
  out.push(`${kind} ${down ? 'fell' : 'rose'} ${pts(total)} over ${periodDays} days.`)

  // One account or a pool: the biggest mover in the same direction, as a share of the change.
  const same = parts.filter((p) => Math.sign(p.pts) === Math.sign(total)).sort((x, y) => Math.abs(y.pts) - Math.abs(x.pts))
  const share = same.length ? Math.abs(same[0].pts / total) : 0
  // A small net change can hide big moves that cancel out; then the share of the net change means nothing.
  const gross = Math.abs(sum(same))
  out.push(share > 1 || gross >= Math.abs(total) * 3
    ? `Gains and losses mostly cancel out: ${pts(gross)} moved ${down ? 'down' : 'up'} in all, and the biggest single mover, ${same[0].a.name}, explains ${Math.abs(same[0].pts).toFixed(1)} of it.`
    : share >= 0.5
    ? `It is mostly one account: ${same[0].a.name} explains ${Math.round(share * 100)}%.`
    : `It's a broad trend, not one account: the top account (${shortName(same[0].a)}) explains only ${Math.round(share * 100)}%.`)

  // Real change in the period vs accounts that did nothing (their past change left the 12-month window).
  const moved = (p: Part) => p.a.arrHistory[24] !== p.a.arrHistory[m0]
  const real = parts.filter(moved), windowParts = parts.filter((p) => !moved(p))
  const churn = real.filter((p) => p.a.arrHistory[m0] > 0 && p.a.arrHistory[24] === 0)
  const cut = real.filter((p) => p.a.arrHistory[24] > 0 && p.a.arrHistory[24] < p.a.arrHistory[m0])
  const grew = real.filter((p) => p.a.arrHistory[m0] > 0 && p.a.arrHistory[24] > p.a.arrHistory[m0])
  const lost = [plural(churn.length, 'churn'), plural(cut.length, 'seat cut')].filter((s) => !s.startsWith('0 ')).join(' and ')
  const r = sum(real)
  if (Math.abs(r) >= 0.05) {
    const realDown = r < 0
    const offset = kind === 'NRR' && grew.length ? `, ${Math.abs(sum(grew)) >= Math.abs(sum([...churn, ...cut])) * 0.3 ? 'partly' : 'slightly'} offset by ${plural(grew.length, 'expansion')}` : ''
    out.push(realDown
      ? `${pts(r)} ${Math.abs(r).toFixed(1) === '1.0' ? 'is a real loss' : 'are real losses'}${lost ? ` (${lost}${offset})` : ''}.`
      : `${pts(r)} ${Math.abs(r).toFixed(1) === '1.0' ? 'is' : 'are'} real growth (${plural(grew.length, 'expansion')}${lost ? `, net of ${lost}` : ''}).`)
  }
  const w = sum(windowParts)
  if (Math.abs(w) >= 0.05) {
    const names = windowParts.filter((p) => Math.sign(p.pts) === Math.sign(w)).sort((x, y) => Math.abs(y.pts) - Math.abs(x.pts)).slice(0, 2)
      .filter((p, i) => i === 0 || Math.abs(p.pts) >= Math.abs(w) * 0.2).map((p) => shortName(p.a))
    out.push(w < 0
      ? `${pts(w)} ${Math.abs(w).toFixed(1) === '1.0' ? 'is' : 'are'} old growth leaving the 12-month window, mostly ${nameList(names)}.`
      : `${pts(w)} ${Math.abs(w).toFixed(1) === '1.0' ? 'comes' : 'come'} from old losses leaving the 12-month window, mostly ${nameList(names)}.`)
  }
  const where = whereItSits(parts, total, down ? { change: 'drop', holding: 'holding' } : { change: 'gain', holding: 'flat' })
  if (where) out.push(where)
  return out
}

/** Time to value: median days from signature to go-live, this period vs the one before. */
export function ttvStory(accounts: Account[], periodDays: number): string[] {
  const inWindow = (from: number, to: number) => accounts.filter((a) => {
    if (a.onboarding.goLiveDay === null) return false
    const d = a.closeDay + a.onboarding.goLiveDay
    return d >= from && d < to
  })
  const now = inWindow(-periodDays, 1), prev = inWindow(-2 * periodDays, -periodDays)
  if (!now.length || !prev.length) return [`Too few go-lives to compare: ${plural(now.length, 'go-live')} in the last ${periodDays} days, ${prev.length} before.`]
  const days = (xs: Account[]) => median(xs.map((a) => a.onboarding.goLiveDay!))
  const dNow = days(now), dPrev = days(prev), diff = dNow - dPrev
  const out: string[] = []
  out.push(Math.abs(diff) < 1
    ? `Time to value held at ${Math.round(dNow)} days over ${periodDays} days (${plural(now.length, 'go-live')}, ${prev.length} in the prior ${periodDays}).`
    : `Time to value got ${Math.round(Math.abs(diff))} days ${diff > 0 ? 'slower' : 'faster'} over ${periodDays} days: ${Math.round(dNow)} days median for ${plural(now.length, 'go-live')}, against ${Math.round(dPrev)} for ${prev.length} before.`)
  // One account or a pool: how many went live late, and the slowest.
  const late = now.filter((a) => a.onboarding.goLiveDay! > a.onboarding.plannedGoLiveDay)
  const slowest = [...now].sort((a, b) => b.onboarding.goLiveDay! - a.onboarding.goLiveDay!)[0]
  out.push(late.length <= 1
    ? `${late.length ? `Only ${slowest.name} went live late` : 'Every go-live was on plan'}; the slowest took ${slowest.onboarding.goLiveDay} days.`
    : `${late.length} of ${now.length} went live after their planned date (${prev.filter((a) => a.onboarding.goLiveDay! > a.onboarding.plannedGoLiveDay).length} of ${prev.length} before), led by ${shortName(slowest)} at ${slowest.onboarding.goLiveDay} days.`)
  // Mix vs real: Enterprise go-lives take longer by plan, so more of them raises the median without anyone slipping.
  const ent = (xs: Account[]) => xs.filter((a) => a.segment === 'Enterprise').length / xs.length
  const plan = (xs: Account[]) => median(xs.map((a) => a.onboarding.plannedGoLiveDay))
  const planDiff = plan(now) - plan(prev)
  const entMoved = Math.round(ent(now) * 100) !== Math.round(ent(prev) * 100) ? `, with Enterprise ${Math.round(ent(now) * 100)}% of go-lives (${Math.round(ent(prev) * 100)}% before)` : ''
  if (planDiff <= -2 && diff < -1) out.splice(1, 0, `${Math.round(Math.min(-planDiff, -diff))} of those days come from ${entMoved ? 'the mix of accounts' : 'shorter plans'}, not faster work: the median planned go-live moved from ${Math.round(plan(prev))} to ${Math.round(plan(now))} days${entMoved}.`)
  else if (Math.abs(planDiff) >= 2) out.splice(1, 0, `${Math.round(Math.abs(planDiff))} of those days ${Math.abs(planDiff) >= 1.5 ? 'are' : 'is'} plan, not slippage: the median planned go-live moved from ${Math.round(plan(prev))} to ${Math.round(plan(now))} days${entMoved}.`)
  // Where the late go-lives sit.
  if (late.length >= 2) {
    const by = (key: 'segment' | 'region') => { const g = new Map<string, number>(); for (const a of late) g.set(a[key], (g.get(a[key]) ?? 0) + 1); return [...g].sort((x, y) => y[1] - x[1]) }
    const seg = by('segment')[0], reg = by('region')[0]
    if (new Set(now.map((a) => a.segment)).size > 1) out.push(`The late go-lives sit mostly in ${seg[0]} (${seg[1]} of ${late.length})${reg[1] / late.length >= 0.5 ? `, mostly ${reg[0]}` : ''}.`)
  }
  return out
}

/** Average health score (Risk summary, 2026-12-11, user: "follow the tile on Overview"). Each active account's part of
 *  the change in the average from `wk` weeks ago to now; the parts add up to the change. */
function healthParts(live: Account[], wk: number): Part[] {
  const n = live.length || 1
  return live.map((a) => ({ a, pts: (a.health - healthAgo(a, wk)) / n })).filter((p) => p.pts !== 0)
}

/** The tile's pop-up list: accounts by their share of the change, biggest in its direction first. */
export function healthMovers(live: Account[], wk: number, sinceText: string) {
  const parts = healthParts(live, wk)
  const total = parts.reduce((s, p) => s + p.pts, 0)
  const sorted = parts.filter((p) => Math.abs(p.pts) >= 0.005).sort((x, y) => (total < 0 ? x.pts - y.pts : y.pts - x.pts))
  return {
    accounts: sorted.map((p) => p.a),
    subtitle: `${sorted.length} accounts whose score moved ${sinceText}, biggest share of the ${total < 0 ? 'drop' : 'rise'} first`,
    note: (a: Account) => { const d = a.health - healthAgo(a, wk); return `${d > 0 ? '+' : '−'}${Math.abs(d)} (${healthAgo(a, wk)} → ${a.health}), ${sinceText}` },
  }
}

/** Numbers first: the change, one account or broad, how many moved and crossed under 50, what drove it, where it sits. */
export function healthStory(live: Account[], wk: number, sinceText: string, drivers: { label: string; pts: number }[]): string[] {
  const parts = healthParts(live, wk)
  const total = parts.reduce((s, p) => s + p.pts, 0)
  const n = live.length || 1
  const then = live.reduce((s, a) => s + healthAgo(a, wk), 0) / n, now = live.reduce((s, a) => s + a.health, 0) / n
  const down = total < 0
  if (Math.abs(total) < 0.05) return [`Average health held at ${Math.round(now)} ${sinceText}.`]
  const out = [`Average health ${down ? 'fell' : 'rose'} ${pts(total)} ${sinceText} (${then.toFixed(1)} → ${now.toFixed(1)}).`]
  const same = parts.filter((p) => Math.sign(p.pts) === Math.sign(total)).sort((x, y) => Math.abs(y.pts) - Math.abs(x.pts))
  const top10 = same.slice(0, 10).reduce((s, p) => s + p.pts, 0)
  const share = Math.abs(same[0].pts / total)
  out.push(share >= 0.5
    ? `It is mostly one account: ${same[0].a.name} explains ${Math.round(share * 100)}%.`
    : `It's a broad trend, not one account: the top account (${shortName(same[0].a)}) explains ${Math.round(share * 100)}%, the top 10 ${Math.round(Math.min(1, Math.abs(top10 / total)) * 100)}%.`)
  const fell = live.filter((a) => a.health - healthAgo(a, wk) <= -5).length, rose = live.filter((a) => a.health - healthAgo(a, wk) >= 5).length
  const crossed = live.filter((a) => a.health < 50 && healthAgo(a, wk) >= 50).length, recovered = live.filter((a) => a.health >= 50 && healthAgo(a, wk) < 50).length
  out.push(`${fell} accounts fell 5+ points and ${rose} rose 5+; ${plural(crossed, 'account')} crossed under 50${recovered ? ` and ${recovered} climbed back over` : ''}.`)
  const d = drivers.filter((x) => Math.sign(x.pts) === Math.sign(total)).sort((x, y) => Math.abs(y.pts) - Math.abs(x.pts))
  const dTot = d.reduce((s, x) => s + x.pts, 0)
  if (d.length && Math.abs(dTot) >= 0.05) out.push(`In the last 4 weeks, most of the ${down ? 'drop' : 'rise'} came from ${d[0].label.toLowerCase()} (${Math.round(Math.abs(d[0].pts / dTot) * 100)}%)${d[1] ? ` and ${d[1].label.toLowerCase()} (${Math.round(Math.abs(d[1].pts / dTot) * 100)}%)` : ''}.`)
  const where = whereItSits(parts, total, down ? { change: 'drop', holding: 'holding' } : { change: 'rise', holding: 'flat' })
  if (where) out.push(where)
  return out
}

const pct = (n: number, of: number) => `${Math.round((n / of) * 100)}%`
const tally = <T,>(xs: T[], key: (x: T) => string) => { const g = new Map<string, number>(); for (const x of xs) g.set(key(x), (g.get(key(x)) ?? 0) + 1); return [...g].sort((x, y) => y[1] - x[1]) }
/** The opening line for a rate: "X fell 8.6 points over 90 days: 25 of 35 (71%), against 12 of 15 (80%) before." */
function rateLine(name: string, periodDays: number, good: number, n: number, goodPrev: number, nPrev: number) {
  const d = (good / n - goodPrev / nPrev) * 100
  const counts = `${good} of ${n} (${pct(good, n)}), against ${goodPrev} of ${nPrev} (${pct(goodPrev, nPrev)}) before`
  return { d, line: Math.abs(d) < 0.05 ? `${name} held over ${periodDays} days: ${counts}.` : `${name} ${d < 0 ? 'fell' : 'rose'} ${pts(d)} over ${periodDays} days: ${counts}.` }
}
/** A change worth under two accounts says how small the base is, so nobody reads a trend into it. */
const smallBase = (d: number, n: number, nPrev: number, unit: string) => {
  const worth = (Math.abs(d) / 100) * Math.min(n, nPrev)
  return Math.abs(d) >= 0.05 && worth < 2 ? `The base is small: with ${Math.min(n, nPrev)} ${unit}s ${nPrev <= n ? 'before' : 'now'}, one is worth ${Math.round(100 / Math.min(n, nPrev))} points.` : null
}

/** Complete handoffs (Onboarding, 2026-12-15, user: the same write-up as the Overview tiles). */
export function handoffStory(accounts: Account[], periodDays: number): string[] {
  const all = handoffsInWindow(accounts, 2 * periodDays)
  const now = all.filter((x) => x.handoff.sentDay >= -periodDays), prev = all.filter((x) => x.handoff.sentDay < -periodDays)
  if (!now.length || !prev.length) return ['Too few handoffs to compare.']
  const full = (xs: typeof all) => xs.filter((x) => x.handoff.completeness === 1).length
  const { d, line } = rateLine('Complete handoffs', periodDays, full(now), now.length, full(prev), prev.length)
  const out = [line]
  const small = smallBase(d, now.length, prev.length, 'handoff')
  if (small) out.push(small)
  // The segment whose own rate moved the total most, in the direction of the change.
  if (Math.abs(d) >= 0.05) {
    const segs = [...new Set(now.map((x) => x.account.segment))].map((seg) => {
      const n = now.filter((x) => x.account.segment === seg), p = prev.filter((x) => x.account.segment === seg)
      return { seg, n, p, pts: p.length ? (full(n) / n.length - full(p) / p.length) * (n.length / now.length) : 0 }
    }).filter((x) => Math.sign(x.pts) === Math.sign(d)).sort((x, y) => Math.abs(y.pts) - Math.abs(x.pts))
    if (segs.length && new Set(now.map((x) => x.account.segment)).size > 1) out.push(`${segs[0].seg} moved it most: ${full(segs[0].n)} of ${segs[0].n.length} complete, against ${full(segs[0].p)} of ${segs[0].p.length} before.`)
  }
  // Over the longer periods, the form change sits between the two sides of the comparison.
  if (periodDays >= 180) {
    const since = all.filter((x) => x.handoff.sentDay > REQUIRED_FIELDS_DAY), before = all.filter((x) => x.handoff.sentDay <= REQUIRED_FIELDS_DAY)
    if (since.length && before.length) out.push(`The handoff form has required every item since ${dateOf(REQUIRED_FIELDS_DAY).toLocaleString('en-US', { month: 'short', day: 'numeric' })}: ${pct(full(since), since.length)} complete since then, ${pct(full(before), before.length)} before.`)
  }
  const bad = now.filter((x) => x.handoff.completeness < 1)
  if (bad.length) {
    const ae = tally(bad, (x) => x.handoff.sender)
    out.push(ae.length === 1 ? `${bad.length === 1 ? 'The one incomplete handoff' : `All ${bad.length} incomplete handoffs`} came from ${ae[0][0]}.`
      : ae[0][1] >= 3 && ae[0][1] / bad.length >= 0.5 ? `It is mostly one AE: ${ae[0][0]} sent ${ae[0][1]} of the ${bad.length} incomplete ones.`
      : `It's not one AE: the ${bad.length} incomplete ones came from ${ae.length} AEs, ${ae[0][1] === 1 ? 'one each' : `none with more than ${ae[0][1]}`}.`)
    const items = HANDOFF_A_ITEMS.map((name, i) => ({ name: name.toLowerCase(), n: bad.filter((x) => !x.handoff.items[i]).length })).filter((x) => x.n).sort((x, y) => y.n - x.n)
    const top = items.filter((x) => x.n === items[0].n).slice(0, 2)
    if (items[0].n > 1) out.push(`Missing most often: ${nameList(top.map((x) => x.name))} (${items[0].n} of ${bad.length}${top.length > 1 ? ' each' : ''}).`)
  }
  return out
}

/** On-time go-live: this period's go-lives against the period before. */
export function onTimeStory(accounts: Account[], periodDays: number): string[] {
  const live = (from: number, to: number) => accounts.filter((a) => a.onboarding.goLiveDay !== null && a.closeDay + a.onboarding.goLiveDay >= from && a.closeDay + a.onboarding.goLiveDay < to)
  const now = live(-periodDays, 1), prev = live(-2 * periodDays, -periodDays)
  if (!now.length || !prev.length) return ['Too few go-lives to compare.']
  const over = (a: Account) => a.onboarding.goLiveDay! - a.onboarding.plannedGoLiveDay
  const late = now.filter((a) => over(a) > 0), latePrev = prev.filter((a) => over(a) > 0)
  const { d, line } = rateLine('On-time go-live', periodDays, now.length - late.length, now.length, prev.length - latePrev.length, prev.length)
  const out = [line]
  const small = smallBase(d, now.length, prev.length, 'go-live')
  if (small) out.push(small)
  if (!late.length) return [...out, 'No go-live was late.']
  const days = late.map(over).sort((x, y) => x - y)
  out.push(late.length === 1 ? `The late one, ${late[0].name}, ran ${plural(days[0], 'day')} over.` : `The ${late.length} late ones ran ${days[0]} to ${days[days.length - 1]} days over, ${Math.round(median(days))} at the median${latePrev.length ? ` (${Math.round(median(latePrev.map(over)))} before)` : ''}.`)
  // The step where each late project lost the most time.
  const slip = (a: Account) => {
    let before = 0, best = { name: '', lost: 0 }
    for (const m of a.onboarding.milestones) { if (m.actualDay === null) continue; const l = m.actualDay - m.plannedDay; if (l - before > best.lost) best = { name: m.name.toLowerCase(), lost: l - before }; before = l }
    return best.name
  }
  const step = tally(late.filter(slip), slip)[0]
  if (step && late.length > 1 && step[1] > 1) out.push(`${step[1]} of the ${late.length} lost the most time in ${step[0]}.`)
  // Incomplete handoffs, among the late and the on-time.
  const gap = (xs: Account[]) => xs.filter((a) => a.handoffA.completeness < 1).length
  const ok = now.filter((a) => over(a) <= 0)
  if (late.length >= 3 && ok.length >= 3 && gap(late) / late.length > gap(ok) / ok.length) out.push(`Incomplete handoffs are more common among them: ${gap(late)} of ${late.length} late, against ${gap(ok)} of ${ok.length} on time.`)
  return out
}

/** Draft review time: median days from a handoff draft being ready to the CSM reviewing it. */
export function reviewStory(accounts: Account[], periodDays: number): string[] {
  const all = handoffsInWindow(accounts, 2 * periodDays).map((x) => ({ ...x, days: x.handoff.acceptedDay! - x.handoff.sentDay }))
  const now = all.filter((x) => x.handoff.sentDay >= -periodDays), prev = all.filter((x) => x.handoff.sentDay < -periodDays)
  if (!now.length || !prev.length) return ['Too few drafts to compare.']
  const a = median(now.map((x) => x.days)), b = median(prev.map((x) => x.days))
  const out = [a === b ? `Draft review held at ${a.toFixed(1)} days over ${periodDays} days (${plural(now.length, 'draft')}, ${prev.length} before).` : `Draft review got ${Math.abs(a - b).toFixed(1)} days ${a > b ? 'slower' : 'faster'} over ${periodDays} days: ${a.toFixed(1)} days median for ${plural(now.length, 'draft')}, against ${b.toFixed(1)} for ${prev.length} before.`]
  const slow = now.filter((x) => x.days > 2)
  if (!slow.length) return [...out, 'Every draft was reviewed within 2 days.']
  const by = tally(slow, (x) => x.handoff.receiver)
  out.push(`${slow.length} of ${now.length} took longer than 2 days (${prev.filter((x) => x.days > 2).length} of ${prev.length} before)${by.length > 1 && by[0][1] > 1 ? `, most with ${by[0][0]} (${by[0][1]})` : ''}.`)
  return out
}
