// A fight on the board: pure functions (no DOM), tested in tests/rules.test.mjs. The same code runs on the phone
// (solo) and later in the room on the server (co-op): a player sends an intent, apply() checks it and returns the new
// state and the events. Dice come from a seeded generator kept in the state (replayable), or from `faces` the phone
// threw on screen (solo only: the physics decide, like the sheet's dice).
//
// Rules on the board (SRD 5.2): move (difficult terrain double, foes block, friends can be crossed), Dash, Disengage,
// melee reach / ranged normal-long (long range or a foe next to you = disadvantage), line of sight, half cover +2 AC,
// opportunity attacks (leaving a foe's reach without Disengage), critical hits (dice twice), natural 1 misses,
// Pack Tactics, Sneak Attack (once a turn: advantage, or a friend next to the target), self-heals (Second Wind),
// spells (Sacred Flame, Guiding Bolt, Healing Word, Bless with concentration), a hurt beast runs off at the edge.

import { rollDice, diceNeeded } from './dice.js'
import { FT, key, same, distance, adjacent, reachable, path, pathCost, lineOfSight, hasCover, highGround, inBounds, footprint, cellDistance, sightBetween, coverBetween, cone, sphere, cube, fits } from './board-core.js'
import { MONSTER_ACTIONS, MONSTER_SAVES } from './content/monster-actions.js'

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
/** The thrown faces one roll needs (the rest stay for the next roll), or null to use the seeded dice. */
const take = (q, expr, crit = false) => { const n = diceNeeded(expr, { crit }).length; return q.length >= n && n ? q.splice(0, n) : null }
export const alive = (u) => !!u && u.hp > 0 && !u.gone
export const foes = (s, u) => Object.values(s.units).filter((o) => o.side !== u.side && alive(o))
export const friends = (s, u) => Object.values(s.units).filter((o) => o.side === u.side && o.id !== u.id && alive(o))
export const current = (s) => s.units[s.order[s.turn]]
/** Is this unit played by the board itself (monsters, and helpers like the hound)? */
export const isAI = (u) => u.side === 'enemy' || !!u.ai

const speedFt = (v) => (typeof v === 'number' ? v : Number(String(v || '30').match(/\d+/)?.[0] || 30))
const rangeOf = (r) => { const m = String(r || '').match(/(\d+)\s*\/\s*(\d+)/); return m ? { normal: Number(m[1]), long: Number(m[2]) } : null }

// The spells the board can play by itself (numbers from the SRD 5.2; the sheet's spell list says which a hero has)
export const BOARD_SPELLS = {
  'sacred-flame': { kind: 'save', time: 'action', level: 0, range: 60, save: 'DEX', dice: '1d8', type: 'radiant', ignoresCover: true, aim: 'foe' },
  'guiding-bolt': { kind: 'attack', time: 'action', level: 1, range: 120, dice: '4d6', type: 'radiant', marks: true, aim: 'foe' },
  'fire-bolt': { kind: 'attack', time: 'action', level: 0, range: 120, dice: '1d10', type: 'fire', aim: 'foe' },
  'healing-word': { kind: 'heal', time: 'bonus', level: 1, range: 60, dice: '2d4', addMod: true, aim: 'friend' },
  'cure-wounds': { kind: 'heal', time: 'action', level: 1, range: 5, dice: '2d8', addMod: true, aim: 'friend' },
  bless: { kind: 'bless', time: 'action', level: 1, range: 30, targets: 3, dice: '1d4', conc: true, aim: 'self' },
  // more casters (SRD 5.2): cantrips grow at levels 5, 11 and 17 (Eldritch Blast: more beams)
  'eldritch-blast': { kind: 'attack', time: 'action', level: 0, range: 120, dice: '1d10', type: 'force', aim: 'foe', beams: true },
  'ray-of-frost': { kind: 'attack', time: 'action', level: 0, range: 60, dice: '1d8', type: 'cold', aim: 'foe', slows: 10 },
  'produce-flame': { kind: 'attack', time: 'action', level: 0, range: 60, dice: '1d8', type: 'fire', aim: 'foe' },
  'shocking-grasp': { kind: 'attack', time: 'action', level: 0, range: 5, dice: '1d8', type: 'lightning', aim: 'foe', noReaction: true },
  'vicious-mockery': { kind: 'save', time: 'action', level: 0, range: 60, save: 'WIS', dice: '1d6', type: 'psychic', aim: 'foe', mocks: true },
  'chromatic-orb': { kind: 'attack', time: 'action', level: 1, range: 90, dice: '3d8', type: 'fire', aim: 'foe', leaps: 1 },
  'magic-missile': { kind: 'auto', time: 'action', level: 1, range: 120, dice: '1d4+1', darts: 3, type: 'force', aim: 'foe' },
  'hunters-mark': { kind: 'mark', time: 'bonus', level: 1, range: 90, dice: '1d6', type: 'force', aim: 'foe', conc: true },
  hex: { kind: 'mark', time: 'bonus', level: 1, range: 90, dice: '1d6', type: 'necrotic', aim: 'foe', conc: true },
  // areas (SRD 5.2): every creature in it saves, half damage on a success, one damage roll for all (friends too)
  'burning-hands': { kind: 'area', shape: 'cone', size: 15, time: 'action', level: 1, range: 15, save: 'DEX', dice: '3d6', type: 'fire', aim: 'area' },
  thunderwave: { kind: 'area', shape: 'cube', size: 15, time: 'action', level: 1, range: 15, save: 'CON', dice: '2d8', type: 'thunder', aim: 'area', push: 10 },
  shatter: { kind: 'area', shape: 'sphere', size: 10, time: 'action', level: 2, range: 60, save: 'CON', dice: '3d8', type: 'thunder', aim: 'area' },
  fireball: { kind: 'area', shape: 'sphere', size: 20, time: 'action', level: 3, range: 150, save: 'DEX', dice: '8d6', type: 'fire', aim: 'area' },
  // Spirit Guardians: a 15-ft aura while concentrating; foes in it move at half speed and save at the end of their turns
  'spirit-guardians': { kind: 'aura', size: 15, time: 'action', level: 3, range: 0, save: 'WIS', dice: '3d8', type: 'radiant', aim: 'self', conc: true },
}
/** The cells a spell's area covers when aimed at `at` (a cone or cube from the caster, or a sphere around a point). */
export function areaCells(s, u, sp, at) {
  if (sp.shape === 'cone') return cone(s.board, cellsOf(s, u), at, sp.size)
  if (sp.shape === 'cube') return cube(s.board, cellsOf(s, u), at, sp.size)
  return sphere(s.board, at, sp.size)
}
/** Who an area catches (friends too; a cone or cube leaves out the caster). */
export function caughtIn(s, u, sp, cells) {
  const ks = new Set(cells.map(key))
  return Object.values(s.units).filter((v) => alive(v) && !(v.id === u.id && sp.shape !== 'sphere') && cellsOf(s, v).some((c) => ks.has(key(c))))
}
/** The foe's Spirit Guardians this unit stands in, if any (the caster). */
export const inAura = (s, u) => Object.values(s.units).find((g) => g.aura && g.conc === 'spirit-guardians' && alive(g) && g.side !== u.side && gap(s, g, u) * FT <= g.aura.size) || null
/**
 * One saving throw: d20 + the save bonus, + 1d4 while Blessed (SRD: Bless adds to attack rolls and saves); `dis` rolls
 * two d20s and keeps the lower. → { roll, bless, total }
 */
export function saveRoll(v, ability, face, { dis = false } = {}) {
  const roll = dis ? Math.min(face(20), face(20)) : face(20)
  const bless = v.blessed ? face(4) : 0
  return { roll, bless: bless || undefined, total: roll + bless + (v.saves?.[ability] ?? 0) }
}
/** Spell slots by level: casting a spell of a level takes the lowest slot of that level or higher. */
export const hasSlot = (u, level = 1) => (u.slotsBy ? Object.entries(u.slotsBy).some(([L, n]) => Number(L) >= level && n > 0) : u.slots > 0)
export function spendSlot(u, level = 1) {
  if (u.slotsBy) { for (let L = level; L <= 9; L++) if ((u.slotsBy[L] || 0) > 0) { u.slotsBy[L]--; u.slots--; return L } }
  else if (u.slots > 0) { u.slots--; return level }
  throw new Error('No spell slots left')
}
/** A damage cantrip at a character level: its dice grow at 5, 11 and 17 (Eldritch Blast fires more beams instead). */
export function scaleCantrip(sp, level = 1) {
  const tier = level >= 17 ? 4 : level >= 11 ? 3 : level >= 5 ? 2 : 1
  if (sp.level !== 0 || !sp.dice || tier === 1) return { ...sp, beams: sp.beams ? 1 : undefined }
  if (sp.beams) return { ...sp, beams: tier }
  return { ...sp, dice: sp.dice.replace(/^(\d+)d/, (m, n) => `${Number(n) * tier}d`) }
}
const RAGE_DAMAGE = (level) => (level >= 16 ? 4 : level >= 9 ? 3 : 2)

/** A hero on the board from a derived character sheet (derive()): the same numbers as the sheet. `ch` gives the spells. */
export function heroUnit({ id, name, d, pos, icon = null, charId = null, ch = null }) {
  const sc = d.spellcasting
  // spell slots of any level (and a warlock's pact slots): the board's spells are level 1, so any slot casts them
  const slotRes = (d.resources || []).filter((r) => /^slot-\d$/.test(r.id) || r.id === 'pact-slots')
  const slots = slotRes.length ? { max: slotRes.reduce((t, r) => t + r.max, 0), used: slotRes.reduce((t, r) => t + (r.used || 0), 0) } : null
  const slotsBy = {}
  for (const r of slotRes) { const L = r.id === 'pact-slots' ? (r.level || Math.min(5, Math.ceil((d.level || 1) / 2))) : Number(r.id.slice(5)); slotsBy[L] = (slotsBy[L] || 0) + Math.max(0, r.max - (r.used || 0)) }
  const topSlot = Math.max(0, ...Object.keys(slotsBy).map(Number))
  const res = (id) => (d.resources || []).find((r) => r.id === id)
  const left = (id) => { const r = res(id); return r ? Math.max(0, r.max - (r.used || 0)) : 0 }
  const cls = ch?.classId || d.cls?.id
  const isAct = (id) => (d.actions || []).some((a) => a.id === id)
  const known = [...(ch?.spells?.cantrips || []), ...(ch?.spells?.prepared || [])]
  const sneak = (d.actions || []).find((a) => a.id === 'sneak-attack')?.roll?.expr
  return {
    id, name, side: 'hero', pos, hp: d.hp.value, maxHp: d.hp.value, ac: d.ac.value, speed: d.speed.value,
    init: d.initiative?.value ?? d.initiative ?? 0, charId, icon,
    saves: Object.fromEntries(Object.entries(d.saves || {}).map(([k, v]) => [k, v.value])),
    attacks: d.attacks.filter((a) => a.id !== 'unarmed' || d.attacks.length === 1 || isAct('ma-bonus')).map((a) => ({
      id: a.id, name: a.name, toHit: a.toHit, damage: a.damage, type: a.type, weapon: true, unarmed: a.id === 'unarmed' || undefined,
      reach: (a.props || []).includes('reach') ? 10 : 5,
      melee: !a.range || (a.props || []).includes('thrown'),
      range: rangeOf(a.range),
      sneaky: (a.props || []).includes('finesse') || !!a.range && !(a.props || []).includes('thrown'),
      // thrown weapons run out: you carry a handful (the sheet doesn't count them)
      ammo: (a.props || []).includes('thrown') ? 5 : null,
    })),
    // self-heals the sheet offers in a fight (Second Wind…): a bonus action or an action, with uses
    heals: (d.actions || []).filter((a) => a.heal && a.roll?.expr && (a.kind === 'bonus' || a.kind === 'action') && !a.needsBuff).map((a) => {
      const r = a.cost?.resource && (d.resources || []).find((x) => x.id === a.cost.resource)
      return { id: a.id, name: a.name, kind: a.kind, expr: a.roll.expr, uses: r ? Math.max(0, r.max - (r.used || 0)) : 1 }
    }),
    sneak: sneak || null,
    cunning: (d.actions || []).some((a) => a.id === 'cunning-action'),
    spells: sc ? [...new Set([...known, ...(cls === 'ranger' ? ['hunters-mark'] : [])])].filter((sid) => BOARD_SPELLS[sid] && BOARD_SPELLS[sid].level <= topSlot).map((sid) => scaleCantrip({ id: sid, ...BOARD_SPELLS[sid] }, d.level || 1)) : [],
    level: d.level || 1, classId: cls,
    // the turn's features: Extra Attack, Action Surge, Rage, the paladin's smite, the monk's bonus Unarmed Strike
    perAction: d.attacksPerAction || 1,
    surge: left('action-surge') || undefined,
    rage: res('rage') ? { uses: left('rage'), bonus: RAGE_DAMAGE(d.level || 1) } : undefined,
    smite: cls === 'paladin' && (d.level || 1) >= 2 || undefined,
    martial: isAct('ma-bonus') || undefined,
    spellAttack: sc?.attack?.value ?? 0, spellDC: sc?.dc?.value ?? 10, spellMod: sc?.mod ?? 0,
    slots: slots ? Math.max(0, slots.max - (slots.used || 0)) : 0, slotsBy,
  }
}

// SRD traits the board plays by itself (the creature data keeps numbers only)
const TRAITS = {
  wolf: ['pack-tactics'], 'dire-wolf': ['pack-tactics'], jackal: ['pack-tactics'], 'kobold-warrior': ['pack-tactics'],
  'goblin-warrior': ['nimble-escape'], 'goblin-minion': ['nimble-escape'], 'goblin-boss': ['nimble-escape'],
}

/** A creature on the board from the bestiary (src/content/monsters.js). `side: 'hero'` + ai = a helper (the hound). */
export function monsterUnit(m, { id, name = m.name, pos, hp = m.hp, side = 'enemy', ai = false }) {
  const acts = MONSTER_ACTIONS[m.id] || {}
  const attacks = (m.attacks || []).filter((a) => a.toHit != null && a.dice).map((a, i) => {
    const hit = acts.hit?.[a.name] || {}
    const dataExtra = typeof a.extra === 'string' ? (a.extra.match(/^\d+d\d+|^\d+/) || [])[0] : null // e.g. a wyrmling's "1d6 poison"
    return {
      id: `a${i}`, name: a.name, toHit: a.toHit, damage: [a.dice, dataExtra, hit.extra].filter(Boolean).join('+'), type: a.type,
      reach: a.reach || 5, melee: !!a.reach || !a.range, range: rangeOf(a.range),
      prone: hit.prone, exposes: hit.exposes, drain: hit.drain, save: hit.save, charge: hit.charge,
    }
  })
  return {
    id, name, side, ai: side === 'hero' ? true : ai, pos, hp, maxHp: hp, ac: m.ac, speed: speedFt(m.speed), init: m.init ?? 0, size: SIZES[m.size] || 1,
    monster: m.id, icon: m.icon || null, beast: m.type === 'beast', type: m.type, traits: [...new Set([...(TRAITS[m.id] || []), ...(acts.traits || [])])],
    // saving throws from the SRD stat block (monster-actions.js); else the initiative bonus stands in for DEX
    saves: { DEX: m.init ?? 0, ...(MONSTER_SAVES[m.id] || {}) },
    multi: acts.multi, perAction: acts.multi ? acts.multi.count || acts.multi.seq.length : 1, advExtra: acts.advExtra,
    breath: acts.breath ? { ...acts.breath, ready: true } : undefined, web: acts.web ? { ...acts.web, ready: true } : undefined,
    cunning: acts.traits?.includes('cunning') || undefined,
    // archers keep their distance (a ranged attack that's better than or as good as the melee one)
    archer: attacks.some((a) => a.range && !a.melee) && !attacks.some((a) => a.melee && a.toHit > Math.max(...attacks.filter((x) => x.range).map((x) => x.toHit))),
    attacks,
  }
}

// ---- creature size (SRD): Tiny/Small/Medium 1, Large 2, Huge 3, Gargantuan 4 squares across ----
export const SIZES = { Tiny: 1, Small: 1, Medium: 1, Large: 2, Huge: 3, Gargantuan: 4 }
export const sizeOf = (u) => u?.size || 1
/** The cells a unit covers (standing at `at`). */
export const cellsOf = (s, u, at = u.pos) => footprint(s.board, at, sizeOf(u))
/** Cells between two units (u standing at `from`): 1 = next to each other. */
export const gap = (s, u, v, from = u.pos) => cellDistance(s.board, cellsOf(s, u, from), cellsOf(s, v))

/** Is this attack a swing the unit may make now? (a Multiattack's later swings use only its attacks) */
export function swingAllowed(u, a) {
  if (!u.multi || u.action) return true
  if (u.multi.use) return u.multi.use.includes(a.name)
  if (u.multi.seq) { const left = [...u.multi.seq]; for (const n of u.multiUsed || []) { const i = left.indexOf(n); if (i >= 0) left.splice(i, 1) } return left.includes(a.name) }
  return true
}
const inMulti = (u, a) => !u.multi || (u.multi.use ? u.multi.use.includes(a.name) : u.multi.seq ? u.multi.seq.includes(a.name) : true)

/** A new fight: initiative rolled (d20 + bonus, ties: heroes first), the first turn begins. */
export function newFight({ board, units, seed = 1, intro = null, heroesFirst = false }) {
  const s = { v: 2, seed, rng: seed >>> 0, board, round: 1, turn: 0, order: [], units: {}, log: [], over: null, seq: 0, intro }
  const rnd = rngFrom(s)
  for (const u of units) s.units[u.id] = { ...clone(u), roll: Math.floor(rnd() * 20) + 1, ft: 0, action: false, bonus: false, reaction: true, fleeing: false }
  const heroFirst = (u) => (heroesFirst && u.side === 'hero' && !u.ai ? 0 : 1)
  s.order = Object.values(s.units)
    .sort((a, b) => heroFirst(a) - heroFirst(b) || (b.roll + b.init) - (a.roll + a.init) || (a.side === 'hero' ? -1 : 1) - (b.side === 'hero' ? -1 : 1) || a.id.localeCompare(b.id))
    .map((u) => u.id)
  const events = [{ t: 'initiative', order: s.order.map((id) => ({ id, total: s.units[id].roll + s.units[id].init })) }]
  startTurn(s, events)
  push(s, events)
  return s
}

function push(s, events) { for (const e of events) { e.n = ++s.seq; s.log.push(e) } if (s.log.length > 400) s.log = s.log.slice(-400) }
function startTurn(s, events) {
  const u = current(s)
  u.ft = Math.max(0, u.speed - (u.slowed || 0)); u.slowed = 0 // Ray of Frost: 10 ft less until then
  u.action = true; u.bonus = true; u.reaction = true; u.dashed = false; u.disengaged = false; u.sneakUsed = false
  u.attacksLeft = 0; u.surged = false; u.smiteArmed = false; u.walked = 0; u.multiUsed = []
  for (const o of Object.values(s.units)) if (o.marked?.by === u.id && o.marked.until === 'start') o.marked = false
  events.push({ t: 'turn', id: u.id, round: s.round })
  // Prone: standing up costs half the speed. Restrained (a web): no moving. Paralyzed: no moving, no actions.
  if (u.prone && !u.paralyzed) { u.prone = false; u.ft = Math.floor(u.ft / 2); events.push({ t: 'stand', id: u.id }) }
  if (u.restrained) u.ft = 0
  if (inAura(s, u)) u.ft = Math.floor(u.ft / 2) // Spirit Guardians: half speed in the aura
  if (u.paralyzed) { u.ft = 0; u.action = false; u.bonus = false; events.push({ t: 'paralyzed', id: u.id }) }
  // Recharge 5–6: a d6 at the start of its turn
  const rnd = rngFrom(s)
  for (const k of ['breath', 'web']) if (u[k] && !u[k].ready) { const r = Math.floor(rnd() * 6) + 1; if (r >= 5) { u[k].ready = true; events.push({ t: 'recharge', id: u.id, what: k === 'breath' ? u.breath.name : 'Web', roll: r }) } }
}
function checkOver(s, events) {
  if (s.over) return
  const heroes = Object.values(s.units).filter((u) => u.side === 'hero' && !u.ai), enemies = Object.values(s.units).filter((u) => u.side === 'enemy')
  if (enemies.every((u) => !alive(u))) s.over = 'win'
  else if (heroes.every((u) => !alive(u))) s.over = 'lose'
  if (s.over) events.push({ t: 'over', result: s.over, round: s.round })
}

/** Cells the unit may not enter (living foes) and may cross but not stop in (living friends). */
export function blockers(s, u) {
  return {
    blocked: new Set(foes(s, u).flatMap((o) => cellsOf(s, o).map(key))),
    noStop: new Set(friends(s, u).flatMap((o) => cellsOf(s, o).map(key))),
  }
}
/** Where the unit can still move this turn: Map key → feet. */
export const moves = (s, id) => { const u = s.units[id]; return reachable(s.board, u.pos, u.ft, { ...blockers(s, u), size: sizeOf(u) }) }

/** Can `u` use attack `a` on `t` from where it stands? → { ok, mode, why, cover } (mode: normal | adv | dis). */
export function canAttack(s, u, a, t, from = u.pos) {
  if (!alive(t) || t.side === u.side) return { ok: false, why: 'Not an enemy' }
  const A = cellsOf(s, u, from), B = cellsOf(s, t)
  const ft = cellDistance(s.board, A, B) * FT
  let mode = 'normal', ranged = false
  if (a.melee && ft <= a.reach) mode = 'normal'
  else if (a.range && ft <= a.range.long) {
    if (a.ammo === 0) return { ok: false, why: `No ${a.name.toLowerCase()}s left to throw` }
    if (!sightBetween(s.board, A, B)) return { ok: false, why: 'No line of sight' }
    ranged = true
    if (ft > a.range.normal || foes(s, u).some((o) => gap(s, u, o, from) === 1)) mode = 'dis'
  } else return { ok: false, why: 'Out of reach' }
  let adv = 0
  // Vicious Mockery; Prone or Restrained attackers; a Prone target is easy up close, hard from afar
  let dis = mode === 'dis' || !!u.mocked || !!u.prone || !!u.restrained
  if (t.prone) { if (ft <= 5) adv++; else dis = true }
  if (t.restrained || t.paralyzed) adv++
  if (u.traits?.includes('bloodied-fury') && u.hp <= u.maxHp / 2) adv++
  // Pack Tactics (SRD): advantage when an ally of yours is within 5 ft of the target
  if (u.traits?.includes('pack-tactics') && friends(s, u).some((f) => gap(s, f, t) === 1)) adv++
  // Guiding Bolt's glow: the next attack against it has advantage
  if (t.marked) adv++
  // high ground (table rule, Guy 2026-12-01): a ranged attack against a lower target has advantage
  const high = ranged && highGround(s.board, from, t.pos)
  if (high) adv++
  // advantage and disadvantage cancel out (any number of each)
  mode = adv > 0 && dis ? 'normal' : adv > 0 ? 'adv' : dis ? 'dis' : 'normal'
  const cover = ranged && coverBetween(s.board, A, B) ? 2 : 0
  return { ok: true, mode, ranged, ft, cover, high }
}

/** Sneak Attack applies? (once a turn, finesse or ranged weapon, advantage or a friend next to the target, no disadvantage) */
export function sneakApplies(s, u, a, t, mode) {
  if (!u.sneak || u.sneakUsed || !a.sneaky || mode === 'dis') return false
  return mode === 'adv' || friends(s, u).some((f) => gap(s, f, t) === 1)
}

/** The damage dice of a hit: the weapon's, Sneak Attack, Hunter's Mark / Hex, Rage (flat), a ready Divine Smite. */
export function damageExpr(u, a, t, sneak, mode) {
  let e = a.damage
  if (u.advExtra && mode === 'adv') e += `+${u.advExtra}`
  if (a.charge && (u.walked || 0) >= 20) e += `+${a.charge.dice}` // a charge: 20+ ft of moving first
  if (sneak) e += `+${u.sneak}`
  if (u.markTarget === t.id && u.conc) e += `+${u.markDice}` // Hunter's Mark / Hex: any hit with an attack roll
  if (u.raging && a.weapon && a.melee && !a.rangedUse) e += `+${u.rage.bonus}`
  if (smiteReady(u, a)) e += `+${['undead', 'fiend'].includes(t.type) ? '3d8' : '2d8'}`
  return e
}
const smiteReady = (u, a) => !!(u.smiteArmed && u.bonus && hasSlot(u, 1) && a.weapon && a.melee && !a.rangedUse)

/** What the phone needs to throw dice before the attack: the d20s (2 with advantage/disadvantage). */
export function attackPlan(s, intent) {
  const u = s.units[intent.id], t = s.units[intent.target], a = u?.attacks.find((x) => x.id === intent.attack)
  if (!u || !t || !a) return null
  const c = canAttack(s, u, a, t)
  if (!c.ok) return null
  const sneak = sneakApplies(s, u, a, t, c.mode)
  return { mode: c.mode, d20s: c.mode === 'normal' ? [20] : [20, 20], toHit: a.toHit, ac: t.ac + c.cover, bless: u.blessed ? [4] : [], damage: damageExpr(u, { ...a, rangedUse: c.ranged }, t, sneak, c.mode), name: a.name, blessed: !!u.blessed, cover: c.cover, sneak }
}
/** From the d20 faces: kept face, total, hit, crit. `bless` = the Bless d4 already rolled. */
export function d20Outcome(plan, faces, bless = 0) {
  const kept = plan.mode === 'adv' ? Math.max(...faces) : plan.mode === 'dis' ? Math.min(...faces) : faces[0]
  const total = kept + plan.toHit + bless
  const crit = kept === 20, fumble = kept === 1
  return { kept, total, crit, hit: crit || (!fumble && total >= plan.ac) }
}
export const damageSides = (plan, crit) => diceNeeded(plan.damage, { crit })

/** One attack roll + damage (used by attacks, opportunity attacks and spell attacks). Mutates s. */
function strike(s, u, t, a, { mode, cover = 0, high = false, face, rnd, q, sneak = false, events, opportunity = false }) {
  const faces = mode === 'normal' ? [face(20)] : [face(20), face(20)]
  const bless = u.blessed ? face(4) : 0
  const ac = t.ac + cover
  const o = d20Outcome({ mode, toHit: a.toHit, ac }, faces, bless)
  // a Paralyzed target hit from next to it: a critical hit
  if (o.hit && t.paralyzed && gap(s, u, t) === 1) o.crit = true
  // Parry (a reaction): +2 AC against a melee hit that +2 turns into a miss
  let parried = false
  if (o.hit && !o.crit && t.traits?.includes('parry') && t.reaction && a.melee && !a.rangedUse && o.total < ac + 2) { o.hit = false; t.reaction = false; parried = true }
  if (t.marked && !opportunity) t.marked = false
  if (u.mocked) u.mocked = false
  const e = { t: 'attack', id: u.id, target: t.id, attack: a.name, mode, d20: faces, kept: o.kept, toHit: a.toHit, bless: bless || undefined, total: o.total, ac, cover: cover || undefined, high: high || undefined, hit: o.hit, crit: o.crit, fumble: o.kept === 1, opportunity: opportunity || undefined, parried: parried || undefined }
  if (o.hit) {
    const smite = smiteReady(u, a)
    const expr = damageExpr(u, a, t, sneak, mode)
    const charged = !!(a.charge && (u.walked || 0) >= 20), bloodied = t.hp <= t.maxHp / 2
    const r = rollDice(expr, { crit: o.crit, rng: rnd, faces: take(q, expr, o.crit) })
    e.damage = Math.max(0, r.total); e.dmgFaces = r.rolls.flatMap((g) => g.faces); e.type = a.type
    if (sneak) { u.sneakUsed = true; e.sneak = true }
    if (smite) { u.bonus = false; spendSlot(u, 1); u.smiteArmed = false; e.smite = true }
    if (u.raging && a.weapon && a.melee && !a.rangedUse) e.rage = true
    // Rage: half damage from bludgeoning, piercing and slashing
    if (t.raging && ['bludgeoning', 'piercing', 'slashing'].includes(a.type)) { e.damage = Math.floor(e.damage / 2); e.resisted = true }
    if (a.marks) t.marked = { by: u.id, until: 'end', age: 0 } // Guiding Bolt: until the end of the caster's next turn
    events.push(e)
    hurt(s, t, e.damage, u, { face, events }, { type: a.type, crit: o.crit })
    // what the hit does besides damage
    if (alive(t)) {
      if ((a.prone && sizeOf(t) <= a.prone) || (charged && a.charge.prone && sizeOf(t) <= a.charge.prone)) { t.prone = true; events.push({ t: 'prone', id: t.id, by: u.id }) }
      if (a.exposes) { t.marked = { by: u.id, until: 'start' }; events.push({ t: 'exposed', id: t.id, by: u.id }) } // a worg: until the start of its next turn
      if (a.drain) { t.maxHp = Math.max(1, t.maxHp - e.damage); t.hp = Math.min(t.hp, t.maxHp); events.push({ t: 'drained', id: t.id, by: u.id, amount: e.damage }) }
      if (a.save && t.type !== 'undead') {
        const sv = saveRoll(t, a.save.ability, face), saved = sv.total >= a.save.dc
        if (!saved) t[a.save.cond] = true
        events.push({ t: 'cond', id: t.id, by: u.id, cond: a.save.cond, ability: a.save.ability, ...sv, dc: a.save.dc, saved })
      }
    }
    // Rampage (gnoll, once a fight): after hurting a creature that was already Bloodied, one more Rend
    if (bloodied && u.traits?.includes('rampage') && !u.rampageUsed && u.bonus && !opportunity) {
      const rend = u.attacks.find((x) => x.name === 'Rend')
      const next = [t, ...foes(s, u)].find((x) => alive(x) && rend && canAttack(s, u, rend, x).ok)
      if (next) { u.rampageUsed = true; u.bonus = false; events.push({ t: 'rampage', id: u.id, target: next.id }); const c = canAttack(s, u, rend, next); strike(s, u, next, rend, { mode: c.mode, cover: c.cover, face, rnd, q, events }) }
    }
  } else events.push(e)
  return o.hit
}

/** Damage to a unit: HP, falling, concentration (CON save DC max(10, half)), a hurt beast running. Mutates s. */
function hurt(s, t, dmg, by, { face, events }, info = {}) {
  // Undead Fortitude: dropped to 0 by anything but radiant damage or a critical hit, a CON save (DC 5 + the damage) leaves 1 HP
  if (t.hp - dmg <= 0 && t.hp > 0 && t.traits?.includes('fortitude') && info.type !== 'radiant' && !info.crit) {
    const sv = saveRoll(t, 'CON', face), dc = 5 + dmg
    if (sv.total >= dc) { t.hp = 1; events.push({ t: 'fortitude', id: t.id, ...sv, dc }); return }
  }
  t.hp = Math.max(0, t.hp - dmg)
  if (t.hp === 0) {
    t.fell = true
    events.push({ t: 'down', id: t.id, by: by?.id })
    if (t.conc) endConcentration(s, t, events)
    checkOver(s, events)
    return
  }
  if (t.conc) {
    const dc = Math.min(30, Math.max(10, Math.floor(dmg / 2)))
    const sv = saveRoll(t, 'CON', face)
    events.push({ t: 'conc', id: t.id, dc, ...sv, kept: sv.total >= dc })
    if (sv.total < dc) endConcentration(s, t, events)
  }
  if (t.beast && t.side === 'enemy' && t.hp <= t.maxHp / 4 && !t.fleeing) { t.fleeing = true; events.push({ t: 'flee', id: t.id }) }
}
function endConcentration(s, u, events) {
  const was = u.conc
  u.conc = null
  for (const o of Object.values(s.units)) if (o.blessed === u.id) o.blessed = null
  u.markTarget = null
  u.aura = null
  events.push({ t: 'conc-end', id: u.id, spell: was })
}

/** Opportunity attacks against `u` walking `cells` (it leaves a foe's reach). Returns how far it got. Mutates s. */
function walk(s, u, cells, ctx) {
  let from = u.pos
  const done = []
  for (const c of cells) {
    if (!u.disengaged) {
      for (const f of foes(s, u)) {
        const a = f.attacks.find((x) => x.melee)
        if (!a || !f.reaction || isFleeingCoward(f)) continue
        if (gap(s, u, f, from) * FT <= a.reach && gap(s, u, f, c) * FT > a.reach) {
          f.reaction = false
          ctx.events.push({ t: 'opportunity', id: f.id, target: u.id })
          strike(s, f, u, a, { mode: 'normal', ...ctx, opportunity: true })
          if (!alive(u)) return done
        }
      }
    }
    from = c; done.push(c); u.pos = { ...c }
  }
  return done
}
const isFleeingCoward = (f) => !!f.fleeing

/** Apply one intent → { state, events }. Throws an Error with a short reason when it isn't allowed. */
export function apply(prev, intent) {
  if (prev.over) throw new Error('The fight is over')
  const s = clone(prev), events = []
  const u = current(s)
  if (!intent || intent.id !== u.id) throw new Error('Not your turn')
  const rnd = rngFrom(s)
  const q = Array.isArray(intent.faces) ? [...intent.faces] : []
  const face = (sides) => (q.length ? Math.max(1, Math.min(sides, Math.round(q.shift()))) : Math.floor(rnd() * sides) + 1)
  const ctx = { face, rnd, q, events }

  if (intent.t === 'move') {
    const to = intent.to
    if (!to || !inBounds(s.board, to) || same(to, u.pos)) throw new Error('Pick a square')
    const b = blockers(s, u)
    if (cellsOf(s, u, to).some((c) => b.noStop.has(key(c)))) throw new Error('Someone is there')
    const p = path(s.board, u.pos, to, { blocked: b.blocked, maxCost: u.ft, size: sizeOf(u) })
    if (!p) throw new Error('Too far')
    u.ft -= pathCost(s.board, p, u.pos, sizeOf(u))
    const start = u.pos
    const went = walk(s, u, p, ctx)
    u.walked = (u.walked || 0) + pathCost(s.board, went, start, sizeOf(u))
    events.splice(0, 0, { t: 'move', id: u.id, from: start, path: went, ft: pathCost(s.board, went, start, sizeOf(u)), stopped: went.length < p.length || undefined })
    // a fleeing animal that reaches the edge runs off the board
    if (alive(u) && u.fleeing && (u.pos.x === 0 || u.pos.y === 0 || u.pos.x === s.board.w - 1 || u.pos.y === s.board.h - 1)) {
      u.gone = true; events.push({ t: 'fled', id: u.id }); checkOver(s, events)
    }
  } else if (intent.t === 'dash' || intent.t === 'disengage') {
    // Cunning Action (rogue) and Nimble Escape (goblins) do these as a bonus action
    const asBonus = !!intent.bonus
    if (asBonus && !(u.cunning || u.traits?.includes('nimble-escape'))) throw new Error('Only with Cunning Action')
    if (asBonus ? !u.bonus : !u.action) throw new Error(asBonus ? 'Bonus action already used' : 'Action already used')
    if (asBonus) u.bonus = false; else u.action = false
    if (intent.t === 'dash') { u.dashed = true; u.ft += u.speed; events.push({ t: 'dash', id: u.id, ft: u.ft, bonus: asBonus || undefined }) }
    else { u.disengaged = true; events.push({ t: 'disengage', id: u.id, bonus: asBonus || undefined }) }
  } else if (intent.t === 'attack') {
    const t = s.units[intent.target], a = u.attacks.find((x) => x.id === intent.attack)
    if (!t || !a) throw new Error('Pick a target')
    const asBonus = !!intent.bonus
    if (asBonus ? !(u.martial && a.unarmed && u.bonus) : !(u.action || u.attacksLeft > 0)) throw new Error(asBonus ? 'No bonus strike now' : 'Action already used')
    const c = canAttack(s, u, a, t)
    if (!c.ok) throw new Error(c.why)
    // the Attack action: Extra Attack gives more swings in it (move between them); a monk's Unarmed Strike as a bonus action
    if (asBonus) u.bonus = false
    else if (u.action) { u.action = false; u.attacksLeft = inMulti(u, a) ? (u.perAction || 1) - 1 : 0; u.multiUsed = [a.name] } else { if (!swingAllowed(u, a)) throw new Error('Not part of its Multiattack'); u.attacksLeft--; u.multiUsed = [...(u.multiUsed || []), a.name] }
    if (c.ranged && a.ammo != null) a.ammo--
    strike(s, u, t, { ...a, rangedUse: c.ranged }, { mode: c.mode, cover: c.cover, high: c.high, sneak: sneakApplies(s, u, a, t, c.mode), ...ctx })
  } else if (intent.t === 'breath') {
    // a breath weapon (Recharge 5–6): every creature in the cone saves; half damage on a success; one damage roll for all
    const br = u.breath
    if (!br?.ready) throw new Error('Not recharged')
    if (!u.action) throw new Error('Action already used')
    const toward = s.units[intent.target]
    if (!toward) throw new Error('Pick a target')
    const cells = cone(s.board, cellsOf(s, u), toward.pos, br.cone)
    const inCone = new Set(cells.map(key))
    u.action = false; br.ready = false
    events.push({ t: 'breath', id: u.id, name: br.name, type: br.type, cells: cells.map(key), target: toward.id })
    const r = rollDice(br.dice, { rng: rnd, faces: take(q, br.dice) })
    for (const v of Object.values(s.units)) {
      if (v.id === u.id || !alive(v) || !cellsOf(s, v).some((c) => inCone.has(key(c)))) continue
      const fails = v.paralyzed && (br.save === 'DEX' || br.save === 'STR')
      const sv = saveRoll(v, br.save, face, { dis: v.restrained && br.save === 'DEX' }), saved = !fails && sv.total >= br.dc
      const dmg = saved ? Math.floor(r.total / 2) : r.total
      events.push({ t: 'save', id: v.id, by: u.id, spell: br.name, ability: br.save, ...sv, dc: br.dc, saved, damage: dmg, type: br.type, area: true })
      hurt(s, v, dmg, u, ctx, { type: br.type })
    }
    checkOver(s, events)
  } else if (intent.t === 'web') {
    // a giant spider's web (Recharge 5–6): DEX save or Restrained until the web (AC 10, 5 HP) is torn
    const w = u.web, tg = s.units[intent.target]
    if (!w?.ready) throw new Error('Not recharged')
    if (!u.action) throw new Error('Action already used')
    if (!tg || !alive(tg) || tg.side === u.side) throw new Error('Pick an enemy')
    if (gap(s, u, tg) * FT > w.range || !sightBetween(s.board, cellsOf(s, u), cellsOf(s, tg))) throw new Error('Out of range')
    u.action = false; w.ready = false
    const sv = saveRoll(tg, 'DEX', face, { dis: !!tg.restrained }), saved = sv.total >= w.dc
    if (!saved) tg.restrained = { hp: 5 }
    events.push({ t: 'web', id: u.id, target: tg.id, ...sv, dc: w.dc, saved })
  } else if (intent.t === 'break') {
    // tear a web (AC 10, 5 HP; fire does double): yourself, or a friend next to you; it takes the action
    const tg = s.units[intent.target || u.id]
    if (!tg?.restrained) throw new Error('No web to tear')
    if (tg.id !== u.id && gap(s, u, tg) > 1) throw new Error('Too far from the web')
    if (!u.action) throw new Error('Action already used')
    u.action = false
    const a = u.attacks.find((x) => x.melee) || u.attacks[0]
    const roll = face(20), total = roll + (a?.toHit ?? 0), hit = roll === 20 || (roll !== 1 && total >= 10)
    let damage = 0
    if (hit && a) { const r = rollDice(a.damage, { rng: rnd, faces: take(q, a.damage) }); damage = Math.max(1, r.total) * (a.type === 'fire' ? 2 : 1); tg.restrained.hp -= damage }
    const freed = tg.restrained.hp <= 0
    if (freed) tg.restrained = null
    events.push({ t: 'break', id: u.id, target: tg.id, roll, total, hit, damage, freed })
  } else if (intent.t === 'potion') {
    // a potion from the party's bag: a bonus action (2024) to drink it, or to give it to a friend next to you
    const i = intent.index ?? 0, p = (s.bag || [])[i]
    if (!p) throw new Error('No potion')
    if (!u.bonus) throw new Error('Bonus action already used')
    const tg = s.units[intent.target || u.id]
    if (!tg || tg.side !== u.side || tg.gone) throw new Error('Pick a friend')
    if (tg.id !== u.id && gap(s, u, tg) > 1) throw new Error('Too far: next to them only')
    u.bonus = false
    s.bag.splice(i, 1)
    const r = rollDice(p.dice, { rng: rnd, faces: take(q, p.dice) })
    const before = tg.hp
    tg.hp = Math.min(tg.maxHp, tg.hp + Math.max(0, r.total))
    events.push({ t: 'heal', id: tg.id, by: u.id, name: p.name, roll: r.total, amount: tg.hp - before, up: before === 0 || undefined })
  } else if (intent.t === 'surge') {
    // Action Surge: one more action this turn
    if (!(u.surge > 0) || u.surged) throw new Error('No Action Surge left')
    u.surge--; u.surged = true; u.action = true; u.attacksLeft = 0
    events.push({ t: 'surge', id: u.id })
  } else if (intent.t === 'rage') {
    if (!u.rage || u.rage.uses < 1) throw new Error('No Rage left')
    if (u.raging) throw new Error('Already raging')
    if (!u.bonus) throw new Error('Bonus action already used')
    u.bonus = false; u.rage.uses--; u.raging = true
    events.push({ t: 'rage', id: u.id })
  } else if (intent.t === 'smite') {
    // Divine Smite ready: the next melee weapon hit this turn spends a slot and the bonus action (+2d8 radiant, +1d8 vs undead and fiends)
    if (!u.smite) throw new Error('Only paladins smite')
    if (!u.smiteArmed && (!hasSlot(u, 1) || !u.bonus)) throw new Error(!hasSlot(u, 1) ? 'No spell slots left' : 'Bonus action already used')
    u.smiteArmed = !u.smiteArmed
    events.push({ t: 'smite-ready', id: u.id, on: u.smiteArmed })
  } else if (intent.t === 'heal') {
    const h = (u.heals || []).find((x) => x.id === intent.heal)
    if (!h || h.uses < 1) throw new Error('None left')
    const part = h.kind === 'bonus' ? 'bonus' : 'action'
    if (!u[part]) throw new Error(part === 'bonus' ? 'Bonus action already used' : 'Action already used')
    u[part] = false; h.uses--
    const r = rollDice(h.expr, { rng: rnd, faces: take(q, h.expr) })
    const before = u.hp
    u.hp = Math.min(u.maxHp, u.hp + Math.max(0, r.total))
    events.push({ t: 'heal', id: u.id, name: h.name, roll: r.total, amount: u.hp - before, faces: r.rolls.flatMap((g) => g.faces) })
  } else if (intent.t === 'cast') {
    const sp = (u.spells || []).find((x) => x.id === intent.spell)
    if (!sp) throw new Error('Not a spell you know')
    const part = sp.time === 'bonus' ? 'bonus' : 'action'
    if (!u[part]) throw new Error(part === 'bonus' ? 'Bonus action already used' : 'Action already used')
    if (sp.level > 0 && !hasSlot(u, sp.level)) throw new Error('No spell slots left')
    if (sp.kind === 'area') {
      const at = intent.at
      if (!at || !inBounds(s.board, at)) throw new Error('Pick a spot')
      if (sp.shape === 'sphere' && (cellDistance(s.board, cellsOf(s, u), [at]) * FT > sp.range || !sightBetween(s.board, cellsOf(s, u), [at]))) throw new Error('Out of range')
      u[part] = false
      if (sp.level > 0) spendSlot(u, sp.level)
      const name = sp.id.replace(/(^|-)(\w)/g, (m, d, c) => (d ? ' ' : '') + c.toUpperCase())
      const cells = areaCells(s, u, sp, at)
      events.push({ t: 'area', id: u.id, spell: sp.id, name, cells: cells.map(key), type: sp.type, shape: sp.shape, at })
      const r = rollDice(sp.dice, { rng: rnd, faces: take(q, sp.dice) })
      for (const v of caughtIn(s, u, sp, cells)) {
        const fails = v.paralyzed && (sp.save === 'DEX' || sp.save === 'STR')
        const sv = saveRoll(v, sp.save, face, { dis: v.restrained && sp.save === 'DEX' }), saved = !fails && sv.total >= u.spellDC
        const dmg = saved ? Math.floor(r.total / 2) : r.total
        events.push({ t: 'save', id: v.id, by: u.id, spell: name, ability: sp.save, ...sv, dc: u.spellDC, saved, damage: dmg, type: sp.type, area: true })
        hurt(s, v, dmg, u, ctx, { type: sp.type })
        // Thunderwave: pushed 10 ft away on a failed save (as far as the way is open)
        if (sp.push && !saved && alive(v)) {
          const o = cellsOf(s, u)[0], dx = Math.sign(v.pos.x - o.x), dy = Math.sign(v.pos.y - o.y)
          const others = new Set(Object.values(s.units).filter((x) => x.id !== v.id && alive(x)).flatMap((x) => cellsOf(s, x).map(key)))
          let to = v.pos
          for (let k = 0; k < sp.push / FT; k++) { const n = { x: to.x + dx, y: to.y + dy }; if (!fits(s.board, n, sizeOf(v), others)) break; to = n }
          if (!same(to, v.pos)) { v.pos = to; events.push({ t: 'pushed', id: v.id, to }) }
        }
      }
      checkOver(s, events)
      push(s, events)
      return { state: s, events }
    }
    if (sp.kind === 'aura') {
      if (u.conc) endConcentration(s, u, events)
      u[part] = false
      spendSlot(u, sp.level)
      u.conc = sp.id; u.aura = { size: sp.size, save: sp.save, dice: sp.dice, type: sp.type, dc: u.spellDC, name: 'Spirit Guardians' }
      events.push({ t: 'aura', id: u.id, name: 'Spirit Guardians' })
      push(s, events)
      return { state: s, events }
    }
    // Magic Missile's darts and Eldritch Blast's beams may go to different creatures (intent.targets, one per dart/beam)
    const shots = sp.darts || (sp.beams > 1 ? sp.beams : 0)
    const list = shots ? (Array.isArray(intent.targets) && intent.targets.length ? intent.targets : [intent.target]).slice(0, shots) : null
    if (list) {
      while (list.length < shots) list.push(list[list.length - 1])
      for (const id of new Set(list)) {
        const x = s.units[id]
        if (!x || x.side === u.side || !alive(x)) throw new Error('Pick enemies')
        if (gap(s, u, x) * FT > sp.range) throw new Error('Out of range')
        if (!sightBetween(s.board, cellsOf(s, u), cellsOf(s, x))) throw new Error('No line of sight')
      }
      intent = { ...intent, target: list[0] }
    }
    const t = intent.target ? s.units[intent.target] : u
    if (!t) throw new Error('Pick a target')
    if (sp.aim === 'foe' && (t.side === u.side || !alive(t))) throw new Error('Pick an enemy')
    if (sp.aim === 'friend' && (t.side !== u.side || t.gone)) throw new Error('Pick a friend')
    const ft = gap(s, u, t) * FT
    if (ft > sp.range) throw new Error('Out of range')
    if (sp.aim === 'foe' && !sightBetween(s.board, cellsOf(s, u), cellsOf(s, t))) throw new Error('No line of sight')
    u[part] = false
    // moving a Hunter's Mark or Hex whose creature has dropped: a bonus action, no new slot
    const moving = sp.kind === 'mark' && u.conc === sp.id && u.markTarget && !alive(s.units[u.markTarget])
    if (sp.level > 0 && !moving) spendSlot(u, sp.level)
    const name = sp.id.replace(/(^|-)(\w)/g, (m, d, c) => (d ? ' ' : '') + c.toUpperCase())
    events.push({ t: 'cast', id: u.id, spell: sp.id, name, target: t.id })
    if (sp.kind === 'save') {
      const sv = saveRoll(t, sp.save, face, { dis: t.restrained && sp.save === 'DEX' })
      const saved = sv.total >= u.spellDC
      const e = { t: 'save', id: t.id, by: u.id, spell: name, ability: sp.save, ...sv, dc: u.spellDC, saved }
      if (!saved) { const r = rollDice(sp.dice, { rng: rnd, faces: take(q, sp.dice) }); e.damage = r.total; e.type = sp.type; if (sp.mocks) { t.mocked = true; e.mocked = true } }
      events.push(e)
      if (!saved) hurt(s, t, e.damage, u, ctx)
    } else if (sp.kind === 'attack') {
      const dis = foes(s, u).some((o) => gap(s, u, o) === 1) || !!u.prone || !!u.restrained || !!u.mocked, high = highGround(s.board, u.pos, t.pos), adv = t.marked || high
      const c = { mode: adv && dis ? 'normal' : dis ? 'dis' : adv ? 'adv' : 'normal', high, cover: sp.ignoresCover ? 0 : (coverBetween(s.board, cellsOf(s, u), cellsOf(s, t)) ? 2 : 0) }
      // one attack roll per beam, each at its own target (a beam whose target has dropped goes to the next one chosen)
      const aims = list || [t.id]
      const hitOnce = (x, mode) => {
        const cx = x.id === t.id ? c : { ...c, high: highGround(s.board, u.pos, x.pos), cover: sp.ignoresCover ? 0 : (coverBetween(s.board, cellsOf(s, u), cellsOf(s, x)) ? 2 : 0), mode: mode ?? (dis && !x.marked ? 'dis' : (x.marked || highGround(s.board, u.pos, x.pos)) && !dis ? 'adv' : 'normal') }
        const hit = strike(s, u, x, { name, toHit: u.spellAttack, damage: sp.dice, type: sp.type, marks: sp.marks, melee: sp.range <= 5 }, { ...cx, ...ctx })
        if (hit && sp.slows) x.slowed = sp.slows
        if (hit && sp.noReaction) x.reaction = false
        return hit
      }
      for (let beam = 0; beam < aims.length; beam++) {
        const x = [aims[beam], ...aims].map((id) => s.units[id]).find((y) => alive(y))
        if (!x) break
        const hit = hitOnce(x)
        // Chromatic Orb: two matching damage dice and it leaps to another creature within 30 ft of the target (once, with a level-1 slot)
        if (hit && sp.leaps) {
          const last = [...events].reverse().find((e) => e.t === 'attack' && e.target === x.id)
          const f = (last?.dmgFaces || []).slice(0, 3)
          if (new Set(f).size < f.length) {
            const next = foes(s, u).filter((y) => y.id !== x.id && gap(s, x, y) * FT <= 30).sort((p, q2) => gap(s, x, p) - gap(s, x, q2))[0]
            if (next) { events.push({ t: 'leap', id: u.id, from: x.id, target: next.id, name }); hitOnce(next) }
          }
        }
      }
    } else if (sp.kind === 'auto') {
      // Magic Missile: each dart 1d4 + 1, never misses; the darts strike at once (damage per creature, then applied)
      const per = {}
      for (const id of (list || [t.id])) { const r = rollDice(sp.dice, { rng: rnd, faces: take(q, sp.dice) }); per[id] = per[id] || { damage: 0, darts: 0 }; per[id].damage += r.total; per[id].darts++ }
      for (const [id, p] of Object.entries(per)) events.push({ t: 'auto', id: u.id, target: id, name, damage: p.damage, darts: p.darts, type: sp.type })
      for (const [id, p] of Object.entries(per)) if (alive(s.units[id])) hurt(s, s.units[id], p.damage, u, ctx, { type: sp.type })
    } else if (sp.kind === 'mark') {
      // Hunter's Mark / Hex: +1d6 on each hit against the marked creature while concentrating
      if (u.conc && !moving) endConcentration(s, u, events)
      u.conc = sp.id; u.markTarget = t.id; u.markDice = sp.dice
      events.push({ t: 'marked', id: u.id, target: t.id, name, moved: moving || undefined })
    } else if (sp.kind === 'heal') {
      const r = rollDice(`${sp.dice}${sp.addMod && u.spellMod ? `+${u.spellMod}` : ''}`, { rng: rnd, faces: take(q, sp.dice) })
      const before = t.hp
      t.hp = Math.min(t.maxHp, t.hp + Math.max(0, r.total))
      events.push({ t: 'heal', id: t.id, by: u.id, name, roll: r.total, amount: t.hp - before, up: before === 0 || undefined })
    } else if (sp.kind === 'bless') {
      if (u.conc) endConcentration(s, u, events)
      const who = [u, ...friends(s, u)].filter((o) => gap(s, u, o) * FT <= sp.range)
        .sort((a, b) => (a.ai ? 1 : 0) - (b.ai ? 1 : 0)).slice(0, sp.targets)
      for (const o of who) o.blessed = u.id
      u.conc = sp.id
      events.push({ t: 'blessed', id: u.id, who: who.map((o) => o.id) })
    }
  } else if (intent.t === 'end') {
    events.push({ t: 'end', id: u.id })
    // Spirit Guardians: a foe that ends its turn in the aura saves (WIS), 3d8 or half
    const g = inAura(s, u)
    if (g && alive(u)) {
      const sv = saveRoll(u, g.aura.save, face), saved = sv.total >= g.aura.dc
      const r = rollDice(g.aura.dice, { rng: rnd, faces: take(q, g.aura.dice) })
      const dmg = saved ? Math.floor(r.total / 2) : r.total
      events.push({ t: 'save', id: u.id, by: g.id, spell: g.aura.name, ability: g.aura.save, ...sv, dc: g.aura.dc, saved, damage: dmg, type: g.aura.type, area: true })
      hurt(s, u, dmg, g, ctx, { type: g.aura.type })
      checkOver(s, events)
    }
    if (u.paralyzed) { u.paralyzed = false; events.push({ t: 'unparalyzed', id: u.id }) } // until the end of its next turn
    if (u.mocked) u.mocked = false // Vicious Mockery: only until the end of its next turn
    for (const o of Object.values(s.units)) if (o.marked?.by === u.id && o.marked.until === 'end') { if (o.marked.age >= 1) o.marked = false; else o.marked.age = 1 }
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

/** Where a spell can go from here: unit ids. */
export function spellTargets(s, u, sp) {
  if (sp.aim === 'self') return [u.id]
  return Object.values(s.units).filter((t) => {
    if (sp.aim === 'foe' ? (t.side === u.side || !alive(t)) : (t.side !== u.side || t.gone)) return false
    if (gap(s, u, t) * FT > sp.range) return false
    return sp.aim !== 'foe' || sightBetween(s.board, cellsOf(s, u), cellsOf(s, t))
  }).map((t) => t.id)
}
