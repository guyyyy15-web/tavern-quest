// Spells that change the map (step 4 of docs/plan-solo-spells-2026-12-03.md, 2026-12-04): darkness and fog block
// sight, walls block the way (Wall of Force: not the sight), area spells leave difficult ground (Web catches who walks
// in), Silence stops spoken spells and thunder, clouds drift, Resilient Sphere seals, Guardian of Faith runs out,
// Antilife Shell keeps foes out, and the ground goes back when concentration ends.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeBoard, lineOfSight, isBlocked, isDifficult, stepCost } from '../src/board-core.js'
import { newFight, apply, current, heroUnit, monsterUnit, canAttack, useBestiary, moves, zoneCells, BOARD_SPELLS } from '../src/rules-core.js'
import { monsterById } from '../src/content/monsters.js'
import { derive, newCharacter } from '../src/engine/engine.js'

useBestiary(monsterById)
const char = (o) => ({ ...newCharacter(), name: 'Caster', speciesId: 'human', scores: { STR: 10, DEX: 14, CON: 14, INT: 18, WIS: 18, CHA: 18 }, ...o })
const wizard = (pos = { x: 1, y: 5 }) => { const ch = char({ classId: 'wizard', level: 17, spells: { cantrips: ['fire-bolt'], prepared: [] } }); return heroUnit({ id: 'hero', name: 'Wiz', d: derive(ch), pos, ch }) }
const foe = (id, pos, kind = 'bandit') => monsterUnit(monsterById(kind), { id, pos })
const fight = (units) => { for (let seed = 1; seed < 800; seed++) { const s = newFight({ board: makeBoard({ kind: 'square', w: 14, h: 12 }), units, seed }); if (current(s).id === 'hero') return s } throw new Error('no seed') }
/** The hero knows these board spells, with every slot. */
const knows = (s, ids) => { const u = s.units.hero; u.spells = [...u.spells, ...ids.map((id) => ({ id, ...BOARD_SPELLS[id] }))]; u.slotsBy = { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3, 6: 3, 7: 3, 8: 3, 9: 3 }; return s }
const fresh = (s) => { const u = s.units.hero; u.action = true; u.bonus = true; u.slotUsed = false; u.castLeveled = false; return s }
/** Make it `id`'s turn (fresh movement and action), without the turn order's start-of-turn rules. */
const turnOf = (s, id) => { s.turn = s.order.indexOf(id); const u = s.units[id]; u.ft = u.speed; u.action = true; u.bonus = true; return s }
const cast = (s, spell, more) => apply(fresh(s), { t: 'cast', id: 'hero', spell, ...more })

test('Darkness: no sight into or through it (next to each other still works); it lifts with concentration', () => {
  let s = knows(fight([wizard(), foe('b', { x: 9, y: 5 })]), ['darkness', 'fog-cloud'])
  assert.ok(lineOfSight(s.board, { x: 1, y: 5 }, { x: 9, y: 5 }))
  s = cast(s, 'darkness', { at: { x: 5, y: 5 } }).state
  assert.ok(!lineOfSight(s.board, { x: 1, y: 5 }, { x: 9, y: 5 }), 'through the dark')
  assert.ok(!lineOfSight(s.board, { x: 1, y: 5 }, { x: 5, y: 5 }), 'into the dark')
  assert.ok(lineOfSight(s.board, { x: 5, y: 5 }, { x: 6, y: 5 }), 'side by side inside')
  assert.equal(canAttack(s, s.units.b, s.units.b.attacks.find((a) => a.range), s.units.hero).ok, false, 'the bandit cannot shoot through it')
  // a new concentration spell: the dark is gone
  s = cast(s, 'fog-cloud', { at: { x: 1, y: 11 } }).state
  assert.ok(lineOfSight(s.board, { x: 1, y: 5 }, { x: 9, y: 5 }))
})

test('Wall of Stone: a row across the line from you that nobody walks through; it leaves a gap where someone stands', () => {
  let s = knows(fight([wizard(), foe('b', { x: 6, y: 2 })]), ['wall-of-stone'])
  const r = cast(s, 'wall-of-stone', { at: { x: 6, y: 5 } }); s = r.state
  const z = s.zones[0], cells = zoneCells(s, z)
  assert.ok(cells.every((c) => c.x === 6), 'a north-south wall (the caster is to the west)')
  assert.ok(cells.length >= 8)
  assert.ok(!cells.some((c) => c.y === 2), 'the bandit keeps its square')
  assert.ok(isBlocked(s.board, { x: 6, y: 5 }))
  assert.ok(!moves(s, 'hero').has('7,5'), 'the hero cannot walk through')
  assert.ok(!lineOfSight(s.board, { x: 4, y: 5 }, { x: 8, y: 5 }), 'stone is opaque')
})

test('Wall of Force: blocks the way and the shots, not the sight', () => {
  let s = knows(fight([wizard(), foe('b', { x: 9, y: 5 })]), ['wall-of-force'])
  s = cast(s, 'wall-of-force', { at: { x: 5, y: 5 } }).state
  assert.ok(lineOfSight(s.board, { x: 1, y: 5 }, { x: 9, y: 5 }))
  const c = canAttack(s, s.units.b, s.units.b.attacks.find((a) => a.range), s.units.hero)
  assert.equal(c.ok, false); assert.match(c.why, /wall/)
  assert.throws(() => cast(s, 'fire-bolt', { target: 'b' }), /line of sight/)
})

test('Web: difficult ground that stays; a foe that walks in saves or is Restrained and stops there', () => {
  let s = knows(fight([wizard(), foe('b', { x: 10, y: 5 })]), ['web'])
  s = cast(s, 'web', { at: { x: 6, y: 5 } }).state
  assert.ok(isDifficult(s.board, { x: 6, y: 5 }))
  assert.equal(stepCost(s.board, { x: 6, y: 5 }), 10)
  s.units.b.saves = { ...s.units.b.saves, DEX: -30 }
  s = turnOf(s, 'b')
  const r = apply(s, { t: 'move', id: 'b', to: { x: 6, y: 5 } })
  assert.ok(r.state.units.b.restrained, 'caught')
  assert.ok(r.state.units.b.pos.x >= 7, 'it stops at the first web square')
})

test('Grease: difficult ground for the fight (no concentration); stepping in can knock you Prone', () => {
  let s = knows(fight([wizard(), foe('b', { x: 10, y: 5 })]), ['grease'])
  s = cast(s, 'grease', { at: { x: 6, y: 5 } }).state
  assert.ok(!s.units.hero.conc)
  assert.equal(s.zones[0].conc, false)
  s.units.b.saves = { ...s.units.b.saves, DEX: -30 }
  const r = apply(turnOf(s, 'b'), { t: 'move', id: 'b', to: { x: 7, y: 5 } })
  assert.ok(r.state.units.b.prone)
})

test('Silence: no spoken spells inside, no thunder damage', () => {
  let s = knows(fight([wizard(), foe('b', { x: 4, y: 5 })]), ['silence', 'thunderwave'])
  s = cast(s, 'silence', { at: { x: 2, y: 5 } }).state
  assert.throws(() => cast(s, 'fire-bolt', { target: 'b' }), /Silence/)
  s.units.hero.pos = { x: 10, y: 5 }
  assert.doesNotThrow(() => cast(s, 'fire-bolt', { target: 'b' }))
  // thunder doesn't sound in it: the hero outside, the bandit inside
  s = knows(fight([wizard(), foe('b', { x: 2, y: 5 })]), ['silence', 'thunderwave'])
  s = cast(s, 'silence', { at: { x: 6, y: 5 } }).state
  const hp = s.units.b.hp, r = cast(s, 'thunderwave', { at: { x: 2, y: 5 } })
  assert.ok(r.events.some((e) => e.t === 'resist' && e.silence))
  assert.equal(r.state.units.b.hp, hp)
})

test('Cloudkill: poison where it appears, then it drifts 10 ft away from you at the start of your turns', () => {
  let s = knows(fight([wizard(), foe('b', { x: 6, y: 5 }, 'ogre')]), ['cloudkill'])
  s.units.b.hp = s.units.b.maxHp = 900
  const r = cast(s, 'cloudkill', { at: { x: 6, y: 5 } }); s = r.state
  assert.ok(r.events.some((e) => e.t === 'save' && e.id === 'b' && e.spell === 'Cloudkill'))
  assert.ok(!lineOfSight(s.board, { x: 1, y: 5 }, { x: 12, y: 5 }), 'a heavy cloud')
  for (let i = 0; i < 20 && !(current(s).id === 'hero' && s.round > 1); i++) s = apply(s, { t: 'end', id: current(s).id }).state
  assert.deepEqual(s.zones[0].at, { x: 8, y: 5 })
})

test('Resilient Sphere: the foe is sealed (no turns, no harm, the fight goes on), out again when concentration ends', () => {
  let s = knows(fight([wizard(), foe('b', { x: 4, y: 5 })]), ['resilient-sphere', 'darkness'])
  s.units.b.saves = { ...s.units.b.saves, DEX: -30 }
  s = cast(s, 'resilient-sphere', { target: 'b' }).state
  assert.ok(s.units.b.sealed); assert.ok(!s.over, 'a sealed foe is not a won fight')
  s = cast(s, 'darkness', { at: { x: 12, y: 1 } }).state
  assert.ok(!s.units.b.sealed); assert.ok(!s.units.b.gone)
})

test('Guardian of Faith: hits foes who come near (not friends), and vanishes after 60 damage', () => {
  let s = knows(fight([wizard(), foe('b', { x: 10, y: 5 }, 'ogre')]), ['guardian-of-faith'])
  s.units.b.hp = s.units.b.maxHp = 400
  s = cast(s, 'guardian-of-faith', { at: { x: 3, y: 5 } }).state
  s.units.b.saves = { ...s.units.b.saves, DEX: -30 }
  for (let i = 0; i < 4 && s.zones.length; i++) { s.units.b.pos = { x: 10, y: 5 }; s = apply(turnOf(s, 'b'), { t: 'move', id: 'b', to: { x: 5, y: 5 } }).state; s.round++ }
  assert.equal(s.zones.length, 0, 'spent after three hits of 20')
  assert.equal(s.units.b.hp, 340)
})

test('Antilife Shell: foes cannot step into the 10 ft around you', () => {
  let s = knows(fight([wizard(), foe('b', { x: 5, y: 5 })]), ['antilife-shell'])
  s = cast(s, 'antilife-shell', {}).state
  s = turnOf(s, 'b')
  assert.ok(!moves(s, 'b').has('3,5'))
  assert.throws(() => apply(s, { t: 'move', id: 'b', to: { x: 2, y: 5 } }))
})

test('Plant Growth: every 5 ft costs 20 ft', () => {
  let s = knows(fight([wizard(), foe('b', { x: 12, y: 1 })]), ['plant-growth'])
  s = cast(s, 'plant-growth', { at: { x: 6, y: 5 } }).state
  assert.equal(stepCost(s.board, { x: 6, y: 5 }), 20)
})
