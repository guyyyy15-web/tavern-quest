// Every fight spell on the board (2026-12-02): which spells are for fights, "DM decides" casting, higher slots.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeBoard } from '../src/board-core.js'
import { newFight, apply, current, heroUnit, monsterUnit, upcast, BOARD_SPELLS, useBestiary } from '../src/rules-core.js'
import { monsterById } from '../src/content/monsters.js'
import { derive, newCharacter } from '../src/engine/engine.js'
import { SPELLS } from '../src/content/spells.js'
import { isFightSpell, dmSpell, rangeFt, upcastOf, castTime } from '../src/content/spell-board.js'

useBestiary(monsterById)
const byId = (id) => SPELLS.find((s) => s.id === id)
const board = () => makeBoard({ kind: 'square', w: 10, h: 10 })
const char = (o) => ({ ...newCharacter(), name: o.name || 'Hero', speciesId: 'human', scores: { STR: 10, DEX: 14, CON: 14, INT: 16, WIS: 16, CHA: 14 }, ...o })
const unit = (o, at, id = 'hero') => { const ch = char(o); return heroUnit({ id, name: ch.name, d: derive(ch), pos: at, ch }) }
const foe = (id, at, kind = 'goblin-warrior') => monsterUnit(monsterById(kind), { id, pos: at })
const fight = (units, first = 'hero') => { for (let seed = 1; seed < 500; seed++) { const s = newFight({ board: board(), units, seed }); if (current(s).id === first) return s } throw new Error('no seed') }

test('the catalog: fight spells in, Light and friends out', () => {
  for (const id of ['light', 'mending', 'detect-magic', 'comprehend-languages', 'prayer-of-healing', 'zone-of-truth', 'guidance', 'identify', 'alarm'])
    assert.equal(isFightSpell(byId(id)), false, `${id} is not for fights`)
  for (const id of ['hold-person', 'misty-step', 'counterspell', 'shield-of-faith', 'spiritual-weapon', 'fireball', 'bless', 'healing-word', 'banishment', 'mirror-image'])
    assert.equal(isFightSpell(byId(id)), true, `${id} is for fights`)
  const n = SPELLS.filter(isFightSpell).length
  assert.ok(n >= 170 && n <= 230, `fight spells: ${n}`)
  // every spell the board plays fully is also a fight spell in the catalog
  for (const id of Object.keys(BOARD_SPELLS)) assert.ok(isFightSpell(byId(id)), `${id}`)
})

test('every fight spell becomes something the board can cast', () => {
  for (const s of SPELLS.filter(isFightSpell)) {
    const b = dmSpell(s)
    assert.ok(['action', 'bonus', 'reaction'].includes(b.time), s.id)
    assert.ok(Number.isFinite(b.range) && b.range >= 0, `${s.id} range ${s.range}`)
    assert.ok(b.level >= 0 && b.level <= 9)
  }
  assert.equal(rangeFt('Touch'), 5); assert.equal(rangeFt('Self (15-foot cone)'), 0); assert.equal(rangeFt('150 feet'), 150); assert.equal(rangeFt('1 mile'), 5280)
  assert.equal(castTime(byId('counterspell')), 'reaction'); assert.equal(castTime(byId('misty-step')), 'bonus')
  assert.deepEqual(upcastOf(byId('fireball')), { dice: '1d6' }); assert.deepEqual(upcastOf(byId('magic-missile')), { darts: 1 }); assert.deepEqual(upcastOf(byId('bless')), { targets: 1 })
})

test('a cleric 5 sees every fight spell she prepared, not Light', () => {
  const u = unit({ classId: 'cleric', level: 5, spells: { cantrips: ['light', 'sacred-flame', 'guidance'], prepared: ['bless', 'hold-person', 'spiritual-weapon', 'prayer-of-healing', 'spirit-guardians', 'calm-emotions'] } }, { x: 1, y: 1 })
  const ids = u.spells.map((x) => x.id)
  for (const id of ['sacred-flame', 'bless', 'hold-person', 'spiritual-weapon', 'spirit-guardians']) assert.ok(ids.includes(id), `${id} in ${ids}`)
  for (const id of ['light', 'guidance', 'prayer-of-healing']) assert.ok(!ids.includes(id), `${id} not on the board`)
  assert.equal(u.spells.find((x) => x.id === 'calm-emotions').kind, 'area', 'Calm Emotions is played by the board (step 5)')
  assert.equal(u.spells.find((x) => x.id === 'hold-person').kind, 'save', 'Hold Person is played by the board (step 3)')
  assert.equal(u.spells.find((x) => x.id === 'bless').kind, 'bless')
})

test('DM decides: the spell takes the action, a slot and concentration, and goes to the log', () => {
  // no spell is DM decides since step 7; the path stays (a book's spell, a DM's own): Giant Insect stands in for one
  const druid = (at) => unit({ classId: 'druid', level: 7, spells: { cantrips: ['produce-flame'], prepared: ['giant-insect', 'healing-word', 'entangle'] } }, at)
  const asDm = (st) => { const gi = st.units.hero.spells.find((x) => x.id === 'giant-insect'); gi.kind = 'dm'; delete gi.summon; return st }
  let s = asDm(fight([druid({ x: 1, y: 1 }), foe('g', { x: 4, y: 1 })]))
  const before = { ...s.units.hero.slotsBy }
  assert.throws(() => apply(s, { t: 'cast', id: 'hero', spell: 'giant-insect', target: 'g', slot: 2 }), /level or higher/)
  const r = apply(s, { t: 'cast', id: 'hero', spell: 'giant-insect', target: 'g' })
  const u = r.state.units.hero
  assert.equal(u.action, false); assert.equal(u.conc, 'giant-insect'); assert.equal(u.slotsBy[4], before[4] - 1)
  const e = r.events.find((x) => x.t === 'cast')
  assert.equal(e.dm, true); assert.equal(e.target, 'g'); assert.equal(e.slot, 4)
  // one spell slot a turn (2024), even for a bonus-action spell
  r.state.units.hero.hp -= 3
  assert.throws(() => apply(r.state, { t: 'cast', id: 'hero', spell: 'healing-word', target: 'hero' }), /One spell slot a turn/)
  // a new concentration spell ends the old one (next turn: Entangle)
  s = r.state; s.units.hero.action = true; s.units.hero.slotUsed = false
  const r2 = apply(s, { t: 'cast', id: 'hero', spell: 'entangle', at: { x: 4, y: 1 } })
  assert.ok(r2.events.some((x) => x.t === 'conc-end' && x.spell === 'giant-insect'))
  // out of range: 60 ft reaches 45 ft
  const far = asDm(fight([druid({ x: 0, y: 0 }), foe('g', { x: 9, y: 9 })]))
  far.units.g.pos = { x: 9, y: 9 }
  assert.doesNotThrow(() => apply(far, { t: 'cast', id: 'hero', spell: 'giant-insect', target: 'g' }))
})

test('reaction spells are listed but cast when they happen', () => {
  const s = fight([unit({ classId: 'wizard', level: 5, spells: { cantrips: ['fire-bolt'], prepared: ['counterspell', 'fireball'] } }, { x: 1, y: 1 }), foe('g', { x: 4, y: 1 })])
  assert.ok(s.units.hero.spells.some((x) => x.id === 'counterspell' && x.time === 'reaction'))
  assert.throws(() => apply(s, { t: 'cast', id: 'hero', spell: 'counterspell' }), /reaction spell/)
})

test('higher slots: more dice, darts and targets, and that slot is spent', () => {
  assert.equal(upcast({ level: 1, dice: '3d6', up: { dice: '1d6' } }, 3).dice, '5d6')
  assert.equal(upcast({ level: 1, dice: '2d8', up: { dice: '2d8' } }, 2).dice, '4d8')
  assert.equal(upcast({ level: 1, dice: '1d4+1', darts: 3, up: { darts: 1 } }, 3).darts, 5)
  assert.equal(upcast({ level: 1, targets: 3, up: { targets: 1 } }, 2).targets, 4)
  assert.equal(upcast({ level: 3, dice: '8d6', up: { dice: '1d6' } }, 3).dice, '8d6')
  const s = fight([unit({ classId: 'wizard', level: 5, spells: { cantrips: ['fire-bolt'], prepared: ['burning-hands', 'magic-missile'] } }, { x: 1, y: 1 }), foe('g', { x: 2, y: 1 })])
  const L3 = s.units.hero.slotsBy[3]
  const r = apply(s, { t: 'cast', id: 'hero', spell: 'burning-hands', at: { x: 2, y: 1 }, slot: 3 })
  assert.equal(r.state.units.hero.slotsBy[3], L3 - 1); assert.equal(r.state.units.hero.slotsBy[1], s.units.hero.slotsBy[1])
  const mm = apply(s, { t: 'cast', id: 'hero', spell: 'magic-missile', target: 'g', slot: 2 })
  assert.equal(mm.events.filter((x) => x.t === 'auto').reduce((n, x) => n + x.darts, 0), 4, 'four darts from a level 2 slot')
  const empty = structuredClone(s); empty.units.hero.slotsBy[2] = 0
  assert.throws(() => apply(empty, { t: 'cast', id: 'hero', spell: 'magic-missile', target: 'g', slot: 2 }), /No level 2 slot/)
})

test("a feat's free cast needs no slot and doesn't count as the turn's slot", () => {
  const s = fight([unit({ classId: 'fighter', level: 3 }, { x: 1, y: 1 }), foe('g', { x: 6, y: 6 })])
  s.units.hero.spells = [{ ...dmSpell(byId('misty-step')), feat: 'Fey Touched', uses: 1 }]
  const r = apply(s, { t: 'cast', id: 'hero', spell: 'misty-step' })
  assert.equal(r.state.units.hero.spells[0].uses, 0); assert.equal(r.state.units.hero.bonus, false)
  assert.ok(r.events.find((x) => x.t === 'cast').free)
  const again = structuredClone(r.state); again.units.hero.bonus = true
  assert.throws(() => apply(again, { t: 'cast', id: 'hero', spell: 'misty-step' }), /No spell slots left/)
})
