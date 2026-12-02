// The odds of an attack or a spell, for the buttons and the targets on the board: the damage range of its dice and
// the chance to hit (or that the target fails its save), in words: Low, Medium, High. Pure, no DOM.
import { attackPlan, spellTargets, alive, gap, cellsOf } from './rules-core.js'
import { highGround, coverBetween } from './board-core.js'

/** [lowest, highest] a dice expression can roll, e.g. '1d8+3' → [4, 11], '2d6+1d6-1' → [2, 17]. */
export function diceRange(expr) {
  let lo = 0, hi = 0
  for (const m of String(expr).replace(/\s/g, '').matchAll(/([+-]?)(\d*)d(\d+)|([+-]?\d+)/g)) {
    if (m[3]) { const n = Number(m[2] || 1), sign = m[1] === '-' ? -1 : 1; lo += sign * n; hi += sign * n * Number(m[3]) }
    else if (m[4]) { lo += Number(m[4]); hi += Number(m[4]) }
  }
  return [Math.max(0, lo), Math.max(0, hi)]
}

/**
 * The chance an attack roll hits: d20 + toHit (+ the Bless d4) ≥ AC; a 20 always hits, a 1 always misses;
 * advantage keeps the better of two d20s, disadvantage the worse.
 */
export function hitChance({ toHit, ac, mode = 'normal', bless = false }) {
  const once = (b) => { let n = 0; for (let f = 1; f <= 20; f++) if (f === 20 || (f !== 1 && f + toHit + b >= ac)) n++; return n / 20 }
  const withMode = (p) => (mode === 'adv' ? 1 - (1 - p) ** 2 : mode === 'dis' ? p * p : p)
  return bless ? [1, 2, 3, 4].reduce((t, b) => t + withMode(once(b)), 0) / 4 : withMode(once(0))
}
/** The chance a target fails a saving throw: d20 + its bonus < DC (no automatic fail or success on saves). */
export const failChance = (dc, save = 0) => Math.max(0, Math.min(20, dc - 1 - save)) / 20
export const chanceWord = (p) => (p >= 1 ? 'Sure' : p >= 0.65 ? 'High' : p >= 0.4 ? 'Medium' : 'Low')

const result = (lo, hi, p) => ({ lo, hi, p, word: p == null ? null : chanceWord(p) })

/** A weapon attack against one target, or null when it can't reach it now. */
export function weaponOdds(s, u, a, t) {
  const plan = attackPlan(s, { id: u.id, target: t.id, attack: a.id })
  if (!plan) return null
  const [lo, hi] = diceRange(plan.damage)
  return { ...result(lo, hi, hitChance({ toHit: plan.toHit, ac: plan.ac, mode: plan.mode, bless: plan.blessed })), mode: plan.mode, cover: plan.cover }
}

/** A spell against (or for) one target, or null when it can't reach it now. Heals give their range only. */
export function spellOdds(s, u, sp, t) {
  if (!spellTargets(s, u, sp).includes(t.id)) return null
  if (!sp.dice) return sp.kind === 'save' ? { ...result(0, 0, failChance(u.spellDC, t.saves?.[sp.save] ?? 0)), noDamage: true } : null
  const [lo, hi] = diceRange(`${sp.dice}${sp.addMod && u.spellMod ? `+${u.spellMod}` : ''}`)
  if (sp.kind === 'heal') return { ...result(lo, hi, null), heal: true }
  if (sp.kind === 'auto') return { ...result(lo * (sp.darts || 1), hi * (sp.darts || 1), 1), word: 'Sure' } // all the darts on one creature
  if (sp.kind === 'mark') return { ...result(1, 6, null), mark: true }
  if (sp.kind === 'area' || sp.kind === 'aura') return null
  if (sp.kind === 'save') return result(lo, hi, failChance(u.spellDC, t.saves?.[sp.save] ?? 0))
  if (sp.kind === 'attack') {
    const dis = Object.values(s.units).some((o) => alive(o) && o.side !== u.side && gap(s, u, o) === 1)
    const adv = t.marked || highGround(s.board, u.pos, t.pos)
    const mode = adv && dis ? 'normal' : dis ? 'dis' : adv ? 'adv' : 'normal'
    const cover = sp.ignoresCover ? 0 : coverBetween(s.board, cellsOf(s, u), cellsOf(s, t)) ? 2 : 0
    return { ...result(lo, hi, hitChance({ toHit: u.spellAttack, ac: t.ac + cover, mode, bless: !!u.blessed })), mode, cover }
  }
  return null
}

/**
 * What a button shows: against the nearest foe it can reach now (ties: the best chance); with none in reach, the
 * damage range alone. `odds(target)` gives one target's odds or null.
 */
export function bestOdds(s, u, odds, dice) {
  let best = null, bd = Infinity
  for (const t of Object.values(s.units)) {
    if (!alive(t) || t.side === u.side) continue
    const o = odds(t)
    if (!o) continue
    const d = gap(s, u, t)
    if (d < bd || (d === bd && o.p > best.p)) { best = { ...o, target: t.id }; bd = d }
  }
  if (best) return best
  const [lo, hi] = diceRange(dice)
  return result(lo, hi, null)
}
