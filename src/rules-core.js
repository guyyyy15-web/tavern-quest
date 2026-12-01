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
import { FT, key, same, distance, adjacent, reachable, path, pathCost, lineOfSight, hasCover, highGround, inBounds } from './board-core.js'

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
}

/** A hero on the board from a derived character sheet (derive()): the same numbers as the sheet. `ch` gives the spells. */
export function heroUnit({ id, name, d, pos, icon = null, charId = null, ch = null }) {
  const sc = d.spellcasting
  const slots = (d.resources || []).find((r) => r.id === 'slot-1')
  const known = [...(ch?.spells?.cantrips || []), ...(ch?.spells?.prepared || [])]
  const sneak = (d.actions || []).find((a) => a.id === 'sneak-attack')?.roll?.expr
  return {
    id, name, side: 'hero', pos, hp: d.hp.value, maxHp: d.hp.value, ac: d.ac.value, speed: d.speed.value,
    init: d.initiative?.value ?? d.initiative ?? 0, charId, icon,
    saves: Object.fromEntries(Object.entries(d.saves || {}).map(([k, v]) => [k, v.value])),
    attacks: d.attacks.filter((a) => a.id !== 'unarmed' || d.attacks.length === 1).map((a) => ({
      id: a.id, name: a.name, toHit: a.toHit, damage: a.damage, type: a.type,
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
    spells: sc ? known.filter((sid) => BOARD_SPELLS[sid]).map((sid) => ({ id: sid, ...BOARD_SPELLS[sid] })) : [],
    spellAttack: sc?.attack?.value ?? 0, spellDC: sc?.dc?.value ?? 10, spellMod: sc?.mod ?? 0,
    slots: slots ? Math.max(0, slots.max - (slots.used || 0)) : 0,
  }
}

// SRD traits the board plays by itself (the creature data keeps numbers only)
const TRAITS = {
  wolf: ['pack-tactics'], 'dire-wolf': ['pack-tactics'], jackal: ['pack-tactics'], 'kobold-warrior': ['pack-tactics'],
  'goblin-warrior': ['nimble-escape'], 'goblin-minion': ['nimble-escape'], 'goblin-boss': ['nimble-escape'],
}

/** A creature on the board from the bestiary (src/content/monsters.js). `side: 'hero'` + ai = a helper (the hound). */
export function monsterUnit(m, { id, name = m.name, pos, hp = m.hp, side = 'enemy', ai = false }) {
  const attacks = (m.attacks || []).filter((a) => a.toHit != null && a.dice).map((a, i) => ({
    id: `a${i}`, name: a.name, toHit: a.toHit, damage: a.dice, type: a.type,
    reach: a.reach || 5, melee: !!a.reach || !a.range, range: rangeOf(a.range),
  }))
  return {
    id, name, side, ai: side === 'hero' ? true : ai, pos, hp, maxHp: hp, ac: m.ac, speed: speedFt(m.speed), init: m.init ?? 0,
    monster: m.id, icon: m.icon || null, beast: m.type === 'beast', traits: TRAITS[m.id] || [],
    // the creature data has no ability scores: its initiative bonus stands in for DEX saves (2024 stat blocks: init = DEX mod)
    saves: { DEX: m.init ?? 0 },
    // archers keep their distance (a ranged attack that's better than or as good as the melee one)
    archer: attacks.some((a) => a.range && !a.melee) && !attacks.some((a) => a.melee && a.toHit > Math.max(...attacks.filter((x) => x.range).map((x) => x.toHit))),
    attacks,
  }
}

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
  u.ft = u.speed; u.action = true; u.bonus = true; u.reaction = true; u.dashed = false; u.disengaged = false; u.sneakUsed = false
  events.push({ t: 'turn', id: u.id, round: s.round })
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
    blocked: new Set(foes(s, u).map((o) => key(o.pos))),
    noStop: new Set(friends(s, u).map((o) => key(o.pos))),
  }
}
/** Where the unit can still move this turn: Map key → feet. */
export const moves = (s, id) => { const u = s.units[id]; return reachable(s.board, u.pos, u.ft, blockers(s, u)) }

/** Can `u` use attack `a` on `t` from where it stands? → { ok, mode, why, cover } (mode: normal | adv | dis). */
export function canAttack(s, u, a, t, from = u.pos) {
  if (!alive(t) || t.side === u.side) return { ok: false, why: 'Not an enemy' }
  const ft = distance(s.board, from, t.pos) * FT
  let mode = 'normal', ranged = false
  if (a.melee && ft <= a.reach) mode = 'normal'
  else if (a.range && ft <= a.range.long) {
    if (a.ammo === 0) return { ok: false, why: `No ${a.name.toLowerCase()}s left to throw` }
    if (!lineOfSight(s.board, from, t.pos)) return { ok: false, why: 'No line of sight' }
    ranged = true
    if (ft > a.range.normal || foes(s, u).some((o) => adjacent(s.board, o.pos, from))) mode = 'dis'
  } else return { ok: false, why: 'Out of reach' }
  let adv = 0
  const dis = mode === 'dis'
  // Pack Tactics (SRD): advantage when an ally of yours is within 5 ft of the target
  if (u.traits?.includes('pack-tactics') && friends(s, u).some((f) => adjacent(s.board, f.pos, t.pos))) adv++
  // Guiding Bolt's glow: the next attack against it has advantage
  if (t.marked) adv++
  // high ground (table rule, Guy 2026-12-01): a ranged attack against a lower target has advantage
  const high = ranged && highGround(s.board, from, t.pos)
  if (high) adv++
  // advantage and disadvantage cancel out (any number of each)
  mode = adv > 0 && dis ? 'normal' : adv > 0 ? 'adv' : dis ? 'dis' : 'normal'
  const cover = ranged && hasCover(s.board, from, t.pos) ? 2 : 0
  return { ok: true, mode, ranged, ft, cover, high }
}

/** Sneak Attack applies? (once a turn, finesse or ranged weapon, advantage or a friend next to the target, no disadvantage) */
export function sneakApplies(s, u, a, t, mode) {
  if (!u.sneak || u.sneakUsed || !a.sneaky || mode === 'dis') return false
  return mode === 'adv' || friends(s, u).some((f) => adjacent(s.board, f.pos, t.pos))
}

/** What the phone needs to throw dice before the attack: the d20s (2 with advantage/disadvantage). */
export function attackPlan(s, intent) {
  const u = s.units[intent.id], t = s.units[intent.target], a = u?.attacks.find((x) => x.id === intent.attack)
  if (!u || !t || !a) return null
  const c = canAttack(s, u, a, t)
  if (!c.ok) return null
  const sneak = sneakApplies(s, u, a, t, c.mode)
  return { mode: c.mode, d20s: c.mode === 'normal' ? [20] : [20, 20], toHit: a.toHit, ac: t.ac + c.cover, bless: u.blessed ? [4] : [], damage: sneak ? `${a.damage}+${u.sneak}` : a.damage, name: a.name, blessed: !!u.blessed, cover: c.cover, sneak }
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
  if (t.marked && !opportunity) t.marked = false
  const e = { t: 'attack', id: u.id, target: t.id, attack: a.name, mode, d20: faces, kept: o.kept, toHit: a.toHit, bless: bless || undefined, total: o.total, ac, cover: cover || undefined, high: high || undefined, hit: o.hit, crit: o.crit, fumble: o.kept === 1, opportunity: opportunity || undefined }
  if (o.hit) {
    const expr = sneak ? `${a.damage}+${u.sneak}` : a.damage
    const r = rollDice(expr, { crit: o.crit, rng: rnd, faces: take(q, expr, o.crit) })
    e.damage = Math.max(0, r.total); e.dmgFaces = r.rolls.flatMap((g) => g.faces); e.type = a.type
    if (sneak) { u.sneakUsed = true; e.sneak = true }
    if (a.marks) t.marked = true
    events.push(e)
    hurt(s, t, e.damage, u, { face, events })
  } else events.push(e)
  return o.hit
}

/** Damage to a unit: HP, falling, concentration (CON save DC max(10, half)), a hurt beast running. Mutates s. */
function hurt(s, t, dmg, by, { face, events }) {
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
    const roll = face(20), total = roll + (t.saves?.CON ?? 0)
    events.push({ t: 'conc', id: t.id, dc, roll, total, kept: total >= dc })
    if (total < dc) endConcentration(s, t, events)
  }
  if (t.beast && t.side === 'enemy' && t.hp <= t.maxHp / 4 && !t.fleeing) { t.fleeing = true; events.push({ t: 'flee', id: t.id }) }
}
function endConcentration(s, u, events) {
  const was = u.conc
  u.conc = null
  for (const o of Object.values(s.units)) if (o.blessed === u.id) o.blessed = null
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
        if (distance(s.board, from, f.pos) * FT <= a.reach && distance(s.board, c, f.pos) * FT > a.reach) {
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
    if (b.noStop.has(key(to))) throw new Error('Someone is there')
    const p = path(s.board, u.pos, to, { blocked: b.blocked, maxCost: u.ft })
    if (!p) throw new Error('Too far')
    u.ft -= pathCost(s.board, p, u.pos)
    const start = u.pos
    const went = walk(s, u, p, ctx)
    events.splice(0, 0, { t: 'move', id: u.id, from: start, path: went, ft: pathCost(s.board, went, start), stopped: went.length < p.length || undefined })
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
    if (!u.action) throw new Error('Action already used')
    const t = s.units[intent.target], a = u.attacks.find((x) => x.id === intent.attack)
    if (!t || !a) throw new Error('Pick a target')
    const c = canAttack(s, u, a, t)
    if (!c.ok) throw new Error(c.why)
    u.action = false
    if (c.ranged && a.ammo != null) a.ammo--
    strike(s, u, t, a, { mode: c.mode, cover: c.cover, high: c.high, sneak: sneakApplies(s, u, a, t, c.mode), ...ctx })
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
    if (sp.level > 0 && u.slots < 1) throw new Error('No spell slots left')
    const t = intent.target ? s.units[intent.target] : u
    if (!t) throw new Error('Pick a target')
    if (sp.aim === 'foe' && (t.side === u.side || !alive(t))) throw new Error('Pick an enemy')
    if (sp.aim === 'friend' && (t.side !== u.side || t.gone)) throw new Error('Pick a friend')
    const ft = distance(s.board, u.pos, t.pos) * FT
    if (ft > sp.range) throw new Error('Out of range')
    if (sp.aim === 'foe' && !lineOfSight(s.board, u.pos, t.pos)) throw new Error('No line of sight')
    u[part] = false
    if (sp.level > 0) u.slots--
    const name = sp.id.replace(/(^|-)(\w)/g, (m, d, c) => (d ? ' ' : '') + c.toUpperCase())
    events.push({ t: 'cast', id: u.id, spell: sp.id, name, target: t.id })
    if (sp.kind === 'save') {
      const roll = face(20), total = roll + (t.saves?.[sp.save] ?? 0)
      const saved = total >= u.spellDC
      const e = { t: 'save', id: t.id, by: u.id, spell: name, ability: sp.save, roll, total, dc: u.spellDC, saved }
      if (!saved) { const r = rollDice(sp.dice, { rng: rnd, faces: take(q, sp.dice) }); e.damage = r.total; e.type = sp.type }
      events.push(e)
      if (!saved) hurt(s, t, e.damage, u, ctx)
    } else if (sp.kind === 'attack') {
      const dis = foes(s, u).some((o) => adjacent(s.board, o.pos, u.pos)), high = highGround(s.board, u.pos, t.pos), adv = t.marked || high
      const c = { mode: adv && dis ? 'normal' : dis ? 'dis' : adv ? 'adv' : 'normal', high, cover: sp.ignoresCover ? 0 : (hasCover(s.board, u.pos, t.pos) ? 2 : 0) }
      strike(s, u, t, { name, toHit: u.spellAttack, damage: sp.dice, type: sp.type, marks: sp.marks }, { ...c, ...ctx })
    } else if (sp.kind === 'heal') {
      const r = rollDice(`${sp.dice}${sp.addMod && u.spellMod ? `+${u.spellMod}` : ''}`, { rng: rnd, faces: take(q, sp.dice) })
      const before = t.hp
      t.hp = Math.min(t.maxHp, t.hp + Math.max(0, r.total))
      events.push({ t: 'heal', id: t.id, by: u.id, name, roll: r.total, amount: t.hp - before, up: before === 0 || undefined })
    } else if (sp.kind === 'bless') {
      if (u.conc) endConcentration(s, u, events)
      const who = [u, ...friends(s, u)].filter((o) => distance(s.board, u.pos, o.pos) * FT <= sp.range)
        .sort((a, b) => (a.ai ? 1 : 0) - (b.ai ? 1 : 0)).slice(0, sp.targets)
      for (const o of who) o.blessed = u.id
      u.conc = sp.id
      events.push({ t: 'blessed', id: u.id, who: who.map((o) => o.id) })
    }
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

/** Where a spell can go from here: unit ids. */
export function spellTargets(s, u, sp) {
  if (sp.aim === 'self') return [u.id]
  return Object.values(s.units).filter((t) => {
    if (sp.aim === 'foe' ? (t.side === u.side || !alive(t)) : (t.side !== u.side || t.gone)) return false
    if (distance(s.board, u.pos, t.pos) * FT > sp.range) return false
    return sp.aim !== 'foe' || lineOfSight(s.board, u.pos, t.pos)
  }).map((t) => t.id)
}
