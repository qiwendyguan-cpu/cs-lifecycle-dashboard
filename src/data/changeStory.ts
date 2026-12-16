// "What moved this number?" for the Overview tiles that show a change (2026-12-11, user). A few short, numbers-first
// sentences at the top of the tile's pop-up: how much it moved, one account or a pool, real change vs timing, and
// where it sits. The tile itself stays as it is (round 49: analysis inside tiles was reverted).
// 2026-12-15 (user): the first sentence is the conclusion (the change and its main cause), the second says where; then at
// most two or three short facts behind it. Readable in a few seconds. The period is in the heading, so it is not repeated.
import { HANDOFF_A_ITEMS, REQUIRED_FIELDS_DAY, dateOf, type Account } from './generate.ts'
import { handoffsInWindow, healthAgo, median } from './metrics.ts'
import { plural } from '../format.ts'

/** From this share up, time to value moved because different projects went live, not because work got faster or slower. */
const MOSTLY_PLAN = 0.6
const pts = (n: number) => `${Math.abs(n).toFixed(1)} pts`
const upDown = (n: number) => (n < 0 ? 'down' : 'up')
const shortName = (a: Account) => a.name // full: two customers can share a first word
const nameList = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)

interface Part { a: Account; pts: number }
/** `now`: ARR that changed in the period. `old`: an older change entering or leaving the 12-month window. now + old = pts. */
interface RetentionPart extends Part { now: number; old: number }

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
  if (segs.length <= 1) return regions0.length > 1 && Math.sign(regions0[0][1]) === sign && regions0[0][1] / total >= 0.5 ? `The ${word.change} is mostly in ${regions0[0][0]}.` : null
  // Segments that carry the change, biggest first, until they cover at least 75% of it.
  const lead: string[] = []
  let covered = 0
  for (const [k, v] of segs) {
    if (Math.sign(v) !== sign || covered / total >= 0.75) break
    lead.push(k); covered += v
  }
  if (!lead.length) return null
  const holding = segs.filter(([k, v]) => !lead.includes(k) && ((sign < 0 && v > 0) || Math.abs(v) < Math.abs(total) * 0.1)).map(([k]) => k)
  const regions = group('region')
  const topRegion = regions.length > 1 && regions[0] && Math.sign(regions[0][1]) === sign && regions[0][1] / total >= 0.5 ? regions[0][0] : null
  if (lead.length === segs.length) return `The ${word.change} is spread across every segment${topRegion ? `, mostly ${topRegion}` : ''}.`
  return `The ${word.change} is in ${nameList(lead)}${topRegion ? `, mostly ${topRegion}` : ''}${holding.length ? `; ${nameList(holding)} ${holding.length === 1 ? 'is' : 'are'} ${word.holding}` : ''}.`
}

/** NRR or GRR: the change over the period, split by account so the parts add up to the change. */
/** Each account's points of the NRR or GRR change over the period; the parts add up to the change. */
export function retentionParts(accounts: Account[], back: number, kind: 'NRR' | 'GRR'): RetentionPart[] {
  const m0 = 24 - back
  const start = (m: number) => accounts.filter((a) => a.arrHistory[m - 12] > 0).reduce((s, a) => s + a.arrHistory[m - 12], 0) || 1
  const Sn = start(24), Sb = start(m0)
  const end = (a: Account, m: number) => (kind === 'NRR' ? a.arrHistory[m] : Math.min(a.arrHistory[m], a.arrHistory[m - 12]))
  const net = (a: Account, m: number) => (a.arrHistory[m - 12] > 0 ? end(a, m) - a.arrHistory[m - 12] : 0)
  // Round 72 (CS Ops judge): an account that moved in the period also carries its older change, so each account is split.
  const inPeriod = (a: Account) => {
    const base = a.arrHistory[12]
    if (base <= 0) return 0
    const at = (m: number) => (kind === 'NRR' ? a.arrHistory[m] : Math.min(a.arrHistory[m], base))
    return ((at(24) - at(m0)) / Sn) * 100
  }
  return accounts.map((a) => { const pts = (net(a, 24) / Sn - net(a, m0) / Sb) * 100, now = inPeriod(a); return { a, pts, now, old: pts - now } }).filter((p) => p.pts !== 0 || p.now !== 0)
}

/** The tile's pop-up list: accounts by their share of the change, biggest in the direction of the change first. */
export function retentionMovers(accounts: Account[], back: number, periodDays: number, kind: 'NRR' | 'GRR') {
  const parts = retentionParts(accounts, back, kind)
  const total = parts.reduce((s, p) => s + p.pts, 0)
  // Accounts under 0.01 points are left out of the list (they still count in the total).
  // Round 71 (Head of CS): accounts that changed in the period lead; ones whose older change aged out follow.
  // Round 74 (Head of CS): unless older changes are the main cause, as the note then says. Then the list follows the whole effect.
  const now = parts.reduce((s, p) => s + p.now, 0), old = total - now
  const whole = Math.abs(old) > Math.abs(now) && Math.sign(old) === Math.sign(total)
  const still = (p: RetentionPart) => (whole ? 0 : Number(Math.abs(p.now) < 0.005))
  const dir = total < 0 ? 1 : -1
  const sorted = parts.filter((p) => Math.abs(p.pts) >= 0.005 || Math.abs(p.now) >= 0.005).sort((x, y) => still(x) - still(y) || dir * (whole ? x.pts - y.pts : still(x) ? x.old - y.old : x.now - y.now))
  const byId = new Map(parts.map((p) => [p.a.id, p]))
  const m0 = 24 - back
  const fmt = (n: number) => `$${Math.round(n / 1000)}K`
  return {
    accounts: sorted.map((p) => p.a),
    noteLabel: `Effect on ${kind}`,
    subtitle: `${sorted.length} accounts that moved ${kind} in the last ${periodDays} days, biggest ${whole ? (total < 0 ? 'drop' : 'rise') : total < 0 ? 'loss in the period' : 'gain in the period'} first`,
    note: (a: Account) => {
      const p = byId.get(a.id) ?? { now: 0, old: 0 }
      const signed = (n: number) => `${n > 0 ? '+' : '−'}${Math.abs(n).toFixed(2)} pts`
      const was = a.arrHistory[m0], now = a.arrHistory[24]
      const what = was > 0 && now === 0 ? `churned (${fmt(was)})` : was !== now ? `${fmt(was)} → ${fmt(now)} in the period` : 'no change in the period'
      const older = Math.abs(p.old) >= (Math.abs(p.now) < 0.005 ? 0.005 : 0.05) ? // beside a real change, only when it matters
        `${signed(p.old)} from older changes leaving the 12-month window` : ''
      if (whole && Math.abs(p.now) >= 0.005 && older) return `${signed(p.now + p.old)} in all · ${what}; ${older}`
      return Math.abs(p.now) < 0.005 ? `${older || signed(p.old)} · ${what}` : `${signed(whole ? p.now + p.old : p.now)} · ${what}${older ? `; ${older}` : ''}`
    },
  }
}

export function retentionStory(accounts: Account[], back: number, kind: 'NRR' | 'GRR'): string[] {
  const m0 = 24 - back
  const parts = retentionParts(accounts, back, kind)
  const total = parts.reduce((s, p) => s + p.pts, 0)
  const sum = (xs: Part[]) => xs.reduce((s, p) => s + p.pts, 0)
  if (Math.abs(total) < 0.05) return [`${kind} held steady, with a change of under 0.1 pts.`]

  // Change made in the period, against accounts that did nothing (their older change left the 12-month window).
  const real: Part[] = parts.filter((p) => p.now !== 0).map((p) => ({ a: p.a, pts: p.now }))
  const windowParts: Part[] = parts.filter((p) => Math.abs(p.old) > 1e-9).map((p) => ({ a: p.a, pts: p.old }))
  const churn = real.filter((p) => p.a.arrHistory[m0] > 0 && p.a.arrHistory[24] === 0)
  const cut = real.filter((p) => p.a.arrHistory[24] > 0 && p.a.arrHistory[24] < p.a.arrHistory[m0])
  const grew = real.filter((p) => p.a.arrHistory[m0] > 0 && p.a.arrHistory[24] > p.a.arrHistory[m0])
  const lost = nameList([plural(churn.length, 'churn'), plural(cut.length, 'seat cut')].filter((x) => !x.startsWith('0 ')))
  const r = sum(real)
  // Rounded parts add up to the rounded total (round 71, CS Ops: 2.1 + 1.2 under a 3.4 headline).
  const r1 = (n: number) => Math.round(n * 10) / 10
  const w = Math.abs(r) >= 0.05 && Math.abs(sum(windowParts)) >= 0.05 ? r1(total) - r1(r) : sum(windowParts)
  const down = total < 0
  const older = down ? (kind === 'NRR' ? 'older growth' : 'older gains') : 'older losses'

  // The conclusion: the change and its main cause.
  const same = parts.filter((p) => Math.sign(p.pts) === Math.sign(total)).sort((x, y) => Math.abs(y.pts) - Math.abs(x.pts))
  const top = same[0], share = Math.abs(top.pts / total)
  const oneAccount = share >= 0.5 && Math.abs(sum(same)) < Math.abs(total) * 3
  const spread = share < 0.3 ? ' across many accounts' : `, led by ${top.a.name}`
  const base = accounts.filter((a) => a.arrHistory[12] > 0)
  const level = (base.reduce((s, a) => s + (kind === 'NRR' ? a.arrHistory[24] : Math.min(a.arrHistory[24], a.arrHistory[12])), 0) / (base.reduce((s, a) => s + a.arrHistory[12], 0) || 1)) * 100
  const change = `${kind} ${upDown(total)} ${pts(total)} to ${level.toFixed(1)}%`
  const out: string[] = []
  if (Math.abs(total) < 0.5) out.push(`${kind} almost flat (${upDown(total)} ${pts(total)}): gains and losses cancelled out.`)
  else if (oneAccount) {
    const has = (xs: Part[]) => xs.some((p) => p.a === top.a && Math.abs(p.pts) >= Math.abs(top.pts) / 2)
    const was = has(churn) ? 'churn' : has(cut) ? 'seat cut' : has(grew) ? 'expansion' : null
    out.push(was ? `${change}, mostly from one ${top.a.segment} ${was} (${top.a.name}).` : `${change}, mostly from one account: ${top.a.name}, whose ${older} left the 12-month window.`)
  } else if (Math.sign(r) !== Math.sign(total)) out.push(`${change}, only because ${older} left the 12-month window.`)
  else if (Math.sign(w) === Math.sign(total) && Math.abs(r / total) >= 0.4 && Math.abs(r / total) <= 0.6) out.push(`${change}, about half from ${down ? 'new losses' : 'new growth'} and half from ${older} leaving the 12-month window.`)
  else if (Math.abs(r) > Math.abs(w) || Math.sign(w) !== Math.sign(total)) out.push(`${change}, mostly from ${down ? (Math.abs(sum(churn)) >= Math.abs(sum(cut)) ? (cut.length ? 'churn and seat cuts' : 'churn') : (churn.length ? 'seat cuts and churn' : 'seat cuts')) : 'expansion'}${spread}.`)
  else out.push(`${change}, mostly from ${older} leaving the 12-month window.`)
  const where = whereItSits(parts, total, down ? { change: 'drop', holding: 'holding' } : { change: 'gain', holding: 'flat' })
  if (where && Math.abs(total) >= 0.5) out.push(where)

  // The facts behind it. The window is spelled out once.
  const leaving = out[0].includes('12-month window') ? 'dropping out' : 'leaving the 12-month window'
  if (Math.abs(r) >= 0.05) out.push(r < 0
    ? `${lost || 'Smaller contracts'}${kind === 'NRR' && grew.length ? `, net of ${plural(grew.length, 'expansion')},` : ''} cost ${pts(r)}.`
    : `${plural(grew.length, 'expansion')}${lost ? `, net of ${lost},` : ''} added ${pts(r)}.`)
  if (Math.abs(w) >= 0.05) {
    const names = windowParts.filter((p) => Math.sign(p.pts) === Math.sign(w)).sort((x, y) => Math.abs(y.pts) - Math.abs(x.pts)).slice(0, 2)
      .filter((p, i) => i === 0 || Math.abs(p.pts) >= Math.abs(w) * 0.2)
    // Round 74 (Head of CS): "mostly X" was said of a quarter of it. Mostly means over half.
    const who = Math.abs(sum(names)) > Math.abs(w) / 2 ? `mostly ${nameList(names.map((p) => shortName(p.a)))}` : `the largest ${shortName(names[0].a)} (${pts(names[0].pts)})`
    out.push(w < 0
      ? `${kind === 'NRR' ? 'Older growth' : 'Older gains'} ${leaving} cost ${r < 0 ? 'another ' : ''}${pts(w)}, ${who}.`
      : `Older losses ${leaving} ${r < 0 ? 'gave back' : 'added'} ${pts(w)}, ${who}.`)
  }
  return out
}

/** Why the median moved, when it was the mix and not the work: "fewer go-lives were Enterprise" (round 76, CS Ops judge). */
export const ttvWhy = (accounts: Account[], periodDays: number) => /mostly because (.*), not because/.exec(ttvStory(accounts, periodDays)[0])?.[1]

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
  const n1 = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1))
  const day = (x: number) => `${n1(Math.abs(x))} ${Math.abs(x) === 1 ? 'day' : 'days'}`
  const isLate = (a: Account) => a.onboarding.goLiveDay! > a.onboarding.plannedGoLiveDay
  const late = now.filter(isLate), latePrev = prev.filter(isLate)
  // Mix vs real: Enterprise go-lives take longer by plan, so more or fewer of them moves the median on its own.
  const ent = (xs: Account[]) => Math.round((xs.filter((a) => a.segment === 'Enterprise').length / xs.length) * 100)
  const plan = (xs: Account[]) => median(xs.map((a) => a.onboarding.plannedGoLiveDay))
  const planDiff = plan(now) - plan(prev)
  const planShare = Math.abs(diff) >= 1 ? planDiff / diff : 0
  const faster = diff < 0
  const mix = faster ? ent(now) < ent(prev) : ent(now) > ent(prev)
  const out: string[] = []
  const head = `Time to value ${upDown(diff)} ${day(diff)} to ${Math.round(dNow)}`
  if (Math.abs(diff) < 1) out.push(late.length / now.length - latePrev.length / prev.length >= 0.1 ? `Time to value steady at ${Math.round(dNow)} days, but more go-lives ran late.` : `Time to value steady at ${Math.round(dNow)} days.`)
  else if (planShare >= MOSTLY_PLAN) out.push(`${head}, mostly because ${mix ? `${faster ? 'fewer' : 'more'} go-lives were Enterprise` : `plans were ${faster ? 'shorter' : 'longer'}`}, ${faster ? 'not because work sped up' : 'not because of delays'}.`)
  else if (planShare >= 0.3) out.push(`${head}, partly from ${faster ? 'shorter' : 'longer'} plans and partly from ${faster ? 'faster work' : 'delays'}.`)
  else out.push(`${head}, and onboarding really got ${faster ? 'faster' : 'slower'}: planned times ${Math.abs(planDiff) < 2 ? 'barely changed' : 'did not drive it'}.`)
  if (planShare >= 0.3) out.push(`The median plan went from ${Math.round(plan(prev))} to ${Math.round(plan(now))} days${mix ? `, with Enterprise at ${ent(now)}% of go-lives, against ${ent(prev)}% before` : ''}.`)
  const seg = tally(late, (a) => a.segment)[0]
  out.push(!late.length ? 'Every go-live was on plan.'
    : `${late.length} of ${now.length} went live late, against ${latePrev.length} of ${prev.length} before${late.length > 1 && seg[1] / late.length > 0.5 && new Set(now.map((a) => a.segment)).size > 1 ? `, mostly in ${seg[0]}` : ''}.`)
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
    noteLabel: 'Score change',
    subtitle: `${sorted.length} accounts whose score moved ${sinceText}, biggest share of the ${total < 0 ? 'drop' : 'rise'} first`,
    note: (a: Account) => { const d = a.health - healthAgo(a, wk); return `${d > 0 ? '+' : '−'}${Math.abs(d)} (${healthAgo(a, wk)} → ${a.health}), ${sinceText}` },
  }
}

/** Numbers first: the change, one account or broad, how many moved and crossed under 50, what drove it, where it sits. */
export function healthStory(live: Account[], wk: number, drivers: { label: string; pts: number }[]): string[] {
  const parts = healthParts(live, wk)
  const total = parts.reduce((s, p) => s + p.pts, 0)
  const n = live.length || 1
  const now = live.reduce((s, a) => s + a.health, 0) / n
  const down = total < 0
  if (Math.abs(total) < 0.05) return [`Average health steady at ${Math.round(now)}.`]
  const same = parts.filter((p) => Math.sign(p.pts) === Math.sign(total)).sort((x, y) => Math.abs(y.pts) - Math.abs(x.pts))
  const share = Math.abs(same[0].pts / total)
  const fell = live.filter((a) => a.health - healthAgo(a, wk) <= -5).length, rose = live.filter((a) => a.health - healthAgo(a, wk) >= 5).length
  const crossed = live.filter((a) => a.health < 50 && healthAgo(a, wk) >= 50).length, recovered = live.filter((a) => a.health >= 50 && healthAgo(a, wk) < 50).length
  const head = `Average health ${upDown(total)} ${pts(total)} to ${Math.round(now)}`
  const out = [share >= 0.5 ? `${head}, mostly from one account (${same[0].a.name}).`
    : down && crossed ? `${head}, a broad slide that took ${plural(crossed, 'account')} under 50.`
    : `${head}, spread across many accounts.`]
  const where = whereItSits(parts, total, down ? { change: 'drop', holding: 'holding' } : { change: 'rise', holding: 'flat' })
  if (where) out.push(where)
  const d = drivers.filter((x) => Math.sign(x.pts) === Math.sign(total)).sort((x, y) => Math.abs(y.pts) - Math.abs(x.pts))
  const dTot = d.reduce((s, x) => s + x.pts, 0)
  if (d.length && Math.abs(dTot) >= 0.05) out.push(`In the last 4 weeks, ${d[0].label.toLowerCase()}${d[1] ? `, plus ${d[1].label.toLowerCase()},` : ''} drove an estimated ${Math.round(Math.abs((d[0].pts + (d[1]?.pts ?? 0)) / dTot) * 100)}% of the ${down ? 'drop' : 'rise'}.`)
  out.push(`${plural(fell, 'account')} fell 5+ points and ${rose} rose${recovered ? `; ${recovered} climbed back over 50` : ''}.`)
  return out
}

const pct = (n: number, of: number) => `${Math.round((n / of) * 100)}%`
const tally = <T,>(xs: T[], key: (x: T) => string) => { const g = new Map<string, number>(); for (const x of xs) g.set(key(x), (g.get(key(x)) ?? 0) + 1); return [...g].sort((x, y) => y[1] - x[1]) }
/** The opening of a rate's note: "X down 8.6 pts to 71%", and the change itself. */
function rateHead(name: string, good: number, n: number, goodPrev: number, nPrev: number) {
  const d = (good / n - goodPrev / nPrev) * 100
  return { d, flat: Math.abs(d) < 0.05, head: Math.abs(d) < 0.05 ? `${name} flat at ${pct(good, n)}` : `${name} ${upDown(d)} ${pts(d)} to ${pct(good, n)}` }
}

/** Complete handoffs (Onboarding, 2026-12-15, user: the same write-up as the Overview tiles). */
export function handoffStory(accounts: Account[], periodDays: number): string[] {
  const all = handoffsInWindow(accounts, 2 * periodDays)
  const now = all.filter((x) => x.handoff.sentDay >= -periodDays), prev = all.filter((x) => x.handoff.sentDay < -periodDays)
  if (!now.length || !prev.length) return ['Too few handoffs to compare.']
  const full = (xs: typeof all) => xs.filter((x) => x.handoff.completeness === 1).length
  const { d, flat, head } = rateHead('Complete handoffs', full(now), now.length, full(prev), prev.length)
  const bad = now.filter((x) => x.handoff.completeness < 1)
  // The segment whose own rate moved the total most, in the direction of the change.
  const many = new Set(now.map((x) => x.account.segment)).size > 1
  const seg = flat || !many ? undefined : [...new Set(now.map((x) => x.account.segment))].map((name) => {
    const n = now.filter((x) => x.account.segment === name), p = prev.filter((x) => x.account.segment === name)
    return { name, n, p, pts: p.length ? (full(n) / n.length - full(p) / p.length) * (n.length / now.length) : 0 }
  }).filter((x) => Math.sign(x.pts) === Math.sign(d)).sort((x, y) => Math.abs(y.pts) - Math.abs(x.pts))[0]
  const ae = tally(bad, (x) => x.handoff.sender)
  const oneAe = bad.length >= 3 && ae[0][1] >= 3 && ae[0][1] / bad.length >= 0.5
  const since = all.filter((x) => x.handoff.sentDay > REQUIRED_FIELDS_DAY), before = all.filter((x) => x.handoff.sentDay <= REQUIRED_FIELDS_DAY)
  // Over the longer periods, the form change sits between the two sides of the comparison.
  const form = d > 0 && periodDays >= 180 && since.length > 0 && before.length > 0
  const out = [form ? `${head}, after the form began requiring every item on ${dateOf(REQUIRED_FIELDS_DAY).toLocaleString('en-US', { month: 'short', day: 'numeric' })}.`
    : flat ? `${head}${bad.length ? `: ${bad.length} of ${now.length} still had gaps` : ''}.`
    : d < 0 && oneAe ? `${head}, mostly from one AE (${ae[0][0]}).`
    : seg ? `${head}, led by ${seg.name}.`
    : `${head}.`]
  if (form) out.push(`${pct(full(since), since.length)} have been complete since then, against ${pct(full(before), before.length)} before.`)
  // Under two handoffs' worth of change: say how few there are.
  if (!flat && (Math.abs(d) / 100) * Math.min(now.length, prev.length) < 2) out.push(`Small numbers, so watch it rather than act: ${full(now)} of ${now.length} complete, against ${full(prev)} of ${prev.length} before.`)
  if (seg) out.push(`${seg.name} ${d < 0 ? 'fell' : 'rose'} to ${full(seg.n)} of ${seg.n.length}, from ${full(seg.p)} of ${seg.p.length}.`)
  if (bad.length) {
    const items = HANDOFF_A_ITEMS.map((name, i) => ({ name: name.toLowerCase(), n: bad.filter((x) => !x.handoff.items[i]).length })).filter((x) => x.n).sort((x, y) => y.n - x.n)
    const top = items.filter((x) => x.n === items[0].n).slice(0, 2)
    const who = ae.length === 1 ? `came from ${ae[0][0]}` : `came from ${ae.length} AEs${oneAe ? `, mostly ${ae[0][0]}` : ae.length > 2 ? ', not one' : ''}`
    out.push(`The ${bad.length === 1 ? 'incomplete one' : `${bad.length} incomplete ones`} ${who}${items[0].n > 1 ? `, most often missing ${top.map((x) => x.name).join(' or ')}` : ''}.`)
  }
  return out
}

/** The step where a late project lost the most time. */
export function slowStep(a: Account): string {
  let before = 0, best = { name: '', lost: 0 }
  for (const m of a.onboarding.milestones) { if (m.actualDay === null) continue; const l = m.actualDay - m.plannedDay; if (l - before > best.lost) best = { name: m.name.toLowerCase(), lost: l - before }; before = l }
  return best.name
}

/** On-time go-live: this period's go-lives against the period before. */
export function onTimeStory(accounts: Account[], periodDays: number): string[] {
  const live = (from: number, to: number) => accounts.filter((a) => a.onboarding.goLiveDay !== null && a.closeDay + a.onboarding.goLiveDay >= from && a.closeDay + a.onboarding.goLiveDay < to)
  const now = live(-periodDays, 1), prev = live(-2 * periodDays, -periodDays)
  if (!now.length || !prev.length) return ['Too few go-lives to compare.']
  const over = (a: Account) => a.onboarding.goLiveDay! - a.onboarding.plannedGoLiveDay
  const late = now.filter((a) => over(a) > 0), latePrev = prev.filter((a) => over(a) > 0)
  const { d, flat, head } = rateHead('On-time go-live', now.length - late.length, now.length, prev.length - latePrev.length, prev.length)
  const slip = slowStep
  const step = late.length > 1 ? tally(late.filter(slip), slip)[0] : undefined
  const mainStep = step && step[1] > 1 && step[1] / late.length > 0.5 ? step : undefined
  const worth = Math.round((Math.abs(d) / 100) * now.length)
  const out = [flat ? `${head}.`
    : worth <= 2 ? `${head}, a change of only about ${plural(Math.max(1, worth), 'go-live')}.`
    : d < 0 && mainStep ? `${head}, mostly from delays in ${mainStep[0]}.`
    : `${head}, with ${d < 0 ? 'more' : 'fewer'} go-lives running late.`]
  if (!late.length) return [...out, 'No go-live was late.']
  if (mainStep) out.push(`${mainStep[0][0].toUpperCase()}${mainStep[0].slice(1)} is the weak spot: ${mainStep[1]} of the ${late.length} late ones lost the most time there.`)
  const med = Math.round(median(late.map(over)))
  out.push(late.length === 1 ? `${late[0].name} was the only late one, by ${plural(over(late[0]), 'day')}.`
    : `${late.length} of ${now.length} went live late, typically by ${plural(med, 'day')}, against ${latePrev.length} of ${prev.length} before.`)
  // Incomplete handoffs, among the late and the on-time.
  const gap = (xs: Account[]) => xs.filter((a) => a.handoffA.completeness < 1).length
  const ok = now.filter((a) => over(a) <= 0)
  if (late.length >= 3 && ok.length >= 3 && gap(late) / late.length > gap(ok) / ok.length) out.push(`Late ones more often had an incomplete handoff: ${gap(late)} of ${late.length}, against ${gap(ok)} of ${ok.length} on time.`)
  return out
}

/** Draft review time: median days from a handoff draft being ready to the CSM reviewing it. */
export function reviewStory(accounts: Account[], periodDays: number): string[] {
  const all = handoffsInWindow(accounts, 2 * periodDays).map((x) => ({ ...x, days: x.handoff.acceptedDay! - x.handoff.sentDay }))
  const now = all.filter((x) => x.handoff.sentDay >= -periodDays), prev = all.filter((x) => x.handoff.sentDay < -periodDays)
  if (!now.length || !prev.length) return ['Too few drafts to compare.']
  const a = median(now.map((x) => x.days)), b = median(prev.map((x) => x.days))
  const slow = now.filter((x) => x.days > 2), slowPrev = prev.filter((x) => x.days > 2)
  const by = tally(slow, (x) => x.handoff.receiver)
  const head = a === b ? `Draft review steady at ${a.toFixed(1)} days` : `Draft review ${upDown(a - b)} ${Math.abs(a - b).toFixed(1)} days to ${a.toFixed(1)}`
  if (!slow.length) return [`${head}, with every draft reviewed within 2 days.`]
  const out = [`${head}, ${a > b ? 'with' : 'but'} ${slow.length} of ${now.length} ${a > b ? 'taking' : 'still took'} over 2 days.`]
  // Round 74 (Head of CS): the median can rise while the slow share falls. Then same-day reviews moved it.
  const same = now.filter((x) => x.days < 1).length, samePrev = prev.filter((x) => x.days < 1).length
  if (a > b && slow.length / now.length <= slowPrev.length / prev.length && same / now.length < samePrev / prev.length) {
    out[0] = `${head}, from fewer same-day reviews (${same} of ${now.length}, against ${samePrev} of ${prev.length} before).`
    out.push(`Slow ones did not grow: ${slow.length} of ${now.length} took over 2 days.`)
  }
  if (by.length > 1 && by[0][1] > 1) out.push(`${by[0][0]} has the most slow ones (${by[0][1]}).`)
  out.push(`Before, ${slowPrev.length} of ${prev.length} took over 2 days.`)
  return out
}
