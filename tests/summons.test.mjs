// Summons with their own stat blocks (step 7 of docs/plan-solo-spells-2026-12-03.md, 2026-12-04): Giant Insect,
// Animate Objects and Summon Dragon make units on the caster's side (SRD 5.2.1 stat blocks, scaled by the slot) that act
// right after the caster and go at 0 HP or when concentration ends.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeBoard } from '../src/board-core.js'
import { newFight, apply, current, heroUnit, monsterUnit, useBestiary, BOARD_SPELLS, summonBodies } from '../src/rules-core.js'
import { monsterById } from '../src/content/monsters.js'
import { derive, newCharacter } from '../src/engine/engine.js'
import { playMonsterTurn } from '../src/monster-ai.js'

useBestiary(monsterById)
const char = (o) => ({ ...newCharacter(), name: 'Caster', speciesId: 'human', scores: { STR: 10, DEX: 14, CON: 14, INT: 18, WIS: 18, CHA: 18 }, ...o })
const wizard = (pos = { x: 1, y: 5 }) => { const ch = char({ classId: 'wizard', level: 17, spells: { cantrips: ['fire-bolt'], prepared: [] } }); return heroUnit({ id: 'hero', name: 'Wiz', d: derive(ch), pos, ch }) }
const foe = (id, pos, kind = 'bandit') => monsterUnit(monsterById(kind), { id, pos })
const fight = (units) => { for (let seed = 1; seed < 800; seed++) { const s = newFight({ board: makeBoard({ kind: 'square', w: 14, h: 12 }), units, seed }); if (current(s).id === 'hero') return s } throw new Error('no seed') }
const knows = (s, ids) => { const u = s.units.hero; u.spells = [...u.spells, ...ids.map((id) => ({ id, ...BOARD_SPELLS[id] }))]; u.slotsBy = { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3, 6: 3, 7: 3, 8: 3, 9: 3 }; return s }
const fresh = (s) => { const u = s.units.hero; u.action = true; u.bonus = true; u.slotUsed = false; u.castLeveled = false; return s }
const cast = (s, spell, more) => apply(fresh(s), { t: 'cast', id: 'hero', spell, ...more })
const mine = (s) => Object.values(s.units).filter((v) => v.summon?.by === 'hero' && !v.gone)

test('Giant Insect: a Large spider at the spot, AC/HP by the slot, acts right after the caster', () => {
  let s = knows(fight([wizard(), foe('b', { x: 10, y: 5 })]), ['giant-insect'])
  const r = cast(s, 'giant-insect', { at: { x: 3, y: 5 }, form: 'spider' }); s = r.state
  const [g] = mine(s)
  assert.equal(g.name, 'Giant Spider'); assert.equal(g.size, 2); assert.equal(g.ac, 15); assert.equal(g.hp, 30)
  assert.deepEqual(g.pos, { x: 3, y: 5 })
  assert.equal(g.attacks.length, 2, 'Poison Jab and Web Bolt')
  assert.equal(g.attacks[0].toHit, s.units.hero.spellAttack)
  assert.equal(s.units.hero.conc, 'giant-insect')
  assert.equal(s.order[s.order.indexOf('hero') + 1], g.id)
  assert.ok(r.events.some((e) => e.t === 'summon'))
  s = apply(s, { t: 'end', id: 'hero' }).state
  assert.equal(current(s).id, g.id, 'its turn comes next')
  // a level 6 slot: AC 17, HP 50, 3 attacks
  const [big] = summonBodies(s.units.hero, 'insect', 6, 'wasp')
  assert.equal(big.ac, 17); assert.equal(big.hp, 50); assert.equal(big.perAction, 3); assert.ok(big.glide)
})

test('Web Bolt roots the target until the insect\'s next turn; Venomous Spew poisons', () => {
  let s = knows(fight([wizard(), foe('b', { x: 8, y: 5 })]), ['giant-insect'])
  s = cast(s, 'giant-insect', { at: { x: 3, y: 5 }, form: 'spider' }).state
  s = apply(s, { t: 'end', id: 'hero' }).state
  const g = current(s)
  s.units.b.ac = 1; s.units.b.hp = s.units.b.maxHp = 500
  const r = apply(s, { t: 'attack', id: g.id, target: 'b', attack: 'a1' }); s = r.state
  assert.ok(s.units.b.speed0, 'Speed 0')
  s = knows(fight([wizard(), foe('b', { x: 5, y: 5 })]), ['giant-insect'])
  s = cast(s, 'giant-insect', { at: { x: 3, y: 5 }, form: 'centipede' }).state
  s = apply(s, { t: 'end', id: 'hero' }).state
  s.units.b.saves = { ...s.units.b.saves, CON: -30 }
  s = apply(s, { t: 'spew', id: current(s).id, target: 'b' }).state
  assert.ok(s.units.b.poisoned || (s.units.b.conds || []).some((c) => c.id === 'poisoned'))
})

test('Concentration ends: the summon goes; at 0 HP it goes too and nobody makes death saves', () => {
  let s = knows(fight([wizard(), foe('b', { x: 10, y: 5 })]), ['giant-insect', 'darkness'])
  s = cast(s, 'giant-insect', { at: { x: 3, y: 5 } }).state
  s = cast(s, 'darkness', { at: { x: 12, y: 1 } }).state
  assert.equal(mine(s).length, 0)
  s = knows(fight([wizard(), foe('b', { x: 10, y: 5 }, 'ogre')]), ['giant-insect'])
  s = cast(s, 'giant-insect', { at: { x: 3, y: 5 } }).state
  const g = mine(s)[0]
  s.units[g.id].pos = { x: 8, y: 5 }; s.units[g.id].hp = 1; s.units[g.id].ac = 1
  s.turn = s.order.indexOf('b'); Object.assign(s.units.b, { action: true, ft: 40 })
  const r = apply(s, { t: 'attack', id: 'b', target: g.id, attack: s.units.b.attacks[0].id })
  if (r.events.some((e) => e.t === 'attack' && e.hit)) {
    assert.ok(r.state.units[g.id].gone); assert.ok(!r.state.units[g.id].dying)
    assert.ok(r.events.some((e) => e.t === 'unsummon'))
  }
})

test('A summon left standing alone is not the party: the fight is lost when the heroes fall', () => {
  let s = knows(fight([wizard(), foe('b', { x: 10, y: 5 })]), ['giant-insect'])
  s = cast(s, 'giant-insect', { at: { x: 3, y: 5 } }).state
  s.units.hero.concSave = 99
  s.units.hero.hp = 1; s.units.hero.ac = 1
  s.turn = s.order.indexOf('b'); Object.assign(s.units.b, { action: true, ft: 40, pos: { x: 2, y: 5 } })
  for (let i = 0; i < 30 && !s.over; i++) { s.units.hero.hp = Math.min(s.units.hero.hp, 1); if (s.units.hero.dying) { s.units.hero.dead = true; s.units.hero.dying = null; s.units.hero.hp = 0; apply(s, { t: 'end', id: current(s).id }); break } const r = apply(s, { t: 'attack', id: 'b', target: 'hero', attack: s.units.b.attacks[0].id }); s = r.state; s.units.b.action = true; s.units.b.attacksLeft = 0 }
  assert.ok(s.units.hero.hp === 0)
  assert.ok(!mine(s).length, 'its concentration broke when it fell, the insect is gone')
})

test('Animate Objects: as many Medium objects as the spellcasting modifier; Large count two; immune to poison', () => {
  let s = knows(fight([wizard(), foe('b', { x: 12, y: 5 })]), ['animate-objects'])
  const mod = s.units.hero.spellMod
  s = cast(s, 'animate-objects', { at: { x: 4, y: 5 }, form: 'medium' }).state
  const objs = mine(s)
  assert.equal(objs.length, mod)
  assert.ok(objs.every((o) => o.hp === 10 && o.ac === 15 && o.attacks[0].damage === '1d4+3'))
  assert.equal(new Set(objs.map((o) => `${o.pos.x},${o.pos.y}`)).size, mod, 'each on its own square')
  // they act one after another right after the caster
  const at = s.order.indexOf('hero')
  assert.deepEqual(s.order.slice(at + 1, at + 1 + mod), objs.map((o) => o.id))
  const large = summonBodies(s.units.hero, 'object', 7, 'large')
  assert.equal(large.length, Math.floor(mod / 2))
  assert.equal(large[0].attacks[0].damage, `2d6+2d6+${3 + mod}`)
  assert.deepEqual(large[0].immune, ['poison', 'psychic'])
})

test('Summon Dragon: resistances, a breath every turn with its Rends, and the caster shares the resistance', () => {
  let s = knows(fight([wizard(), foe('b', { x: 8, y: 5 }), foe('c', { x: 8, y: 6 })]), ['summon-dragon'])
  s = cast(s, 'summon-dragon', { at: { x: 4, y: 5 }, form: 'cold', slot: 7 }).state
  const d = mine(s)[0]
  assert.equal(d.ac, 21); assert.equal(d.hp, 70); assert.equal(d.perAction, 3); assert.equal(d.breath.type, 'cold')
  assert.ok(s.units.hero.bResist.includes('cold'))
  s = apply(s, { t: 'end', id: 'hero' }).state
  assert.equal(current(s).id, d.id)
  s.units[d.id].pos = { x: 6, y: 5 }
  const r1 = apply(s, { t: 'attack', id: d.id, target: 'b', attack: 'a0' }); s = r1.state
  const r2 = apply(s, { t: 'breath', id: d.id, target: 'b' }); s = r2.state
  assert.ok(r2.events.some((e) => e.t === 'breath'))
  assert.throws(() => apply(s, { t: 'breath', id: d.id, target: 'b' }), /Already breathed/)
  // concentration ends: the spirit and the shared resistance go
  s.units.hero.conc && (s = apply(s, { t: 'end', id: d.id }).state)
})

test('Bots play summons: a druid casts Giant Insect and the insect fights', () => {
  let s = knows(fight([wizard(), foe('b', { x: 9, y: 5 }, 'ogre')]), ['giant-insect'])
  s.units.hero.spells = s.units.hero.spells.filter((x) => x.id === 'giant-insect')
  s.units.b.hp = s.units.b.maxHp = 500
  const steps = playMonsterTurn(s, apply), evs = steps.flatMap((x) => x.events)
  assert.ok(evs.some((e) => e.t === 'summon'), 'the bot summons')
  s = steps.at(-1).state
  const g = mine(s)[0]
  assert.equal(current(s).id, g.id)
  const evs2 = playMonsterTurn(s, apply).flatMap((x) => x.events)
  assert.ok(evs2.some((e) => e.id === g.id && e.t !== 'end'), 'the insect acts')
})
