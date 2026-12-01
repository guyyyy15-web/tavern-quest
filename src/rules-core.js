// A fight on the board: pure functions (no DOM), tested in tests/rules.test.mjs. The same code runs on the phone
// (solo) and later in the room on the server (co-op): a player sends an intent, apply() checks it and returns the new
// state and the events. Dice come from a seeded generator kept in the state (replayable), or from `faces` the phone
// threw on screen (solo only: the physics decide, like the sheet's dice).

import { rollDice, diceNeeded } from './dice.js'
import { FT, key, same, distance, adjacent, reachable, path, pathCost, lineOfSight, inBounds } from './board-core.js'

// --- seeded random (mulberry32): the state keeps the number, so a fight can be replayed from its seed ---
export function rngFrom(state) {
  return () => {
    let t = (state.rng = (state.rng + 0x6d2b79f5) >>> 0)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const clone = (x) => JSON.parse(JSON.stringify(x))
export const alive = (u) => u && u.hp > 0 && !u.gone
export const foes = (s, u) => Object.values(s.units).filter((o) => o.side !== u.side && alive(o))
export const friends = (s, u) => Object.values(s.units).filter((o) => o.side === u.side && o.id !== u.id && alive(o))
export const current = (s) => s.units[s.order[s.turn]]

const speedFt = (v) => (typeof v === 'number' ? v : Number(String(v || '30').match(/\d+/)?.[0] || 30))
const rangeOf = (r) => { const m = String(r || '').match(/(\d+)\s*\/\s*(\d+)/); return m ? { normal: Number(m[1]), long: Number(m[2]) } : null }

/** A hero on the board from a derived character sheet (derive()): the same numbers as the sheet. */
export function heroUnit({ id, name, d, pos, icon = null, charId = null }) {
  return {
    id, name, side: 'hero', pos, hp: d.hp.value, maxHp: d.hp.value, ac: d.ac.value, speed: d.speed.value,
    init: d.initiative?.value ?? d.initiative ?? 0, charId, icon,
    attacks: d.attacks.filter((a) => a.id !== 'unarmed' || d.attacks.length === 1).map((a) => ({
      id: a.id, name: a.name, toHit: a.toHit, damage: a.damage, type: a.type,
      reach: (a.props || []).includes('reach') ? 10 : 5,
      melee: !a.range || (a.props || []).includes('thrown'),
      range: rangeOf(a.range),
    })),
    // self-heals the sheet offers in a fight (Second Wind…): a bonus action or an action, with uses
    heals: (d.actions || []).filter((a) => a.heal && a.roll?.expr && (a.kind === 'bonus' || a.kind === 'action') && !a.needsBuff).map((a) => {
      const r = a.cost?.resource && (d.resources || []).find((x) => x.id === a.cost.resource)
      return { id: a.id, name: a.name, kind: a.kind, expr: a.roll.expr, uses: r ? Math.max(0, r.max - (r.used || 0)) : 1 }
    }),
  }
}

// SRD traits the board plays by itself (the creature data keeps numbers only)
const TRAITS = { wolf: ['pack-tactics'], 'dire-wolf': ['pack-tactics'], jackal: ['pack-tactics'], kobold: ['pack-tactics'], 'kobold-warrior': ['pack-tactics'] }

/** A creature on the board from the bestiary (src/content/monsters.js). */
export function monsterUnit(m, { id, name = m.name, pos, hp = m.hp }) {
  return {
    id, name, side: 'enemy', pos, hp, maxHp: hp, ac: m.ac, speed: speedFt(m.speed), init: m.init ?? 0,
    monster: m.id, icon: m.icon || null, beast: m.type === 'beast', traits: TRAITS[m.id] || [],
    attacks: (m.attacks || []).filter((a) => a.toHit != null && a.dice).map((a, i) => ({
      id: `a${i}`, name: a.name, toHit: a.toHit, damage: a.dice, type: a.type,
      reach: a.reach || 5, melee: !!a.reach || !a.range, range: rangeOf(a.range),
    })),
  }
}

/** A new fight: initiative rolled (d20 + bonus, ties: heroes first), the first turn begins. */
export function newFight({ board, units, seed = 1, intro = null, heroesFirst = false }) {
  const s = { v: 1, seed, rng: seed >>> 0, board, round: 1, turn: 0, order: [], units: {}, log: [], over: null, seq: 0, intro }
  const rnd = rngFrom(s)
  for (const u of units) s.units[u.id] = { ...clone(u), roll: Math.floor(rnd() * 20) + 1, ft: 0, action: false, fleeing: false }
  s.order = Object.values(s.units)
    .sort((a, b) => (heroesFirst ? (a.side === 'hero' ? 0 : 1) - (b.side === 'hero' ? 0 : 1) : 0) || (b.roll + b.init) - (a.roll + a.init) || (a.side === 'hero' ? -1 : 1) - (b.side === 'hero' ? -1 : 1) || a.id.localeCompare(b.id))
    .map((u) => u.id)
  const events = [{ t: 'initiative', order: s.order.map((id) => ({ id, total: s.units[id].roll + s.units[id].init })) }]
  startTurn(s, events)
  push(s, events)
  return s
}

function push(s, events) { for (const e of events) { e.n = ++s.seq; s.log.push(e) } if (s.log.length > 400) s.log = s.log.slice(-400) }
function startTurn(s, events) {
  const u = current(s)
  u.ft = u.speed; u.action = true; u.bonus = true; u.dashed = false
  events.push({ t: 'turn', id: u.id, round: s.round })
}
function checkOver(s, events) {
  if (s.over) return
  const heroes = Object.values(s.units).filter((u) => u.side === 'hero'), enemies = Object.values(s.units).filter((u) => u.side === 'enemy')
  if (enemies.every((u) => !alive(u))) s.over = 'win'
  else if (heroes.every((u) => !alive(u))) s.over = 'lose'
  if (s.over) events.push({ t: 'over', result: s.over, round: s.round })
}

/** Cells the unit may not enter (living foes) and may cross but not stop in (living friends). */
export function blockers(s, u) {
  return {
    blocked: new Set(foes(s, u).map((o) => key(o.pos))),
    noStop: new Set(friends(s, u).map((o) => key(o.pos))),
  }
}
/** Where the unit can still move this turn: Map key → feet. */
export const moves = (s, id) => { const u = s.units[id]; return reachable(s.board, u.pos, u.ft, blockers(s, u)) }

/** Can `u` use attack `a` on `t` from where it stands? → { ok, mode, why } (mode: normal | adv | dis). */
export function canAttack(s, u, a, t) {
  if (!alive(t) || t.side === u.side) return { ok: false, why: 'Not an enemy' }
  const ft = distance(s.board, u.pos, t.pos) * FT
  let mode = 'normal', ranged = false
  if (a.melee && ft <= a.reach) mode = 'normal'
  else if (a.range && ft <= a.range.long) {
    if (!lineOfSight(s.board, u.pos, t.pos)) return { ok: false, why: 'No line of sight' }
    ranged = true
    if (ft > a.range.normal || foes(s, u).some((o) => adjacent(s.board, o.pos, u.pos))) mode = 'dis'
  } else return { ok: false, why: 'Out of reach' }
  // Pack Tactics (SRD): advantage when an ally of yours is within 5 ft of the target
  if (u.traits?.includes('pack-tactics') && friends(s, u).some((f) => adjacent(s.board, f.pos, t.pos))) mode = mode === 'dis' ? 'normal' : 'adv'
  return { ok: true, mode, ranged, ft }
}

/** What the phone needs to throw dice before the attack: the d20s (2 with advantage/disadvantage). */
export function attackPlan(s, intent) {
  const u = s.units[intent.id], t = s.units[intent.target], a = u?.attacks.find((x) => x.id === intent.attack)
  if (!u || !t || !a) return null
  const c = canAttack(s, u, a, t)
  return c.ok ? { mode: c.mode, d20s: c.mode === 'normal' ? [20] : [20, 20], toHit: a.toHit, ac: t.ac, damage: a.damage, name: a.name } : null
}
/** From the d20 faces: kept face, total, hit, crit. */
export function d20Outcome(plan, faces) {
  const kept = plan.mode === 'adv' ? Math.max(...faces) : plan.mode === 'dis' ? Math.min(...faces) : faces[0]
  const total = kept + plan.toHit
  const crit = kept === 20, fumble = kept === 1
  return { kept, total, crit, hit: crit || (!fumble && total >= plan.ac) }
}
export const damageSides = (plan, crit) => diceNeeded(plan.damage, { crit })

/** Apply one intent → { state, events }. Throws an Error with a short reason when it isn't allowed. */
export function apply(prev, intent) {
  if (prev.over) throw new Error('The fight is over')
  const s = clone(prev), events = []
  const u = current(s)
  if (!intent || intent.id !== u.id) throw new Error('Not your turn')
  const rnd = rngFrom(s)
  const q = Array.isArray(intent.faces) ? [...intent.faces] : []
  const face = (sides) => (q.length ? Math.max(1, Math.min(sides, Math.round(q.shift()))) : Math.floor(rnd() * sides) + 1)

  if (intent.t === 'move') {
    const to = intent.to
    if (!to || !inBounds(s.board, to) || same(to, u.pos)) throw new Error('Pick a square')
    const b = blockers(s, u)
    if (b.noStop.has(key(to))) throw new Error('Someone is there')
    const p = path(s.board, u.pos, to, { blocked: b.blocked, maxCost: u.ft })
    if (!p) throw new Error('Too far')
    const cost = pathCost(s.board, p)
    u.pos = { ...to }; u.ft -= cost
    events.push({ t: 'move', id: u.id, path: p, ft: cost })
    // a fleeing animal that reaches the edge runs off the board
    if (u.fleeing && (to.x === 0 || to.y === 0 || to.x === s.board.w - 1 || to.y === s.board.h - 1)) {
      u.gone = true; events.push({ t: 'fled', id: u.id }); checkOver(s, events)
    }
  } else if (intent.t === 'dash') {
    if (!u.action) throw new Error('Action already used')
    u.action = false; u.dashed = true; u.ft += u.speed
    events.push({ t: 'dash', id: u.id, ft: u.ft })
  } else if (intent.t === 'attack') {
    if (!u.action) throw new Error('Action already used')
    const t = s.units[intent.target], a = u.attacks.find((x) => x.id === intent.attack)
    if (!t || !a) throw new Error('Pick a target')
    const c = canAttack(s, u, a, t)
    if (!c.ok) throw new Error(c.why)
    u.action = false
    const faces = c.mode === 'normal' ? [face(20)] : [face(20), face(20)]
    const o = d20Outcome({ mode: c.mode, toHit: a.toHit, ac: t.ac }, faces)
    const e = { t: 'attack', id: u.id, target: t.id, attack: a.name, mode: c.mode, d20: faces, kept: o.kept, toHit: a.toHit, total: o.total, ac: t.ac, hit: o.hit, crit: o.crit, fumble: o.kept === 1 }
    if (o.hit) {
      const r = rollDice(a.damage, { crit: o.crit, rng: rnd, faces: q.length ? q.splice(0) : null })
      const dmg = Math.max(0, r.total)
      e.damage = dmg; e.dmgFaces = r.rolls.flatMap((g) => g.faces); e.type = a.type
      t.hp = Math.max(0, t.hp - dmg)
    }
    events.push(e)
    if (o.hit && t.hp === 0) { events.push({ t: 'down', id: t.id, by: u.id }); checkOver(s, events) }
    else if (o.hit && t.beast && t.side === 'enemy' && t.hp <= t.maxHp / 4 && !t.fleeing) { t.fleeing = true; events.push({ t: 'flee', id: t.id }) }
  } else if (intent.t === 'heal') {
    const h = (u.heals || []).find((x) => x.id === intent.heal)
    if (!h || h.uses < 1) throw new Error('None left')
    const part = h.kind === 'bonus' ? 'bonus' : 'action'
    if (!u[part]) throw new Error(part === 'bonus' ? 'Bonus action already used' : 'Action already used')
    u[part] = false; h.uses--
    const r = rollDice(h.expr, { rng: rnd, faces: q.length ? q.splice(0) : null })
    const before = u.hp
    u.hp = Math.min(u.maxHp, u.hp + Math.max(0, r.total))
    events.push({ t: 'heal', id: u.id, name: h.name, roll: r.total, amount: u.hp - before, faces: r.rolls.flatMap((g) => g.faces) })
  } else if (intent.t === 'end') {
    events.push({ t: 'end', id: u.id })
    let guard = s.order.length
    do {
      s.turn = (s.turn + 1) % s.order.length
      if (s.turn === 0) s.round++
    } while (!alive(current(s)) && guard-- > 0)
    startTurn(s, events)
  } else throw new Error('Unknown move')

  push(s, events)
  return { state: s, events }
}
