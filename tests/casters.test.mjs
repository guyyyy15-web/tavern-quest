// Enemy casters and Counterspell (step 6 of docs/plan-solo-spells-2026-12-03.md, 2026-12-04): SRD casters carry their
// spells (n a fight, at will, Divine Aid's pool), the computer casts them, Protective Magic counters and shields, heroes
// counter (a level 3 slot, the slot of the countered spell kept) and rebuke.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeBoard } from '../src/board-core.js'
import { newFight, apply, current, heroUnit, monsterUnit, useBestiary, BOARD_SPELLS } from '../src/rules-core.js'
import { nextIntent } from '../src/monster-ai.js'
import { monsterById } from '../src/content/monsters.js'
import { derive, newCharacter } from '../src/engine/engine.js'

useBestiary(monsterById)
const char = (o) => ({ ...newCharacter(), name: 'Hero', speciesId: 'human', scores: { STR: 10, DEX: 14, CON: 14, INT: 18, WIS: 14, CHA: 16 }, ...o })
const hero = (id, pos, o = {}) => { const ch = char({ classId: 'wizard', level: 7, spells: { cantrips: ['fire-bolt'], prepared: ['counterspell', 'fireball', 'shield'] }, ...o }); return heroUnit({ id, name: id, d: derive(ch), pos, ch }) }
const mon = (id, pos, kind) => monsterUnit(monsterById(kind), { id, pos })
const fight = (units, first) => { for (let seed = 1; seed < 900; seed++) { const s = newFight({ board: makeBoard({ kind: 'square', w: 14, h: 12 }), units, seed }); if (current(s).id === first) return s } throw new Error('no seed') }
const saves = (u, n) => { u.saves = { STR: n, DEX: n, CON: n, INT: n, WIS: n, CHA: n }; return u }

test('a mage carries its SRD spells: Fireball 2, Cone of Cold 1, Misty Step 3 (bonus), Protective Magic 3', () => {
  const m = mon('m', { x: 1, y: 1 }, 'mage')
  const by = Object.fromEntries(m.spells.map((x) => [x.id, x]))
  assert.equal(by.fireball.uses, 2); assert.equal(by['cone-of-cold'].uses, 1); assert.equal(by['misty-step'].time, 'bonus')
  assert.equal(m.spellDC, 14); assert.equal(m.protect.left, 3)
  const p = mon('p', { x: 1, y: 1 }, 'priest')
  assert.equal(p.pools.aid, 3); assert.ok(p.spells.some((x) => x.id === 'healing-word' && x.share === 'aid' && x.time === 'bonus'))
  assert.ok(!mon('g', { x: 1, y: 1 }, 'goblin-warrior').spells, 'a goblin casts nothing')
})

test('the computer mage drops a Fireball (or a Cone of Cold) on two heroes standing together; a use is spent, no slot', () => {
  let s = fight([hero('a', { x: 2, y: 5 }, { spells: { cantrips: [], prepared: [] } }), hero('b', { x: 3, y: 5 }, { spells: { cantrips: [], prepared: [] } }), mon('m', { x: 10, y: 5 }, 'mage')], 'm')
  const i = nextIntent(s)
  assert.equal(i.t, 'cast'); assert.ok(['fireball', 'cone-of-cold'].includes(i.spell), i.spell)
  const r = apply(s, i)
  assert.ok(r.events.some((e) => e.t === 'area' && e.spell === i.spell))
  const sp = r.state.units.m.spells.find((x) => x.id === i.spell)
  assert.equal(sp.uses, i.spell === 'fireball' ? 1 : 0)
})

test("Counterspell: the hero's reaction stops the mage's Fireball (a failed CON save); the mage keeps its use", () => {
  let s = fight([hero('a', { x: 2, y: 5 }), hero('b', { x: 3, y: 5 }, { spells: { cantrips: [], prepared: [] } }), mon('m', { x: 10, y: 5 }, 'mage')], 'm')
  saves(s.units.m, -30)
  const slots3 = s.units.a.slotsBy[3]
  const r = apply(s, { t: 'cast', id: 'm', spell: 'fireball', at: { x: 3, y: 5 } })
  assert.ok(r.events.some((e) => e.t === 'counter' && e.id === 'a' && !e.saved))
  assert.ok(!r.events.some((e) => e.t === 'area'))
  assert.equal(r.state.units.a.slotsBy[3], slots3 - 1); assert.equal(r.state.units.a.reaction, false)
  assert.equal(r.state.units.m.spells.find((x) => x.id === 'fireball').uses, 2)
  assert.equal(r.state.units.m.action, false)
})

test("the mage's Protective Magic counters a hero's Fireball; the hero keeps the slot", () => {
  let s = fight([hero('a', { x: 2, y: 5 }), mon('m', { x: 8, y: 5 }, 'mage'), mon('n', { x: 9, y: 5 }, 'bandit')], 'a')
  saves(s.units.a, -30)
  const before = { ...s.units.a.slotsBy }
  const r = apply(s, { t: 'cast', id: 'a', spell: 'fireball', at: { x: 8, y: 5 } })
  assert.ok(r.events.some((e) => e.t === 'counter' && e.id === 'm'))
  assert.equal(r.state.units.m.protect.left, 2)
  assert.deepEqual(r.state.units.a.slotsBy, before, 'no slot spent')
})

test("Protective Magic's Shield turns a hit into a miss", () => {
  let s = fight([hero('a', { x: 7, y: 5 }), mon('m', { x: 8, y: 5 }, 'mage')], 'a')
  s.units.a.attacks.push({ id: 'pin', name: 'Pin', toHit: s.units.m.ac - 1, damage: '1', type: 'piercing', weapon: true, melee: true, reach: 5 })
  const r = apply(s, { t: 'attack', id: 'a', target: 'm', attack: 'pin', faces: [3, 1] })
  assert.ok(r.events.some((e) => e.t === 'reaction' && e.kind === 'shield' && e.id === 'm'))
  assert.equal(r.state.units.m.protect.left, 2)
  assert.ok(!r.events.find((e) => e.t === 'attack').hit)
})

test('Hellish Rebuke: hurt by a foe, the warlock burns it back', () => {
  const ch = char({ classId: 'warlock', level: 5, spells: { cantrips: ['eldritch-blast'], prepared: ['hellish-rebuke'] } })
  const w = heroUnit({ id: 'w', name: 'Warlock', d: derive(ch), pos: { x: 3, y: 5 }, ch })
  let s = fight([w, mon('o', { x: 4, y: 5 }, 'ogre')], 'o')
  s.units.w.hp = s.units.w.maxHp = 200; s.units.w.ac = 1
  saves(s.units.o, -30)
  const r = apply(s, { t: 'attack', id: 'o', target: 'w', attack: s.units.o.attacks[0].id })
  assert.ok(r.events.some((e) => e.t === 'reaction' && e.kind === 'rebuke'))
  assert.ok(r.events.some((e) => e.t === 'save' && e.spell === 'Hellish Rebuke' && e.damage > 0))
})

test('a cultist fanatic holds the strongest hero; a priest heals a hurt friend with Divine Aid', () => {
  let s = fight([hero('a', { x: 2, y: 5 }, { spells: { cantrips: [], prepared: [] } }), mon('c', { x: 6, y: 5 }, 'cultist-fanatic')], 'c')
  const i = nextIntent(s)
  assert.equal(i.t, 'cast'); assert.ok(['hold-person', 'command', 'spiritual-weapon'].includes(i.spell), i.spell)
  let p = fight([hero('a', { x: 1, y: 1 }, { spells: { cantrips: [], prepared: [] } }), mon('p', { x: 8, y: 8 }, 'priest'), mon('b', { x: 9, y: 8 }, 'bandit')], 'p')
  p.units.b.hp = 1
  const j = nextIntent(p)
  assert.equal(j.spell, 'healing-word')
  const r = apply(p, j)
  assert.equal(r.state.units.p.pools.aid, 2)
  assert.ok(r.state.units.b.hp > 1)
})

test('a mage next to a hero slips away with Misty Step', () => {
  let s = fight([hero('a', { x: 6, y: 5 }, { spells: { cantrips: [], prepared: [] } }), mon('m', { x: 7, y: 5 }, 'mage')], 'm')
  const i = nextIntent(s)
  assert.equal(i.spell, 'misty-step')
  const r = apply(s, i)
  assert.ok(r.events.some((e) => e.t === 'teleport'))
  assert.ok(Math.max(Math.abs(r.state.units.m.pos.x - 6), Math.abs(r.state.units.m.pos.y - 5)) > 1)
})

test('Globe of Invulnerability keeps a low spell out', () => {
  let s = fight([hero('a', { x: 2, y: 5 }), mon('m', { x: 8, y: 5 }, 'mage')], 'm')
  s.units.a.globe = 5
  const r = apply(s, { t: 'cast', id: 'm', spell: 'fireball', at: { x: 2, y: 5 } })
  assert.ok(!r.events.some((e) => e.t === 'save' && e.id === 'a'))
})
