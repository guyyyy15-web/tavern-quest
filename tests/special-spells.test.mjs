// Spells with their own rules (step 4, 2026-12-02): casting again while concentrating, zones (Moonbeam, Spike
// Growth), Haste and its lethargy, Slow, Bane, Banishment, Polymorph, Dispel Magic, Revivify, smites, Ice Knife,
// Shillelagh and True Strike.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeBoard } from '../src/board-core.js'
import { newFight, apply, current, heroUnit, monsterUnit, useBestiary, canAttack } from '../src/rules-core.js'
import { monsterById } from '../src/content/monsters.js'
import { derive, newCharacter } from '../src/engine/engine.js'

useBestiary(monsterById)
const char = (o) => ({ ...newCharacter(), name: 'Caster', speciesId: 'human', scores: { STR: 14, DEX: 14, CON: 14, INT: 18, WIS: 18, CHA: 18 }, ...o })
const hero = (o, pos = { x: 1, y: 1 }, id = 'hero') => { const ch = char(o); return heroUnit({ id, name: ch.name, d: derive(ch), pos, ch }) }
const foe = (id, pos, kind = 'bandit') => { const m = monsterUnit(monsterById(kind), { id, pos }); m.hp = m.maxHp = 200; return m }
const fight = (units, first = 'hero') => { for (let seed = 1; seed < 800; seed++) { const s = newFight({ board: makeBoard({ kind: 'square', w: 12, h: 12 }), units, seed }); if (current(s).id === first) return s } throw new Error('no seed') }
const slots = (u) => Object.values(u.slotsBy).reduce((a, b) => a + b, 0)
/** End turns until it's `id`'s turn again. */
const toTurnOf = (s, id) => { s = apply(s, { t: 'end', id: current(s).id }).state; while (current(s).id !== id) s = apply(s, { t: 'end', id: current(s).id }).state; return s }
const cleric = (spells) => hero({ classId: 'cleric', level: 9, spells: { cantrips: ['sacred-flame'], prepared: spells } })
const wizard = (spells, o = {}) => hero({ classId: 'wizard', level: 9, spells: { cantrips: ['fire-bolt'], prepared: spells }, ...o })

test('Spiritual Weapon: a bonus action and a slot, then each turn a bonus action and no slot; no disadvantage from a foe next to you', () => {
  let s = fight([cleric(['spiritual-weapon']), foe('b', { x: 5, y: 1 }), foe('c', { x: 2, y: 1 })])
  const n = slots(s.units.hero)
  s = apply(s, { t: 'cast', id: 'hero', spell: 'spiritual-weapon', target: 'b' }).state
  assert.equal(slots(s.units.hero), n - 1); assert.equal(s.units.hero.bonus, false); assert.equal(s.units.hero.conc, 'spiritual-weapon')
  const att = s.log.filter((e) => e.t === 'attack').pop()
  assert.notEqual(att.mode, 'dis', 'the weapon attacks, not the cleric next to a foe')
  s = toTurnOf(s, 'hero')
  s = apply(s, { t: 'cast', id: 'hero', spell: 'spiritual-weapon', target: 'b' }).state
  assert.equal(slots(s.units.hero), n - 1, 'no new slot'); assert.equal(s.units.hero.bonus, false); assert.equal(s.units.hero.action, true)
})

test('Moonbeam: hurts where it appears and those ending a turn in it; moved with an action; gone with concentration', () => {
  let s = fight([cleric(['moonbeam', 'bless']), foe('b', { x: 6, y: 6 })])
  s.units.b.saves = { ...s.units.b.saves, CON: -30 }
  const hp = s.units.b.hp
  let r = apply(s, { t: 'cast', id: 'hero', spell: 'moonbeam', at: { x: 6, y: 6 } })
  assert.ok(r.state.zones.length === 1 && r.state.units.b.hp < hp, 'hit where it appears')
  s = r.state
  // the bandit ends its turn in the beam
  while (current(s).id !== 'b') s = apply(s, { t: 'end', id: current(s).id }).state
  const hp2 = s.units.b.hp
  s.units.b.ft = 0
  r = apply(s, { t: 'end', id: 'b' })
  assert.ok(r.events.some((e) => e.t === 'save' && e.id === 'b' && e.spell === 'Moonbeam'), 'ends its turn in it: a save')
  s = r.state
  if (s.units.b.hp > 0) assert.ok(s.units.b.hp < hp2)
  while (current(s).id !== 'hero') s = apply(s, { t: 'end', id: current(s).id }).state
  const n = slots(s.units.hero)
  s = apply(s, { t: 'cast', id: 'hero', spell: 'moonbeam', at: { x: 3, y: 6 } }).state
  assert.deepEqual(s.zones[0].at, { x: 3, y: 6 }); assert.equal(slots(s.units.hero), n, 'moving it takes no slot')
  s.units.hero.action = true; s.units.hero.slotUsed = false
  s = apply(s, { t: 'cast', id: 'hero', spell: 'bless' }).state
  assert.equal(s.zones.length, 0, 'a new concentration spell ends it')
})

test('Spike Growth: 2d4 for every square walked in it', () => {
  let s = fight([hero({ classId: 'druid', level: 5, spells: { cantrips: [], prepared: ['spike-growth'] } }), foe('b', { x: 8, y: 2 })])
  s = apply(s, { t: 'cast', id: 'hero', spell: 'spike-growth', at: { x: 6, y: 2 } }).state
  while (current(s).id !== 'b') s = apply(s, { t: 'end', id: current(s).id }).state
  const hp = s.units.b.hp
  const r = apply(s, { t: 'move', id: 'b', to: { x: 6, y: 2 } })
  const hits = r.events.filter((e) => e.t === 'spikes')
  assert.ok(hits.length >= 2, `spikes: ${hits.length}`)
  assert.equal(r.state.units.b.hp, Math.max(0, hp - hits.reduce((n, e) => n + e.damage, 0)))
})

test('Haste: +2 AC, double speed, one more attack; when it ends, a lost turn', () => {
  let s = fight([wizard(['haste', 'bless']), hero({ classId: 'fighter', level: 3, name: 'F' }, { x: 2, y: 1 }, 'f'), foe('b', { x: 9, y: 9 })])
  const ac = s.units.f.ac
  s = apply(s, { t: 'cast', id: 'hero', spell: 'haste', target: 'f' }).state
  assert.equal(s.units.f.ac, ac + 2)
  s = toTurnOf(s, 'f')
  assert.equal(s.units.f.ft, s.units.f.speed * 2); assert.equal(s.units.f.extraAttack, 1)
  { // the Attack action, then Haste's one more attack, then no more
    const h = structuredClone(s); h.units.b.pos = { x: 3, y: 1 }; const a1 = h.units.f.attacks.find((x) => x.melee)
    let r = apply(h, { t: 'attack', id: 'f', target: 'b', attack: a1.id }); r = apply(r.state, { t: 'attack', id: 'f', target: 'b', attack: a1.id })
    assert.equal(r.state.units.f.extraAttack, 0); assert.throws(() => apply(r.state, { t: 'attack', id: 'f', target: 'b', attack: a1.id }), /Action already used/)
  }
  s = toTurnOf(s, 'hero')
  s = apply(s, { t: 'cast', id: 'hero', spell: 'bless' }).state // concentration moves on: Haste ends
  assert.equal(s.units.f.ac, ac); assert.equal(s.units.f.lethargic, true)
  s = toTurnOf(s, 'f')
  assert.equal(s.units.f.action, false); assert.equal(s.units.f.ft, 0)
})

test('Slow: −2 AC, half speed, no reactions; Bane takes 1d4 off saves', () => {
  let s = fight([wizard(['slow']), foe('b', { x: 6, y: 6 })])
  s.units.b.saves = { ...s.units.b.saves, WIS: -30 }
  const ac = s.units.b.ac
  s = apply(s, { t: 'cast', id: 'hero', spell: 'slow', at: { x: 6, y: 6 } }).state
  assert.equal(s.units.b.slow, true); assert.equal(s.units.b.ac, ac - 2)
  while (current(s).id !== 'b') s = apply(s, { t: 'end', id: current(s).id }).state
  assert.equal(s.units.b.ft, Math.floor(s.units.b.speed / 2 / 5) * 5); assert.equal(s.units.b.reaction, false)
  let t = fight([cleric(['bane']), foe('b', { x: 4, y: 1 })])
  t.units.b.saves = { ...t.units.b.saves, CHA: -30 }
  t = apply(t, { t: 'cast', id: 'hero', spell: 'bane', target: 'b' }).state
  assert.equal(t.units.b.baned, true)
})

test('Banishment: gone while you concentrate (the fight goes on), back when it ends', () => {
  let s = fight([cleric(['banishment', 'bless']), foe('b', { x: 4, y: 1 })])
  s.units.b.saves = { ...s.units.b.saves, CHA: -30 }
  s = apply(s, { t: 'cast', id: 'hero', spell: 'banishment', target: 'b' }).state
  assert.equal(s.units.b.gone, true); assert.ok(!s.over, 'not a win: it comes back')
  s = toTurnOf(s, 'hero')
  s = apply(s, { t: 'cast', id: 'hero', spell: 'bless' }).state
  assert.equal(s.units.b.gone, false); assert.ok(s.units.b.pos)
})

test('Polymorph: a frog with temporary HP; back to itself when they are gone', () => {
  let s = fight([wizard(['polymorph']), foe('b', { x: 2, y: 1 })])
  s.units.b.saves = { ...s.units.b.saves, WIS: -30 }
  const ac = s.units.b.ac
  s = apply(s, { t: 'cast', id: 'hero', spell: 'polymorph', target: 'b' }).state
  assert.equal(s.units.b.shape.form, 'frog'); assert.ok(s.units.b.temp > 0); assert.notEqual(s.units.b.ac, ac)
  s.units.hero.action = true; s.units.b.ac = -10
  s = apply(s, { t: 'attack', id: 'hero', target: 'b', attack: s.units.hero.attacks[0].id, faces: [15, 4, 4] }).state
  assert.ok(!s.units.b.shape, 'the frog is gone'); assert.equal(s.units.b.ac, ac)
})

test('Dispel Magic ends spells on a creature; Revivify brings a fallen friend back', () => {
  let s = fight([cleric(['hold-person', 'dispel-magic', 'revivify']), foe('b', { x: 4, y: 1 }), hero({ classId: 'fighter', level: 3, name: 'F' }, { x: 2, y: 1 }, 'f')])
  s.units.b.saves = { ...s.units.b.saves, WIS: -30 }
  s = apply(s, { t: 'cast', id: 'hero', spell: 'hold-person', target: 'b' }).state
  s = toTurnOf(s, 'hero')
  s = apply(s, { t: 'cast', id: 'hero', spell: 'dispel-magic', target: 'b' }).state
  assert.ok(!s.units.b.paralyzed)
  s = toTurnOf(s, 'hero')
  s.units.f.hp = 0
  assert.throws(() => apply(s, { t: 'cast', id: 'hero', spell: 'revivify', target: 'hero' }), /fallen/)
  s = apply(s, { t: 'cast', id: 'hero', spell: 'revivify', target: 'f' }).state
  assert.equal(s.units.f.hp, 1)
})

test('smites ride the next melee weapon hit; Ice Knife bursts hit or miss; Shillelagh and True Strike use the spellcasting ability', () => {
  let s = fight([hero({ classId: 'paladin', level: 5, spells: { cantrips: [], prepared: ['ensnaring-strike', 'searing-smite'] } }), foe('b', { x: 2, y: 1 })])
  s.units.b.saves = { ...s.units.b.saves, STR: -30 }
  s = apply(s, { t: 'cast', id: 'hero', spell: 'ensnaring-strike' }).state
  assert.ok(s.units.hero.smiteSpell)
  s.units.b.ac = -10
  const melee = s.units.hero.attacks.find((a) => a.melee && a.weapon)
  s = apply(s, { t: 'attack', id: 'hero', target: 'b', attack: melee.id, faces: [15, 3, 3, 3, 3] }).state
  assert.ok(s.units.b.restrained?.spell === 'ensnaring-strike', 'Restrained by vines'); assert.ok(!s.units.hero.smiteSpell)
  let k = fight([wizard(['ice-knife']), foe('b', { x: 5, y: 1 }), foe('c', { x: 6, y: 1 })])
  k.units.b.saves = { ...k.units.b.saves, DEX: -30 }; k.units.c.saves = { ...k.units.c.saves, DEX: -30 }
  const r = apply(k, { t: 'cast', id: 'hero', spell: 'ice-knife', target: 'b' })
  assert.deepEqual(r.events.filter((e) => e.t === 'save' && e.spell === 'Ice Knife').map((e) => e.id).sort(), ['b', 'c'])
  let d = fight([hero({ classId: 'druid', level: 5, equipment: { weapons: ['quarterstaff'] }, spells: { cantrips: ['shillelagh'], prepared: [] } }), foe('b', { x: 2, y: 1 })])
  d = apply(d, { t: 'cast', id: 'hero', spell: 'shillelagh' }).state
  const q = d.units.hero.attacks.find((a) => a.id === 'quarterstaff')
  assert.equal(q.toHit, d.units.hero.spellAttack); assert.match(q.damage, /^1d10\+/)
  let w = fight([hero({ classId: 'warlock', level: 5, equipment: { weapons: ['dagger'] }, spells: { cantrips: ['true-strike'], prepared: [] } }), foe('b', { x: 2, y: 1 })])
  const tr = apply(w, { t: 'cast', id: 'hero', spell: 'true-strike', target: 'b' })
  const e = tr.events.find((x) => x.t === 'attack')
  assert.equal(e.toHit, w.units.hero.spellAttack); assert.match(e.attack, /True Strike/)
})
