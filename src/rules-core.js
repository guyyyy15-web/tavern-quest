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
// Reactions (Shield, Uncanny Dodge, Deflect Attacks, opportunity attacks) follow each hero's prefs (u.react):
// 'always' | 'never' | 'ask'. 'ask' pauses: apply() returns { ask } with the state untouched; the board asks and
// applies the same intent again with intent.react[ask.key] = true | false (the seeded dice repeat exactly).

import { rollDice, diceNeeded } from './dice.js'
import { FT, key, same, distance, adjacent, reachable, path, pathCost, lineOfSight, hasCover, highGround, inBounds, footprint, cellDistance, sightBetween, coverBetween, cone, sphere, cube, fits, line as lineCells, level as levelOf, isWall, parse, seePoint, clearShot, isBlocked, isClosedDoor } from './board-core.js'
import { MONSTER_ACTIONS, MONSTER_SAVES } from './content/monster-actions.js'
import { isFightSpell, dmSpell, upcastOf, BY_FEATURE } from './content/spell-board.js'
import { SPELL_PLAY } from './content/spell-play.js'
import { CASTERS, BONUS_CASTS } from './content/caster-spells.js'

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
export const foes = (s, u) => Object.values(s.units).filter((o) => o.side !== u.side && alive(o) && !o.ethereal)
export const friends = (s, u) => Object.values(s.units).filter((o) => o.side === u.side && o.id !== u.id && alive(o))
export const current = (s) => s.units[s.order[s.turn]]
/** Is this unit played by the board itself (monsters, and helpers like the hound)? */
export const isAI = (u) => u.side === 'enemy' || !!u.ai

/** Wild Shape needs the bestiary; the board passes it in once (rules-core stays free of the big data file). */
let MONSTER_BY_ID = null
export const useBestiary = (fn) => { MONSTER_BY_ID = fn }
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
  // Shield: a reaction (Ask / Always / Never), +5 AC until the start of your next turn, Magic Missile does nothing
  shield: { kind: 'reaction', time: 'reaction', level: 1, range: 0, aim: 'self' },
  'spirit-guardians': { kind: 'aura', size: 15, time: 'action', level: 3, range: 0, save: 'WIS', dice: '3d8', type: 'radiant', aim: 'self', conc: true },
}
/** The cells a spell's area covers when aimed at `at` (a cone or cube from the caster, or a sphere around a point). */
Object.assign(BOARD_SPELLS, SPELL_PLAY) // step 3 (2026-12-02): ~57 more spells played from their data

export function areaCells(s, u, sp, at) {
  if (sp.shape === 'cone') return cone(s.board, cellsOf(s, u), at, sp.size)
  if (sp.shape === 'cube') return cube(s.board, cellsOf(s, u), at, sp.size)
  if (sp.shape === 'square') return squareAt(s.board, at, sp.size)
  if (sp.shape === 'line') return lineFrom(s.board, cellsOf(s, u), at, sp.size)
  if (sp.shape === 'wall') return wallCells(s.board, cellsOf(s, u), at, sp.size)
  return sphere(s.board, at, sp.size)
}
/** A square area of side ft around a point (Entangle, Web, Faerie Fire…); on hexes, the nearest round area. */
function squareAt(b, at, ft) {
  const n = Math.max(1, Math.round(ft / FT))
  if (b.kind === 'hex') return sphere(b, at, Math.floor(n / 2) * FT)
  const x0 = at.x - Math.floor((n - 1) / 2), y0 = at.y - Math.floor((n - 1) / 2), out = []
  for (let y = y0; y < y0 + n; y++) for (let x = x0; x < x0 + n; x++) if (inBounds(b, { x, y })) out.push({ x, y })
  return out
}
/** A 5-ft-wide line of ft from the caster toward a point (Lightning Bolt, Sunbeam). */
function lineFrom(b, from, toward, ft) {
  const n = Math.round(ft / FT)
  const o = from.reduce((m, c) => (distance(b, c, toward) < distance(b, m, toward) ? c : m))
  if (same(o, toward)) return []
  const dx = toward.x - o.x, dy = toward.y - o.y, d = Math.max(Math.abs(dx), Math.abs(dy))
  const far = { x: o.x + Math.round((dx / d) * n), y: o.y + Math.round((dy / d) * n) }
  const own = new Set(from.map(key))
  return lineCells(b, o, far).filter((c) => inBounds(b, c) && !own.has(key(c))).slice(0, n)
}
/** Who an area catches (friends too; a cone or cube leaves out the caster). */
export function caughtIn(s, u, sp, cells) {
  const ks = new Set(cells.map(key))
  return Object.values(s.units).filter((v) => alive(v) && !v.ethereal && !(v.globe && v.side !== u.side && (sp.slot || sp.level || 0) <= v.globe) && !(sp.only && !isKind(v, sp.only)) && !antimagicked(s, v) && !(v.id === u.id && ['cone', 'cube', 'line'].includes(sp.shape)) && !(sp.choose && v.side === u.side) && cellsOf(s, v).some((c) => ks.has(key(c))))
}
/** The foe's Spirit Guardians this unit stands in, if any (the caster). */
export const inAura = (s, u) => Object.values(s.units).find((g) => g.aura && g.conc === g.aura.spell && alive(g) && g.side !== u.side && gap(s, g, u) * FT <= g.aura.size) || null
/**
 * One saving throw: d20 + the save bonus, + 1d4 while Blessed (SRD: Bless adds to attack rolls and saves); `dis` rolls
 * two d20s and keeps the lower. → { roll, bless, total }
 */
export function saveRoll(v, ability, face, { dis = false, adv = false } = {}) {
  const a = adv || (v.dodging && ability === 'DEX' && !helpless(v))
  const roll = a && !dis ? Math.max(face(20), face(20)) : dis && !a ? Math.min(face(20), face(20)) : face(20)
  const bless = v.blessed ? face(4) : 0
  return { roll, bless: bless || undefined, total: roll + bless + (v.saves?.[ability] ?? 0) }
}
/** Can't act (Paralyzed, Stunned, Turned): no actions, reactions or moving on its own. */
export const helpless = (u) => !!(u.paralyzed || u.stunned || u.unconscious || u.incap)
/** Fails STR and DEX saves on its own (Paralyzed, Stunned, Unconscious). */
const autoFails = (u) => !!(u.paralyzed || u.stunned || u.unconscious)

// ---- conditions from spells (2026-12-02): u.conds = [{ id, by, src, dc, until, repeat, escape, then, armed, speed0 }] ----
// The flags the rules read (u.blinded, u.poisoned, u.incap, u.unconscious, u.charmed {by}, u.frightened {by},
// u.outlined, u.paralyzed, u.restrained {spell, dc}) follow the list. until: 'conc' (the caster's concentration),
// 'caster-next' (the end of the caster's next turn), 'damage' (it takes damage), 'fight'.
const COND_NAMES = { stunned: 'Stunned', pacified: "Charmed (won't fight)", commanded: 'Commanded', confused: 'Confused', dominated: 'Dominated', hampered: 'Hampered', enfeebled: 'Enfeebled', reduced: 'Reduced', dancing: 'Dancing', levitated: 'Floating', petrified: 'Petrified', nomagic: 'Befuddled', haunted: 'Haunted', phantasm: 'Phantasm', acid: 'Burning acid', cursed: 'Cursed', compelled: 'Compelled', rooted: 'Rooted', shifted: 'Sent away', sealed: 'Sealed', slow: 'Slowed', baned: 'Baned', banished: 'Banished', polymorphed: 'Polymorphed', blinded: 'Blinded', poisoned: 'Poisoned', paralyzed: 'Paralyzed', restrained: 'Restrained', incap: 'Incapacitated', unconscious: 'Unconscious', charmed: 'Charmed', frightened: 'Frightened', outlined: 'Outlined', deafened: 'Deafened' }
export const condName = (id) => COND_NAMES[id] || id
const OTHERWORLDLY = /aberration|celestial|elemental|fey|fiend|undead/
/** Kinds of creature a spell may be limited to (Hold Person: 'humanoid', Animal Friendship: 'beast'). */
export const isKind = (v, kind) => !v.type || String(v.type).includes(kind)
export function addCond(s, v, c, events) {
  // Freedom of Movement: no magical Paralyzed or Restrained; Protection from Evil and Good: no charm or fear from otherworldly creatures
  if (v.condImmune?.includes(c.id)) { events.push({ t: 'immune', id: v.id, cond: c.id, name: condName(c.id), spell: c.src }); return }
  if (v.freeMove && ['paralyzed', 'restrained'].includes(c.id)) { events.push({ t: 'immune', id: v.id, cond: c.id, name: condName(c.id), spell: c.src }); return }
  if (v.pfe && ['charmed', 'frightened', 'pacified', 'dominated'].includes(c.id) && OTHERWORLDLY.test(s.units[c.by]?.type || '')) { events.push({ t: 'immune', id: v.id, cond: c.id, name: condName(c.id), spell: c.src }); return }
  v.conds = [...(v.conds || []).filter((x) => !(x.id === c.id && x.src === c.src)), c]
  v[c.id] = c.id === 'charmed' || c.id === 'frightened' ? { by: c.by } : c.id === 'restrained' ? { spell: c.src, dc: c.dc, by: c.by } : true
  if (c.speed0) v.speed0 = true
  if (c.id === 'unconscious') v.prone = true
  if (c.id === 'slow') v.ac -= 2 // Slow: −2 AC (and DEX saves), half speed, no reactions, one attack
  if (c.id === 'banished') { v.banishPos = v.pos; v.gone = true } // Banishment: off the board while the caster concentrates
  if (c.id === 'stunned') v.stunned = { cond: true } // Power Word Stun: until a CON save at the end of its turn
  if (c.id === 'petrified' || c.id === 'shifted') v.gone = true // Flesh to Stone's third failure: a statue, out of the fight
  if (c.id === 'dominated' && v.domSide == null) { const by = s.units[c.by]; v.domSide = v.side; v.domAi = !!v.ai; if (by) v.side = by.side; v.ai = true } // Dominate: it fights for the caster
  if (c.id === 'sealed') v.gone = true // Resilient Sphere, Forcecage: nothing in or out (no turns, no harm) while the caster concentrates
  if (c.id === 'polymorphed') polymorphInto(s, v, c.form, events)
  events.push({ t: 'cond-on', id: v.id, by: c.by, cond: c.id, name: condName(c.id), spell: c.src })
  // 2024: Incapacitated (and what includes it) ends concentration
  if (['incap', 'unconscious', 'paralyzed'].includes(c.id) && v.conc) endConcentration(s, v, events)
}
function dropCond(s, v, c, events, why) {
  v.conds = (v.conds || []).filter((x) => x !== c)
  if (!v.conds.some((x) => x.id === c.id)) {
    if (c.id === 'restrained') { if (v.restrained?.spell) v.restrained = null } else v[c.id] = c.id === 'charmed' || c.id === 'frightened' ? null : false
  }
  if (c.speed0 && !v.conds.some((x) => x.speed0)) v.speed0 = false
  if (c.id === 'slow') v.ac += 2
  if (c.id === 'banished') { v.gone = false; v.pos = freeSpotNear(s, v, v.banishPos || v.pos); events.push({ t: 'returns', id: v.id, to: v.pos }) }
  if (c.id === 'sealed') { v.gone = false; v.pos = freeSpotNear(s, v, v.pos); events.push({ t: 'returns', id: v.id, to: v.pos, unsealed: true }) }
  if (c.id === 'stunned' && !v.conds.some((x) => x.id === 'stunned')) v.stunned = null
  if (c.id === 'petrified' && !v.conds.some((x) => x.id === 'petrified')) { v.gone = false; v.pos = freeSpotNear(s, v, v.pos) }
  if (c.id === 'dominated' && v.domSide != null && !v.conds.some((x) => x.id === 'dominated')) { v.side = v.domSide; v.ai = v.domAi || undefined; v.domSide = null; v.domAi = null }
  if (c.id === 'polymorphed' && v.shape?.poly) revertShape(v, events)
  events.push({ t: 'cond-off', id: v.id, cond: c.id, name: condName(c.id), why })
}
/** The squares of a zone, and whether a unit stands in it. */
// A zone (2026-12-04) is a sphere at z.at, or its own cells (z.cells: a wall, a square), or a sphere that follows its
// caster (z.follow: Antilife Shell). z.terrain lays ground on the board (see board-core's zt); z.near: the end-of-turn
// harm reaches that many feet past it (Wall of Fire).
export const zoneCells = (s, z) => (z.cells ? z.cells.map(parse) : sphere(s.board, z.follow ? s.units[z.by]?.pos || z.at : z.at, z.size))
const inZone = (s, z, v, near = 0) => { const zs = zoneCells(s, z); if (near) return cellDistance(s.board, cellsOf(s, v), zs) * FT <= near; const ks = new Set(zs.map(key)); return cellsOf(s, v).some((c) => ks.has(key(c))) }
/** The board's ground from the zones on it: a new board object, so the cached sets are rebuilt. */
function syncTerrain(s) {
  const zt = { d: [], rough: [], dark: [], wall: [], glass: [], wind: [] }
  for (const z of s.zones || []) if (z.terrain) { const ks = zoneCells(s, z).map(key); for (const k of Object.keys(zt)) if (z.terrain[k]) zt[k].push(...ks) }
  const any = Object.values(zt).some((a) => a.length)
  if (!any && !s.board.zt) return
  s.board = { ...s.board, zt: any ? zt : undefined }
}
/** A zone from a spell's play data (and `old`, the zone it moves). */
function zoneOf(s, u, sp, at, cells, dc, old) {
  return {
    id: old?.id || `z${s.seq + 1}`, spell: sp.id, name: spellTitle(sp.id), by: u.id, at, size: sp.size, save: sp.save, dice: sp.dice, type: sp.type, dc,
    half: sp.half !== false, perMove: !!sp.perMove, trigger: sp.trigger || [], friendly: !!sp.friendly, conc: !!sp.conc,
    ...(cells ? { cells: cells.map(key) } : {}), ...(sp.terrain ? { terrain: sp.terrain } : {}), ...(sp.cond ? { cond: sp.cond } : {}),
    ...(sp.prone ? { prone: true } : {}), ...(sp.breaksConc ? { breaksConc: true } : {}), ...(sp.nauseate ? { nauseate: true } : {}),
    ...(sp.drift ? { drift: sp.drift } : {}), ...(sp.silence ? { silence: true } : {}), ...(sp.pool ? { pool: sp.pool } : {}),
    ...(sp.antimagic ? { antimagic: true } : {}), ...(sp.healFriends ? { healFriends: sp.healFriends, healMod: sp.healMod || 0 } : {}),
    ...(sp.near ? { near: sp.near } : {}), ...(sp.aim === 'self' ? { follow: true } : {}), ...(sp.keepOut ? { keepOut: true } : {}),
  }
}
function setZones(s, list) { s.zones = list; syncTerrain(s) }
/** In a Silence zone: no spells with a spoken part, and no thunder damage. */
export const antimagicked = (s, v) => (s.zones || []).some((z) => z.antimagic && inZone(s, z, v))
export const silenced = (s, v) => (s.zones || []).some((z) => z.silence && alive(v) && inZone(s, z, v))
/**
 * A zone works on the creatures in it (or `pick`): a save for half (or none), one roll for all; a failed save leaves its
 * condition, knocks Prone, breaks concentration or spends the action and bonus action (Stinking Cloud). Guardian of
 * Faith's pool runs out after it has dealt its damage.
 */
function zoneHits(s, z, onlyId, ctx, pick = null) {
  const by = s.units[z.by]
  if (z.healFriends && by) {
    for (const v of Object.values(s.units).filter((x) => x.side === by.side && !x.gone && (x.hp > 0 || x.dying) && (!onlyId || x.id === onlyId) && inZone(s, z, x) && x.hp < x.maxHp)) {
      const amt = sumDice(z.healFriends, ctx.face) + (z.healMod || 0), b0 = v.hp
      v.hp = Math.min(v.maxHp, v.hp + amt)
      ctx.events.push({ t: 'heal', id: v.id, by: z.by, name: z.name, roll: amt, amount: v.hp - b0, up: b0 === 0 || undefined })
    }
  }
  const who = pick || Object.values(s.units).filter((v) => alive(v) && (!onlyId || v.id === onlyId) && !((z.friendly || z.healFriends) && by && v.side === by.side) && !(z.breaksConc && v.id === z.by) && !(z.cond && (v.conds || []).some((c) => c.id === z.cond.id && c.src === z.spell)) && inZone(s, z, v))
  if (!who.length || !(z.dice || z.cond || z.prone || z.nauseate)) return
  const r = z.dice ? rollDice(z.dice, { rng: ctx.rnd, faces: take(ctx.q, z.dice) }) : null
  let dealt = 0
  for (const v of who) {
    const sv = z.save ? saveVs(v, z.save, z.dc, ctx.face, { events: ctx.events, dis: z.save === 'DEX' && !!v.restrained }) : null
    const dmg = !r ? 0 : !sv || !sv.saved ? r.total : z.half ? Math.floor(r.total / 2) : 0
    ctx.events.push({ t: 'save', id: v.id, by: z.by, spell: z.name, ability: z.save, ...(sv || {}), dc: z.dc, saved: !!sv?.saved, damage: dmg, type: z.type, area: true })
    if (dmg > 0) { dealt += dmg; hurt(s, v, dmg, by, ctx, { type: z.type }) }
    if (sv && !sv.saved && alive(v)) {
      applyFail(s, by || { id: z.by }, v, { ...z, id: z.spell }, z.dc, ctx.events)
      if (z.nauseate && current(s)?.id === v.id) { v.action = false; v.bonus = false; ctx.events.push({ t: 'retch', id: v.id, name: z.name }) }
    }
  }
  if (z.pool != null) { z.pool -= dealt; if (z.pool <= 0) { ctx.events.push({ t: 'zone-end', id: z.by, spell: z.spell, name: z.name, zone: z.id }); setZones(s, s.zones.filter((x) => x.id !== z.id)) } }
}
/** "The first time on a turn": a creature entering a zone or starting its turn there is caught once a turn. */
function firstThisTurn(s, z, v) { const st = `${s.round}.${s.turn}`; z.hit = z.hit || {}; if (z.hit[v.id] === st) return false; z.hit[v.id] = st; return true }
/** The start of a turn: zones that catch who starts there, a Faithful Hound bites, Cloudkill and Incendiary Cloud drift. */
function startZones(s, ctx) {
  const u = current(s)
  if (!u || !alive(u)) return
  for (const z of [...(s.zones || [])]) {
    if (!s.zones.includes(z)) continue
    if (z.by === u.id && z.drift) {
      // it rolls 10 ft away from its caster
      const o = u.pos, dx = Math.sign(z.at.x - o.x) || 1, dy = Math.sign(z.at.y - o.y)
      const n = z.drift / FT, to = { x: Math.max(0, Math.min(s.board.w - 1, z.at.x + dx * n)), y: Math.max(0, Math.min(s.board.h - 1, z.at.y + dy * n)) }
      if (!same(to, z.at)) { z.at = to; z.hit = {}; syncTerrain(s); ctx.events.push({ t: 'zone', id: z.by, spell: z.spell, name: z.name, at: to, size: z.size, zone: z.id, moved: true, drift: true }) }
    }
    if (z.by === u.id && z.trigger.includes('owner-start')) {
      // the hound bites the nearest foe within 5 ft of it
      const t = foes(s, u).filter((v) => cellDistance(s.board, cellsOf(s, v), [z.at]) <= 1).sort((a, b) => a.hp - b.hp)[0]
      if (t) zoneHits(s, z, null, ctx, [t])
    }
    if (z.trigger.includes('start') && inZone(s, z, u) && firstThisTurn(s, z, u)) zoneHits(s, z, u.id, ctx)
  }
  checkOver(s, ctx.events)
}
/** A wall: a straight row of squares through `at`, across the line from the caster (clipped to the board). */
function wallCells(b, from, at, ft) {
  const n = Math.max(1, Math.round(ft / FT)), o = from.reduce((m, c) => (distance(b, c, at) < distance(b, m, at) ? c : m))
  const across = Math.abs(at.x - o.x) >= Math.abs(at.y - o.y) ? { x: 0, y: 1 } : { x: 1, y: 0 }
  const out = []
  for (let i = 0; i < n; i++) { const k = i - Math.floor((n - 1) / 2), c = { x: at.x + across.x * k, y: at.y + across.y * k }; if (inBounds(b, c) && !isBlocked(b, c)) out.push(c) }
  return out
}

/** Advantage and disadvantage from conditions and spells, for an attack by u on t. */
export function condMods(u, t) {
  let adv = 0, dis = false
  if (u.blinded || u.poisoned || u.frightened || u.hampered || u.enfeebled || u.reduced || u.dancing || u.haunted) dis = true
  if (t.blinded || t.outlined || t.unconscious || t.dancing) adv++
  if (t.holy) dis = true // Holy Aura
  if (t.pfe && OTHERWORLDLY.test(u.type || '')) dis = true // Protection from Evil and Good
  if (u.invisible && !t.blinded) adv++
  if (t.invisible && !t.outlined) dis = true
  if (t.blur) dis = true
  return { adv, dis }
}
/** Does this unit get a turn? The living, and dying heroes (their turn is a death save). */
const takesTurn = (u) => alive(u) || !!(u?.dying && !u.dying.stable)
/** The ability modifier of a weapon's damage stripped out (Cleave, an off-hand attack): "1d6+3" → "1d6". */
const noMod = (a) => (a.abil > 0 ? a.damage.replace(new RegExp(`\\+${a.abil}(?!\\d)`), '') : a.damage)

/** The nearest free square to `at` for v (a banished creature coming back). */
function freeSpotNear(s, v, at) {
  const others = new Set(Object.values(s.units).filter((x) => x.id !== v.id && alive(x)).flatMap((x) => cellsOf(s, x).map(key)))
  for (let r = 0; r <= Math.max(s.board.w, s.board.h); r++) {
    for (let y = at.y - r; y <= at.y + r; y++) for (let x = at.x - r; x <= at.x + r; x++) {
      const c = { x, y }
      if (inBounds(s.board, c) && distance(s.board, at, c) === r && fits(s.board, c, sizeOf(v), others)) return c
    }
  }
  return at
}
/** Polymorph: the creature takes the beast's body (attacks, AC, speed, size) and temporary HP equal to its HP. */
function polymorphInto(s, v, form, events) {
  const m = MONSTER_BY_ID?.(form)
  if (!m) return
  const b = monsterUnit(m, { id: v.id, pos: v.pos })
  if (v.shape) revertShape(v, events)
  v.shape = { form, poly: true, saved: { attacks: v.attacks, ac: v.ac, speed: v.speed, size: v.size, perAction: v.perAction, multi: v.multi, traits: v.traits, look: v.look, breath: v.breath, web: v.web, archer: v.archer, spells: v.spells } }
  Object.assign(v, { attacks: b.attacks, ac: b.ac, speed: b.speed, size: b.size, perAction: b.perAction, multi: b.multi, traits: b.traits, breath: null, web: null, archer: false, spells: [], look: { ...(v.look || {}), kind: form } })
  v.temp = b.hp
  events.push({ t: 'shape', id: v.id, form, name: m.name })
}
function dropByConc(s, caster, events) {
  const held = (x) => x.by === caster.id && x.conc !== false
  for (const z of (s.zones || []).filter(held)) events.push({ t: 'zone-end', id: caster.id, spell: z.spell, name: z.name, zone: z.id })
  if ((s.zones || []).some(held)) setZones(s, s.zones.filter((x) => !held(x)))
  if (caster.smiteSpell?.conc) caster.smiteSpell = null
  for (const v of Object.values(s.units)) if (v.summon?.by === caster.id && !v.gone) { v.gone = true; events.push({ t: 'unsummon', id: v.id, by: caster.id, why: 'conc' }) }
  for (const v of Object.values(s.units)) {
    for (const c of [...(v.conds || [])]) if (c.by === caster.id && c.until === 'conc') dropCond(s, v, c, events, 'concentration')
    for (const b of [...(v.buffs || [])]) if (b.by === caster.id && b.conc) removeBuff(s, v, b, events)
  }
}
/** Dice summed with a face(sides) roller: '2d4+3'. */
const sumDice = (expr, face) => String(expr).split('+').reduce((n, p) => { const m = /^(\d+)d(\d+)$/.exec(p.trim()); if (!m) return n + (+p || 0); let x = 0; for (let i = 0; i < +m[1]; i++) x += face(+m[2]); return n + x }, 0)
/** The end of u's turn: its repeat saves (a failed one may turn into worse: Sleep), and conditions that last until the end of the caster's next turn. */
function endTurnConds(s, u, face, events) {
  for (const c of [...(u.conds || [])]) {
    if (!c.repeat || !alive(u)) continue
    const sv = saveVs(u, c.repeat, c.dc, face, { events })
    events.push({ t: 'save', id: u.id, by: c.by, spell: condName(c.id), ability: c.repeat, ...sv, dc: c.dc, saved: sv.saved, repeat: true })
    if (sv.saved) dropCond(s, u, c, events, 'save')
    else {
      if (c.hurt && alive(u)) { const d = sumDice(c.hurt, face); events.push({ t: 'cond-hurt', id: u.id, by: c.by, name: condName(c.id), damage: d, type: c.type }); hurt(s, u, d, s.units[c.by], { face, events }, { type: c.type }) }
      if (c.then && (!c.after || (c.fails = (c.fails || 0) + 1) >= c.after)) { dropCond(s, u, c, events, 'worse'); addCond(s, u, { ...c.then, by: c.by, src: c.src, dc: c.dc }, events) }
    }
  }
  for (const c of [...(u.conds || [])]) if (c.later && alive(u)) {
    const d = sumDice(c.later, face)
    events.push({ t: 'cond-hurt', id: u.id, by: c.by, name: condName(c.id), damage: d, type: c.type })
    dropCond(s, u, c, events, 'time')
    hurt(s, u, d, s.units[c.by], { face, events }, { type: c.type })
  }
  for (const v of Object.values(s.units)) for (const c of [...(v.conds || [])]) {
    if (c.until !== 'caster-next' || c.by !== u.id) continue
    if (c.armed) dropCond(s, v, c, events, 'time'); else c.armed = true
  }
}

// ---- buffs from spells: u.buffs = [{ src, by, conc, ac, acMin, maxHp, temp, resist, weapon, favor, images, invisible, blur, deathWard, heroism, expedite }] ----
// Beacon of Hope (hope), Holy Aura (holy), Aura of Life (lifeAura), Protection from Evil and Good (pfe), Sanctuary (its DC),
// Resistance (ward: a die off the first hit each turn), Warding Bond (bond: the caster's id), saveBonus, Fire Shield (its dice),
// Freedom of Movement (freeMove), Fly / Jump (glide: rough ground costs nothing extra), Blink, Globe of Invulnerability
// (globe: the highest spell level it stops), Etherealness (ethereal), Conjure Minor Elementals (elemental: dice on hits near you)
const BUFF_FLAGS = ['hope', 'holy', 'lifeAura', 'pfe', 'sanctuary', 'ward', 'bond', 'saveBonus', 'fireShield', 'freeMove', 'glide', 'blink', 'globe', 'ethereal', 'elemental', 'enhance']
export function addBuff(s, v, b, events) {
  for (const old of (v.buffs || []).filter((x) => x.src === b.src)) removeBuff(s, v, old, events, true)
  v.buffs = [...(v.buffs || []), b]
  if (b.ac) v.ac += b.ac
  if (b.acMin) { b.acDelta = Math.max(0, b.acMin - v.ac); v.ac += b.acDelta }
  if (b.maxHp) { v.maxHp += b.maxHp; v.hp += b.maxHp }
  if (b.tempRoll) v.temp = Math.max(v.temp || 0, b.tempRoll)
  if (b.images) v.images = b.images
  if (b.invisible) v.invisible = { greater: b.invisible === 'greater' }
  if (b.blur) v.blur = true
  if (b.deathWard) v.deathWard = true
  if (b.weapon) v.weaponBonus = (v.weaponBonus || 0) + b.weapon
  if (b.favor) v.favor = b.favor
  if (b.heroism) { v.heroism = b.heroism; v.temp = Math.max(v.temp || 0, b.heroism) }
  if (b.expedite) v.expedite = true
  if (b.haste) v.haste = true
  if (b.shillelagh) { const a = v.attacks.find((x) => ['quarterstaff', 'club'].includes(x.id)); if (a) { b.orig = { id: a.id, toHit: a.toHit, damage: a.damage }; const L = v.level || 1; a.toHit = v.spellAttack; a.damage = `${L >= 17 ? '2d6' : L >= 11 ? '1d12' : L >= 5 ? '1d10' : '1d8'}+${v.spellMod || 0}` } }
  if (b.resist) v.bResist = [...new Set([...(v.bResist || []), ...b.resist])]
  if (b.speedMin) { b.speedDelta = Math.max(0, b.speedMin - v.speed); v.speed += b.speedDelta; v.ft = (v.ft || 0) + (s.order?.[s.turn] === v.id ? b.speedDelta : 0) }
  for (const k of BUFF_FLAGS) if (b[k] != null) v[k] = b[k]
  events.push({ t: 'buff', id: v.id, by: b.by, spell: b.src, name: spellTitle(b.src), temp: b.tempRoll, ac: b.ac || b.acDelta || undefined, maxHp: b.maxHp })
}
function removeBuff(s, v, b, events, quiet = false) {
  v.buffs = (v.buffs || []).filter((x) => x !== b)
  if (b.ac) v.ac -= b.ac
  if (b.acDelta) v.ac -= b.acDelta
  if (b.maxHp) { v.maxHp -= b.maxHp; v.hp = Math.min(v.hp, v.maxHp) }
  if (b.invisible) v.invisible = null
  if (b.blur) v.blur = false
  if (b.deathWard) v.deathWard = false
  if (b.weapon) v.weaponBonus = (v.weaponBonus || 0) - b.weapon
  if (b.favor) v.favor = null
  if (b.heroism) v.heroism = 0
  if (b.expedite) v.expedite = false
  if (b.haste) { v.haste = false; v.lethargic = true; events.push({ t: 'haste-end', id: v.id }) }
  if (b.orig) { const a = v.attacks.find((x) => x.id === b.orig.id); if (a) Object.assign(a, { toHit: b.orig.toHit, damage: b.orig.damage }) }
  if (b.resist) v.bResist = [...new Set(v.buffs.flatMap((x) => x.resist || []))]
  if (b.speedDelta) v.speed -= b.speedDelta
  for (const k of BUFF_FLAGS) if (b[k] != null) v[k] = v.buffs.find((x) => x[k] != null)?.[k] ?? null
  if (!quiet) events.push({ t: 'buff-end', id: v.id, spell: b.src, name: spellTitle(b.src) })
}
/** Invisibility (not Greater) ends when the creature attacks, casts a spell or deals damage. */
function endInvisible(s, u, events) {
  if (!u.invisible || u.invisible.greater) return
  const b = (u.buffs || []).find((x) => x.invisible)
  if (b) removeBuff(s, u, b, events); else u.invisible = null
}
/** What a failed save (or a hit) leaves on x. */
function applyFail(s, u, x, sp, dc, events, cond = sp.cond) {
  if (sp.prone && !x.prone) { x.prone = true; events.push({ t: 'prone', id: x.id, by: u.id }) }
  if (sp.noReaction) x.reaction = false
  if (sp.breaksConc && x.conc) endConcentration(s, x, events)
  for (const c of [cond, ...(sp.also || [])].filter(Boolean)) addCond(s, x, { ...c, by: u.id, src: sp.id, dc: c.dc ?? dc, ...(c.hurt === true ? { hurt: sp.dice, type: c.type || sp.type } : {}), ...(c.until === 'conc' && !sp.conc ? { until: 'fight' } : {}) }, events)
  if (sp.curse && cond) { u.markTarget = x.id; u.markDice = sp.curse } // Bestow Curse: your hits on it deal 1d8 necrotic more
}
/**
 * A save against a DC, with everything that rides on it: Paralyzed/Stunned fail STR and DEX saves, Restrained has
 * disadvantage on DEX, Dodge advantage on DEX, and Bardic Inspiration is rolled when it could turn a fail into a success.
 * → { roll, bless, total, saved, inspired }
 */
export function saveVs(v, ability, dc, face, { dis = false, adv = false, events } = {}) {
  if (autoFails(v) && (ability === 'DEX' || ability === 'STR')) return { roll: 0, total: 0, saved: false, auto: true }
  const sv = saveRoll(v, ability, face, { dis: dis || (v.restrained && ability === 'DEX') || (v.dancing && ability === 'DEX'), adv: adv || (v.haste && ability === 'DEX') || !!v.holy || (v.hope && ability === 'WIS') })
  if (v.saveBonus) sv.total += v.saveBonus
  if (v.baned) { const r = face(4); sv.total -= r; sv.bane = r } // Bane: −1d4
  if (v.slow && ability === 'DEX') sv.total -= 2 // Slow: −2 to DEX saves
  let saved = sv.total >= dc
  if (!saved && v.inspired && sv.total + v.inspired >= dc) {
    const r = face(v.inspired); sv.inspired = r; sv.total += r; v.inspired = 0; saved = sv.total >= dc
    events?.push({ t: 'inspired', id: v.id, roll: r, what: 'save' })
  }
  return { ...sv, saved }
}
/** The reactions a hero can be asked about. */
export const REACTIONS = { oa: 'Opportunity attack', shield: 'Shield', uncanny: 'Uncanny Dodge', deflect: 'Deflect Attacks', counter: 'Counterspell', rebuke: 'Hellish Rebuke', feather: 'Feather Fall' }
class Ask extends Error { constructor(info) { super('A reaction to choose'); this.ask = info } }
/** Does unit r take this reaction now? Its pref decides; 'ask' pauses apply() (see the header). */
function wants(r, kind, info, ctx) {
  const pref = (r.react && r.react[kind]) || 'always'
  if (pref === 'never') return false
  if (pref === 'always' || isAI(r)) return true
  ctx.asked = ctx.asked || {}
  const n = (ctx.asked[r.id + kind] = (ctx.asked[r.id + kind] || 0) + 1)
  const k = `${r.id}:${kind}:${n}`
  if (ctx.answers && k in ctx.answers) return !!ctx.answers[k]
  throw new Ask({ key: k, id: r.id, kind, name: REACTIONS[kind], ...info })
}

const diceAvg = (e) => String(e || '').split('+').reduce((n, p) => { const m = /^(\d+)d(\d+)$/.exec(p.trim()); return n + (m ? +m[1] * (+m[2] + 1) / 2 : +p || 0) }, 0)
const spellTitle = (id) => id.replace(/(^|-)(\w)/g, (m, d, c) => (d ? ' ' : '') + c.toUpperCase()).replace(/ (Of|The|And|From) /g, (m) => m.toLowerCase())

/**
 * A spell cast with a higher slot (SRD "Using a Higher-Level Spell Slot"): more dice, darts or targets by its `up`.
 * `slot` remembers the level, so the cast spends that slot.
 */
export function upcast(sp, L) {
  const above = Math.max(0, L - sp.level), out = { ...sp, slot: L }
  if (!above || !sp.up) return out
  if (sp.up.dice && sp.dice) {
    const m = /^(\d+)d(\d+)(.*)$/.exec(sp.dice), u = /^(\d+)d(\d+)$/.exec(sp.up.dice)
    if (m && u) out.dice = u[2] === m[2] ? `${+m[1] + +u[1] * above}d${m[2]}${m[3]}` : `${sp.dice}+${+u[1] * above}d${u[2]}`
  }
  if (sp.up.darts && sp.darts) out.darts = sp.darts + sp.up.darts * above
  if (sp.up.beams && sp.beams) out.beams = sp.beams + sp.up.beams * above
  if (sp.up.smite && sp.smite?.dice) out.smite = { ...sp.smite, dice: moreDice(sp.smite.dice, sp.up.smite, above) }
  if (sp.up.burst && sp.burst) out.burst = { ...sp.burst, dice: moreDice(sp.burst.dice, sp.up.burst, above) }
  if (sp.up.size && sp.size) out.size = sp.size + sp.up.size * above
  if (sp.up.targets) out.targets = (sp.targets || 1) + sp.up.targets * above
  return out
}

/** '2d6' + n × '1d6' → '3d6' (same die), else '2d6+1d8'. */
const moreDice = (dice, up, n) => { const a = /^(\d+)d(\d+)$/.exec(dice), b = /^(\d+)d(\d+)$/.exec(up); return a && b && a[2] === b[2] ? `${+a[1] + +b[1] * n}d${a[2]}` : `${dice}+${+(b?.[1] || 1) * n}d${b?.[2] || 6}` }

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
  if (sp.level !== 0) return sp
  if (!sp.dice || tier === 1) return { ...sp, beams: sp.beams ? 1 : undefined }
  if (sp.beams) return { ...sp, beams: tier }
  return { ...sp, dice: sp.dice.replace(/^(\d+)d/, (m, n) => `${Number(n) * tier}d`) }
}
const RAGE_DAMAGE = (level) => (level >= 16 ? 4 : level >= 9 ? 3 : 2)

/**
 * Every spell a hero can cast in a fight (2026-12-02): the prepared list from derive() (always-prepared ones too) and
 * the feats' spells. The board's own spells (BOARD_SPELLS) play fully; every other fight spell is "DM decides" (kind
 * 'dm'); Light, Mending and the other non-fight spells stay on the sheet. Each carries `up` for higher slots.
 */
function boardSpellsOf(d, cls, topSlot, left) {
  const sc = d.spellcasting, L = d.level || 1, out = new Map()
  const add = (s, extra = null) => {
    if (!s || out.has(s.id) || BY_FEATURE.has(s.id)) return
    if (s.level > 0 && s.level > topSlot && !(extra?.uses > 0)) return
    const b = BOARD_SPELLS[s.id]
    const noV = s.components && !/(^|,\s*)V\b/.test(s.components) ? { noV: true } : {}
    if (b && !extra) { if (b.kind !== 'reaction') out.set(s.id, scaleCantrip({ id: s.id, ...b, ...noV, up: b.up || upcastOf(s) || undefined }, L)); return }
    if (isFightSpell(s)) out.set(s.id, { ...dmSpell(s), ...noV, ...(extra || {}) })
  }
  if (sc) for (const s of [...(sc.cantrips || []), ...(sc.prepared || [])]) add(s)
  if (sc && cls === 'ranger' && topSlot >= 1 && !out.has('hunters-mark')) out.set('hunters-mark', { id: 'hunters-mark', ...BOARD_SPELLS['hunters-mark'] })
  // a feat's spell: cast with the feat's own ability, so the DM decides; its free cast (once a long rest) counted
  for (const f of d.featSpells || []) add(f.spell, { feat: f.from, uses: f.free ? left(f.free) : undefined })
  return [...out.values()]
}

const SHAPES = [['adult-red-dragon', 17], ['adult-blue-dragon', 16], ['adult-green-dragon', 15], ['tyrannosaurus-rex', 8], ['giant-ape', 7], ['mammoth', 6], ['young-red-dragon', 10], ['troll', 5], ['owlbear', 3], ['brown-bear', 1]].sort((a, b) => b[1] - a[1])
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
  const act = (id) => (d.actions || []).find((a) => a.id === id)
  const L = d.level || 1, mod = (ab) => d.scores?.[ab]?.mod ?? 0, prof = d.prof || 2
  const ma = (d.attacks.find((a) => a.id === 'unarmed')?.damage || '1d6').match(/^\d*d\d+/)?.[0] || '1d6'
  const meta = ch?.choices?.['metamagic.options']?.length ? ch.choices['metamagic.options'] : ['quickened', 'empowered']
  return {
    id, name, side: 'hero', pos, hp: d.hp.value, maxHp: d.hp.value, ac: d.ac.value, speed: d.speed.value,
    init: d.initiative?.value ?? d.initiative ?? 0, charId, icon,
    saves: Object.fromEntries(Object.entries(d.saves || {}).map(([k, v]) => [k, v.value])),
    attacks: d.attacks.filter((a) => a.id !== 'unarmed' || d.attacks.length === 1 || isAct('ma-bonus')).map((a) => ({
      id: a.id, name: a.name, toHit: a.toHit, damage: a.damage, type: a.type, weapon: true, unarmed: a.id === 'unarmed' || undefined,
      // 2024 Weapon Mastery (the hero's chosen weapons), the ability modifier in its damage (Graze, Cleave, off-hand), Light
      mastery: a.mastery?.name || undefined, abil: (a.damageParts || []).filter((p) => p.kind === 'ability').reduce((n, p) => n + p.value, 0), light: (a.props || []).includes('light') || undefined,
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
    spells: boardSpellsOf(d, cls, topSlot, left),
    level: d.level || 1, classId: cls,
    // the turn's features: Extra Attack, Action Surge, Rage, the paladin's smite, the monk's bonus Unarmed Strike
    perAction: d.attacksPerAction || 1,
    surge: left('action-surge') || undefined,
    rage: res('rage') ? { uses: left('rage'), bonus: RAGE_DAMAGE(d.level || 1) } : undefined,
    smite: cls === 'paladin' && (d.level || 1) >= 2 || undefined,
    martial: isAct('ma-bonus') || undefined,
    spellAttack: sc?.attack?.value ?? 0, spellDC: sc?.dc?.value ?? 10, spellMod: sc?.mod ?? 0,
    // basic actions: Shove and Grapple (DC 8 + STR + proficiency), Jump (STR score), escaping a grapple
    strMod: mod('STR'), strScore: d.scores?.STR?.total ?? 10, prof, escape: Math.max(d.skills?.find?.((k) => k.id === 'athletics')?.value ?? mod('STR'), d.skills?.find?.((k) => k.id === 'acrobatics')?.value ?? mod('DEX')),
    // reactions: Shield (if known), Uncanny Dodge, Deflect Attacks; prefs are set by the board (u.react)
    stealth: d.skills?.find?.((k) => k.id === 'stealth')?.value ?? mod('DEX'), medicine: d.skills?.find?.((k) => k.id === 'medicine')?.value ?? mod('WIS'), passive: d.passivePerception ?? 10,
    shieldSpell: known.includes('shield') || undefined,
    counterspell: known.includes('counterspell') || undefined, rebuke: known.includes('hellish-rebuke') || undefined, featherFall: known.includes('feather-fall') || undefined,
    uncanny: !!act('uncanny-dodge') || undefined,
    deflect: act('deflect')?.roll?.expr || undefined,
    redirect: act('deflect') ? `${Number(ma.split('d')[0] || 1) * 2}d${ma.split('d')[1]}+${mod('DEX')}` : undefined,
    // monk: Focus Points (Flurry of Blows, Patient Defense, Step of the Wind, Stunning Strike), Open Hand Technique
    focus: res('focus') ? { left: left('focus'), max: res('focus').max, dc: act('stunning-strike')?.save?.dc ?? 8 + prof + mod('WIS') } : undefined,
    flurry: act('flurry') ? (L >= 10 ? 3 : 2) : undefined,
    stunning: !!act('stunning-strike') || undefined,
    openHand: (ch?.subclassId === 'open-hand' && L >= 3) || undefined,
    metabolism: left('uncanny-metabolism') || undefined, maDie: ma,
    // barbarian, rogue, fighter
    recklessOk: !!act('reckless-attack') || undefined,
    steadyAim: !!act('steady-aim') || undefined,
    tacticalShift: (cls === 'fighter' && L >= 5) || undefined,
    // bard: Bardic Inspiration (a bonus action, d6 → d8 at 5, d10 at 10, d12 at 15)
    inspiration: res('bardic-inspiration') ? { uses: left('bardic-inspiration'), die: L >= 15 ? 12 : L >= 10 ? 10 : L >= 5 ? 8 : 6 } : undefined,
    // cleric: Channel Divinity (Divine Spark, Turn Undead, Sear Undead at 5)
    channel: res('channel-divinity') && (act('divine-spark') || act('turn-undead')) ? { uses: left('channel-divinity'), spark: !!act('divine-spark'), turn: !!act('turn-undead'), sear: !!act('sear-undead'), dice: L >= 18 ? 4 : L >= 13 ? 3 : L >= 7 ? 2 : 1, wis: mod('WIS') } : undefined,
    // druid: Wild Shape (a bonus action; beasts by level; temp HP = druid level)
    wild: res('wild-shape') ? { uses: left('wild-shape'), forms: WILD_FORMS.filter((w) => L >= w.at).map((w) => w.id), temp: L } : undefined,
    // paladin: Lay on Hands (a bonus action, a pool of HP)
    layHands: res('lay-on-hands') ? left('lay-on-hands') : undefined,
    // ranger: Hunter's Mark free casts (Favored Enemy)
    freeMarks: left('favored-enemy') || undefined,
    // sorcerer: Sorcery Points, Metamagic, Innate Sorcery, Font of Magic
    sorcery: res('sorcery-points') ? { left: left('sorcery-points'), max: res('sorcery-points').max, meta, cha: mod('CHA') } : undefined,
    innate: res('innate-sorcery') ? left('innate-sorcery') : undefined,
    slots: slots ? Math.max(0, slots.max - (slots.used || 0)) : 0, slotsBy,
  }
}

/** Wild Shape forms (SRD 5.2 beasts): CR 1/4 at druid 2, CR 1/2 at 4, CR 1 at 8 (no flying ones). */
export const WILD_FORMS = [{ id: 'wolf', at: 2 }, { id: 'panther', at: 2 }, { id: 'black-bear', at: 4 }, { id: 'ape', at: 4 }, { id: 'dire-wolf', at: 8 }, { id: 'brown-bear', at: 8 }]
function revertShape(u, events) {
  const w = u.shape; if (!w) return
  Object.assign(u, w.saved); u.shape = null; u.temp = 0
  events.push({ t: 'shape', id: u.id, form: null })
}
/**
 * Opportunity attacks a walk along `cells` would draw (the same test as moving): [{ id, at }] with `at` the index of
 * the step that leaves the foe's reach. For the board's path preview.
 */
export function opportunityRisk(s, u, cells, { from = u.pos } = {}) {
  if (u.disengaged) return []
  const out = [], used = new Set()
  let prev = from
  cells.forEach((c, i) => {
    for (const f of foes(s, u)) {
      const a = f.attacks.find((x) => x.melee)
      if (!a || !f.reaction || helpless(f) || f.fleeing || f.turned || used.has(f.id)) continue
      if (gap(s, u, f, prev) * FT <= a.reach && gap(s, u, f, c) * FT > a.reach) { out.push({ id: f.id, at: i }); used.add(f.id) }
    }
    prev = c
  })
  return out
}
/** A hero's resources for the turn panel: [{ id, name, left, max, kind }] (kind: turn | slot | class). */
export function resourcesOf(u) {
  const r = [
    { id: 'action', name: 'Action', left: u.action ? 1 : 0, max: 1, kind: 'turn', extra: u.attacksLeft > 0 ? `${u.attacksLeft} attack${u.attacksLeft > 1 ? 's' : ''} left` : undefined },
    { id: 'bonus', name: 'Bonus action', left: u.bonus ? 1 : 0, max: 1, kind: 'turn' },
    { id: 'reaction', name: 'Reaction', left: u.reaction ? 1 : 0, max: 1, kind: 'turn' },
    { id: 'move', name: 'Movement', left: u.ft, max: u.speed, kind: 'turn', unit: 'ft' },
  ]
  for (const [L, n] of Object.entries(u.slotsBy || {})) if (n > 0 || (u.maxSlotsBy?.[L] || 0) > 0) r.push({ id: `slot-${L}`, name: `Level ${L} slots`, left: n, max: u.maxSlotsBy?.[L] ?? n, kind: 'slot' })
  const c = (id, name, left, max) => left != null && r.push({ id, name, left, max: max ?? left, kind: 'class' })
  if (u.focus) c('focus', 'Focus Points', u.focus.left, u.focus.max)
  if (u.sorcery) c('sorcery', 'Sorcery Points', u.sorcery.left, u.sorcery.max)
  if (u.inspiration) c('inspiration', `Bardic Inspiration (d${u.inspiration.die})`, u.inspiration.uses, u.inspiration.max)
  if (u.channel) c('channel', 'Channel Divinity', u.channel.uses, u.channel.max)
  if (u.wild) c('wild', 'Wild Shape', u.wild.uses, u.wild.max)
  if (u.layHands != null) c('lay', 'Lay on Hands (HP)', u.layHands, u.layHandsMax)
  if (u.rage) c('rage', 'Rage', u.rage.uses, u.rage.max)
  if (u.surge != null) c('surge', 'Action Surge', u.surge, u.surgeMax)
  if (u.innate != null) c('innate', 'Innate Sorcery', u.innate, u.innateMax)
  if (u.freeMarks) c('marks', "Free Hunter's Marks", u.freeMarks, u.freeMarksMax)
  for (const h of u.heals || []) c(`heal-${h.id}`, h.name, h.uses, h.max)
  if (u.temp > 0) c('temp', 'Temporary HP', u.temp)
  return r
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
    ...casterOf(m),
  }
}
// ---- summons with their own stat blocks (step 7, 2026-12-04): SRD 5.2.1 Giant Insect, Animated Object and Draconic Spirit ----
export const SUMMON_FORMS = { insect: ['spider', 'centipede', 'wasp'], object: ['medium', 'large', 'huge'], dragon: ['fire', 'cold', 'lightning', 'acid', 'poison'] }
const cap = (w) => w[0].toUpperCase() + w.slice(1)
/** The creatures a summon spell makes (L = the slot's level), on the caster's side; a hero's are played by its player. */
export function summonBodies(u, kind, L, form) {
  const att = u.spellAttack ?? 0, dc = u.spellDC ?? 10, mod = Math.max(1, u.spellMod || 0), half = Math.floor(L / 2)
  const base = { side: u.side, charId: u.charId, ai: u.side === 'hero' ? !!u.ai : true, init: u.init ?? 0, summon: { by: u.id, kind }, traits: [], spells: [] }
  const multi = half > 1 ? { count: half } : undefined
  if (kind === 'insect') {
    const f = SUMMON_FORMS.insect.includes(form) ? form : 'spider'
    const attacks = [{ id: 'a0', name: 'Poison Jab', toHit: att, damage: `1d6+1d4+${3 + L}`, type: 'piercing', reach: 10, melee: true }]
    if (f === 'spider') attacks.push({ id: 'a1', name: 'Web Bolt', toHit: att, damage: `1d10+${3 + L}`, type: 'bludgeoning', reach: 5, melee: false, range: { normal: 60, long: 60 }, root: true })
    return [{ ...base, name: `Giant ${cap(f)}`, look: { kind: `giant-${f === 'spider' ? 'spider' : f}` }, size: 2, ac: 11 + L, hp: 30 + 10 * (L - 4), speed: 40, glide: f === 'wasp' || undefined, type: 'beast', beast: true,
      saves: { STR: 3, DEX: 1, CON: 2, INT: -3, WIS: 2, CHA: -4 }, attacks, multi, perAction: Math.max(1, half), spew: f === 'centipede' ? { dc, range: 10 } : undefined }]
  }
  if (kind === 'object') {
    const f = SUMMON_FORMS.object.includes(form) ? form : 'medium'
    const [size, hp, dmg, die, n] = { medium: [1, 10, '1d4+3', 4, mod], large: [2, 20, `2d6+${3 + mod}`, 6, Math.floor(mod / 2)], huge: [3, 40, `2d12+${3 + mod}`, 12, Math.floor(mod / 3)] }[f]
    const slam = { id: 'a0', name: 'Slam', toHit: att, damage: L > 5 ? `${L - 5}d${die}+${dmg}` : dmg, type: 'force', reach: 5, melee: true }
    return Array.from({ length: Math.max(1, n) }, (_, i) => ({ ...base, name: `Animated ${f === 'medium' ? 'Object' : cap(f) + ' Object'} ${i + 1}`, look: { kind: 'animated-object', size }, size, ac: 15, hp, speed: 30, type: 'construct',
      saves: { STR: 3, DEX: 0, CON: 0, INT: -4, WIS: -4, CHA: -5 }, immune: ['poison', 'psychic'], condImmune: ['charmed', 'frightened', 'paralyzed', 'poisoned'], attacks: [{ ...slam }], perAction: 1 }))
  }
  const ty = SUMMON_FORMS.dragon.includes(form) ? form : 'fire'
  return [{ ...base, name: 'Draconic Spirit', look: { kind: 'draconic-spirit' }, size: 2, ac: 14 + L, hp: 50 + 10 * (L - 5), speed: 60, glide: true, type: 'dragon',
    saves: { STR: 4, DEX: 2, CON: 3, INT: 0, WIS: 2, CHA: 2 }, bResist: ['acid', 'cold', 'fire', 'lightning', 'poison'], condImmune: ['charmed', 'frightened', 'poisoned'],
    attacks: [{ id: 'a0', name: 'Rend', toHit: att, damage: `1d6+${4 + L}`, type: 'piercing', reach: 10, melee: true }], multi, perAction: Math.max(1, half),
    breath: { name: 'Breath Weapon', cone: 30, save: 'DEX', dc, dice: '2d6', type: ty, ready: true, every: true }, shareResist: ty }]
}
/** A caster's spells on the board (caster-spells.js): at will, n a fight, a shared pool, Protective Magic. */
function casterOf(m) {
  const c = CASTERS[m.id]
  if (!c) return {}
  const one = (id, per, extra = {}) => { const b = BOARD_SPELLS[id]; return b ? { id, ...b, ...(per === 'will' ? { atWill: true } : { uses: per }), ...(BONUS_CASTS.has(id) ? { time: 'bonus' } : {}), ...extra } : null }
  const spells = [...Object.entries(c.spells || {}).map(([id, per]) => one(id, per)), ...(c.aid || []).map((id) => one(id, 0, { share: 'aid', time: 'bonus' }))].filter(Boolean)
  return { spells, spellDC: c.dc, spellAttack: c.attack, spellMod: c.mod, pools: c.share ? { ...c.share } : undefined, protect: c.protect ? { left: c.protect } : undefined, slots: 0 }
}
/** How many more times a spell can be cast without a slot: at will, its uses, or its shared pool. */
export const usesLeft = (u, sp) => (sp.atWill ? Infinity : sp.share ? (u.pools?.[sp.share] || 0) : sp.uses || 0)
/** Can it cast this spell now (slot or uses), leaving out the action economy? */
export const canCastNow = (u, sp) => !sp.level || usesLeft(u, sp) > 0 || (hasSlot(u, sp.level) && !u.slotUsed)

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
  for (const u of Object.values(s.units)) {
    if (u.side !== 'hero') continue
    u.maxSlotsBy = { ...(u.slotsBy || {}) }
    if (u.inspiration) u.inspiration.max = u.inspiration.uses
    if (u.channel) u.channel.max = u.channel.uses
    if (u.wild) u.wild.max = u.wild.uses
    if (u.rage) u.rage.max = u.rage.uses
    if (u.layHands != null) u.layHandsMax = u.layHands
    if (u.surge != null) u.surgeMax = u.surge
    if (u.innate != null) u.innateMax = u.innate
    if (u.freeMarks) u.freeMarksMax = u.freeMarks
    // Uncanny Metabolism (monk 2+): when initiative is rolled, all Focus Points back + heal a Martial Arts die + level
    if (u.focus && u.metabolism > 0 && u.focus.left < u.focus.max) {
      u.metabolism--; u.focus.left = u.focus.max
      const r = rollDice(`${u.maDie}+${u.level}`, { rng: rnd }); const before = u.hp; u.hp = Math.min(u.maxHp, u.hp + r.total)
      events.push({ t: 'heal', id: u.id, name: 'Uncanny Metabolism', roll: r.total, amount: u.hp - before })
    }
  }
  startTurn(s, events)
  push(s, events)
  return s
}

function push(s, events) {
  for (const u of Object.values(s.units)) if (u.hp > 0 && (u.dying || u.dead)) { u.dying = null; u.dead = false; if (!(u.conds || []).some((c) => c.id === 'unconscious')) u.unconscious = false; events.push({ t: 'revived', id: u.id }) }
  for (const e of events) { e.n = ++s.seq; s.log.push(e) } if (s.log.length > 400) s.log = s.log.slice(-400) }
function startTurn(s, events) {
  const u = current(s)
  // a dying hero (2024 death saves): d20 at the start of its turn: 10+ a success, 1 two failures, 20 back with 1 HP
  if (u.dying && u.lifeAura && !u.dead) { u.hp = 1; u.dying = null; u.unconscious = false; events.push({ t: 'heal', id: u.id, name: 'Aura of Life', roll: 1, amount: 1, up: true }) }
  if (u.dying && !u.dying.stable) {
    const r0 = rngFrom(s), roll = u.hope ? Math.max(Math.floor(r0() * 20) + 1, Math.floor(r0() * 20) + 1) : Math.floor(r0() * 20) + 1, d = u.dying
    if (roll === 20) { u.hp = 1; u.dying = null; u.unconscious = false; events.push({ t: 'death-save', id: u.id, roll, ok: d.ok, fail: d.fail, result: 'up' }) }
    else {
      if (roll === 1) d.fail += 2; else if (roll >= 10) d.ok++; else d.fail++
      const result = d.fail >= 3 ? 'dead' : d.ok >= 3 ? 'stable' : null
      if (result === 'dead') { u.dead = true; u.dying = null }
      if (result === 'stable') d.stable = true
      events.push({ t: 'death-save', id: u.id, roll, ok: Math.min(3, d.ok), fail: Math.min(3, d.fail), result })
      if (u.dying) { u.ft = 0; u.action = false; u.bonus = false; u.reaction = false; return }
      return
    }
  }
  u.ft = Math.max(0, u.speed - (u.slowed || 0)); u.slowed = 0 // Ray of Frost: 10 ft less until then
  if (u.haste) u.ft *= 2 // Haste: double speed
  u.action = true; u.bonus = true; u.reaction = true; u.dashed = false; u.disengaged = false; u.sneakUsed = false
  u.attacksLeft = 0; u.surged = false; u.smiteArmed = false; u.walked = 0; u.multiUsed = []
  u.cleaveUsed = false; u.nickUsed = false; u.lightAttack = null; u.offhandUsed = false
  u.noOA = false; u.dodging = false; u.reckless = false; u.aimed = false; u.stunArmed = false; u.stunUsed = false; u.tookAttack = false; u.jumpX2 = false; u.castLeveled = false; u.shielded = false; u.slotUsed = false; u.doorUsed = false
  for (const o of Object.values(s.units)) {
    if (o.marked?.by === u.id && o.marked.until === 'start') o.marked = false
    if (o.stunned?.by === u.id) { o.stunned = null; events.push({ t: 'unstunned', id: o.id }) } // Stunning Strike: until the start of the monk's next turn
    if (o.halfSpeed === u.id) o.halfSpeed = null
    if (o.sapped?.by === u.id) o.sapped = null // Sap: until the start of the attacker's next turn
    for (const c of [...(o.conds || [])]) if (c.until === 'by-start' && c.by === u.id) dropCond(s, o, c, events, 'time')
  }
  if (u.boss?.legendary) u.boss.legendary.left = u.boss.legendary.max
  if (u.breath?.every) u.breath.ready = true // a draconic spirit breathes every turn
  if (u.ethereal === 'blink') { u.ethereal = null; events.push({ t: 'blink', id: u.id, back: true }) }
  events.push({ t: 'turn', id: u.id, round: s.round })
  for (const h of foes(s, u)) if (h.hidden && sightBetween(s.board, cellsOf(s, u), cellsOf(s, h)) && !coverBetween(s.board, cellsOf(s, u), cellsOf(s, h)) && passive(u) >= h.hidden.total) { h.hidden = null; events.push({ t: 'seen', id: h.id, by: u.id }) }
  // Prone: standing up costs half the speed. Restrained (a web): no moving. Paralyzed: no moving, no actions.
  if (u.prone && !u.paralyzed) { u.prone = false; u.ft = Math.floor(u.ft / 2); events.push({ t: 'stand', id: u.id }) }
  if (u.restrained) u.ft = 0
  if (inAura(s, u)?.aura.slows) u.ft = Math.floor(u.ft / 2) // Spirit Guardians: half speed in the aura
  if (u.halfSpeed) u.ft = Math.floor(u.ft / 2 / FT) * FT
  if (u.grappled) u.ft = 0
  if (u.paralyzed) { u.ft = 0; u.action = false; u.bonus = false; events.push({ t: 'paralyzed', id: u.id }) }
  if (u.stunned) { u.ft = 0; u.action = false; u.bonus = false; u.reaction = false; events.push({ t: 'stunned-turn', id: u.id }) }
  if (u.turned) { u.action = false; u.bonus = false; u.reaction = false } // Turn Undead: it can only move away
  if (u.incap || u.unconscious) { u.action = false; u.bonus = false; u.reaction = false; events.push({ t: 'incap-turn', id: u.id, cond: u.unconscious ? 'unconscious' : 'incap' }) }
  if (u.unconscious || u.speed0) u.ft = 0
  if (u.heroism) u.temp = Math.max(u.temp || 0, u.heroism) // Heroism: temporary HP at the start of each turn
  u.extraAttack = u.haste ? 1 : 0 // Haste: one more weapon attack
  if (u.slow) { u.ft = Math.floor(u.ft / 2 / FT) * FT; u.reaction = false }
  // Charm Person, Suggestion (won't fight), Command (one lost turn), Confusion (a d10: 1–6 the turn is lost)
  const lost = (u.conds || []).find((c) => c.id === 'pacified' || c.id === 'commanded')
  if (lost) { u.ft = 0; u.action = false; u.bonus = false; events.push({ t: 'lose-turn', id: u.id, cond: lost.id, name: condName(lost.id) }); for (const c of [...u.conds]) if (c.id === 'commanded') dropCond(s, u, c, events, 'done') }
  if (u.confused && !lost) { const r = Math.floor(rngFrom(s)() * 10) + 1; u.reaction = false; u.bonus = false; events.push({ t: 'confused', id: u.id, roll: r, lost: r <= 6 }); if (r <= 6) { u.ft = 0; u.action = false } }
  if (u.lethargic) { u.lethargic = false; u.ft = 0; u.action = false; u.bonus = false; events.push({ t: 'lethargy', id: u.id }) } // Haste ended: a lost turn
  // Recharge 5–6: a d6 at the start of its turn
  const rnd = rngFrom(s)
  for (const k of ['breath', 'web']) if (u[k] && !u[k].ready) { const r = Math.floor(rnd() * 6) + 1; if (r >= 5) { u[k].ready = true; events.push({ t: 'recharge', id: u.id, what: k === 'breath' ? u.breath.name : 'Web', roll: r }) } }
}
function checkOver(s, events) {
  if (s.over) return
  const heroes = Object.values(s.units).filter((u) => u.side === 'hero' && !u.ai && !u.summon), enemies = Object.values(s.units).filter((u) => u.side === 'enemy')
  if (enemies.every((u) => (!alive(u) && !u.banished && !u.sealed) || (u.conds || []).some((c) => c.id === 'pacified'))) s.over = 'win'
  else if (heroes.some((u) => u.escaped) && heroes.every((u) => u.escaped || (!alive(u) && !u.banished && !u.sealed))) s.over = 'win' // they got away (a map goal)
  else if (heroes.every((u) => !alive(u) && !u.banished && !u.sealed)) s.over = 'lose'
  if (s.over) events.push({ t: 'over', result: s.over, round: s.round })
}

/** Cells the unit may not enter (living foes) and may cross but not stop in (living friends). */
export function blockers(s, u) {
  return {
    blocked: new Set([...foes(s, u).flatMap((o) => cellsOf(s, o).map(key)), ...(s.zones || []).filter((z) => z.keepOut && s.units[z.by]?.side !== u.side && !/undead|construct/.test(u.type || '')).flatMap((z) => zoneCells(s, z).map(key))]),
    noStop: new Set(friends(s, u).flatMap((o) => cellsOf(s, o).map(key))),
  }
}
/** Where the unit can still move this turn: Map key → feet. */
export const moves = (s, id) => { const u = s.units[id]; return reachable(groundFor(s, u), u.pos, u.ft, { ...blockers(s, u), size: sizeOf(u) }) }
const easy = new WeakMap()
/** The board a unit walks: flying or free (Fly, Freedom of Movement, Jump), difficult and rough ground cost nothing extra. */
export function groundFor(s, u) {
  if (!u.glide && !u.freeMove) return s.board
  let b = easy.get(s.board)
  if (!b) { b = { ...s.board, difficult: [], zt: s.board.zt ? { ...s.board.zt, d: [], rough: [] } : undefined }; easy.set(s.board, b) }
  return b
}

/** Can `u` use attack `a` on `t` from where it stands? → { ok, mode, why, cover } (mode: normal | adv | dis). */
export function canAttack(s, u, a, t, from = u.pos) {
  if (!alive(t) || t.side === u.side) return { ok: false, why: 'Not an enemy' }
  if (t.ethereal) return { ok: false, why: 'Out of this world: it can\'t be touched' }
  if (a.melee && !a.range && (t.levitated || u.levitated) && !(t.levitated && u.levitated)) return { ok: false, why: 'Floating out of reach' }
  if (u.charmed && u.charmed.by === t.id) return { ok: false, why: "Charmed: it can't attack the charmer" }
  const A = cellsOf(s, u, from), B = cellsOf(s, t)
  const ft = cellDistance(s.board, A, B) * FT
  let mode = 'normal', ranged = false
  if (a.melee && ft <= a.reach) mode = 'normal'
  else if (a.range && ft <= a.range.long) {
    if (a.ammo === 0) return { ok: false, why: `No ${a.name.toLowerCase()}s left to throw` }
    if (!sightBetween(s.board, A, B)) return { ok: false, why: 'No line of sight' }
    if (!clearShot(s.board, A, B, true)) return { ok: false, why: 'A wall stops the shot' }
    ranged = true
    if (ft > a.range.normal || foes(s, u).some((o) => gap(s, u, o, from) === 1 && !helpless(o))) mode = 'dis'
  } else return { ok: false, why: 'Out of reach' }
  let adv = 0
  // Vicious Mockery; Prone or Restrained attackers; a Prone target is easy up close, hard from afar
  let dis = mode === 'dis' || !!u.mocked || !!u.prone || !!u.restrained
  if (t.prone) { if (ft <= 5) adv++; else dis = true }
  if (t.restrained || t.paralyzed || t.stunned) adv++
  if (t.dodging && !helpless(t)) dis = true // Dodge: attacks against it have disadvantage
  if (u.reckless && a.melee && !ranged) adv++ // Reckless Attack: advantage on melee attacks this turn…
  if (t.reckless) adv++ // …and attacks against the barbarian have advantage until its next turn
  if (u.aimed) adv++ // Steady Aim
  if (u.vex?.target === t.id) adv++ // Vex: advantage on the next attack against that creature
  if (u.sapped) dis = true // Sap: disadvantage on its next attack roll
  if (u.hidden) adv++ // an unseen attacker (Hide)
  if (t.hidden) dis = true // attacking someone you can't see
  if (u.grappled && u.grappled.by !== t.id) dis = true // Grappled: disadvantage against anyone but the grappler
  { const cm = condMods(u, t); adv += cm.adv; if (cm.dis) dis = true } // Blinded, Poisoned, Frightened, Invisible, Outlined, Blur…
  if (u.traits?.includes('bloodied-fury') && u.hp <= u.maxHp / 2) adv++
  // Pack Tactics (SRD): advantage when an ally of yours is within 5 ft of the target
  if (u.traits?.includes('pack-tactics') && friends(s, u).some((f) => gap(s, f, t) === 1 && !helpless(f))) adv++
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
  return mode === 'adv' || friends(s, u).some((f) => gap(s, f, t) === 1 && !helpless(f))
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
  if (a.weapon && u.weaponBonus) e += `+${u.weaponBonus}` // Magic Weapon
  if (a.weapon && u.favor) e += `+${u.favor}` // Divine Favor
  if (u.smiteSpell?.dice && a.weapon && a.melee && !a.rangedUse) e += `+${u.smiteSpell.dice}` // Searing / Shining Smite
  return e
}
const smiteReady = (u, a) => !!(u.smiteArmed && u.bonus && !u.slotUsed && hasSlot(u, 1) && a.weapon && a.melee && !a.rangedUse)

/** What the phone needs to throw dice before the attack: the d20s (2 with advantage/disadvantage). */
export function attackPlan(s, intent) {
  const u = s.units[intent.id], t = s.units[intent.target], a = u?.attacks.find((x) => x.id === intent.attack)
  if (!u || !t || !a) return null
  const c = canAttack(s, u, a, t)
  if (!c.ok) return null
  const sneak = sneakApplies(s, u, a, t, c.mode)
  return { mode: c.mode, d20s: c.mode === 'normal' ? [20] : [20, 20], toHit: a.toHit + (a.weapon && u.weaponBonus ? u.weaponBonus : 0), ac: t.ac + c.cover, bless: u.blessed ? [4] : [], damage: damageExpr(u, { ...a, rangedUse: c.ranged }, t, sneak, c.mode), name: a.name, blessed: !!u.blessed, cover: c.cover, sneak }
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
function strike(s, u, t, a, { mode, cover = 0, high = false, face, rnd, q, sneak = false, events, opportunity = false, answers, asked }) {
  if (u.sanctuary) { const b = (u.buffs || []).find((x) => x.sanctuary); if (b) removeBuff(s, u, b, events) }
  if (u.ethereal === 'long') { const b = (u.buffs || []).find((x) => x.ethereal); if (b) removeBuff(s, u, b, events) }
  if (t.sanctuary && t.side !== u.side) {
    const sv = saveVs(u, 'WIS', t.sanctuary, face, { events })
    events.push({ t: 'save', id: u.id, by: t.id, spell: 'Sanctuary', ability: 'WIS', ...sv, dc: t.sanctuary, saved: sv.saved })
    if (!sv.saved) { events.push({ t: 'sanctuary', id: u.id, target: t.id }); return false }
  }
  const faces = mode === 'normal' ? [face(20)] : [face(20), face(20)]
  const bless = u.blessed ? face(4) : 0
  let ac = t.ac + cover + (t.shielded ? 5 : 0)
  const bane = u.baned ? face(4) : 0 // Bane: −1d4 to the attack
  const toHit = a.toHit + (a.weapon && u.weaponBonus ? u.weaponBonus : 0) - bane
  const o = d20Outcome({ mode, toHit, ac }, faces, bless)
  // Bardic Inspiration: the attacker adds the die when it could turn a miss into a hit
  if (!o.hit && o.kept !== 1 && u.inspired && o.total + u.inspired >= ac) {
    const r = face(u.inspired); o.total += r; o.hit = o.total >= ac; o.inspired = r; u.inspired = 0
    events.push({ t: 'inspired', id: u.id, roll: r, what: 'attack' })
  }
  // Seeking Spell (metamagic): a missed spell attack is rolled again
  if (!o.hit && a.seeking) { const f2 = face(20); const o2 = d20Outcome({ mode: 'normal', toHit, ac }, [f2], bless); events.push({ t: 'meta', id: u.id, meta: 'seeking', roll: f2 }); Object.assign(o, o2) }
  // Shield (a reaction, a level 1 slot): +5 AC until the start of its next turn, when that turns the hit into a miss
  if (o.hit && !o.crit && canShield(t) && o.total < ac + 5 &&
      wants(t, 'shield', { attacker: u.id, total: o.total, ac }, { ...ctxOf(arguments[4]) })) {
    t.reaction = false; payShield(t); t.shielded = true; ac += 5; o.hit = false
    events.push({ t: 'reaction', id: t.id, kind: 'shield', by: u.id })
  }
  // a Paralyzed target hit from next to it: a critical hit
  if (o.hit && (t.paralyzed || t.unconscious) && gap(s, u, t) === 1) o.crit = true
  // Mirror Image: a d6 per duplicate, any 3+ and a duplicate is hit instead (and gone)
  if (o.hit && t.images > 0) {
    const rolls = Array.from({ length: t.images }, () => face(6))
    if (rolls.some((r) => r >= 3)) { o.hit = false; o.crit = false; t.images--; events.push({ t: 'image', id: t.id, by: u.id, rolls, left: t.images }) }
  }
  // Parry (a reaction): +2 AC against a melee hit that +2 turns into a miss
  let parried = false
  if (o.hit && !o.crit && t.traits?.includes('parry') && t.reaction && !helpless(t) && a.melee && !a.rangedUse && o.total < ac + 2) { o.hit = false; t.reaction = false; parried = true }
  if (t.marked && !opportunity) t.marked = false
  if (u.hidden) { u.hidden = null; events.push({ t: 'seen', id: u.id, why: 'attack' }) }
  if (u.vex?.target === t.id) u.vex = null // Vex is used up by this attack
  if (u.sapped) u.sapped = null // Sap is used up by this attack roll
  endInvisible(s, u, events)
  if (u.mocked) u.mocked = false
  const e = { t: 'attack', id: u.id, target: t.id, attack: a.name, mode, d20: faces, kept: o.kept, toHit, bless: bless || undefined, total: o.total, ac, cover: cover || undefined, high: high || undefined, hit: o.hit, crit: o.crit, fumble: o.kept === 1, opportunity: opportunity || undefined, parried: parried || undefined }
  if (o.hit) {
    const smite = smiteReady(u, a)
    let expr = damageExpr(u, a, t, sneak, mode)
    if (u.elemental && gap(s, u, t) * FT <= 15) expr += `+${u.elemental}` // Conjure Minor Elementals
    const charged = !!(a.charge && (u.walked || 0) >= 20), bloodied = t.hp <= t.maxHp / 2
    const r = rollDice(expr, { crit: o.crit, rng: rnd, faces: take(q, expr, o.crit) })
    e.damage = Math.max(0, r.total); e.dmgFaces = r.rolls.flatMap((g) => g.faces); e.type = a.type
    if (sneak) { u.sneakUsed = true; e.sneak = true }
    if (smite) { u.bonus = false; spendSlot(u, 1); u.slotUsed = true; u.smiteArmed = false; e.smite = true }
    if (u.raging && a.weapon && a.melee && !a.rangedUse) e.rage = true
    if (o.inspired) e.inspired = o.inspired
    // Uncanny Dodge (rogue 5+) halves an attack's damage; Deflect Attacks (monk 3+) takes 1d10 + DEX + level off B/P/S
    if (t.side === 'hero' && t.reaction && !helpless(t) && e.damage > 0) {
      const c2 = ctxOf(arguments[4])
      if (t.uncanny && wants(t, 'uncanny', { attacker: u.id, damage: e.damage }, c2)) {
        t.reaction = false; e.damage = Math.floor(e.damage / 2); events.push({ t: 'reaction', id: t.id, kind: 'uncanny', by: u.id, damage: e.damage })
      } else if (t.deflect && ['bludgeoning', 'piercing', 'slashing'].includes(a.type) && wants(t, 'deflect', { attacker: u.id, damage: e.damage }, c2)) {
        t.reaction = false
        const r = rollDice(t.deflect, { rng: rnd })
        const before = e.damage; e.damage = Math.max(0, e.damage - r.total)
        events.push({ t: 'reaction', id: t.id, kind: 'deflect', by: u.id, cut: before - e.damage, damage: e.damage })
        // nothing got through and a Focus Point is left: the attack is sent back (DEX save or 2 Martial Arts dice + DEX)
        if (e.damage === 0 && t.focus?.left > 0 && alive(u) && gap(s, t, u) * FT <= (a.melee && !a.rangedUse ? 5 : 60)) {
          t.focus.left--
          const sv = saveVs(u, 'DEX', t.focus.dc, face, { events })
          const dmg = sv.saved ? 0 : rollDice(t.redirect, { rng: rnd }).total
          events.push({ t: 'save', id: u.id, by: t.id, spell: 'Deflect Attacks', ability: 'DEX', ...sv, dc: t.focus.dc, damage: dmg, type: a.type })
          if (dmg) hurt(s, u, dmg, t, { face, events }, { type: a.type })
        }
      }
    }
    // Rage: half damage from bludgeoning, piercing and slashing
    if (t.raging && ['bludgeoning', 'piercing', 'slashing'].includes(a.type)) { e.damage = Math.floor(e.damage / 2); e.resisted = true }
    if (a.marks) t.marked = { by: u.id, until: 'end', age: 0 } // Guiding Bolt: until the end of the caster's next turn
    events.push(e)
    hurt(s, t, e.damage, u, { face, events, rnd, q, answers, asked }, { type: a.type, crit: o.crit })
    // what the hit does besides damage
    if (alive(t)) {
      if ((a.prone && sizeOf(t) <= a.prone) || (charged && a.charge.prone && sizeOf(t) <= a.charge.prone)) { t.prone = true; events.push({ t: 'prone', id: t.id, by: u.id }) }
      if (a.root) addCond(s, t, { id: 'rooted', by: u.id, src: a.name, until: 'by-start', speed0: true }, events)
      if (a.exposes) { t.marked = { by: u.id, until: 'start' }; events.push({ t: 'exposed', id: t.id, by: u.id }) } // a worg: until the start of its next turn
      if (a.drain) { t.maxHp = Math.max(1, t.maxHp - e.damage); t.hp = Math.min(t.hp, t.maxHp); events.push({ t: 'drained', id: t.id, by: u.id, amount: e.damage }) }
      if (a.save && t.type !== 'undead') {
        const sv = saveVs(t, a.save.ability, a.save.dc, face, { events }), saved = sv.saved
        if (!saved) t[a.save.cond] = true
        events.push({ t: 'cond', id: t.id, by: u.id, cond: a.save.cond, ability: a.save.ability, ...sv, dc: a.save.dc, saved })
      }
      // Weapon Mastery (2024) on a hit
      if (a.mastery && a.weapon) {
        const m = a.mastery, prof = u.prof || 2
        if (m === 'push' && sizeOf(t) <= 2) { events.push({ t: 'mastery', id: u.id, target: t.id, name: 'Push' }); shove(s, t, u.pos, 10, { events, face, rnd, q }) }
        if (m === 'sap') { t.sapped = { by: u.id }; events.push({ t: 'mastery', id: u.id, target: t.id, name: 'Sap' }) }
        if (m === 'slow' && e.damage > 0) { t.slowed = Math.max(t.slowed || 0, 10); events.push({ t: 'mastery', id: u.id, target: t.id, name: 'Slow' }) }
        if (m === 'vex' && e.damage > 0) { u.vex = { target: t.id, armed: false }; events.push({ t: 'mastery', id: u.id, target: t.id, name: 'Vex' }) }
        if (m === 'topple' && !t.prone) {
          const dc = 8 + (a.abil || 0) + prof, sv = saveVs(t, 'CON', dc, face, { events })
          events.push({ t: 'save', id: t.id, by: u.id, spell: 'Topple', ability: 'CON', ...sv, dc, saved: sv.saved })
          if (!sv.saved) { t.prone = true; events.push({ t: 'prone', id: t.id, by: u.id }) }
        }
        if (m === 'cleave' && !u.cleaveUsed && a.melee && !a.rangedUse && !opportunity) {
          const x = Object.values(s.units).find((v) => v.id !== t.id && alive(v) && v.side !== u.side && gap(s, t, v) === 1 && canAttack(s, u, a, v).ok)
          if (x) { u.cleaveUsed = true; const c2 = canAttack(s, u, a, x); events.push({ t: 'mastery', id: u.id, target: x.id, name: 'Cleave' }); strike(s, u, x, { ...a, name: `${a.name} (Cleave)`, damage: noMod(a), mastery: null }, { mode: c2.mode, cover: c2.cover, high: c2.high, face, rnd, q, events, answers, asked }) }
        }
      }
      // a smite spell readied: it goes off on this melee weapon hit (Ensnaring Strike: STR save or Restrained; Shining Smite: Outlined)
      if (u.smiteSpell && a.weapon && a.melee && !a.rangedUse) {
        const ss = u.smiteSpell; u.smiteSpell = null
        events.push({ t: 'smite-hit', id: u.id, target: t.id, name: ss.name })
        if (ss.cond) {
          const sv = ss.save ? saveVs(t, ss.save, ss.dc, face, { events }) : null
          if (sv) events.push({ t: 'save', id: t.id, by: u.id, spell: ss.name, ability: ss.save, ...sv, dc: ss.dc, saved: sv.saved })
          if (!sv || !sv.saved) addCond(s, t, { ...ss.cond, by: u.id, src: ss.id, dc: ss.dc }, events)
        }
      }
      // Stunning Strike (monk 5+, readied): once a turn on a hit with an Unarmed Strike or monk weapon, 1 Focus Point:
      // CON save or Stunned until the start of the monk's next turn; on a save, half speed and the next attack has advantage
      if (u.stunArmed && !u.stunUsed && u.focus?.left > 0 && a.melee && !a.rangedUse && (a.unarmed || a.monk)) {
        u.stunUsed = true; u.stunArmed = false; u.focus.left--
        const sv = saveVs(t, 'CON', u.focus.dc, face, { events })
        if (!sv.saved) { t.stunned = { by: u.id } } else { t.halfSpeed = u.id; t.marked = { by: u.id, until: 'start' } }
        events.push({ t: 'cond', id: t.id, by: u.id, cond: 'stunned', ability: 'CON', ...sv, dc: u.focus.dc, saved: sv.saved, name: 'Stunning Strike' })
      }
    }
    // Fire Shield: a melee hit from within 5 ft burns the attacker
    if (t.fireShield && a.melee && !a.rangedUse && gap(s, u, t) <= 1 && alive(u)) { const r = rollDice(t.fireShield, { rng: rnd }); events.push({ t: 'fire-shield', id: t.id, target: u.id, damage: r.total }); hurt(s, u, r.total, t, { face, events }, { type: 'fire' }) }
    // Rampage (gnoll, once a fight): after hurting a creature that was already Bloodied, one more Rend
    if (bloodied && u.traits?.includes('rampage') && !u.rampageUsed && u.bonus && !opportunity) {
      const rend = u.attacks.find((x) => x.name === 'Rend')
      const next = [t, ...foes(s, u)].find((x) => alive(x) && rend && canAttack(s, u, rend, x).ok)
      if (next) { u.rampageUsed = true; u.bonus = false; events.push({ t: 'rampage', id: u.id, target: next.id }); const c = canAttack(s, u, rend, next); strike(s, u, next, rend, { mode: c.mode, cover: c.cover, face, rnd, q, events }) }
    }
  } else {
    events.push(e)
    // Graze (Weapon Mastery): a miss still deals the ability modifier
    if (a.mastery === 'graze' && a.weapon && a.abil > 0 && alive(t)) { events.push({ t: 'mastery', id: u.id, target: t.id, name: 'Graze', damage: a.abil }); hurt(s, t, a.abil, u, { face, events }, { type: a.type }) }
  }
  return o.hit
}

/** The reaction bookkeeping of a ctx passed down (answers from the intent, how many times each unit was asked). */
const ctxOf = (o) => o.__ctx || o
/** Shield as a reaction: a hero with the spell and a slot, or a caster's Protective Magic. */
const canShield = (t) => !!(t.reaction && !helpless(t) && ((t.shieldSpell && hasSlot(t, 1)) || t.protect?.left > 0))
const payShield = (t) => { if (t.shieldSpell && hasSlot(t, 1)) spendSlot(t, 1); else t.protect.left-- }
/**
 * Who counterspells u's spell, if anyone: a foe within 60 ft that sees it, with its reaction and Counterspell (a level 3
 * slot) or Protective Magic. The computer counters spells of level 2 and up, and any that would hurt.
 */
function counterspeller(s, u, sp, ctx) {
  for (const r of Object.values(s.units)) {
    if (r.side === u.side || !alive(r) || !r.reaction || helpless(r) || r.ethereal || gap(s, r, u) * FT > 60) continue
    const slot = !!(r.counterspell && hasSlot(r, 3)), magic = r.protect?.left > 0
    if (!slot && !magic) continue
    if (!sightBetween(s.board, cellsOf(s, r), cellsOf(s, u)) || (s.zones?.length && (antimagicked(s, r) || (silenced(s, r))))) continue
    if (isAI(r) && (sp.slot || sp.level) < 2 && !sp.dice) continue
    if (!wants(r, 'counter', { caster: u.id, spell: spellTitle(sp.id), level: sp.slot || sp.level }, ctx)) continue
    r.reaction = false
    if (slot) spendSlot(r, 3); else r.protect.left--
    return r
  }
  return null
}
/** Damage to a unit: HP, falling, concentration (CON save DC max(10, half)), a hurt beast running. Mutates s. */
function hurt(s, t, dmg, by, hctx, info = {}) {
  const { face, events } = hctx
  if (dmg > 0 && info.type === 'thunder' && s.zones?.length && silenced(s, t)) { events.push({ t: 'resist', id: t.id, type: 'thunder', damage: 0, silence: true }); return }
  // a dying hero hit: a death save failure (a critical hit: two); damage of at least its HP maximum kills
  if (t.dying && dmg > 0) {
    const d = t.dying
    d.stable = false
    d.fail += info.crit ? 2 : 1
    const dead = d.fail >= 3 || dmg >= t.maxHp
    if (dead) { t.dead = true; t.dying = null }
    events.push({ t: 'death-fail', id: t.id, by: by?.id, fail: Math.min(3, d.fail), crit: !!info.crit, dead })
    return
  }
  // Undead Fortitude: dropped to 0 by anything but radiant damage or a critical hit, a CON save (DC 5 + the damage) leaves 1 HP
  if (t.hp - dmg <= 0 && t.hp > 0 && t.traits?.includes('fortitude') && info.type !== 'radiant' && !info.crit) {
    const sv = saveRoll(t, 'CON', face), dc = 5 + dmg
    if (sv.total >= dc) { t.hp = 1; events.push({ t: 'fortitude', id: t.id, ...sv, dc }); return }
  }
  if (dmg > 0 && t.ward && t.wardAt !== `${s.round}.${s.turn}`) { const r = face(4); t.wardAt = `${s.round}.${s.turn}`; dmg = Math.max(0, dmg - r); events.push({ t: 'ward', id: t.id, roll: r, damage: dmg }) }
  if (by?.timeStop && by.id !== t.id && dmg > 0) { by.timeStop = 0; events.push({ t: 'timestop', id: by.id, left: 0, broke: true }) }
  if (dmg > 0 && info.type && (t.immune || []).includes(info.type)) { dmg = 0; events.push({ t: 'resist', id: t.id, type: info.type, damage: 0, immune: true }) }
  if (dmg > 0 && info.type && (t.bResist || []).includes(info.type)) { dmg = Math.floor(dmg / 2); events.push({ t: 'resist', id: t.id, type: info.type, damage: dmg }) } // Stoneskin…
  if (t.temp > 0 && dmg > 0) { const soak = Math.min(t.temp, dmg); t.temp -= soak; dmg -= soak; events.push({ t: 'temp', id: t.id, soak }) }
  if (t.shape?.poly && !(t.temp > 0)) { const c = (t.conds || []).find((x) => x.id === 'polymorphed'); if (c) dropCond(s, t, c, events, 'damage'); else revertShape(t, events) }
  if (dmg > 0 && by && by.id !== t.id) endInvisible(s, by, events)
  // Death Ward: the first drop to 0 HP leaves 1 instead
  if (dmg > 0 && t.deathWard && t.hp > 0 && t.hp - dmg <= 0) { t.hp = 1; const b = (t.buffs || []).find((x) => x.deathWard); if (b) removeBuff(s, t, b, events, true); t.deathWard = false; events.push({ t: 'deathward', id: t.id }); return }
  if (dmg > 0) for (const c of [...(t.conds || [])]) if (c.until === 'damage' || c.wake) dropCond(s, t, c, events, 'damage')
  if (dmg > 0) for (const c of [...(t.conds || [])]) if (c.hurtSave && t.conds.includes(c)) { const sv = saveVs(t, c.hurtSave, c.dc, face, { events }); events.push({ t: 'save', id: t.id, by: c.by, spell: condName(c.id), ability: c.hurtSave, ...sv, dc: c.dc, saved: sv.saved, repeat: true }); if (sv.saved) dropCond(s, t, c, events, 'save') }
  if (dmg > 0 && t.bond && !info.bond) { const g = s.units[t.bond]; if (alive(g) && g.id !== t.id) { events.push({ t: 'bond', id: g.id, target: t.id, damage: dmg }); hurt(s, g, dmg, by, { face, events }, { ...info, bond: true }) } }
  if (t.turned && dmg > 0 && !info.sear) { t.turned = null; events.push({ t: 'unturned', id: t.id }) }
  const before0 = t.hp
  t.hp = Math.max(0, t.hp - dmg)
  if (t.hp === 0 && t.shape) revertShape(t, events)
  if (t.hp === 0 && t.grappling) { const v = s.units[t.grappling]; if (v) releaseGrapple(s, v, events) }
  if (t.hp === 0) {
    t.fell = true
    // a hero drops Unconscious and starts making death saves, unless the damage left over is at least its HP maximum
    if (t.side === 'hero' && !t.ai && !t.summon) {
      if (dmg - before0 >= t.maxHp) { t.dead = true; events.push({ t: 'down', id: t.id, by: by?.id, dead: true }) }
      else { t.dying = { ok: 0, fail: 0 }; t.unconscious = true; t.prone = true; events.push({ t: 'down', id: t.id, by: by?.id, dying: true }) }
    } else events.push({ t: 'down', id: t.id, by: by?.id })
    if (t.summon) { t.gone = true; events.push({ t: 'unsummon', id: t.id, by: t.summon.by, why: 'down' }) }
    if (t.conc) endConcentration(s, t, events)
    checkOver(s, events)
    return
  }
  if (t.boss?.phase2 && !t.boss.phase2.done && t.hp <= t.maxHp / 2) bossPhase(s, t, events)
  // Hellish Rebuke (a reaction, a level 1 slot): the one who hurt it makes a DEX save, 2d10 fire or half
  if (dmg > 0 && t.rebuke && by && alive(by) && by.side !== t.side && t.reaction && !helpless(t) && hasSlot(t, 1) && gap(s, t, by) * FT <= 60 && sightBetween(s.board, cellsOf(s, t), cellsOf(s, by)) && !info.rebuke &&
      (hctx.answers ? wants(t, 'rebuke', { attacker: by.id, damage: dmg }, hctx) : (t.react?.rebuke || 'always') !== 'never')) {
    t.reaction = false; spendSlot(t, 1)
    const sv = saveVs(by, 'DEX', t.spellDC, face, { events }), r = sumDice('2d10', face), d = sv.saved ? Math.floor(r / 2) : r
    events.push({ t: 'reaction', id: t.id, kind: 'rebuke', by: by.id }, { t: 'save', id: by.id, by: t.id, spell: 'Hellish Rebuke', ability: 'DEX', ...sv, dc: t.spellDC, saved: sv.saved, damage: d, type: 'fire' })
    hurt(s, by, d, t, hctx, { type: 'fire', rebuke: true })
  }
  if (t.conc) {
    const dc = Math.min(30, Math.max(10, Math.floor(dmg / 2)))
    const sv = saveRoll(t, 'CON', face)
    events.push({ t: 'conc', id: t.id, dc, ...sv, kept: sv.total >= dc })
    if (sv.total < dc) endConcentration(s, t, events)
  }
  if (t.beast && t.side === 'enemy' && t.hp <= t.maxHp / 4 && !t.fleeing) { t.fleeing = true; events.push({ t: 'flee', id: t.id }) }
}
// ---- bosses (training run, 2026-12-03; our own rules, numbers set by run-core's ACTS) ----
// u.boss = { title, final, phase2: { summon: [monster ids], hit, dmg, temp, recharge, say, done },
//            legendary: { max, left, sweep: { name, save, dc, dice, type, prone, reach }, glare: { …, range } },
//            lair: { name, save, dc, dice, type, count } }
/** Half HP: the boss's second phase (once): help arrives next to it, it hits harder, temp HP, its breath back. */
function bossPhase(s, t, events) {
  const p = t.boss.phase2
  p.done = true
  if (p.hit || p.dmg) t.attacks = t.attacks.map((a) => ({ ...a, toHit: a.toHit + (p.hit || 0), damage: p.dmg ? `${a.damage}+${p.dmg}` : a.damage }))
  if (p.temp) t.temp = Math.max(t.temp || 0, p.temp)
  if (p.recharge) for (const k of ['breath', 'web']) if (t[k]) t[k].ready = true
  const ids = []
  ;(p.summon || []).forEach((mid, i) => {
    const m = MONSTER_BY_ID?.(mid)
    const id = `${mid}-help${i + 1}`
    if (!m || s.units[id]) return
    const v = monsterUnit(m, { id, name: `${m.name} (help)`, pos: t.pos })
    v.pos = freeSpotNear(s, v, t.pos)
    s.units[id] = { ...v, look: { kind: m.id }, xp: m.xp, roll: 0, ft: 0, action: false, bonus: false, reaction: true, fleeing: false, summoned: true }
    ids.push(id)
  })
  // they act right after the boss
  const at = s.order.indexOf(t.id)
  s.order.splice(at + 1, 0, ...ids)
  if (at < s.turn) s.turn += ids.length
  events.push({ t: 'phase', id: t.id, say: p.say || '', hit: p.hit || 0, dmg: p.dmg || 0, temp: p.temp || 0, summoned: ids.map((id) => ({ id, name: s.units[id].name, pos: s.units[id].pos, monster: s.units[id].monster })) })
}
/** One boss save effect on some heroes: one roll for all, half on a save, maybe Prone. */
function bossBlast(s, b, who, what, ctx, tag) {
  const r = rollDice(what.dice, { rng: ctx.rnd, faces: take(ctx.q, what.dice) })
  for (const v of who) {
    if (!alive(v)) continue
    const sv = saveVs(v, what.save, what.dc, ctx.face, { events: ctx.events })
    const dmg = sv.saved ? Math.floor(r.total / 2) : r.total
    ctx.events.push({ t: 'save', id: v.id, by: b.id, spell: what.name, ability: what.save, ...sv, dc: what.dc, saved: sv.saved, damage: dmg, type: what.type, area: who.length > 1, [tag]: true })
    if (dmg > 0) hurt(s, v, dmg, b, ctx, { type: what.type })
    if (!sv.saved && what.prone && alive(v) && !v.prone) { v.prone = true; ctx.events.push({ t: 'prone', id: v.id, by: b.id }) }
  }
  checkOver(s, ctx.events)
}
/** After a hero's turn: a boss with legendary actions left uses one (a sweep at heroes in reach, else a spit at the nearest one it sees). */
function legendaryAfter(s, ended, ctx) {
  if (s.over || isAI(ended)) return
  for (const b of Object.values(s.units)) {
    const L = b.boss?.legendary
    if (!L || !(L.left > 0) || !alive(b) || b.side === ended.side || b.paralyzed || b.stunned || b.incap || b.unconscious || b.banished || b.turned) continue
    const them = foes(s, b)
    const near = them.filter((v) => gap(s, b, v) * FT <= (L.sweep.reach || 10))
    const seen = them.filter((v) => gap(s, b, v) * FT <= (L.glare.range || 60) && sightBetween(s.board, cellsOf(s, b), cellsOf(s, v))).sort((x, y) => gap(s, b, x) - gap(s, b, y) || x.hp - y.hp)
    const what = near.length ? L.sweep : seen.length ? L.glare : null
    if (!what) continue
    L.left--
    const who = near.length ? near : [seen[0]]
    ctx.events.push({ t: 'legendary', id: b.id, name: what.name, who: who.map((v) => v.id), left: L.left })
    bossBlast(s, b, who, what, ctx, 'legendary')
    return
  }
}
/** A new round: each boss with a lair makes it erupt under some heroes (each one's square and the squares around it). */
function lairActions(s, ctx) {
  for (const b of Object.values(s.units)) {
    const L = b.boss?.lair
    if (!L || !alive(b) || s.over) continue
    const them = foes(s, b)
    if (!them.length) continue
    const picks = [...them].sort((x, y) => x.id.localeCompare(y.id)).map((v) => ({ v, k: ctx.rnd() })).sort((x, y) => x.k - y.k).slice(0, L.count || 1).map((x) => x.v)
    const area = new Map()
    for (const v of picks) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const c = { x: v.pos.x + dx, y: v.pos.y + dy }; if (inBounds(s.board, c)) area.set(key(c), c) }
    const caught = Object.values(s.units).filter((v) => alive(v) && v.side !== b.side && cellsOf(s, v).some((c) => area.has(key(c))))
    ctx.events.push({ t: 'lair', id: b.id, name: L.name, cells: [...area.values()], who: caught.map((v) => v.id) })
    bossBlast(s, b, caught, L, ctx, 'lair')
  }
}

function endConcentration(s, u, events) {
  const was = u.conc
  u.conc = null
  for (const o of Object.values(s.units)) if (o.blessed === u.id) o.blessed = null
  u.markTarget = null
  u.aura = null
  events.push({ t: 'conc-end', id: u.id, spell: was })
  dropByConc(s, u, events)
}

/** Opportunity attacks against `u` walking `cells` (it leaves a foe's reach). Returns how far it got. Mutates s. */
function walk(s, u, cells, ctx) {
  let from = u.pos
  const done = []
  for (const c of cells) {
    if (!u.disengaged) {
      for (const f of foes(s, u)) {
        const a = f.attacks.find((x) => x.melee)
        if (!a || !f.reaction || isFleeingCoward(f) || helpless(f) || f.turned || f.noOA) continue
        if (gap(s, u, f, from) * FT <= a.reach && gap(s, u, f, c) * FT > a.reach && wants(f, 'oa', { target: u.id }, ctx)) {
          f.reaction = false
          ctx.events.push({ t: 'opportunity', id: f.id, target: u.id })
          const c = canAttack(s, f, a, u)
          strike(s, f, u, a, { mode: c.ok ? c.mode : 'normal', ...ctx, opportunity: true })
          if (!alive(u)) return done
        }
      }
    }
    const was = u.pos
    from = c; done.push(c); u.pos = { ...c }
    if (s.board.doors?.length) for (const x of cellsOf(s, u)) if (isClosedDoor(s.board, x)) setDoor(s, x, true, u, ctx.events)
    if (s.goal && !s.goal.done && u.side === 'hero' && !u.summon && goalStep(s, u, ctx.events)) return done
    for (const z of [...(s.zones || [])]) {
      if (!s.zones.includes(z)) continue
      const zs = zoneCells(s, z)
      if (!zs.some((x) => same(x, c))) continue
      if (z.perMove) {
        // Spike Growth: 2d4 piercing for every 5 ft moved in it
        const r = rollDice(z.dice, { rng: ctx.rnd })
        ctx.events.push({ t: 'spikes', id: u.id, by: z.by, name: z.name, damage: r.total })
        hurt(s, u, r.total, s.units[z.by], ctx, { type: z.type })
      }
      // Web, Wall of Thorns, Cloudkill…: the first time on a turn it moves in
      const r0 = !!u.restrained, p0 = !!u.prone
      if (z.trigger.includes('enter') && !zs.some((x) => same(x, was)) && !(z.friendly && s.units[z.by]?.side === u.side) && firstThisTurn(s, z, u)) zoneHits(s, z, u.id, ctx)
      if (!alive(u)) return done
      if ((!r0 && u.restrained) || (!p0 && u.prone)) { if (u.restrained) u.ft = 0; return done } // caught in a web, slipped on grease: it stops here
    }
  }
  return done
}
const isFleeingCoward = (f) => !!f.fleeing
// ---- map goals (step 8): s.goal = { kind: hold | grab | escape, cells, text, rounds, held, done } ----
const onGoal = (s, u) => { const ks = new Set(s.goal.cells); return cellsOf(s, u).some((c) => ks.has(key(c))) }
/** A hero steps on the goal: grab the cache (a potion in the bag), or leave by the exit. → true when it left the board. */
function goalStep(s, u, events) {
  const g = s.goal
  if (!onGoal(s, u)) return false
  if (g.kind === 'grab') { g.done = true; if (Array.isArray(s.bag)) s.bag.push({ id: 'potion-greater', name: 'Potion of Greater Healing', dice: '4d4+4' }); events.push({ t: 'goal', id: u.id, kind: 'grab', name: g.name }) }
  if (g.kind === 'escape') { u.gone = true; u.escaped = true; events.push({ t: 'goal', id: u.id, kind: 'escape', name: g.name }); checkOver(s, events); return true }
  return false
}
/** A new round: a hold goal counts the rounds a hero stands on it with no foe there. */
function holdCheck(s, events) {
  const g = s.goal
  const here = Object.values(s.units).filter((v) => alive(v) && onGoal(s, v))
  if (here.some((v) => v.side === 'hero') && !here.some((v) => v.side === 'enemy')) g.held++
  else g.held = 0
  events.push({ t: 'goal', kind: 'hold', name: g.name, held: g.held, rounds: g.rounds })
  if (g.held >= g.rounds) { g.done = true; s.over = 'win'; events.push({ t: 'over', result: 'win', round: s.round, goal: true }) }
}
/** Fire reaches barrels: each bursts (3d6 fire, DEX DC 13 half) on everyone next to it, and may set off the next. */
function burnBarrels(s, cells, by, ctx) {
  const bs = new Set(s.board.barrels || [])
  const lit = cells.map(key).filter((k) => bs.has(k))
  while (lit.length) {
    const k = lit.shift()
    if (!bs.has(k)) continue
    bs.delete(k)
    s.board = { ...s.board, barrels: [...bs], cover: s.board.cover.filter((x) => x !== k) }
    const c = parse(k), r = rollDice('3d6', { rng: ctx.rnd })
    ctx.events.push({ t: 'barrel', id: by.id, at: c, damage: r.total })
    for (const v of Object.values(s.units)) {
      if (!alive(v) || cellDistance(s.board, cellsOf(s, v), [c]) > 1) continue
      const sv = saveVs(v, 'DEX', 13, ctx.face, { events: ctx.events }), dmg = sv.saved ? Math.floor(r.total / 2) : r.total
      ctx.events.push({ t: 'save', id: v.id, by: by.id, spell: 'Burning barrel', ability: 'DEX', ...sv, dc: 13, saved: sv.saved, damage: dmg, type: 'fire', area: true })
      hurt(s, v, dmg, by, ctx, { type: 'fire' })
    }
    for (const n of bs) { const p = parse(n); if (Math.max(Math.abs(p.x - c.x), Math.abs(p.y - c.y)) <= 1) lit.push(n) }
  }
}
/** Open or close a door (a new board object, so the cached sets follow). */
function setDoor(s, c, open, u, events) {
  const k = key(c), closed = (s.board.doors || []).filter((x) => x !== k)
  s.board = { ...s.board, doors: open ? closed : [...closed, k] }
  events.push({ t: 'door', id: u.id, at: c, open })
}
/** The open doors a unit could close now: next to it, nobody standing in the doorway. */
export function doorsToClose(s, u) {
  if (!s.board.doorCells?.length || !alive(u)) return []
  const mine = cellsOf(s, u), held = new Set(Object.values(s.units).filter((x) => alive(x)).flatMap((x) => cellsOf(s, x).map(key)))
  return s.board.doorCells.map(parse).filter((c) => !isClosedDoor(s.board, c) && !held.has(key(c)) && cellDistance(s.board, mine, [c]) === 1)
}

/**
 * Apply one intent → { state, events }, or { state: prev, events: [], ask } when a hero's reaction set to Ask comes up
 * (apply it again with intent.react = { ...intent.react, [ask.key]: true | false }). Throws an Error with a short
 * reason when the intent isn't allowed.
 */
export function apply(prev, intent) {
  try { return applyIntent(prev, intent) } catch (e) { if (e instanceof Ask) return { state: prev, events: [], ask: e.ask }; throw e }
}
function applyIntent(prev, intent) {
  if (prev.over) throw new Error('The fight is over')
  const s = clone(prev), events = []
  const u = current(s)
  if (!intent || intent.id !== u.id) throw new Error('Not your turn')
  const rnd = rngFrom(s)
  const q = Array.isArray(intent.faces) ? [...intent.faces] : []
  const face = (sides) => (q.length ? Math.max(1, Math.min(sides, Math.round(q.shift()))) : Math.floor(rnd() * sides) + 1)
  const ctx = { face, rnd, q, events, answers: intent.react || {}, asked: {} }

  if (intent.t === 'move') {
    const to = intent.to
    if (!to || !inBounds(s.board, to) || same(to, u.pos)) throw new Error('Pick a square')
    const b = blockers(s, u)
    if (cellsOf(s, u, to).some((c) => b.noStop.has(key(c)))) throw new Error('Someone is there')
    const drag = u.grappling && alive(s.units[u.grappling]) ? s.units[u.grappling] : null
    if (drag) b.blocked.delete(key(drag.pos))
    const p = path(groundFor(s, u), u.pos, to, { blocked: b.blocked, maxCost: drag ? Math.floor(u.ft / 2) : u.ft, size: sizeOf(u) })
    if (!p) throw new Error(drag ? 'Too far (dragging costs double)' : 'Too far')
    if (drag && p.some((c) => same(c, drag.pos)) && !same(p[p.length - 1], drag.pos)) { /* walking through the one you hold: it shuffles behind */ }
    if (drag && same(p[p.length - 1], drag.pos)) throw new Error('Someone is there')
    u.ft -= pathCost(groundFor(s, u), p, u.pos, sizeOf(u)) * (drag ? 2 : 1)
    const start = u.pos
    const went = walk(s, u, p, ctx)
    if (drag && alive(drag) && went.length) {
      const trail = [start, ...went]
      const spot = [...trail].reverse().find((c, i) => i > 0 && !same(c, u.pos) && distance(s.board, c, u.pos) <= 1) || trail[trail.length - 2]
      if (spot) { drag.pos = { ...spot }; events.push({ t: 'dragged', id: drag.id, by: u.id, to: spot }) }
    }
    u.walked = (u.walked || 0) + pathCost(s.board, went, start, sizeOf(u))
    events.splice(0, 0, { t: 'move', id: u.id, from: start, path: went, ft: pathCost(s.board, went, start, sizeOf(u)), stopped: went.length < p.length || undefined })
    // a fleeing animal that reaches the edge runs off the board
    if (alive(u) && u.fleeing && (u.pos.x === 0 || u.pos.y === 0 || u.pos.x === s.board.w - 1 || u.pos.y === s.board.h - 1)) {
      u.gone = true; events.push({ t: 'fled', id: u.id }); checkOver(s, events)
    }
  } else if (intent.t === 'dash' || intent.t === 'disengage') {
    // Cunning Action (rogue) and Nimble Escape (goblins) do these as a bonus action
    const asBonus = !!intent.bonus
    if (asBonus && !(u.cunning || u.expedite || u.traits?.includes('nimble-escape'))) throw new Error('Only with Cunning Action')
    if (asBonus ? !u.bonus : !u.action) throw new Error(asBonus ? 'Bonus action already used' : 'Action already used')
    if (asBonus) u.bonus = false; else u.action = false
    if (intent.t === 'dash') { u.dashed = true; u.ft += u.restrained || u.grappled ? 0 : Math.max(0, u.speed - (u.halfSpeed ? Math.floor(u.speed / 2) : 0)); events.push({ t: 'dash', id: u.id, ft: u.ft, bonus: asBonus || undefined }) }
    else { u.disengaged = true; events.push({ t: 'disengage', id: u.id, bonus: asBonus || undefined }) }
  } else if (intent.t === 'attack') {
    const t = s.units[intent.target], a = u.attacks.find((x) => x.id === intent.attack)
    if (!t || !a) throw new Error('Pick a target')
    if (intent.offhand) {
      // 2024 Light property: after attacking with a Light weapon in the Attack action, one more attack with a different
      // Light weapon, without the ability modifier (unless negative): a bonus action, or free once a turn with Nick
      if (!a.light || !u.lightAttack || u.lightAttack === a.id || u.offhandUsed) throw new Error('Attack with a Light weapon first, then the other one')
      const nick = !u.nickUsed && (a.mastery === 'nick' || u.attacks.find((w) => w.id === u.lightAttack)?.mastery === 'nick')
      if (!nick && !u.bonus) throw new Error('Bonus action already used')
      const c = canAttack(s, u, a, t)
      if (!c.ok) throw new Error(c.why)
      if (nick) u.nickUsed = true; else u.bonus = false
      u.offhandUsed = true
      if (c.ranged && a.ammo != null) a.ammo--
      strike(s, u, t, { ...a, name: `${a.name} (off-hand${nick ? ', Nick' : ''})`, damage: noMod(a), rangedUse: c.ranged }, { mode: c.mode, cover: c.cover, high: c.high, sneak: sneakApplies(s, u, a, t, c.mode), ...ctx })
      checkOver(s, events)
      push(s, events)
      return { state: s, events }
    }
    const asBonus = !!intent.bonus
    if (asBonus ? !(u.martial && a.unarmed && u.bonus) : !(u.action || u.attacksLeft > 0 || u.extraAttack > 0)) throw new Error(asBonus ? 'No bonus strike now' : 'Action already used')
    const c = canAttack(s, u, a, t)
    if (!c.ok) throw new Error(c.why)
    // the Attack action: Extra Attack gives more swings in it (move between them); a monk's Unarmed Strike as a bonus action
    if (asBonus) u.bonus = false
    else if (u.action) { u.action = false; u.tookAttack = true; u.attacksLeft = inMulti(u, a) && !u.slow ? (u.perAction || 1) - 1 : 0; u.multiUsed = [a.name] } else if (!(u.attacksLeft > 0) && u.extraAttack > 0) u.extraAttack--; /* Haste */ else { if (!swingAllowed(u, a)) throw new Error('Not part of its Multiattack'); u.attacksLeft--; u.multiUsed = [...(u.multiUsed || []), a.name] }
    if (c.ranged && a.ammo != null) a.ammo--
    if (!asBonus && a.light && a.weapon) u.lightAttack = a.id
    u.aimed = false
    strike(s, u, t, { ...a, rangedUse: c.ranged }, { mode: c.mode, cover: c.cover, high: c.high, sneak: sneakApplies(s, u, a, t, c.mode), ...ctx })
  } else if (intent.t === 'breath') {
    // a breath weapon (Recharge 5–6): every creature in the cone saves; half damage on a success; one damage roll for all
    const br = u.breath
    if (!br?.ready) throw new Error(br?.every ? 'Already breathed this turn' : 'Not recharged')
    if (!u.action && !(br.every && (u.multiUsed || []).length)) throw new Error('Action already used')
    const toward = s.units[intent.target]
    if (!toward) throw new Error('Pick a target')
    const cells = cone(s.board, cellsOf(s, u), toward.pos, br.cone)
    const inCone = new Set(cells.map(key))
    if (!br.every) u.action = false
    br.ready = false
    events.push({ t: 'breath', id: u.id, name: br.name, type: br.type, cells: cells.map(key), target: toward.id })
    const r = rollDice(br.dice, { rng: rnd, faces: take(q, br.dice) })
    for (const v of Object.values(s.units)) {
      if (v.id === u.id || !alive(v) || !cellsOf(s, v).some((c) => inCone.has(key(c)))) continue
      const sv = saveVs(v, br.save, br.dc, face, { events }), saved = sv.saved
      const dmg = saved ? Math.floor(r.total / 2) : r.total
      events.push({ t: 'save', id: v.id, by: u.id, spell: br.name, ability: br.save, ...sv, dc: br.dc, saved, damage: dmg, type: br.type, area: true })
      hurt(s, v, dmg, u, ctx, { type: br.type })
    }
    if (br.type === 'fire') burnBarrels(s, cells, u, ctx)
    checkOver(s, events)
  } else if (intent.t === 'door') {
    // close an open door next to you (an object interaction: once a turn, no action)
    if (u.doorUsed) throw new Error('One door a turn')
    const can = doorsToClose(s, u), c = intent.at ? can.find((x) => same(x, intent.at)) : can[0]
    if (!c) throw new Error('No open door next to you')
    u.doorUsed = true
    setDoor(s, c, false, u, events)
  } else if (intent.t === 'spew') {
    // a giant centipede's Venomous Spew: CON save or Poisoned until the start of its next turn
    const w = u.spew, tg = s.units[intent.target]
    if (!w) throw new Error('No spew')
    if (!u.bonus) throw new Error('Bonus action already used')
    if (!tg || !alive(tg) || tg.side === u.side) throw new Error('Pick an enemy')
    if (gap(s, u, tg) * FT > w.range || !sightBetween(s.board, cellsOf(s, u), cellsOf(s, tg))) throw new Error('Out of range')
    u.bonus = false
    const sv = saveVs(tg, 'CON', w.dc, face, { events })
    events.push({ t: 'save', id: tg.id, by: u.id, spell: 'Venomous Spew', ability: 'CON', ...sv, dc: w.dc, saved: sv.saved })
    if (!sv.saved) addCond(s, tg, { id: 'poisoned', by: u.id, src: 'Venomous Spew', until: 'by-start' }, events)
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
    if (tg?.restrained?.spell) {
      if (tg.id !== u.id) throw new Error('Only the one held can break free')
      if (!u.action) throw new Error('Action already used')
      u.action = false
      const bonus = u.escape ?? u.saves?.STR ?? 0, roll = face(20), total = roll + bonus, ok = total >= tg.restrained.dc
      events.push({ t: 'escape', id: u.id, roll, total, dc: tg.restrained.dc, ok })
      if (ok) for (const c of [...(u.conds || [])]) if (c.id === 'restrained') dropCond(s, u, c, events, 'escape')
      push(s, events)
      return { state: s, events }
    }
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
    if (h.id === 'second-wind' && u.tacticalShift) { u.ft += Math.floor(u.speed / 2 / FT) * FT; u.disengaged = true; events.push({ t: 'shift', id: u.id }) }
  } else if (intent.t === 'cast') {
    let sp = (u.spells || []).find((x) => x.id === intent.spell)
    if (!sp) throw new Error('Not a spell you know')
    if (u.shape) throw new Error('No spells in Wild Shape')
    // a higher slot (2026-12-02): intent.slot picks the slot's level and the spell grows by its `up`
    const slotAt = sp.level > 0 && intent.slot && Number(intent.slot) !== sp.level ? Number(intent.slot) : null
    if (slotAt) {
      if (slotAt < sp.level || slotAt > 9) throw new Error("Pick a slot of the spell's level or higher")
      if (!(u.slotsBy?.[slotAt] > 0)) throw new Error(`No level ${slotAt} slot left`)
      sp = upcast(sp, slotAt)
    }
    if (!sp.noV && s.zones?.length && silenced(s, u)) throw new Error('Silence: no spells with words in here')
    if (s.zones?.length && antimagicked(s, u) && !(sp.again && u.conc === sp.id)) throw new Error('Antimagic Field: no spells in here')
    if (u.nomagic) throw new Error('Befuddled: no spells')
    if (sp.time === 'reaction') throw new Error('A reaction spell: the board offers it when it happens')
    const freeCast = sp.level > 0 && usesLeft(u, sp) > 0 && !slotAt // a feat's free cast, a creature's n-a-day: no slot, doesn't count as the turn's slot
    // cast again while concentrating on it (Spiritual Weapon, Call Lightning, Moonbeam…): that part of the turn, no slot
    const recast = !!(sp.again && u.conc === sp.id)
    const metas = [...new Set(intent.meta || [])]
    if (metas.length) {
      if (!u.sorcery) throw new Error('Only sorcerers use Metamagic')
      const cost = metas.reduce((n, m) => n + (META_COST[m] ?? 99), 0)
      if (metas.some((m) => !u.sorcery.meta.includes(m))) throw new Error('Not one of your Metamagic options')
      if (cost > u.sorcery.left) throw new Error('Not enough Sorcery Points')
      if (metas.includes('quickened') && (sp.time !== 'action' || u.castLeveled)) throw new Error(u.castLeveled ? 'Already cast a levelled spell this turn' : 'Quickened needs an action spell')
    }
    const part = recast ? (sp.again === 'bonus' ? 'bonus' : 'action') : sp.time === 'bonus' || metas.includes('quickened') ? 'bonus' : 'action'
    const useUp = () => { if (sp.atWill) return; const k = u.spells.find((x) => x.id === sp.id); if (sp.share) u.pools[sp.share]--; else if (k) k.uses-- }
    const pay = () => { if (sp.level > 0 && !recast) { if (freeCast) useUp(); else { spendSlot(u, sp.slot || sp.level); u.slotUsed = true } } }
    if (!u[part]) throw new Error(part === 'bonus' ? 'Bonus action already used' : 'Action already used')
    const freeMark = sp.id === 'hunters-mark' && u.freeMarks > 0
    if (sp.level > 0 && u.slotUsed && !freeMark && !freeCast && !recast && !(sp.kind === 'mark' && u.conc === sp.id && u.markTarget && !alive(s.units[u.markTarget]))) throw new Error('One spell slot a turn')
    if (sp.level > 0 && !freeMark && !freeCast && !recast && !hasSlot(u, sp.level) && !(sp.kind === 'mark' && u.conc === sp.id && u.markTarget && !alive(s.units[u.markTarget]))) throw new Error('No spell slots left')
    if (metas.length) { u.sorcery.left -= metas.reduce((n, m) => n + META_COST[m], 0); events.push({ t: 'meta', id: u.id, meta: metas.join(',') }) }
    if (metas.includes('distant')) sp = { ...sp, range: sp.range <= 5 ? 30 : sp.range * 2 }
    const dc = u.spellDC + (u.innateOn ? 1 : 0)
    const heightenOn = metas.includes('heightened') ? (intent.target || (intent.targets || [])[0]) : null
    let carefulLeft = Math.max(1, u.sorcery?.cha || 1)
    if (sp.level > 0) u.castLeveled = true
    // Empowered Spell: reroll up to CHA mod damage dice that came up low (below the die's average)
    const roll = (expr) => { const r = rollDice(expr, { rng: rnd, faces: take(q, expr) }); if (!metas.includes('empowered')) return r; let n = Math.max(1, u.sorcery.cha); for (const g of r.rolls) g.faces = g.faces.map((v) => (n > 0 && v < (g.sides + 1) / 2 ? (n--, Math.floor(rnd() * g.sides) + 1) : v)); r.total = r.rolls.reduce((tt, g) => tt + g.sign * g.faces.reduce((a2, b2) => a2 + b2, 0), 0) + r.bonus; return r }
    // Counterspell (a hero's, or a caster's Protective Magic): a CON save or the spell fails; the slot is kept
    if (!recast && sp.level > 0) {
      const by = counterspeller(s, u, sp, ctx)
      if (by) {
        u[part] = false
        events.push({ t: 'cast', id: u.id, spell: sp.id, name: spellTitle(sp.id), countered: true })
        const sv = saveVs(u, 'CON', by.spellDC, face, { events })
        events.push({ t: 'counter', id: by.id, target: u.id, name: spellTitle(sp.id), ability: 'CON', ...sv, dc: by.spellDC, saved: sv.saved })
        if (!sv.saved) { push(s, events); return { state: s, events } }
        u[part] = true
      }
    }
    // a spell the board doesn't play yet: it takes its part of the turn, a slot and concentration; the DM decides the rest
    if (sp.kind === 'dm') {
      if (sp.time === 'reaction') throw new Error('A reaction spell: cast it when it happens (tell the DM)')
      const t = intent.target ? s.units[intent.target] : null
      if (intent.target && !t) throw new Error('Pick a target')
      if (t && t.id !== u.id && gap(s, u, t) * FT > sp.range) throw new Error('Out of range')
      u[part] = false
      let slot
      if (freeCast) u.spells.find((x) => x.id === sp.id).uses--
      else if (sp.level > 0) { slot = spendSlot(u, sp.slot || sp.level); u.slotUsed = true }
      if (sp.conc) { if (u.conc) endConcentration(s, u, events); u.conc = sp.id }
      events.push({ t: 'cast', id: u.id, spell: sp.id, name: spellTitle(sp.id), target: t?.id, dm: true, slot, free: freeCast || undefined, conc: sp.conc })
      if (u.hidden && t && t.side !== u.side) { u.hidden = null; events.push({ t: 'seen', id: u.id, why: 'spell' }) }
      push(s, events)
      return { state: s, events }
    }
    // a casting that only readies the spell (Flame Blade, Dragon's Breath): later turns use it, with that part of the turn
    if (sp.readyOnly && !recast) {
      u[part] = false
      pay()
      if (u.conc) endConcentration(s, u, events)
      u.conc = sp.id
      events.push({ t: 'cast', id: u.id, spell: sp.id, name: spellTitle(sp.id), ready: true })
      push(s, events)
      return { state: s, events }
    }
    // a hostile spell ends the caster's Sanctuary and Etherealness
    const calm = () => { for (const k of ['sanctuary', 'ethereal']) { const b = (u.buffs || []).find((x) => x[k] && (k !== 'ethereal' || x[k] === 'long')); if (b) removeBuff(s, u, b, events) } }
    if (sp.kind === 'none') {
      // Enthrall in a fight: those fighting you shrug it off
      u[part] = false
      pay()
      if (sp.conc) { if (u.conc) endConcentration(s, u, events); u.conc = sp.id }
      events.push({ t: 'cast', id: u.id, spell: sp.id, name: spellTitle(sp.id), none: sp.none || 'No effect in a fight' })
      push(s, events)
      return { state: s, events }
    }
    if (sp.kind === 'pw') {
      // Power Words: no save to start; what happens depends on the creature's HP
      const x = s.units[intent.target]
      if (!x || x.gone || x.ethereal) throw new Error('Pick a creature')
      if (sp.pw === 'heal' ? x.side !== u.side : x.side === u.side || !alive(x)) throw new Error(sp.pw === 'heal' ? 'Pick a friend' : 'Pick an enemy')
      if (gap(s, u, x) * FT > sp.range) throw new Error('Out of range')
      if (sp.pw !== 'heal' && (!clearShot(s.board, cellsOf(s, u), cellsOf(s, x)) || antimagicked(s, x))) throw new Error('No line of sight')
      u[part] = false
      pay()
      if (sp.pw !== 'heal') calm()
      events.push({ t: 'cast', id: u.id, spell: sp.id, name: spellTitle(sp.id), target: x.id })
      if (sp.pw === 'heal') {
        const b0 = x.hp
        x.hp = x.maxHp
        events.push({ t: 'heal', id: x.id, by: u.id, name: spellTitle(sp.id), roll: x.maxHp - b0, amount: x.maxHp - b0, up: b0 === 0 || undefined })
        for (const c of [...(x.conds || [])]) if (['charmed', 'pacified', 'dominated', 'frightened', 'paralyzed', 'poisoned', 'stunned', 'haunted'].includes(c.id)) dropCond(s, x, c, events, 'cured')
        if (x.stunned && !(x.conds || []).some((c) => c.id === 'stunned')) x.stunned = null
      } else if (sp.pw === 'kill') {
        if (x.hp <= 100) { events.push({ t: 'pw', id: u.id, target: x.id, name: spellTitle(sp.id), result: 'dies' }); x.temp = 0; x.deathWard = false; hurt(s, x, x.hp + x.maxHp, u, ctx, { type: 'psychic' }) }
        else { const r = roll(sp.dice); events.push({ t: 'pw', id: u.id, target: x.id, name: spellTitle(sp.id), result: 'hurt', damage: r.total }); hurt(s, x, r.total, u, ctx, { type: 'psychic' }) }
      } else if (sp.pw === 'stun') {
        if (x.hp <= 150) { events.push({ t: 'pw', id: u.id, target: x.id, name: spellTitle(sp.id), result: 'stunned' }); addCond(s, x, { id: 'stunned', by: u.id, src: sp.id, dc, until: 'fight', repeat: 'CON' }, events) }
        else { events.push({ t: 'pw', id: u.id, target: x.id, name: spellTitle(sp.id), result: 'rooted' }); addCond(s, x, { id: 'rooted', by: u.id, src: sp.id, dc, until: 'caster-next', speed0: true }, events) }
      }
      checkOver(s, events)
      push(s, events)
      return { state: s, events }
    }
    if (sp.kind === 'divine') {
      // Divine Word: foes you choose within 30 ft, a CHA save; on a failure the lower its HP, the worse
      u[part] = false
      pay()
      calm()
      events.push({ t: 'cast', id: u.id, spell: sp.id, name: spellTitle(sp.id) })
      for (const x of foes(s, u).filter((x) => gap(s, u, x) * FT <= sp.range && !antimagicked(s, x))) {
        const sv = saveVs(x, 'CHA', dc, face, { events })
        events.push({ t: 'save', id: x.id, by: u.id, spell: spellTitle(sp.id), ability: 'CHA', ...sv, dc, saved: sv.saved })
        if (sv.saved || !alive(x)) continue
        if (x.hp <= 20) { events.push({ t: 'pw', id: u.id, target: x.id, name: spellTitle(sp.id), result: 'dies' }); x.temp = 0; hurt(s, x, x.hp + x.maxHp, u, ctx, { type: 'radiant' }) }
        else {
          if (x.hp <= 30) addCond(s, x, { id: 'stunned', by: u.id, src: sp.id, dc, until: 'fight' }, events)
          if (x.hp <= 40) addCond(s, x, { id: 'blinded', by: u.id, src: sp.id, dc, until: 'fight' }, events)
          if (x.hp <= 50) addCond(s, x, { id: 'deafened', by: u.id, src: sp.id, dc, until: 'fight' }, events)
        }
      }
      checkOver(s, events)
      push(s, events)
      return { state: s, events }
    }
    if (sp.kind === 'wish') {
      // Wish on the board: up to ten friends regain all their HP and shake off what holds them
      u[part] = false
      pay()
      events.push({ t: 'cast', id: u.id, spell: sp.id, name: 'Wish' })
      for (const o of [u, ...friends(s, u), ...Object.values(s.units).filter((x) => x.side === u.side && x.dying)].filter((o, i, a) => a.indexOf(o) === i).slice(0, 10)) {
        const b0 = o.hp
        o.hp = o.maxHp
        if (o.dying || o.dead) { o.dying = null; o.dead = false; o.unconscious = false }
        events.push({ t: 'heal', id: o.id, by: u.id, name: 'Wish', roll: o.maxHp - b0, amount: o.maxHp - b0, up: b0 === 0 || undefined })
        for (const c of [...(o.conds || [])]) if (c.by !== u.id && s.units[c.by]?.side !== u.side) dropCond(s, o, c, events, 'cured')
      }
      push(s, events)
      return { state: s, events }
    }
    if (sp.kind === 'timestop') {
      // Time Stop: 1d4 + 1 more turns in a row; it ends if you hurt anyone else
      u[part] = false
      pay()
      u.timeStop = Math.floor(rnd() * 4) + 2
      events.push({ t: 'cast', id: u.id, spell: sp.id, name: 'Time Stop' }, { t: 'timestop', id: u.id, left: u.timeStop, start: true })
      push(s, events)
      return { state: s, events }
    }
    if (sp.kind === 'shape') {
      // Shapechange: the strongest form your level allows, its HP as temporary HP
      const form = SHAPES.find(([id, cr]) => cr <= (u.level || 1) && MONSTER_BY_ID?.(id))
      if (!form) throw new Error('No form to take')
      u[part] = false
      pay()
      if (u.conc) endConcentration(s, u, events)
      u.conc = sp.id
      events.push({ t: 'cast', id: u.id, spell: sp.id, name: 'Shapechange' })
      addCond(s, u, { id: 'polymorphed', by: u.id, src: sp.id, dc, until: 'conc', form: form[0] }, events)
      push(s, events)
      return { state: s, events }
    }
    if (sp.kind === 'zone') {
      // Moonbeam, Flaming Sphere, Spike Growth, Conjure Animals: a zone that stays while you concentrate; cast again to move it
      const at = sp.aim === 'self' ? { ...u.pos } : intent.at
      if (!at || !inBounds(s.board, at)) throw new Error('Pick a spot')
      const old = recast ? (s.zones || []).find((z) => z.by === u.id && z.spell === sp.id) : null
      const reach = old ? (sp.again === 'bonus' ? 30 : 60) : sp.range
      if (sp.aim !== 'self' && cellDistance(s.board, old ? [old.at] : cellsOf(s, u), [at]) * FT > reach) throw new Error('Out of range')
      if (sp.aim !== 'self' && !old && !seePoint(s.board, cellsOf(s, u), at)) throw new Error("You can't see that spot")
      // a solid wall leaves a gap where a creature stands (it is pushed aside: here, it stays and the wall goes round it)
      const taken = new Set(Object.values(s.units).filter((x) => alive(x)).flatMap((x) => cellsOf(s, x).map(key)))
      const cells = sp.shape === 'wall' ? wallCells(s.board, cellsOf(s, u), at, sp.size).filter((c) => !(sp.terrain?.wall || sp.terrain?.glass) || !taken.has(key(c))) : sp.shape === 'square' ? areaCells(s, u, sp, at) : null
      if (cells && !cells.length) throw new Error('No room for it there')
      u[part] = false
      pay()
      if (!recast && sp.conc) { if (u.conc) endConcentration(s, u, events); u.conc = sp.id }
      const name = spellTitle(sp.id)
      const z = zoneOf(s, u, sp, at, cells, dc, old)
      setZones(s, [...(s.zones || []).filter((x) => x !== old), z])
      events.push({ t: 'zone', id: u.id, spell: sp.id, name, at, size: sp.size, zone: z.id, cells: cells?.map(key), moved: !!old || undefined })
      endInvisible(s, u, events)
      if (z.trigger.includes(old ? 'move' : 'cast')) zoneHits(s, z, null, ctx)
      checkOver(s, events)
      push(s, events)
      return { state: s, events }
    }
    if (sp.kind === 'smite') {
      // Searing / Ensnaring / Shining Smite: the next melee weapon hit carries it
      u[part] = false
      pay()
      if (sp.conc) { if (u.conc) endConcentration(s, u, events); u.conc = sp.id }
      u.smiteSpell = { id: sp.id, name: spellTitle(sp.id), dc, conc: !!sp.conc, ...sp.smite }
      events.push({ t: 'smite-ready', id: u.id, name: spellTitle(sp.id) })
      push(s, events)
      return { state: s, events }
    }
    if (sp.kind === 'stabilize') {
      const x = s.units[intent.target]
      if (!x?.dying || x.dying.stable) throw new Error('Pick a dying creature')
      const L = u.level || 1, reach = sp.range * (L >= 17 ? 8 : L >= 11 ? 4 : L >= 5 ? 2 : 1)
      if (gap(s, u, x) * FT > reach) throw new Error('Out of range')
      u[part] = false
      x.dying.stable = true
      events.push({ t: 'cast', id: u.id, spell: sp.id, name: spellTitle(sp.id), target: x.id }, { t: 'stabilize', id: u.id, target: x.id, ok: true, spell: true })
      push(s, events)
      return { state: s, events }
    }
    if (sp.kind === 'dispel' || sp.kind === 'revive') {
      const x = s.units[intent.target]
      if (!x || x.gone) throw new Error('Pick a creature')
      if (gap(s, u, x) * FT > Math.max(5, sp.range)) throw new Error('Out of range')
      if (sp.kind === 'revive' && (x.side !== u.side || x.hp > 0)) throw new Error('Only for a fallen friend')
      u[part] = false
      pay()
      events.push({ t: 'cast', id: u.id, spell: sp.id, name: spellTitle(sp.id), target: x.id })
      if (sp.kind === 'revive') { x.hp = 1; x.fell = false; events.push({ t: 'heal', id: x.id, by: u.id, name: 'Revivify', roll: 1, amount: 1, up: true }) }
      else {
        const n = (x.conds || []).length + (x.buffs || []).length
        for (const c of [...(x.conds || [])]) dropCond(s, x, c, events, 'dispelled')
        for (const b of [...(x.buffs || [])]) removeBuff(s, x, b, events)
        events.push({ t: 'dispelled', id: x.id, by: u.id, count: n })
      }
      endInvisible(s, u, events)
      push(s, events)
      return { state: s, events }
    }
    if (sp.kind === 'truestrike') {
      // True Strike: an attack with your weapon using your spellcasting ability, + radiant from level 5
      const x = s.units[intent.target]
      if (!x) throw new Error('Pick a target')
      const a = u.attacks.filter((w) => w.weapon && canAttack(s, u, w, x).ok).sort((p, q2) => diceAvg(q2.damage) - diceAvg(p.damage))[0]
      if (!a) throw new Error('No weapon reaches')
      const c = canAttack(s, u, a, x)
      u[part] = false
      const L = u.level || 1, die = (/^\d+d\d+/.exec(a.damage) || ['1d4'])[0], extra = L >= 17 ? 3 : L >= 11 ? 2 : L >= 5 ? 1 : 0
      events.push({ t: 'cast', id: u.id, spell: sp.id, name: 'True Strike', target: x.id })
      strike(s, u, x, { ...a, name: `True Strike (${a.name})`, toHit: u.spellAttack, damage: `${die}+${u.spellMod || 0}${extra ? `+${extra}d6` : ''}` }, { mode: c.mode, cover: c.cover, high: c.high, ...ctx })
      checkOver(s, events)
      push(s, events)
      return { state: s, events }
    }
    if (sp.kind === 'summon') {
      const at = intent.at
      if (!at || !inBounds(s.board, at)) throw new Error('Pick a spot')
      if (cellDistance(s.board, cellsOf(s, u), [at]) * FT > sp.range) throw new Error('Out of range')
      if (!seePoint(s.board, cellsOf(s, u), at)) throw new Error("You can't see that spot")
      const bodies = summonBodies(u, sp.summon, sp.slot || sp.level, intent.form)
      const taken = () => new Set(Object.values(s.units).filter((x) => alive(x)).flatMap((x) => cellsOf(s, x).map(key)))
      if (!fits(s.board, at, bodies[0].size, taken())) throw new Error('No room there')
      u[part] = false
      pay()
      if (sp.conc) { if (u.conc) endConcentration(s, u, events); u.conc = sp.id }
      const ids = []
      for (const b of bodies) {
        const id = `${u.id}~${(s.summonN = (s.summonN || 0) + 1)}`
        const v = { ...b, id, maxHp: b.hp, roll: 0, ft: 0, action: false, bonus: false, reaction: true, fleeing: false, summon: { ...b.summon, spell: sp.id } }
        v.pos = ids.length || !fits(s.board, at, v.size, taken()) ? freeSpotNear(s, v, at) : at
        s.units[id] = v
        ids.push(id)
      }
      // they act right after the caster (after its other summons)
      let after = s.order.indexOf(u.id)
      while (s.order[after + 1] && s.units[s.order[after + 1]]?.summon?.by === u.id) after++
      s.order.splice(after + 1, 0, ...ids)
      if (after < s.turn) s.turn += ids.length
      events.push({ t: 'summon', id: u.id, spell: sp.id, name: spellTitle(sp.id), units: ids.map((id) => ({ id, name: s.units[id].name, pos: s.units[id].pos })) })
      const share = bodies[0].shareResist
      if (share) addBuff(s, u, { src: sp.id, by: u.id, conc: true, resist: [share] }, events)
      push(s, events)
      return { state: s, events }
    }
    if (sp.kind === 'teleport') {
      const at = intent.at
      if (!at || !inBounds(s.board, at)) throw new Error('Pick a spot')
      if (cellDistance(s.board, cellsOf(s, u), [at]) * FT > sp.range) throw new Error('Out of range')
      if (sp.sight && !seePoint(s.board, cellsOf(s, u), at)) throw new Error("You can't see that spot")
      const others = new Set(Object.values(s.units).filter((x) => x.id !== u.id && alive(x)).flatMap((x) => cellsOf(s, x).map(key)))
      if (!fits(s.board, at, sizeOf(u), others)) throw new Error('No room there')
      u[part] = false
      pay()
      const from = u.pos
      u.pos = at
      events.push({ t: 'teleport', id: u.id, spell: sp.id, name: spellTitle(sp.id), from, to: at })
      if (u.grappled) releaseGrapple(s, u, events)
      for (const c of [...(u.conds || [])]) if (c.id === 'restrained') dropCond(s, u, c, events, 'teleport')
      if (u.restrained && !u.restrained.spell) u.restrained = null
      endInvisible(s, u, events)
      push(s, events)
      return { state: s, events }
    }
    if (sp.kind === 'buff' || sp.kind === 'cure') {
      const many = (sp.targets || 1) > 1
      const who = many
        ? Object.values(s.units).filter((o) => o.side === u.side && !o.gone && (alive(o) || (sp.buff?.lifeAura && o.dying)) && gap(s, u, o) * FT <= sp.range).sort((a, b) => (a.ai ? 1 : 0) - (b.ai ? 1 : 0) || gap(s, u, a) - gap(s, u, b)).slice(0, sp.targets)
        : [sp.aim === 'self' ? u : s.units[intent.target || u.id]]
      const t1 = who[0]
      if (t1 && sp.vsFoe && t1.side !== u.side && alive(t1)) {
        // Reduce: a CON save or smaller and weaker
        if (gap(s, u, t1) * FT > sp.range) throw new Error('Out of range')
        u[part] = false
        pay()
        calm()
        if (sp.conc) { if (u.conc) endConcentration(s, u, events); u.conc = sp.id }
        events.push({ t: 'cast', id: u.id, spell: sp.id, name: sp.vsFoe.name || spellTitle(sp.id), target: t1.id })
        const sv = saveVs(t1, sp.vsFoe.save, dc, face, { events })
        events.push({ t: 'save', id: t1.id, by: u.id, spell: sp.vsFoe.name || spellTitle(sp.id), ability: sp.vsFoe.save, ...sv, dc, saved: sv.saved })
        if (!sv.saved) applyFail(s, u, t1, sp, dc, events, sp.vsFoe.cond)
        push(s, events)
        return { state: s, events }
      }
      if (!t1 || t1.side !== u.side || t1.gone) throw new Error('Pick a friend')
      if (sp.buff?.bond && t1.id === u.id) throw new Error('On a friend, not yourself')
      if (!many && gap(s, u, t1) * FT > Math.max(5, sp.range)) throw new Error('Out of range')
      u[part] = false
      if (sp.buff?.shillelagh && !u.attacks.some((a) => ['quarterstaff', 'club'].includes(a.id))) throw new Error('You need a club or a quarterstaff')
      pay()
      if (sp.conc) { if (u.conc) endConcentration(s, u, events); u.conc = sp.id }
      events.push({ t: 'cast', id: u.id, spell: sp.id, name: spellTitle(sp.id), target: t1.id })
      if (sp.kind === 'cure') {
        const c = (t1.conds || []).find((x) => sp.cures.includes(x.id))
        if (c) dropCond(s, t1, c, events, 'cured')
        else { const k = sp.cures.find((x) => t1[x]); if (k) { t1[k] = false; events.push({ t: 'cond-off', id: t1.id, cond: k, name: condName(k), why: 'cured' }) } }
      } else {
        for (const o of who) {
          const b = { src: sp.id, by: u.id, conc: !!sp.conc, ...sp.buff }
          if (b.temp) b.tempRoll = roll(b.temp).total
          if (b.acBase) b.acMin = b.acBase + (o.dexMod ?? o.init ?? 0)
          if (b.bond) b.bond = u.id
          if (b.sanctuary) b.sanctuary = dc
          if (b.resistPick) { const seen = foes(s, u).flatMap((f) => (f.attacks || []).map((a) => a.type)).concat(foes(s, u).map((f) => f.breath?.type)); const ty = intent.pick && b.resistPick.includes(intent.pick) ? intent.pick : b.resistPick.find((k) => seen.includes(k)) || 'fire'; b.resist = [ty]; b.picked = ty }
          if (b.fireShield) b.resist = ['cold']
          if (b.heroism) b.heroism = Math.max(1, u.spellMod || 1)
          addBuff(s, o, b, events)
          for (const k of sp.cures || []) for (const c of [...(o.conds || [])]) if (c.id === k) dropCond(s, o, c, events, 'cured')
          if (sp.buff.freeMove && o.grappled) releaseGrapple(s, o, events)
          if (sp.buff.freeMove && o.restrained && !o.restrained.spell) o.restrained = null
        }
        if (sp.buff.expedite) { u.dashed = true; u.ft += u.restrained || u.grappled ? 0 : u.speed; events.push({ t: 'dash', id: u.id, ft: u.ft, bonus: true }) }
      }
      if (!sp.buff?.invisible) endInvisible(s, u, events)
      push(s, events)
      return { state: s, events }
    }
    if (sp.kind === 'area' || sp.kind === 'prism') {
      const at = sp.aim === 'self' ? { ...u.pos } : intent.at
      if (!at || !inBounds(s.board, at)) throw new Error('Pick a spot')
      if ((sp.shape === 'sphere' || sp.shape === 'square') && (cellDistance(s.board, cellsOf(s, u), [at]) * FT > sp.range || !seePoint(s.board, cellsOf(s, u), at))) throw new Error('Out of range')
      u[part] = false
      pay()
      const name = sp.id.replace(/(^|-)(\w)/g, (m, d, c) => (d ? ' ' : '') + c.toUpperCase())
      if (sp.conc && !recast) { if (u.conc) endConcentration(s, u, events); u.conc = sp.id }
      const cells = areaCells(s, u, sp, at)
      events.push({ t: 'area', id: u.id, spell: sp.id, name, cells: cells.map(key), type: sp.type, shape: sp.shape, at })
      endInvisible(s, u, events)
      calm()
      const r = sp.dice ? roll(sp.dice) : null, r2 = sp.plus ? roll(sp.plus.dice) : null
      if (sp.kind === 'prism') {
        // each creature in the cone: a DEX save, and a d8 picks its ray (8: two rays)
        const RAYS = [['fire'], ['acid'], ['lightning'], ['poison'], ['cold'], ['indigo'], ['violet']]
        for (const v of caughtIn(s, u, sp, cells)) {
          const sv = saveVs(v, 'DEX', dc, face, { events })
          const d8 = Math.floor(rnd() * 8) + 1, rays = d8 === 8 ? [RAYS[Math.floor(rnd() * 7)], RAYS[Math.floor(rnd() * 7)]] : [RAYS[d8 - 1]]
          for (const [ray] of rays) {
            if (!alive(v)) break
            if (ray === 'indigo' || ray === 'violet') {
              events.push({ t: 'save', id: v.id, by: u.id, spell: `${name} (${ray})`, ability: 'DEX', ...sv, dc, saved: sv.saved, area: true })
              if (!sv.saved) addCond(s, v, ray === 'indigo' ? { id: 'restrained', by: u.id, src: sp.id, dc, until: 'fight', repeat: 'CON', after: 3, then: { id: 'petrified', until: 'fight' } } : { id: 'blinded', by: u.id, src: sp.id, dc, until: 'fight', repeat: 'WIS' }, events)
            } else {
              const dmg = sv.saved ? Math.floor(r.total / 2) : r.total
              events.push({ t: 'save', id: v.id, by: u.id, spell: `${name} (${ray})`, ability: 'DEX', ...sv, dc, saved: sv.saved, damage: dmg, type: ray, area: true })
              hurt(s, v, dmg, u, ctx, { type: ray })
            }
          }
        }
        checkOver(s, events)
        push(s, events)
        return { state: s, events }
      }
      for (const v of caughtIn(s, u, sp, cells)) {
        // Careful Spell: up to CHA mod friends succeed and take nothing (it would be half on a save)
        const careful = metas.includes('careful') && v.side === u.side && carefulLeft-- > 0
        const sv = careful ? { roll: 0, total: 99, saved: true, careful: true } : !sp.save ? { roll: 0, total: 0, saved: false, auto: true } : saveVs(v, sp.save, dc, face, { events, dis: heightenOn === v.id }), saved = sv.saved
        const dmg = careful || !r ? 0 : saved ? (sp.half === false ? 0 : Math.floor(r.total / 2)) : r.total
        events.push({ t: 'save', id: v.id, by: u.id, spell: name, ability: sp.save, ...sv, dc, saved, damage: dmg, type: sp.type, area: true })
        if (dmg > 0) hurt(s, v, dmg, u, ctx, { type: sp.type })
        if (r2 && alive(v) && !careful) { const d2 = saved ? Math.floor(r2.total / 2) : r2.total; events.push({ t: 'save', id: v.id, by: u.id, spell: name, ability: sp.save, ...sv, dc, saved, damage: d2, type: sp.plus.type, area: true, second: true }); hurt(s, v, d2, u, ctx, { type: sp.plus.type }) }
        if (!saved && alive(v)) applyFail(s, u, v, sp, dc, events)
        // Thunderwave: pushed 10 ft away on a failed save (as far as the way is open)
        if (sp.push && !saved && alive(v)) {
          const o = cellsOf(s, u)[0], dx = Math.sign(v.pos.x - o.x), dy = Math.sign(v.pos.y - o.y)
          const others = new Set(Object.values(s.units).filter((x) => x.id !== v.id && alive(x)).flatMap((x) => cellsOf(s, x).map(key)))
          let to = v.pos
          for (let k = 0; k < sp.push / FT; k++) { const n = { x: to.x + dx, y: to.y + dy }; if (!fits(s.board, n, sizeOf(v), others)) break; to = n }
          if (!same(to, v.pos)) { v.pos = to; events.push({ t: 'pushed', id: v.id, to }) }
        }
      }
      if (sp.type === 'fire' || sp.plus?.type === 'fire') burnBarrels(s, cells, u, ctx)
      // Entangle, Web, Grease, Sleet Storm, Black Tentacles: the ground stays changed (while you concentrate, or the fight)
      if (sp.leave && !recast) {
        const z = zoneOf(s, u, { ...sp, ...sp.leave, kind: 'zone' }, at, cells, dc, null)
        z.name = name
        setZones(s, [...(s.zones || []), z])
        events.push({ t: 'zone', id: u.id, spell: sp.id, name, at, size: sp.size, zone: z.id, cells: cells.map(key), quiet: true })
      }
      checkOver(s, events)
      push(s, events)
      return { state: s, events }
    }
    if (sp.kind === 'aura') {
      if (u.conc) endConcentration(s, u, events)
      u[part] = false
      pay()
      u.conc = sp.id; u.aura = { spell: sp.id, size: sp.size, save: sp.save, dice: sp.dice, type: sp.type, dc, name: spellTitle(sp.id), slows: sp.id === 'spirit-guardians' }
      events.push({ t: 'aura', id: u.id, name: spellTitle(sp.id) })
      push(s, events)
      return { state: s, events }
    }
    // Magic Missile's darts and Eldritch Blast's beams may go to different creatures (intent.targets, one per dart/beam)
    const shots = sp.darts || (sp.beams > 1 ? sp.beams : 0) || (sp.multi && sp.targets > 1 ? sp.targets : 0)
    const list = shots ? (Array.isArray(intent.targets) && intent.targets.length ? intent.targets : [intent.target]).slice(0, shots) : null
    if (list) {
      if (!sp.multi) while (list.length < shots) list.push(list[list.length - 1])
      for (const id of new Set(list)) {
        const x = s.units[id]
        if (!x || x.side === u.side || !alive(x)) throw new Error('Pick enemies')
        if (gap(s, u, x) * FT > sp.range) throw new Error('Out of range')
        if (!clearShot(s.board, cellsOf(s, u), cellsOf(s, x))) throw new Error('No line of sight')
        if (sp.only && !isKind(x, sp.only)) throw new Error(`Only a ${sp.only[0].toUpperCase() + sp.only.slice(1)}`)
        if (antimagicked(s, x)) throw new Error('Antimagic Field: no magic reaches it')
      }
      intent = { ...intent, target: list[0] }
    }
    const t = intent.target ? s.units[intent.target] : u
    if (!t) throw new Error('Pick a target')
    if (sp.aim === 'foe' && (t.side === u.side || !alive(t))) throw new Error('Pick an enemy')
    if (sp.aim === 'friend' && (t.side !== u.side || t.gone)) throw new Error('Pick a friend')
    const ft = gap(s, u, t) * FT
    if (ft > sp.range) throw new Error('Out of range')
    if (sp.aim === 'foe' && !clearShot(s.board, cellsOf(s, u), cellsOf(s, t))) throw new Error('No line of sight')
    if (sp.only && !isKind(t, sp.only)) throw new Error(`Only a ${sp.only[0].toUpperCase() + sp.only.slice(1)}`)
    if (t.globe && t.side !== u.side && (sp.slot || sp.level) <= t.globe) throw new Error('Globe of Invulnerability: the spell can\'t get in')
    if (t.ethereal || (t.id !== u.id && antimagicked(s, t))) throw new Error(t.ethereal ? 'Out of this world: out of reach' : 'Antimagic Field: no magic reaches it')
    u[part] = false
    if (sp.aim === 'foe') calm()
    // moving a Hunter's Mark or Hex whose creature has dropped: a bonus action, no new slot
    const moving = sp.kind === 'mark' && u.conc === sp.id && u.markTarget && !alive(s.units[u.markTarget])
    if (sp.level > 0 && !moving) { if (freeMark) u.freeMarks--; else pay() }
    const name = sp.id.replace(/(^|-)(\w)/g, (m, d, c) => (d ? ' ' : '') + c.toUpperCase())
    events.push({ t: 'cast', id: u.id, spell: sp.id, name, target: t.id })
    if (u.hidden && sp.aim === 'foe') { u.hidden = null; events.push({ t: 'seen', id: u.id, why: 'spell' }) }
    endInvisible(s, u, events)
    if (sp.conc && !recast && ['save', 'attack'].includes(sp.kind)) { if (u.conc) endConcentration(s, u, events); u.conc = sp.id }
    if (sp.kind === 'save') {
      // one creature, or several (Hold Person with a higher slot): each saves; damage on a failure (half on a success for some), then the condition
      for (const id of [...new Set(list || [t.id])]) {
        const x = s.units[id]
        if (!alive(x)) continue
        if (x.sanctuary && x.side !== u.side) { const s2 = saveVs(u, 'WIS', x.sanctuary, face, { events }); events.push({ t: 'save', id: u.id, by: x.id, spell: 'Sanctuary', ability: 'WIS', ...s2, dc: x.sanctuary, saved: s2.saved }); if (!s2.saved) { events.push({ t: 'sanctuary', id: u.id, target: x.id }); continue } }
        const sv = sp.noSave ? { roll: 0, total: 0, saved: false, auto: true } : saveVs(x, sp.save, dc, face, { events, dis: heightenOn === x.id, adv: !!sp.saveAdv })
        const saved = sv.saved
        const e = { t: 'save', id: x.id, by: u.id, spell: name, ability: sp.save, ...sv, dc, saved }
        if (sp.dice && (!saved || sp.half || sp.sure)) { const r = roll(sp.dice); e.damage = saved && !sp.sure ? Math.floor(r.total / 2) : r.total; e.type = sp.type }
        if (!saved && sp.mocks) { x.mocked = true; e.mocked = true }
        events.push(e)
        if (e.damage) hurt(s, x, e.damage, u, ctx, { type: sp.type })
        if (!saved && alive(x)) applyFail(s, u, x, sp, dc, events)
      }
      checkOver(s, events)
    } else if (sp.kind === 'attack') {
      const dis = (sp.range > 5 && !sp.fromAfar && foes(s, u).some((o) => gap(s, u, o) === 1 && !helpless(o))) || !!u.prone || !!u.restrained || !!u.mocked || (t.dodging && !helpless(t)), high = highGround(s.board, u.pos, t.pos), adv = t.marked || high || !!u.innateOn || t.paralyzed || t.stunned || t.restrained
      const c = { mode: adv && dis ? 'normal' : dis ? 'dis' : adv ? 'adv' : 'normal', high, cover: sp.ignoresCover ? 0 : (coverBetween(s.board, cellsOf(s, u), cellsOf(s, t)) ? 2 : 0) }
      // one attack roll per beam, each at its own target (a beam whose target has dropped goes to the next one chosen)
      const aims = list || [t.id]
      const hitOnce = (x, mode) => {
        const cx = x.id === t.id ? c : { ...c, high: highGround(s.board, u.pos, x.pos), cover: sp.ignoresCover ? 0 : (coverBetween(s.board, cellsOf(s, u), cellsOf(s, x)) ? 2 : 0), mode: mode ?? (dis && !x.marked ? 'dis' : (x.marked || highGround(s.board, u.pos, x.pos)) && !dis ? 'adv' : 'normal') }
        const hit = strike(s, u, x, { name, toHit: u.spellAttack, damage: sp.addMod && u.spellMod ? `${sp.dice}+${u.spellMod}` : sp.dice, type: sp.type, marks: sp.marks, melee: sp.range <= 5, seeking: metas.includes('seeking') || undefined }, { ...cx, ...ctx })
        if (!hit && sp.missHalf && alive(x) && !events.some((e) => e.t === 'sanctuary' && e.id === u.id)) { const r = roll(sp.dice); const d = Math.floor(r.total / 2); events.push({ t: 'graze', id: u.id, target: x.id, name, damage: d, type: sp.type }); hurt(s, x, d, u, ctx, { type: sp.type }) }
        if (hit && sp.slows) x.slowed = sp.slows
        if (hit && sp.onHit && alive(x)) addCond(s, x, { ...sp.onHit, by: u.id, src: sp.id, dc }, events)
        if (hit && sp.lifesteal) { const last = [...events].reverse().find((e) => e.t === 'attack' && e.target === x.id); const back = Math.floor((last?.damage || 0) * sp.lifesteal); if (back > 0) { const b0 = u.hp; u.hp = Math.min(u.maxHp, u.hp + back); events.push({ t: 'heal', id: u.id, by: u.id, name, roll: back, amount: u.hp - b0 }) } }
        if (hit && sp.noReaction) x.noOA = true // Shocking Grasp (2024): no opportunity attacks until its next turn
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
      // Ice Knife: hit or miss, the target and everyone within 5 ft of it make a DEX save or take the burst
      if (sp.burst && t) {
        const r = roll(sp.burst.dice)
        for (const v of Object.values(s.units).filter((v) => alive(v) && v.id !== u.id && (v.id === t.id || gap(s, t, v) <= 1))) {
          const sv = saveVs(v, sp.burst.save, dc, face, { events })
          events.push({ t: 'save', id: v.id, by: u.id, spell: name, ability: sp.burst.save, ...sv, dc, saved: sv.saved, damage: sv.saved ? 0 : r.total, type: sp.burst.type, area: true })
          if (!sv.saved) hurt(s, v, r.total, u, ctx, { type: sp.burst.type })
        }
      }
    } else if (sp.kind === 'auto') {
      // Magic Missile: each dart 1d4 + 1, never misses; the darts strike at once (damage per creature, then applied)
      const per = {}
      for (const id of (list || [t.id])) { const r = rollDice(sp.dice, { rng: rnd, faces: take(q, sp.dice) }); per[id] = per[id] || { damage: 0, darts: 0 }; per[id].damage += r.total; per[id].darts++ }
      for (const [id, p] of Object.entries(per)) events.push({ t: 'auto', id: u.id, target: id, name, damage: p.damage, darts: p.darts, type: sp.type })
      for (const [id, p] of Object.entries(per)) {
        const v = s.units[id]
        if (!alive(v)) continue
        if (v.shielded || (canShield(v) && wants(v, 'shield', { attacker: u.id, damage: p.damage }, ctx))) {
          if (!v.shielded) { v.reaction = false; payShield(v); v.shielded = true; events.push({ t: 'reaction', id: v.id, kind: 'shield', by: u.id }) }
          continue
        }
        hurt(s, v, p.damage, u, ctx, { type: sp.type })
      }
    } else if (sp.kind === 'mark') {
      // Hunter's Mark / Hex: +1d6 on each hit against the marked creature while concentrating
      if (u.conc && !moving) endConcentration(s, u, events)
      u.conc = sp.id; u.markTarget = t.id; u.markDice = sp.dice
      events.push({ t: 'marked', id: u.id, target: t.id, name, moved: moving || undefined })
    } else if (sp.kind === 'heal') {
      // one creature, or the most hurt friends in range (Mass Healing Word, Mass Cure Wounds); Heal also cures
      const who = (sp.targets || 1) > 1
        ? [u, ...friends(s, u)].filter((o) => !o.gone && gap(s, u, o) * FT <= sp.range && o.hp < o.maxHp).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp).slice(0, sp.targets)
        : [t]
      let pool = sp.pool || 0
      for (const o of who) {
        const expr = `${sp.dice}${sp.addMod && u.spellMod ? `+${u.spellMod}` : ''}`
        const r = sp.pool ? { total: Math.min(pool, o.maxHp - o.hp) } : rollDice(expr, { rng: rnd, faces: take(q, sp.dice) })
        if (sp.pool) pool -= r.total
        if (o.hope && !sp.pool) r.total = Math.max(r.total, String(expr).split('+').reduce((n, p) => { const m = /^(\d+)d(\d+)$/.exec(p.trim()); return n + (m ? +m[1] * +m[2] : +p || 0) }, 0)) // Beacon of Hope: the most it can heal
        const before = o.hp
        o.hp = Math.min(o.maxHp, o.hp + Math.max(0, r.total))
        events.push({ t: 'heal', id: o.id, by: u.id, name, roll: r.total, amount: o.hp - before, up: before === 0 || undefined })
        for (const k of sp.cures || []) for (const c of [...(o.conds || [])]) if (c.id === k) dropCond(s, o, c, events, 'cured')
      }
    } else if (sp.kind === 'bless') {
      if (u.conc) endConcentration(s, u, events)
      const who = [u, ...friends(s, u)].filter((o) => gap(s, u, o) * FT <= sp.range)
        .sort((a, b) => (a.ai ? 1 : 0) - (b.ai ? 1 : 0)).slice(0, sp.targets)
      for (const o of who) o.blessed = u.id
      u.conc = sp.id
      events.push({ t: 'blessed', id: u.id, who: who.map((o) => o.id) })
    }
  } else if (MORE[intent.t]) {
    MORE[intent.t](s, u, intent, ctx)
  } else if (intent.t === 'end') {
    events.push({ t: 'end', id: u.id })
    // Spirit Guardians: a foe that ends its turn in the aura saves (WIS), 3d8 or half
    const g = inAura(s, u)
    if (g && alive(u)) {
      const sv = saveVs(u, g.aura.save, g.aura.dc, face, { events }), saved = sv.saved
      const r = rollDice(g.aura.dice, { rng: rnd, faces: take(q, g.aura.dice) })
      const dmg = saved ? Math.floor(r.total / 2) : r.total
      events.push({ t: 'save', id: u.id, by: g.id, spell: g.aura.name, ability: g.aura.save, ...sv, dc: g.aura.dc, saved, damage: dmg, type: g.aura.type, area: true })
      hurt(s, u, dmg, g, ctx, { type: g.aura.type })
      checkOver(s, events)
    }
    for (const z of [...(s.zones || [])]) if (z.trigger.includes('end') && alive(u) && s.zones.includes(z) && inZone(s, z, u, z.near || 0)) zoneHits(s, z, u.id, ctx)
    if (u.vex) { if (u.vex.armed) u.vex = null; else u.vex.armed = true }
    endTurnConds(s, u, face, events)
    if (u.paralyzed && !(u.conds || []).some((c) => c.id === 'paralyzed')) { u.paralyzed = false; events.push({ t: 'unparalyzed', id: u.id }) } // a ghoul's claw: until the end of its next turn
    if (u.mocked) u.mocked = false // Vicious Mockery: only until the end of its next turn
    for (const o of Object.values(s.units)) if (o.marked?.by === u.id && o.marked.until === 'end') { if (o.marked.age >= 1) o.marked = false; else o.marked.age = 1 }
    if (u.blink && alive(u)) { const r = Math.floor(rnd() * 6) + 1; if (r >= 4) u.ethereal = 'blink'; events.push({ t: 'blink', id: u.id, roll: r, gone: r >= 4 }) }
    if (u.timeStop > 0 && alive(u) && !s.over) { u.timeStop--; events.push({ t: 'timestop', id: u.id, left: u.timeStop }); startTurn(s, events); push(s, events); return { state: s, events } }
    legendaryAfter(s, u, ctx)
    // the next one to act; a dying hero's turn is only its death save (startTurn rolls it), then the turn moves on
    let guard = s.order.length * 3
    do {
      do {
        s.turn = (s.turn + 1) % s.order.length
        if (s.turn === 0) { s.round++; lairActions(s, ctx); if (s.goal?.kind === 'hold' && !s.goal.done) holdCheck(s, events) }
      } while (!takesTurn(current(s)) && guard-- > 0)
      startTurn(s, events)
      if (s.zones?.length && !current(s).dying) startZones(s, ctx)
    } while ((current(s).dying || current(s).hp <= 0) && !s.over && guard-- > 0)
  } else throw new Error('Unknown move')

  push(s, events)
  return { state: s, events }
}

export const META_COST = { careful: 1, distant: 1, empowered: 1, heightened: 2, quickened: 2, seeking: 1 }
/** Uses one attack of the Attack action (Shove and Grapple replace an attack, so Extra Attack counts them). */
function useAttack(u) {
  if (u.action) { u.action = false; u.tookAttack = true; u.attacksLeft = u.slow ? 0 : (u.perAction || 1) - 1 }
  else if (u.attacksLeft > 0) u.attacksLeft--
  else if (u.extraAttack > 0) u.extraAttack--
  else throw new Error('Action already used')
}
/** Passive Perception: heroes from the sheet, creatures 10 + WIS save (the data has no skills). */
const passive = (u) => u.passive ?? 10 + (u.saves?.WIS ?? 0)
/** Can it hide here? No foe sees it, or every foe that sees it has it behind cover (2024: heavily obscured or 3/4 cover). */
export function canHide(s, u) {
  return foes(s, u).every((f) => !sightBetween(s.board, cellsOf(s, f), cellsOf(s, u)) || coverBetween(s.board, cellsOf(s, f), cellsOf(s, u)) || isWallNear(s, u, f))
}
const isWallNear = (s, u, f) => { const l = lineCells(s.board, u.pos, f.pos); return l.slice(1, 3).some((c) => isWall(s.board, c)) } // a tree right next to you, between you and it
const needBonus = (u) => { if (!u.bonus) throw new Error('Bonus action already used'); u.bonus = false }
const needAction = (u) => { if (!u.action) throw new Error('Action already used'); u.action = false }
const nameOf = (id) => id.replace(/(^|-)(\w)/g, (m, d, c) => (d ? ' ' : '') + c.toUpperCase())
/** Pushed straight away from `from` by up to `ft` (stops at walls and creatures); a drop of 10+ ft hurts: 1d6 per 10 ft, Prone. */
function shove(s, v, from, ft, ctx) {
  const dx = Math.sign(v.pos.x - from.x), dy = Math.sign(v.pos.y - from.y)
  if (!dx && !dy) return
  const others = new Set(Object.values(s.units).filter((x) => x.id !== v.id && alive(x)).flatMap((x) => cellsOf(s, x).map(key)))
  let to = v.pos
  for (let k = 0; k < ft / FT; k++) { const n = { x: to.x + dx, y: to.y + dy }; if (!fits(s.board, n, sizeOf(v), others)) break; to = n }
  if (same(to, v.pos)) return
  const drop = (levelOf(s.board, v.pos) - levelOf(s.board, to)) * FT
  v.pos = to; ctx.events.push({ t: 'pushed', id: v.id, to })
  if (v.grappled && gap(s, v, s.units[v.grappled.by]) > 1) releaseGrapple(s, v, ctx.events)
  if (drop >= 10) fall(s, v, drop, ctx)
}
function fall(s, v, drop, ctx) {
  // Feather Fall (a reaction, a level 1 slot): it, or a friend within 60 ft, slows the fall
  const ff = Object.values(s.units).find((r) => r.side === v.side && r.featherFall && alive(r) && r.reaction && !helpless(r) && hasSlot(r, 1) && gap(s, r, v) * FT <= 60 && wants(r, 'feather', { target: v.id, ft: drop }, ctx))
  if (ff) { ff.reaction = false; spendSlot(ff, 1); ctx.events.push({ t: 'reaction', id: ff.id, kind: 'feather', target: v.id, ft: drop }); return }
  const n = Math.floor(drop / 10), r = rollDice(`${n}d6`, { rng: ctx.rnd })
  ctx.events.push({ t: 'fall', id: v.id, ft: drop, damage: r.total })
  hurt(s, v, r.total, null, ctx, { type: 'bludgeoning' })
  if (alive(v)) { v.prone = true; ctx.events.push({ t: 'prone', id: v.id }) }
}
function releaseGrapple(s, v, events) { const g = s.units[v.grappled?.by]; if (g) g.grappling = null; v.grappled = null; events.push({ t: 'ungrappled', id: v.id }) }
/** Shove / Grapple: a STR or DEX save (the target's best) against 8 + STR + proficiency; no more than one size larger. */
function grabCheck(s, u, t) {
  if (!t || !alive(t) || t.side === u.side) throw new Error('Pick an enemy')
  if (gap(s, u, t) > 1) throw new Error('Next to it only')
  if (sizeOf(t) > sizeOf(u) + 1) throw new Error('Too big to move')
}
const bestSave = (v) => ((v.saves?.STR ?? 0) >= (v.saves?.DEX ?? 0) ? 'STR' : 'DEX')
const MORE = {
  // Stabilize (2024 Medicine): an action next to a dying creature, WIS (Medicine) DC 10: it stops making death saves
  stabilize(s, u, it, { face, events }) {
    const t = s.units[it.target]
    if (!t?.dying || t.dying.stable) throw new Error('Pick a dying friend')
    if (gap(s, u, t) > 1) throw new Error('Stand next to them')
    needAction(u)
    const roll = face(20), total = roll + (u.medicine ?? 0), ok = total >= 10
    if (ok) t.dying.stable = true
    events.push({ t: 'stabilize', id: u.id, target: t.id, roll, total, ok })
  },
  // Hide (2024): DC 15 Stealth, out of sight or behind cover; Invisible until you attack or a foe spots you
  hide(s, u, it, { face, events }) {
    if (it.bonus) { if (!u.cunning) throw new Error('Only with Cunning Action'); needBonus(u) } else needAction(u)
    if (!canHide(s, u)) throw new Error('A foe can see you: get behind a tree or cover')
    const roll = face(20), total = roll + (u.stealth ?? 0), ok = total >= 15
    if (ok) u.hidden = { total }
    events.push({ t: 'hidden', id: u.id, roll, total, ok })
  },
  dodge(s, u, it, { events }) { needAction(u); u.dodging = true; events.push({ t: 'dodge', id: u.id }) },
  shove(s, u, it, ctx) {
    const t = s.units[it.target]; grabCheck(s, u, t); useAttack(u)
    const dc = 8 + (u.strMod ?? 0) + (u.prof ?? 2), ab = bestSave(t)
    const sv = saveVs(t, ab, dc, ctx.face, { events: ctx.events })
    ctx.events.push({ t: 'save', id: t.id, by: u.id, spell: it.how === 'prone' ? 'Shove (prone)' : 'Shove', ability: ab, ...sv, dc })
    if (sv.saved) return
    if (it.how === 'prone') { t.prone = true; ctx.events.push({ t: 'prone', id: t.id, by: u.id }) } else shove(s, t, u.pos, 5, ctx)
    checkOver(s, ctx.events)
  },
  grapple(s, u, it, ctx) {
    const t = s.units[it.target]; grabCheck(s, u, t)
    if (u.grappling) throw new Error('Already holding someone')
    useAttack(u)
    const dc = 8 + (u.strMod ?? 0) + (u.prof ?? 2), ab = bestSave(t)
    const sv = saveVs(t, ab, dc, ctx.face, { events: ctx.events })
    ctx.events.push({ t: 'save', id: t.id, by: u.id, spell: 'Grapple', ability: ab, ...sv, dc })
    if (!sv.saved) { t.grappled = { by: u.id, dc }; u.grappling = t.id; t.ft = 0; ctx.events.push({ t: 'grappled', id: t.id, by: u.id }) }
  },
  release(s, u, it, { events }) { const v = s.units[u.grappling]; if (!v) throw new Error('Not holding anyone'); releaseGrapple(s, v, events) },
  escape(s, u, it, { face, events }) {
    if (!u.grappled) throw new Error('Not grappled'); needAction(u)
    const roll = face(20), total = roll + (u.escape ?? Math.max(u.saves?.STR ?? 0, u.saves?.DEX ?? 0)), ok = total >= u.grappled.dc
    events.push({ t: 'escape', id: u.id, roll, total, dc: u.grappled.dc, ok })
    if (ok) releaseGrapple(s, u, events)
  },
  // Jump (2024): a long jump of STR score feet with 10 ft moved first (half standing), each foot costs movement;
  // over water, brambles and low cover, not over walls, trees or creatures; it can draw opportunity attacks
  jump(s, u, it, ctx) {
    const to = it.to
    if (!to || !inBounds(s.board, to)) throw new Error('Pick a square')
    if (u.grappled || u.restrained) throw new Error("Can't jump now")
    const reach = Math.floor(((u.walked || 0) >= 10 ? (u.strScore || 10) : Math.floor((u.strScore || 10) / 2)) * (u.jumpX2 ? 2 : 1) / FT) * FT
    const ft = distance(s.board, u.pos, to) * FT
    if (ft > reach) throw new Error(`Jump up to ${reach} ft`)
    if (ft > u.ft) throw new Error('Not enough movement')
    const cells = lineCells(s.board, u.pos, to).filter((c, i, all) => !same(c, u.pos) && !all.slice(0, i).some((p) => same(p, c)))
    if (!cells.length || !same(cells[cells.length - 1], to)) cells.push(to)
    const taken = new Set(Object.values(s.units).filter((x) => x.id !== u.id && alive(x)).flatMap((x) => cellsOf(s, x).map(key)))
    const top = Math.max(levelOf(s.board, u.pos), levelOf(s.board, to))
    for (const c of cells.slice(0, -1)) if (isWall(s.board, c) || taken.has(key(c)) || levelOf(s.board, c) > top) throw new Error('Something in the way')
    if (!fits(s.board, to, sizeOf(u), taken) || levelOf(s.board, to) > levelOf(s.board, u.pos)) throw new Error("Can't land there")
    const start = u.pos, drop = (levelOf(s.board, start) - levelOf(s.board, to)) * FT
    u.ft -= ft; u.walked = (u.walked || 0) + ft
    ctx.events.push({ t: 'jump', id: u.id, from: start, to, ft })
    const went = walk(s, u, cells, ctx)
    if (went.length === cells.length && drop >= 10) fall(s, u, drop, ctx)
  },
  // Barbarian: Reckless Attack (before the first attack of the turn)
  reckless(s, u, it, { events }) { if (!u.recklessOk) throw new Error('Only barbarians'); if (!u.action) throw new Error('Before your first attack'); u.reckless = true; events.push({ t: 'reckless', id: u.id }) },
  // Rogue: Steady Aim (a bonus action, only before moving: advantage on the next attack, no more moving)
  aim(s, u, it, { events }) { if (!u.steadyAim) throw new Error('Only rogues'); if ((u.walked || 0) > 0) throw new Error("You've moved this turn"); needBonus(u); u.aimed = true; u.ft = 0; events.push({ t: 'aim', id: u.id }) },
  // Monk: Flurry of Blows (after the Attack action, a bonus action + 1 Focus Point: 2 Unarmed Strikes, 3 at level 10)
  flurry(s, u, it, ctx) {
    if (!u.flurry) throw new Error('Only monks')
    if (!u.tookAttack) throw new Error('Take the Attack action first')
    if (!(u.focus?.left > 0)) throw new Error('No Focus Points left')
    needBonus(u); u.focus.left--
    const a = u.attacks.find((x) => x.unarmed) || { id: 'unarmed', name: 'Unarmed Strike', toHit: u.attacks[0]?.toHit ?? 0, damage: `${u.maDie}+${u.strMod}`, type: 'bludgeoning', melee: true, reach: 5, unarmed: true }
    const aims = (it.targets?.length ? it.targets : [it.target]).slice(0, u.flurry)
    while (aims.length < u.flurry) aims.push(aims[aims.length - 1])
    ctx.events.push({ t: 'flurry', id: u.id })
    for (const id of aims) {
      const x = [id, ...aims].map((k) => s.units[k]).find((y) => y && alive(y) && canAttack(s, u, a, y).ok)
      if (!x) break
      const c = canAttack(s, u, a, x)
      const hit = strike(s, u, x, a, { mode: c.mode, ...ctx })
      // Open Hand Technique on a Flurry hit: Addle (no reactions), Push 15 ft (STR save), Topple (DEX save → Prone)
      if (hit && u.openHand && alive(x) && it.technique) {
        if (it.technique === 'addle') { x.reaction = false; ctx.events.push({ t: 'cond', id: x.id, by: u.id, cond: 'addled', saved: false, name: 'Open Hand' }) }
        else {
          const ab = it.technique === 'push' ? 'STR' : 'DEX', sv = saveVs(x, ab, u.focus.dc, ctx.face, { events: ctx.events })
          ctx.events.push({ t: 'save', id: x.id, by: u.id, spell: it.technique === 'push' ? 'Open Hand: Push' : 'Open Hand: Topple', ability: ab, ...sv, dc: u.focus.dc })
          if (!sv.saved) { if (it.technique === 'push') shove(s, x, u.pos, 15, ctx); else { x.prone = true; ctx.events.push({ t: 'prone', id: x.id, by: u.id }) } }
        }
      }
    }
    checkOver(s, ctx.events)
  },
  // Monk: Patient Defense (bonus: Disengage; +1 Focus: Disengage and Dodge) and Step of the Wind (bonus: Dash; +1 Focus: Disengage and Dash, double jump)
  patient(s, u, it, { events }) {
    if (!u.focus) throw new Error('Only monks'); if (it.focus && !(u.focus.left > 0)) throw new Error('No Focus Points left')
    needBonus(u); u.disengaged = true; if (it.focus) { u.focus.left--; u.dodging = true }
    events.push({ t: 'patient', id: u.id, focus: !!it.focus })
  },
  step(s, u, it, { events }) {
    if (!u.focus) throw new Error('Only monks'); if (it.focus && !(u.focus.left > 0)) throw new Error('No Focus Points left')
    needBonus(u); u.dashed = true; u.ft += u.restrained || u.grappled ? 0 : u.speed; if (it.focus) { u.focus.left--; u.disengaged = true; u.jumpX2 = true }
    events.push({ t: 'step', id: u.id, focus: !!it.focus, ft: u.ft })
  },
  // Monk: Stunning Strike readied for the next hit this turn (1 Focus Point when it lands)
  stun(s, u, it, { events }) {
    if (!u.stunning) throw new Error('Monks from level 5'); if (u.stunUsed) throw new Error('Once a turn'); if (!u.stunArmed && !(u.focus?.left > 0)) throw new Error('No Focus Points left')
    u.stunArmed = !u.stunArmed; events.push({ t: 'stun-ready', id: u.id, on: u.stunArmed })
  },
  // Bard: Bardic Inspiration to a friend within 60 ft (a bonus action): the die goes on a failed attack or save
  inspire(s, u, it, { events }) {
    const t = s.units[it.target]
    if (!u.inspiration || u.inspiration.uses < 1) throw new Error('No Bardic Inspiration left')
    if (!t || t.side !== u.side || t.id === u.id || !alive(t)) throw new Error('Pick a friend (not you)')
    if (gap(s, u, t) * FT > 60) throw new Error('Out of range (60 ft)')
    needBonus(u); u.inspiration.uses--; t.inspired = u.inspiration.die
    events.push({ t: 'inspire', id: u.id, target: t.id, die: u.inspiration.die })
  },
  // Cleric: Channel Divinity. Divine Spark (heal or harm, 30 ft) and Turn Undead (+ Sear Undead from level 5)
  spark(s, u, it, ctx) {
    const cd = u.channel; if (!cd?.spark || cd.uses < 1) throw new Error('No Channel Divinity left')
    const t = s.units[it.target]; if (!t || !alive(t) && t.side !== u.side) throw new Error('Pick a creature')
    if (gap(s, u, t) * FT > 30 || !sightBetween(s.board, cellsOf(s, u), cellsOf(s, t))) throw new Error('Within 30 ft and in sight')
    needAction(u); cd.uses--
    const r = rollDice(`${cd.dice}d8+${cd.wis}`, { rng: ctx.rnd, faces: take(ctx.q, `${cd.dice}d8`) })
    if (t.side === u.side) { const before = t.hp; t.hp = Math.min(t.maxHp, t.hp + Math.max(0, r.total)); ctx.events.push({ t: 'heal', id: t.id, by: u.id, name: 'Divine Spark', roll: r.total, amount: t.hp - before, up: before === 0 || undefined }) }
    else {
      const sv = saveVs(t, 'CON', u.spellDC, ctx.face, { events: ctx.events }), dmg = sv.saved ? Math.floor(r.total / 2) : r.total
      ctx.events.push({ t: 'save', id: t.id, by: u.id, spell: 'Divine Spark', ability: 'CON', ...sv, dc: u.spellDC, damage: dmg, type: 'radiant' })
      hurt(s, t, dmg, u, ctx, { type: 'radiant' }); checkOver(s, ctx.events)
    }
  },
  turn(s, u, it, ctx) {
    const cd = u.channel; if (!cd?.turn || cd.uses < 1) throw new Error('No Channel Divinity left')
    needAction(u); cd.uses--
    ctx.events.push({ t: 'turn-undead', id: u.id })
    const sear = cd.sear ? rollDice(`${Math.max(1, cd.wis)}d8`, { rng: ctx.rnd }).total : 0
    for (const v of foes(s, u).filter((o) => o.type === 'undead' && gap(s, u, o) * FT <= 30)) {
      const sv = saveVs(v, 'WIS', u.spellDC, ctx.face, { events: ctx.events })
      ctx.events.push({ t: 'save', id: v.id, by: u.id, spell: 'Turn Undead', ability: 'WIS', ...sv, dc: u.spellDC, damage: !sv.saved && sear ? sear : undefined, type: 'radiant' })
      if (!sv.saved) { v.turned = { by: u.id }; if (sear) hurt(s, v, sear, u, ctx, { type: 'radiant', sear: true }) }
    }
    checkOver(s, ctx.events)
  },
  // Paladin: Lay on Hands (a bonus action, touch): as much of the pool as the wound needs (or intent.amount)
  layhands(s, u, it, { events }) {
    const t = s.units[it.target || u.id]
    if (!(u.layHands > 0)) throw new Error('The pool is empty')
    if (!t || t.side !== u.side || t.gone) throw new Error('Pick a friend')
    if (t.id !== u.id && gap(s, u, t) > 1) throw new Error('Touch: next to them')
    const amount = Math.min(u.layHands, t.maxHp - t.hp, it.amount ?? Infinity)
    if (amount <= 0) throw new Error('Not hurt')
    needBonus(u); u.layHands -= amount
    const before = t.hp; t.hp += amount
    events.push({ t: 'heal', id: t.id, by: u.id, name: 'Lay on Hands', roll: amount, amount, up: before === 0 || undefined })
  },
  // Druid: Wild Shape (a bonus action) into a beast: its AC, speed and attacks; your HP + temp HP = druid level; no spells
  wildshape(s, u, it, { events }) {
    if (it.form == null) { if (!u.shape) throw new Error('Not in Wild Shape'); needBonus(u); revertShape(u, events); return }
    const w = u.wild; if (!w || w.uses < 1) throw new Error('No Wild Shape left')
    if (!w.forms.includes(it.form)) throw new Error('Not a form you know yet')
    const m = MONSTER_BY_ID?.(it.form); if (!m) throw new Error('Unknown beast')
    const b = monsterUnit(m, { id: u.id, pos: u.pos })
    const others = new Set(Object.values(s.units).filter((x) => x.id !== u.id && alive(x)).flatMap((x) => cellsOf(s, x).map(key)))
    if (!fits(s.board, u.pos, b.size || 1, others)) throw new Error('No room for that beast here')
    needBonus(u); w.uses--
    if (u.shape) revertShape(u, events)
    u.shape = { form: it.form, saved: { attacks: u.attacks, ac: u.ac, speed: u.speed, size: u.size, perAction: u.perAction, multi: u.multi, traits: u.traits, look: u.look } }
    Object.assign(u, { attacks: b.attacks, ac: b.ac, speed: b.speed, size: b.size, perAction: b.perAction, multi: b.multi, traits: b.traits, look: { ...(u.look || {}), kind: it.form } })
    u.ft = Math.min(u.ft, u.speed); u.temp = Math.max(u.temp || 0, w.temp)
    events.push({ t: 'shape', id: u.id, form: it.form, name: m.name })
  },
  // Sorcerer: Innate Sorcery (a bonus action: spell save DC +1, advantage on spell attacks) and Font of Magic (points → a slot)
  innate(s, u, it, { events }) { if (!(u.innate > 0)) throw new Error('No Innate Sorcery left'); if (u.innateOn) throw new Error('Already on'); needBonus(u); u.innate--; u.innateOn = true; events.push({ t: 'innate', id: u.id }) },
  font(s, u, it, { events }) {
    const L = it.level || 1, cost = { 1: 2, 2: 3, 3: 5, 4: 6, 5: 7 }[L]
    if (!u.sorcery || !cost) throw new Error('Only sorcerers'); if (u.sorcery.left < cost) throw new Error('Not enough Sorcery Points')
    needBonus(u); u.sorcery.left -= cost; u.slotsBy = { ...(u.slotsBy || {}), [L]: (u.slotsBy?.[L] || 0) + 1 }; u.slots++
    events.push({ t: 'font', id: u.id, level: L, cost })
  },
}

/** Where a spell can go from here: unit ids. */
export function spellTargets(s, u, sp) {
  if (sp.aim === 'self') return [u.id]
  if (sp.kind === 'truestrike') return foes(s, u).filter((x) => u.attacks.some((a) => a.weapon && canAttack(s, u, a, x).ok)).map((x) => x.id)
  return Object.values(s.units).filter((t) => {
    if (sp.aim === 'any' ? t.gone : sp.aim === 'foe' ? (t.side === u.side || !alive(t)) : (t.side !== u.side || t.gone)) return false
    if (gap(s, u, t) * FT > sp.range) return false
    if (sp.only === 'humanoid' && t.type && !String(t.type).includes('humanoid')) return false
    return sp.aim !== 'foe' || clearShot(s.board, cellsOf(s, u), cellsOf(s, t))
  }).map((t) => t.id)
}
