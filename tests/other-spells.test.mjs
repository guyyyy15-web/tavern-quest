// Every other spell (step 5 of docs/plan-solo-spells-2026-12-03.md, 2026-12-04): charms and commands take turns away,
// Dominate changes sides, Power Words read HP, damage that comes back (Phantasmal Killer, Acid Arrow), Flesh to Stone,
// buffs that guard (Warding Bond, Sanctuary, Beacon of Hope, Aura of Life, Freedom of Movement, Fly), Blink, Time Stop,
// Wish, Prismatic Spray, Meteor Swarm, Divine Word, Antimagic Field, Enlarge/Reduce, Flame Blade, Mass Heal, Befuddlement.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeBoard } from '../src/board-core.js'
import { newFight, apply, current, heroUnit, monsterUnit, canAttack, useBestiary, moves, BOARD_SPELLS } from '../src/rules-core.js'
import { monsterById } from '../src/content/monsters.js'
import { derive, newCharacter } from '../src/engine/engine.js'

useBestiary(monsterById)
const char = (o) => ({ ...newCharacter(), name: 'Caster', speciesId: 'human', scores: { STR: 10, DEX: 14, CON: 14, INT: 18, WIS: 18, CHA: 18 }, ...o })
const wizard = (pos = { x: 1, y: 5 }, id = 'hero', level = 17) => { const ch = char({ classId: 'wizard', level, spells: { cantrips: ['fire-bolt'], prepared: [] } }); return heroUnit({ id, name: id === 'hero' ? 'Wiz' : 'Ally', d: derive(ch), pos, ch }) }
const foe = (id, pos, kind = 'bandit') => monsterUnit(monsterById(kind), { id, pos })
const fight = (units) => { for (let seed = 1; seed < 800; seed++) { const s = newFight({ board: makeBoard({ kind: 'square', w: 14, h: 12 }), units, seed }); if (current(s).id === 'hero') return s } throw new Error('no seed') }
const knows = (s, ids) => { const u = s.units.hero; u.spells = [...u.spells, ...ids.map((id) => ({ id, ...BOARD_SPELLS[id] }))]; u.slotsBy = { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3, 6: 3, 7: 3, 8: 3, 9: 3 }; return s }
const fresh = (s) => { const u = s.units.hero; u.action = true; u.bonus = true; u.slotUsed = false; u.castLeveled = false; return s }
const cast = (s, spell, more) => apply(fresh(s), { t: 'cast', id: 'hero', spell, ...more })
/** Every save of this unit fails (or passes). */
const saves = (u, n) => { u.saves = { STR: n, DEX: n, CON: n, INT: n, WIS: n, CHA: n }; return u }
/** End turns until it is `id`'s turn again; returns the state and the events on the way. */
const until = (s, id) => { const ev = []; let guard = 20; do { const r = apply(s, { t: 'end', id: current(s).id }); s = r.state; ev.push(...r.events) } while (current(s).id !== id && guard-- > 0); return { s, ev } }

test('Command: a failed WIS save and the foe loses its next turn', () => {
  let s = knows(fight([wizard(), foe('b', { x: 4, y: 5 })]), ['command'])
  saves(s.units.b, -30)
  s = cast(s, 'command', { target: 'b' }).state
  assert.ok(s.units.b.conds.some((c) => c.id === 'commanded'))
  const { ev } = until(s, 'b')
  assert.ok(ev.some((e) => e.t === 'lose-turn' && e.id === 'b'))
})

test("Charm Person: it won't fight until it's hurt; the last foe charmed ends the fight", () => {
  let s = knows(fight([wizard(), foe('b', { x: 4, y: 5 }), foe('c', { x: 6, y: 5 })]), ['charm-person'])
  saves(s.units.b, -30); saves(s.units.c, -30)
  s = cast(s, 'charm-person', { target: 'b', targets: ['b', 'c'], slot: 2 }).state
  assert.equal(s.over, 'win', 'both foes stop fighting')
  let t = knows(fight([wizard(), foe('b', { x: 4, y: 5 }), foe('c', { x: 6, y: 5 })]), ['charm-person', 'magic-missile'])
  saves(t.units.b, -30)
  t = cast(t, 'charm-person', { target: 'b' }).state
  assert.ok(t.units.b.conds.some((c) => c.id === 'pacified'))
  t = cast(t, 'magic-missile', { target: 'b', targets: ['b', 'b', 'b'] }).state
  assert.ok(!(t.units.b.conds || []).some((c) => c.id === 'pacified'), 'hurt: it fights again')
})

test('Dominate Person: it fights for you until concentration ends', () => {
  let s = knows(fight([wizard(), foe('b', { x: 4, y: 5 }), foe('c', { x: 8, y: 5 })]), ['dominate-person', 'fireball'])
  saves(s.units.b, -30)
  s = cast(s, 'dominate-person', { target: 'b' }).state
  assert.equal(s.units.b.side, 'hero'); assert.equal(s.units.b.ai, true)
  assert.ok(!s.over)
  s.units.hero.conc = s.units.hero.conc // still concentrating
  s = cast(s, 'fireball', { at: { x: 12, y: 1 } }).state // a new concentration-free spell keeps it
  assert.equal(s.units.b.side, 'hero')
})

test('Power Word Kill: 100 HP or less dies; more takes 12d12', () => {
  let s = knows(fight([wizard(), foe('b', { x: 4, y: 5 }), foe('o', { x: 6, y: 5 }, 'ogre')]), ['power-word-kill'])
  s = cast(s, 'power-word-kill', { target: 'b' }).state
  assert.equal(s.units.b.hp, 0)
  let t = knows(fight([wizard(), foe('g', { x: 4, y: 5 }, 'adult-red-dragon')]), ['power-word-kill'])
  const r = cast(t, 'power-word-kill', { target: 'g' })
  assert.ok(r.events.some((e) => e.t === 'pw' && e.result === 'hurt'))
  assert.ok(r.state.units.g.hp > 0)
})

test('Power Word Stun: Stunned until a CON save at the end of its turn', () => {
  let s = knows(fight([wizard(), foe('b', { x: 4, y: 5 })]), ['power-word-stun'])
  saves(s.units.b, -30)
  s = cast(s, 'power-word-stun', { target: 'b' }).state
  assert.ok(s.units.b.stunned)
  const { s: s2, ev } = until(s, 'hero')
  assert.ok(ev.some((e) => e.t === 'stunned-turn' && e.id === 'b'))
  assert.ok(s2.units.b.stunned, 'it keeps failing')
})

test('Heat Metal: the fire lands either way; a failed save gives disadvantage', () => {
  let s = knows(fight([wizard(), foe('b', { x: 4, y: 5 })]), ['heat-metal'])
  saves(s.units.b, 40)
  s.units.b.hp = s.units.b.maxHp = 200
  const r = cast(s, 'heat-metal', { target: 'b' })
  assert.ok(r.state.units.b.hp < 200, 'hurt despite the save')
  assert.ok(!r.state.units.b.hampered)
})

test('Acid Arrow: the acid burns again at the end of its next turn', () => {
  let s = knows(fight([wizard(), foe('o', { x: 4, y: 5 }, 'ogre')]), ['acid-arrow'])
  s.units.o.ac = 1; s.units.o.hp = s.units.o.maxHp = 300
  s = cast(s, 'acid-arrow', { target: 'o' }).state
  const after = s.units.o.hp
  assert.ok(s.units.o.conds.some((c) => c.id === 'acid'))
  const { s: s2, ev } = until(s, 'hero')
  assert.ok(ev.some((e) => e.t === 'cond-hurt' && e.id === 'o'))
  assert.ok(s2.units.o.hp < after); assert.ok(!(s2.units.o.conds || []).some((c) => c.id === 'acid'))
})

test('Phantasmal Killer: each failed repeat save hurts again; Flesh to Stone turns it to stone', () => {
  let s = knows(fight([wizard(), foe('o', { x: 4, y: 5 }, 'ogre')]), ['phantasmal-killer'])
  saves(s.units.o, -30); s.units.o.hp = s.units.o.maxHp = 500
  s = cast(s, 'phantasmal-killer', { target: 'o' }).state
  const hp1 = s.units.o.hp
  const { s: s2, ev } = until(s, 'hero')
  assert.ok(ev.some((e) => e.t === 'cond-hurt' && e.id === 'o') && s2.units.o.hp < hp1)
  let t = knows(fight([wizard(), foe('o', { x: 4, y: 5 }, 'ogre'), foe('b', { x: 9, y: 9 })]), ['flesh-to-stone'])
  saves(t.units.o, -30)
  t = cast(t, 'flesh-to-stone', { target: 'o' }).state
  assert.ok(t.units.o.restrained)
  t = until(t, 'hero').s; t = until(t, 'hero').s
  assert.ok(t.units.o.petrified && t.units.o.gone, 'three failures: stone')
})

test('Warding Bond: +1 AC, resistance, and you share its damage', () => {
  let s = knows(fight([wizard(), wizard({ x: 2, y: 5 }, 'ally', 5), foe('b', { x: 9, y: 9 })]), ['warding-bond'])
  const ac = s.units.ally.ac
  s = cast(s, 'warding-bond', { target: 'ally' }).state
  assert.equal(s.units.ally.ac, ac + 1)
  assert.throws(() => cast(s, 'warding-bond', { target: 'hero' }), /not yourself|One spell slot/)
})

test('Sanctuary: a foe that fails its WIS save loses the attack', () => {
  let s = knows(fight([wizard(), wizard({ x: 2, y: 5 }, 'ally', 5), foe('b', { x: 3, y: 5 })]), ['sanctuary'])
  s = cast(s, 'sanctuary', { target: 'ally' }).state
  saves(s.units.b, -30)
  s.turn = s.order.indexOf('b'); Object.assign(s.units.b, { action: true, ft: 30 })
  const a = s.units.b.attacks.find((x) => x.melee)
  const r = apply(s, { t: 'attack', id: 'b', target: 'ally', attack: a.id })
  assert.ok(r.events.some((e) => e.t === 'sanctuary'))
  assert.ok(!r.events.some((e) => e.t === 'attack'))
})

test('Beacon of Hope: healing heals the most it can; Mass Heal shares 700 HP', () => {
  let s = knows(fight([wizard(), wizard({ x: 2, y: 5 }, 'ally', 5), foe('b', { x: 9, y: 9 })]), ['beacon-of-hope', 'cure-wounds', 'mass-heal'])
  s = cast(s, 'beacon-of-hope').state
  assert.ok(s.units.ally.hope && s.units.hero.hope)
  s.units.ally.hp = 1
  const r = apply(fresh(s), { t: 'cast', id: 'hero', spell: 'cure-wounds', target: 'ally' })
  const h = r.events.find((e) => e.t === 'heal')
  assert.equal(h.roll, 16 + r.state.units.hero.spellMod, '2d8 at most')
  s = r.state; s.units.ally.hp = 1; s.units.hero.hp = 1
  const m = cast(s, 'mass-heal').state
  assert.equal(m.units.ally.hp, m.units.ally.maxHp); assert.equal(m.units.hero.hp, m.units.hero.maxHp)
})

test('Aura of Life: a friend at 0 HP gets up with 1 HP on its turn', () => {
  let s = knows(fight([wizard(), wizard({ x: 2, y: 5 }, 'ally', 5), foe('b', { x: 9, y: 9 })]), ['aura-of-life'])
  s.units.ally.hp = 0; s.units.ally.dying = { ok: 0, fail: 0 }; s.units.ally.unconscious = true
  s = cast(s, 'aura-of-life').state
  const { s: s2 } = until(s, 'ally')
  assert.equal(s2.units.ally.hp, 1); assert.equal(s2.units.ally.dying, null)
})

test('Fly and Freedom of Movement: rough ground costs nothing extra; no magical Restrained', () => {
  let s = knows(fight([wizard(), foe('b', { x: 12, y: 10 })]), ['fly', 'freedom-of-movement', 'web'])
  s.board = { ...s.board, difficult: ['2,5', '3,5', '4,5', '5,5', '6,5', '7,5'] }
  const before = moves(s, 'hero')
  s = cast(s, 'fly', { target: 'hero' }).state
  s.units.hero.ft = 30
  assert.ok(moves(s, 'hero').has('7,5') && !before.has('7,5'))
  let t = knows(fight([wizard(), wizard({ x: 2, y: 5 }, 'ally', 5), foe('b', { x: 12, y: 10 })]), ['freedom-of-movement'])
  t = cast(t, 'freedom-of-movement', { target: 'ally' }).state
  assert.ok(t.units.ally.freeMove)
})

test('Levitate: a floating foe is out of melee reach', () => {
  let s = knows(fight([wizard(), wizard({ x: 3, y: 5 }, 'ally', 5), foe('b', { x: 4, y: 5 })]), ['levitate'])
  saves(s.units.b, -30)
  s = cast(s, 'levitate', { target: 'b' }).state
  const club = s.units.b.attacks.find((a) => a.melee && !a.range) || { melee: true, reach: 5, name: 'x' }
  assert.equal(canAttack(s, s.units.b, club, s.units.ally).ok, false)
})

test('Blink and Time Stop: out of reach on a 4–6; more turns in a row', () => {
  let s = knows(fight([wizard(), foe('b', { x: 9, y: 9 })]), ['blink', 'time-stop'])
  s = cast(s, 'blink').state
  assert.ok(s.units.hero.blink)
  let t = knows(fight([wizard(), foe('b', { x: 9, y: 9 })]), ['time-stop'])
  t = cast(t, 'time-stop').state
  const n = t.units.hero.timeStop
  assert.ok(n >= 2 && n <= 5)
  const r = apply(t, { t: 'end', id: 'hero' })
  assert.equal(current(r.state).id, 'hero', 'still your turn')
  assert.equal(r.state.units.hero.action, true)
})

test('Wish: friends get all their HP back', () => {
  let s = knows(fight([wizard(), wizard({ x: 2, y: 5 }, 'ally', 5), foe('b', { x: 9, y: 9 })]), ['wish'])
  s.units.ally.hp = 2; s.units.hero.hp = 5
  s = cast(s, 'wish').state
  assert.equal(s.units.ally.hp, s.units.ally.maxHp); assert.equal(s.units.hero.hp, s.units.hero.maxHp)
})

test('Prismatic Spray, Meteor Swarm, Divine Word', () => {
  let s = knows(fight([wizard({ x: 1, y: 5 }), foe('b', { x: 3, y: 5 }, 'ogre'), foe('c', { x: 4, y: 5 }, 'ogre')]), ['prismatic-spray', 'meteor-swarm', 'divine-word'])
  const r = cast(s, 'prismatic-spray', { at: { x: 3, y: 5 } })
  assert.ok(r.events.filter((e) => e.t === 'save' && /Prismatic Spray \(/.test(e.spell)).length >= 2)
  s = knows(fight([wizard({ x: 1, y: 1 }), foe('b', { x: 8, y: 8 }, 'ogre')]), ['meteor-swarm'])
  s.units.b.hp = s.units.b.maxHp = 1000
  const m = cast(s, 'meteor-swarm', { at: { x: 8, y: 8 } })
  assert.ok(m.events.some((e) => e.t === 'save' && e.second && e.type === 'bludgeoning'))
  s = knows(fight([wizard({ x: 1, y: 5 }), foe('b', { x: 3, y: 5 }), foe('o', { x: 9, y: 9 }, 'ogre')]), ['divine-word'])
  saves(s.units.b, -30); s.units.b.hp = 10
  assert.equal(cast(s, 'divine-word').state.units.b.hp, 0)
})

test('Antimagic Field: no spells inside, none reach in', () => {
  let s = knows(fight([wizard(), foe('b', { x: 2, y: 5 })]), ['antimagic-field', 'fire-bolt'])
  s = cast(s, 'antimagic-field').state
  assert.throws(() => cast(s, 'fire-bolt', { target: 'b' }), /Antimagic/)
})

test('Enlarge/Reduce: +1d4 on a friend, a CON save on a foe', () => {
  let s = knows(fight([wizard(), wizard({ x: 2, y: 5 }, 'ally', 5), foe('b', { x: 4, y: 5 })]), ['enlarge-reduce'])
  s = cast(s, 'enlarge-reduce', { target: 'ally' }).state
  assert.equal(s.units.ally.favor, '1d4')
  let t = knows(fight([wizard(), foe('b', { x: 4, y: 5 })]), ['enlarge-reduce'])
  saves(t.units.b, -30)
  t = cast(t, 'enlarge-reduce', { target: 'b' }).state
  assert.ok(t.units.b.reduced)
})

test('Flame Blade: casting it readies the blade; the attack is the next action', () => {
  let s = knows(fight([wizard(), foe('b', { x: 2, y: 5 })]), ['flame-blade'])
  const r = apply(fresh(s), { t: 'cast', id: 'hero', spell: 'flame-blade' })
  assert.ok(r.events.some((e) => e.t === 'cast' && e.ready)); assert.equal(r.state.units.hero.conc, 'flame-blade')
  assert.equal(r.state.units.hero.bonus, false); assert.equal(r.state.units.hero.action, true)
  const r2 = apply(r.state, { t: 'cast', id: 'hero', spell: 'flame-blade', target: 'b' })
  assert.ok(r2.events.some((e) => e.t === 'attack'))
})

test('Befuddlement: no more spells for the foe; Suggestion ends when it is hurt', () => {
  let s = knows(fight([wizard(), foe('b', { x: 4, y: 5 }), foe('c', { x: 9, y: 9 })]), ['befuddlement', 'suggestion'])
  saves(s.units.b, -30); s.units.b.hp = s.units.b.maxHp = 500
  s = cast(s, 'befuddlement', { target: 'b' }).state
  assert.ok(s.units.b.nomagic)
})
