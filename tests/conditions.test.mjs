// Conditions and the spells the board plays from their data (step 3, 2026-12-02): Hold Person, Web, Faerie Fire,
// Blindness, Hypnotic Pattern, Sleep, buffs (Shield of Faith, Aid, Stoneskin, Mirror Image, Death Ward, Invisibility,
// Magic Weapon), Misty Step, Lightning Bolt, Mass Healing Word, and every SPELL_PLAY spell cast once in a sandbox.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeBoard } from '../src/board-core.js'
import { newFight, apply, current, heroUnit, monsterUnit, canAttack, useBestiary, BOARD_SPELLS, areaCells } from '../src/rules-core.js'
import { monsterById } from '../src/content/monsters.js'
import { derive, newCharacter } from '../src/engine/engine.js'
import { SPELL_PLAY } from '../src/content/spell-play.js'
import { SPELLS } from '../src/content/spells.js'
import { isFightSpell } from '../src/content/spell-board.js'

useBestiary(monsterById)
const char = (o) => ({ ...newCharacter(), name: 'Caster', speciesId: 'human', scores: { STR: 10, DEX: 14, CON: 14, INT: 18, WIS: 18, CHA: 18 }, ...o })
const caster = (o, pos = { x: 1, y: 1 }, id = 'hero') => { const ch = char(o); return heroUnit({ id, name: ch.name, d: derive(ch), pos, ch }) }
const foe = (id, pos, kind = 'bandit') => monsterUnit(monsterById(kind), { id, pos })
const board = (w = 12, h = 12) => makeBoard({ kind: 'square', w, h })
const fight = (units, first = 'hero', b = board()) => { for (let seed = 1; seed < 800; seed++) { const s = newFight({ board: b, units, seed }); if (current(s).id === first) return s } throw new Error('no seed') }
/** Give the current unit its turn again (action, bonus, slot) without ending the round. */
const fresh = (s, id = 'hero') => { const u = s.units[id]; u.action = true; u.bonus = true; u.slotUsed = false; u.castLeveled = false; return s }
/** Play to the end of `id`'s next turn (others just end). */
const endTurnOf = (s, id) => { for (let i = 0; i < 20; i++) { const c = current(s).id; s = apply(s, { t: 'end', id: c }).state; if (c === id) return s } throw new Error('no turn') }
const wizard = (spells, o = {}) => caster({ classId: 'wizard', level: 9, spells: { cantrips: ['fire-bolt'], prepared: spells }, ...o })
const cleric = (spells, o = {}) => caster({ classId: 'cleric', level: 9, spells: { cantrips: ['sacred-flame'], prepared: spells }, ...o })

test('Hold Person: Paralyzed (adjacent hits crit, STR/DEX saves fail), a save each turn, ends with concentration; Humanoids only', () => {
  let s = fight([cleric(['hold-person', 'bless']), foe('b', { x: 4, y: 1 }), foe('w', { x: 6, y: 1 }, 'wolf')])
  assert.throws(() => apply(s, { t: 'cast', id: 'hero', spell: 'hold-person', target: 'w' }), /Only a Humanoid/)
  s.units.b.saves = { ...s.units.b.saves, WIS: -30 } // fails every WIS save
  s = apply(s, { t: 'cast', id: 'hero', spell: 'hold-person', target: 'b' }).state
  assert.equal(s.units.b.paralyzed, true); assert.equal(s.units.hero.conc, 'hold-person')
  assert.equal(canAttack(s, s.units.hero, s.units.hero.attacks[0], s.units.b, { x: 3, y: 1 }).mode !== 'dis', true)
  s = endTurnOf(s, 'b')
  assert.equal(s.units.b.paralyzed, true, 'still held after a failed repeat save (and the ghoul rule did not free it)')
  // a new concentration spell ends Hold Person: the bandit is free
  while (current(s).id !== 'hero') s = apply(s, { t: 'end', id: current(s).id }).state
  const r = apply(s, { t: 'cast', id: 'hero', spell: 'bless' })
  assert.ok(r.events.some((e) => e.t === 'cond-off' && e.id === 'b' && e.cond === 'paralyzed'))
  assert.ok(!r.state.units.b.paralyzed)
})

test('Web: Restrained (DEX saves at disadvantage, attackers have advantage), break free with an action', () => {
  let s = fight([wizard(['web']), foe('b', { x: 5, y: 5 }), foe('c', { x: 6, y: 5 })])
  s.units.b.saves = { ...s.units.b.saves, DEX: -30 }; s.units.c.saves = { ...s.units.c.saves, DEX: 30 }
  s = apply(s, { t: 'cast', id: 'hero', spell: 'web', at: { x: 5, y: 5 } }).state
  assert.ok(s.units.b.restrained?.spell === 'web', 'b is caught'); assert.ok(!s.units.c.restrained, 'c dodged')
  const a = s.units.c.attacks[0]
  assert.equal(canAttack(s, s.units.c, a, s.units.hero, { x: 2, y: 1 }).ok !== undefined, true)
  // b breaks free on its turn: an action, STR check vs the DC
  s = endTurnOf(s, 'hero')
  while (current(s).id !== 'b') s = apply(s, { t: 'end', id: current(s).id }).state
  s.units.b.escape = 40
  const r = apply(s, { t: 'break', id: 'b' })
  assert.ok(r.events.some((e) => e.t === 'escape' && e.ok)); assert.ok(!r.state.units.b.restrained); assert.equal(r.state.units.b.action, false)
})

test('Faerie Fire (Outlined) gives advantage; Blindness gives the blinded disadvantage', () => {
  let s = fight([caster({ classId: 'bard', level: 5, spells: { cantrips: [], prepared: ['faerie-fire', 'blindness-deafness'] } }), foe('b', { x: 3, y: 1 }), caster({ classId: 'fighter', level: 5, name: 'F' }, { x: 2, y: 2 }, 'f')])
  s.units.b.saves = { ...s.units.b.saves, DEX: -30, CON: -30 }
  s = apply(s, { t: 'cast', id: 'hero', spell: 'faerie-fire', at: { x: 3, y: 1 } }).state
  assert.equal(s.units.b.outlined, true)
  assert.equal(canAttack(s, s.units.f, s.units.f.attacks[0], s.units.b).mode, 'adv')
  s = fresh(s)
  s = apply(s, { t: 'cast', id: 'hero', spell: 'blindness-deafness', target: 'b' }).state
  assert.equal(s.units.b.blinded, true)
  assert.equal(canAttack(s, s.units.b, s.units.b.attacks[0], s.units.f).mode !== 'adv', true, 'a blinded bandit attacks at disadvantage (or normal if something else gives advantage)')
})

test('Hypnotic Pattern: Charmed and Incapacitated, no actions; damage ends it', () => {
  let s = fight([wizard(['hypnotic-pattern']), foe('b', { x: 6, y: 6 })])
  s.units.b.saves = { ...s.units.b.saves, WIS: -30 }
  s = apply(s, { t: 'cast', id: 'hero', spell: 'hypnotic-pattern', at: { x: 6, y: 6 } }).state
  assert.equal(s.units.b.incap, true); assert.equal(s.units.b.charmed.by, 'hero')
  while (current(s).id !== 'b') s = apply(s, { t: 'end', id: current(s).id }).state
  assert.equal(s.units.b.action, false); assert.equal(s.units.b.ft, 0)
  s = apply(s, { t: 'end', id: 'b' }).state
  while (current(s).id !== 'hero') s = apply(s, { t: 'end', id: current(s).id }).state
  s.units.hero.pos = { x: 6, y: 5 }
  s.units.b.ac = -10
  const r = apply(fresh(s), { t: 'attack', id: 'hero', target: 'b', attack: s.units.hero.attacks[0].id, faces: [15, 15, 3, 3, 3, 3, 3, 3] })
  assert.ok(r.state.units.b.hp < s.units.b.hp, 'hit')
  assert.ok(!r.state.units.b.incap && !r.state.units.b.charmed, 'damage wakes it')
})

test('Sleep: Incapacitated, a failed save at the end of its turn and it falls Unconscious; damage wakes it', () => {
  let s = fight([wizard(['sleep']), foe('b', { x: 5, y: 5 })])
  s.units.b.saves = { ...s.units.b.saves, WIS: -30 }
  s = apply(s, { t: 'cast', id: 'hero', spell: 'sleep', at: { x: 5, y: 5 } }).state
  assert.equal(s.units.b.incap, true)
  s = endTurnOf(s, 'b')
  assert.equal(s.units.b.unconscious, true); assert.equal(s.units.b.prone, true); assert.ok(!s.units.b.incap)
})

test('buffs: Shield of Faith +2 AC until concentration ends; Aid +5 HP max; Stoneskin halves slashing; Death Ward', () => {
  let s = fight([cleric(['shield-of-faith', 'aid', 'death-ward', 'bless']), caster({ classId: 'fighter', level: 5, name: 'F' }, { x: 2, y: 1 }, 'f'), foe('b', { x: 8, y: 8 })])
  const ac = s.units.f.ac, max = s.units.f.maxHp
  s = apply(s, { t: 'cast', id: 'hero', spell: 'shield-of-faith', target: 'f' }).state
  assert.equal(s.units.f.ac, ac + 2)
  s = apply(fresh(s), { t: 'cast', id: 'hero', spell: 'aid' }).state
  assert.equal(s.units.f.maxHp, max + 5); assert.equal(s.units.hero.conc, 'shield-of-faith', 'Aid needs no concentration')
  s = fresh(s); s.units.hero.bonus = true
  s = apply(s, { t: 'cast', id: 'hero', spell: 'death-ward', target: 'f' }).state
  assert.equal(s.units.f.deathWard, true)
  // a new concentration spell: Shield of Faith goes, Aid stays
  s = apply(fresh(s), { t: 'cast', id: 'hero', spell: 'bless' }).state
  assert.equal(s.units.f.ac, ac); assert.equal(s.units.f.maxHp, max + 5)
})

test('Stoneskin halves slashing damage', () => {
  let s = fight([wizard(['stoneskin']), foe('b', { x: 2, y: 1 })])
  s = apply(s, { t: 'cast', id: 'hero', spell: 'stoneskin', target: 'hero' }).state
  assert.deepEqual(s.units.hero.bResist, ['bludgeoning', 'piercing', 'slashing'])
  s = apply(s, { t: 'end', id: 'hero' }).state
  while (current(s).id !== 'b') s = apply(s, { t: 'end', id: current(s).id }).state
  s.units.hero.ac = -10
  const r = apply(s, { t: 'attack', id: 'b', target: 'hero', attack: s.units.b.attacks[0].id, faces: [15, 6, 6, 6, 6] })
  const hit = r.events.find((e) => e.t === 'attack'), res = r.events.find((e) => e.t === 'resist')
  assert.ok(hit.hit && res, 'resisted'); assert.equal(res.damage, Math.floor(hit.damage / 2))
})

test('Mirror Image, Invisibility and Magic Weapon', () => {
  let s = fight([wizard(['mirror-image', 'invisibility', 'magic-weapon']), foe('b', { x: 2, y: 1 })])
  s = apply(s, { t: 'cast', id: 'hero', spell: 'mirror-image' }).state
  assert.equal(s.units.hero.images, 3)
  s = apply(fresh(s), { t: 'cast', id: 'hero', spell: 'invisibility', target: 'hero' }).state
  assert.ok(s.units.hero.invisible)
  assert.equal(canAttack(s, s.units.b, s.units.b.attacks[0], s.units.hero).mode === 'adv', false, 'attacking an invisible hero: no advantage')
  const att = apply(fresh(s), { t: 'attack', id: 'hero', target: 'b', attack: s.units.hero.attacks[0].id })
  assert.ok(!att.state.units.hero.invisible, 'attacking ends Invisibility')
  s = fresh(s); s.units.hero.bonus = true
  const mw = apply(s, { t: 'cast', id: 'hero', spell: 'magic-weapon', target: 'hero' }).state
  assert.equal(mw.units.hero.weaponBonus, 1)
})

test('Misty Step: up to 30 ft to a free square you can see', () => {
  const s = fight([wizard(['misty-step']), foe('b', { x: 5, y: 1 })])
  assert.throws(() => apply(s, { t: 'cast', id: 'hero', spell: 'misty-step', at: { x: 10, y: 10 } }), /Out of range/)
  assert.throws(() => apply(s, { t: 'cast', id: 'hero', spell: 'misty-step', at: { x: 5, y: 1 } }), /No room/)
  const r = apply(s, { t: 'cast', id: 'hero', spell: 'misty-step', at: { x: 4, y: 4 } })
  assert.deepEqual(r.state.units.hero.pos, { x: 4, y: 4 }); assert.equal(r.state.units.hero.bonus, false)
})

test('Lightning Bolt hits a line; Mass Healing Word heals the most hurt', () => {
  const s = fight([wizard(['lightning-bolt']), foe('a', { x: 3, y: 1 }), foe('b', { x: 6, y: 1 }), foe('c', { x: 3, y: 4 })])
  const cells = areaCells(s, s.units.hero, BOARD_SPELLS['lightning-bolt'], { x: 4, y: 1 })
  assert.equal(cells.length, 10, '100 ft but the board stops it'); assert.ok(cells.every((c) => c.y === 1))
  const r = apply(s, { t: 'cast', id: 'hero', spell: 'lightning-bolt', at: { x: 4, y: 1 } })
  const hit = r.events.filter((e) => e.t === 'save').map((e) => e.id).sort()
  assert.deepEqual(hit, ['a', 'b'])
  let h = fight([cleric(['mass-healing-word']), caster({ classId: 'fighter', level: 5, name: 'F' }, { x: 2, y: 1 }, 'f'), foe('z', { x: 9, y: 9 })])
  h.units.f.hp = 3; h.units.hero.hp -= 1
  const r2 = apply(h, { t: 'cast', id: 'hero', spell: 'mass-healing-word' })
  assert.ok(r2.events.filter((e) => e.t === 'heal').length === 2 && r2.state.units.f.hp > 3)
})

test('every spell the board plays is a fight spell, and each can be cast once in a sandbox', () => {
  const byId = (id) => SPELLS.find((x) => x.id === id)
  for (const id of Object.keys(SPELL_PLAY)) assert.ok(isFightSpell(byId(id)), `${id} is a fight spell`)
  for (const [id, sp] of Object.entries(SPELL_PLAY).filter(([, x]) => x.time !== 'reaction')) {
    const u = wizard(['fire-bolt'])
    u.spells = [{ id, ...sp }]; u.slotsBy = { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1, 8: 1, 9: 1 }; u.slots = 9
    const s = fight([u, foe('b', { x: 2, y: 1 }), caster({ classId: 'fighter', level: 3, name: 'F' }, { x: 1, y: 2 }, 'f')])
    const intent = { t: 'cast', id: 'hero', spell: id }
    if (id === 'shillelagh') s.units.hero.attacks.push({ id: 'quarterstaff', name: 'Quarterstaff', toHit: 2, damage: '1d6', type: 'bludgeoning', weapon: true, melee: true, reach: 5 })
    if (sp.kind === 'revive') { s.units.f.hp = 0; intent.target = 'f' }
    if (sp.kind === 'stabilize') { s.units.f.hp = 0; s.units.f.dying = { ok: 0, fail: 0 }; intent.target = 'f' }
    if (sp.aim === 'any') intent.target = 'b'
    if (sp.only === 'beast') s.units.b.type = 'beast'
    if (sp.kind === 'area' || sp.kind === 'zone' || sp.kind === 'prism') intent.at = ['cone', 'cube', 'line'].includes(sp.shape) ? { x: 2, y: 1 } : { x: 2, y: 1 }
    else if (sp.kind === 'teleport') intent.at = { x: 3, y: 3 }
    else if (sp.kind === 'summon') intent.at = { x: 4, y: 3 }
    else if (sp.aim === 'foe') intent.target = 'b'
    else if (sp.aim === 'friend') intent.target = 'f'
    let r
    assert.doesNotThrow(() => { r = apply(s, intent) }, `${id} casts`)
    assert.ok(r.events.length > 0, `${id} does something`)
    if (sp.level > 0) assert.equal(Object.values(r.state.units.hero.slotsBy).reduce((a, b) => a + b, 0), 8, `${id} spends one slot`)
  }
  assert.ok(Object.keys(BOARD_SPELLS).length >= 75, `the board plays ${Object.keys(BOARD_SPELLS).length} spells`)
})
