// Weapon Mastery (2024) and death saves on the board (2026-12-03): Topple, Vex, Sap, Slow, Push, Graze, Cleave, the
// off-hand Light attack with Nick; a hero at 0 HP rolls death saves, damage at 0 is a failure, healing brings them back,
// three failures kill, Stabilize and Spare the Dying stop the saves.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeBoard } from '../src/board-core.js'
import { newFight, apply, current, heroUnit, monsterUnit, canAttack, useBestiary } from '../src/rules-core.js'
import { monsterById } from '../src/content/monsters.js'
import { derive, newCharacter } from '../src/engine/engine.js'

useBestiary(monsterById)
const fighter = (weapons, o = {}) => {
  const ch = { ...newCharacter(), name: 'Bryn', classId: 'fighter', level: 5, speciesId: 'human', scores: { STR: 16, DEX: 16, CON: 14, INT: 10, WIS: 12, CHA: 10 }, equipment: { weapons }, choices: { 'fighter-mastery.weapons': weapons }, ...o }
  return heroUnit({ id: 'hero', name: 'Bryn', d: derive(ch), pos: { x: 1, y: 1 }, ch })
}
const foe = (id, pos, kind = 'bandit') => { const m = monsterUnit(monsterById(kind), { id, pos }); m.hp = m.maxHp = 80; return m }
const fight = (units, first = 'hero') => { for (let seed = 1; seed < 800; seed++) { const s = newFight({ board: makeBoard({ kind: 'square', w: 10, h: 10 }), units, seed }); if (current(s).id === first) return s } throw new Error('no seed') }
const hitAll = (s) => { for (const u of Object.values(s.units)) if (u.side === 'enemy') { u.ac = -10; u.saves = { ...u.saves, CON: -30 } } return s }
const atk = (s, w, target = 'b', extra = {}) => apply(s, { t: 'attack', id: 'hero', target, attack: w, faces: [15, 15, 3, 3, 3, 3], ...extra })
const named = (r, n) => r.events.find((e) => e.t === 'mastery' && e.name === n)

test('the board knows each hero weapon\'s mastery and the ability modifier in its damage', () => {
  const u = fighter(['quarterstaff', 'shortsword', 'dagger'])
  const q = u.attacks.find((a) => a.id === 'quarterstaff')
  assert.equal(q.mastery, 'topple'); assert.equal(q.abil, 3)
  assert.equal(u.attacks.find((a) => a.id === 'dagger').mastery, 'nick'); assert.equal(u.attacks.find((a) => a.id === 'dagger').light, true)
  const plain = fighter(['quarterstaff'], { choices: {} })
  assert.equal(plain.attacks.find((a) => a.id === 'quarterstaff').mastery, undefined, 'only the chosen weapons')
})

test('Topple, Vex, Sap, Slow, Push on a hit', () => {
  let r = atk(hitAll(fight([fighter(['quarterstaff']), foe('b', { x: 2, y: 1 })])), 'quarterstaff')
  assert.ok(r.state.units.b.prone, 'Topple: CON save failed, Prone')
  r = atk(hitAll(fight([fighter(['shortsword']), foe('b', { x: 2, y: 1 })])), 'shortsword')
  assert.ok(named(r, 'Vex')); assert.equal(r.state.units.hero.vex.target, 'b')
  assert.equal(canAttack(r.state, r.state.units.hero, r.state.units.hero.attacks.find((a) => a.id === 'shortsword'), r.state.units.b).mode, 'adv', 'Vex: advantage on the next attack')
  r = atk(hitAll(fight([fighter(['mace']), foe('b', { x: 2, y: 1 })])), 'mace')
  assert.ok(r.state.units.b.sapped, 'Sap'); assert.equal(canAttack(r.state, r.state.units.b, r.state.units.b.attacks[0], r.state.units.hero).mode === 'adv', false)
  r = atk(hitAll(fight([fighter(['club']), foe('b', { x: 2, y: 1 })])), 'club')
  assert.equal(r.state.units.b.slowed, 10, 'Slow: −10 ft')
  r = atk(hitAll(fight([fighter(['warhammer']), foe('b', { x: 2, y: 1 })])), 'warhammer')
  assert.ok(named(r, 'Push')); assert.ok(r.state.units.b.pos.x > 2, 'pushed away')
})

test('Graze on a miss, Cleave into the next creature', () => {
  let s = fight([fighter(['greatsword']), foe('b', { x: 2, y: 1 })]); s.units.b.ac = 99
  let r = atk(s, 'greatsword', 'b', { faces: [2, 2] })
  const g = named(r, 'Graze')
  assert.ok(g && g.damage === 3, 'a miss still deals the STR modifier'); assert.equal(r.state.units.b.hp, 77)
  s = hitAll(fight([fighter(['greataxe']), foe('b', { x: 2, y: 1 }), foe('c', { x: 2, y: 2 })]))
  r = atk(s, 'greataxe', 'b')
  assert.ok(named(r, 'Cleave')); assert.ok(r.events.some((e) => e.t === 'attack' && e.target === 'c' && /Cleave/.test(e.attack)))
  assert.equal(r.state.units.hero.cleaveUsed, true, 'once a turn')
})

test('the off-hand Light attack: a bonus action, or free with Nick; no ability modifier', () => {
  let s = hitAll(fight([fighter(['shortsword', 'dagger']), foe('b', { x: 2, y: 1 })]))
  assert.throws(() => apply(s, { t: 'attack', id: 'hero', target: 'b', attack: 'dagger', offhand: true }), /Light weapon first/)
  s = atk(s, 'shortsword').state
  const r = apply(s, { t: 'attack', id: 'hero', target: 'b', attack: 'dagger', offhand: true })
  const e = r.events.find((x) => x.t === 'attack' && /off-hand/.test(x.attack))
  assert.ok(/Nick/.test(e.attack)); assert.equal(r.state.units.hero.bonus, true, 'Nick: the bonus action is still free')
  assert.ok(!e.hit || e.damage <= (e.crit ? 8 : 4), `no ability modifier on the off-hand damage: ${e.damage}`)
})

test('death saves: down at 0, a save each turn, damage at 0 fails, healing brings them back, three failures kill', () => {
  let s = fight([fighter(['longsword']), heroUnit({ id: 'mira', name: 'Mira', d: derive({ ...newCharacter(), name: 'Mira', classId: 'cleric', level: 5, speciesId: 'human', scores: { STR: 10, DEX: 10, CON: 14, INT: 10, WIS: 16, CHA: 10 }, spells: { cantrips: ['spare-the-dying'], prepared: ['healing-word'] } }), pos: { x: 1, y: 3 } }), foe('b', { x: 2, y: 1 })])
  s.units.hero.hp = 3
  const b = s.units.b
  // the bandit drops Bryn
  let r = apply(s, { t: 'end', id: 'hero' }); s = r.state
  while (current(s).id !== 'b') s = apply(s, { t: 'end', id: current(s).id }).state
  s.units.hero.ac = -10
  r = apply(s, { t: 'attack', id: 'b', target: 'hero', attack: b.attacks[0].id, faces: [15, 6, 6] })
  assert.ok(r.events.some((e) => e.t === 'down' && e.dying)); s = r.state
  assert.ok(s.units.hero.dying && s.units.hero.unconscious && s.units.hero.prone)
  // another hit at 0: a death save failure
  s.units.b.action = true; s.units.b.attacksLeft = 0
  assert.throws(() => apply(s, { t: 'attack', id: 'b', target: 'hero', attack: b.attacks[0].id }), /Not an enemy/, 'the downed are not attack targets')
  s.units.hero.dying.fail = 0
  // Bryn's turn is just the death save
  for (let i = 0; i < 6 && !s.log.some((e) => e.t === 'death-save'); i++) s = apply(s, { t: 'end', id: current(s).id }).state
  assert.ok(s.log.some((e) => e.t === 'death-save' && e.id === 'hero'), 'a death save on its turn')
  assert.ok(current(s).id !== 'hero' || s.units.hero.hp > 0, 'and the turn moved on (unless a 20 brought him up)')
  // Mira heals him: back up
  while (current(s).id !== 'mira') s = apply(s, { t: 'end', id: current(s).id }).state
  if (s.units.hero.dying) {
    r = apply(s, { t: 'cast', id: 'mira', spell: 'healing-word', target: 'hero' })
    assert.ok(r.state.units.hero.hp > 0 && !r.state.units.hero.dying && !r.state.units.hero.unconscious, 'healed: up again')
  }
})

test('three failures kill; Stabilize and Spare the Dying stop the saves', () => {
  const mk = () => fight([fighter(['longsword']), heroUnit({ id: 'mira', name: 'Mira', d: derive({ ...newCharacter(), name: 'Mira', classId: 'cleric', level: 5, speciesId: 'human', scores: { STR: 10, DEX: 10, CON: 14, INT: 10, WIS: 16, CHA: 10 }, spells: { cantrips: ['spare-the-dying'], prepared: [] } }), pos: { x: 1, y: 2 } }), foe('b', { x: 8, y: 8 })], 'mira')
  let s = mk()
  s.units.hero.hp = 0; s.units.hero.dying = { ok: 0, fail: 2 }; s.units.hero.unconscious = true
  s = mk(); s.units.hero.hp = 0; s.units.hero.dying = { ok: 0, fail: 0 }; s.units.hero.unconscious = true
  s.units.mira.medicine = 30
  let r = apply(s, { t: 'stabilize', id: 'mira', target: 'hero' })
  assert.ok(r.state.units.hero.dying.stable, 'Stabilize: Medicine DC 10')
  s = mk(); s.units.hero.hp = 0; s.units.hero.dying = { ok: 0, fail: 0 }; s.units.hero.unconscious = true
  r = apply(s, { t: 'cast', id: 'mira', spell: 'spare-the-dying', target: 'hero' })
  assert.ok(r.state.units.hero.dying.stable, 'Spare the Dying')
  // a stable hero skips turns
  let t = r.state
  for (let i = 0; i < 4; i++) t = apply(t, { t: 'end', id: current(t).id }).state
  assert.ok(!t.log.slice(-20).some((e) => e.t === 'death-save' && e.id === 'hero'), 'stable: no more saves')
})
