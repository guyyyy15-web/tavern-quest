import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeBoard } from '../src/board-core.js'
import { newFight, apply, current, canAttack, attackPlan, d20Outcome, damageSides, monsterUnit, moves } from '../src/rules-core.js'
import { nextIntent, playMonsterTurn } from '../src/monster-ai.js'
import { CHALLENGES, startChallenge, READY_HEROES } from '../src/challenges.js'
import { monsterById } from '../src/content/monsters.js'
import { derive } from '../src/engine/engine.js'

const wolf = monsterById('wolf')
const hero = (o = {}) => ({ id: 'hero', name: 'Bryn', side: 'hero', pos: { x: 1, y: 1 }, hp: 13, maxHp: 13, ac: 18, speed: 30, init: 2,
  attacks: [{ id: 'longsword', name: 'Longsword', toHit: 5, damage: '1d8+3', type: 'slashing', reach: 5, melee: true, range: null },
    { id: 'javelin', name: 'Javelin', toHit: 5, damage: '1d6+3', type: 'piercing', reach: 5, melee: true, range: { normal: 30, long: 120 } }], ...o })
const board = () => makeBoard({ kind: 'square', w: 10, h: 10, walls: ['5,5'] })
/** A fight where it is the hero's turn (re-rolled seeds until the hero goes first). */
const heroFirst = (units) => { for (let seed = 1; ; seed++) { const s = newFight({ board: board(), units, seed }); if (current(s).id === 'hero') return s } }

test('the ready fighter has the sheet\'s numbers (derive)', () => {
  const d = derive(READY_HEROES.bryn())
  assert.equal(d.ac.value, 16 + 2 + 1, 'chain mail + shield + Defense')
  assert.equal(d.hp.value, 12)
  const s = startChallenge(CHALLENGES[0], { seed: 7 })
  const h = s.units.hero
  assert.deepEqual([h.ac, h.hp, h.speed], [19, 12, 30])
  assert.ok(h.attacks.some((a) => a.id === 'longsword' && a.toHit === 5 && a.damage === '1d8+3'))
  assert.equal(s.units['wolf-1'].speed, 40); assert.equal(s.units['wolf-1'].ac, 12); assert.deepEqual(s.units['wolf-1'].traits, ['pack-tactics'])
})

test('quest 1: the hero always moves first', () => {
  for (let seed = 1; seed < 30; seed++) assert.equal(current(startChallenge(CHALLENGES[0], { seed })).id, 'hero')
})

test('same seed, same fight (replay)', () => {
  const a = startChallenge(CHALLENGES[0], { seed: 42 }), b = startChallenge(CHALLENGES[0], { seed: 42 })
  assert.deepEqual(a.order, b.order)
})

test('move: within speed, along a path, not through a foe, not twice the speed', () => {
  let s = heroFirst([hero(), monsterUnit(wolf, { id: 'w', pos: { x: 8, y: 8 } })])
  assert.throws(() => apply(s, { t: 'move', id: 'hero', to: { x: 8, y: 1 } }), /Too far/)
  s = apply(s, { t: 'move', id: 'hero', to: { x: 4, y: 1 } }).state
  assert.equal(s.units.hero.ft, 15)
  assert.throws(() => apply(s, { t: 'move', id: 'w', to: { x: 7, y: 7 } }), /Not your turn/)
  s = apply(s, { t: 'dash', id: 'hero' }).state
  assert.equal(s.units.hero.ft, 45)
  assert.throws(() => apply(s, { t: 'dash', id: 'hero' }), /Action already used/)
  assert.ok(!moves(s, 'hero').has('8,8'), 'a foe\'s square is never a move')
})

test('attack: reach, faces from the dice on screen, crit doubles dice, damage lowers HP', () => {
  let s = heroFirst([hero({ pos: { x: 1, y: 1 } }), monsterUnit(wolf, { id: 'w', pos: { x: 2, y: 2 } })])
  const u = s.units.hero, t = s.units.w
  assert.equal(canAttack(s, u, u.attacks[0], t).ok, true)
  const r = apply(s, { t: 'attack', id: 'hero', target: 'w', attack: 'longsword', faces: [20, 6, 5] })
  const e = r.events.find((x) => x.t === 'attack')
  assert.ok(e.hit && e.crit)
  assert.equal(e.damage, 6 + 5 + 3, 'two d8 on a crit + 3')
  assert.equal(r.state.units.w.hp, 0)
  assert.ok(r.events.some((x) => x.t === 'down') && r.state.over === 'win')
  const miss = apply(s, { t: 'attack', id: 'hero', target: 'w', attack: 'longsword', faces: [1] })
  assert.equal(miss.events[0].hit, false, 'a natural 1 misses')
  const plan = attackPlan(s, { id: 'hero', target: 'w', attack: 'longsword' })
  assert.deepEqual(plan.d20s, [20])
  assert.deepEqual(d20Outcome(plan, [7]), { kept: 7, total: 12, crit: false, hit: true }, '12 hits AC 12')
  assert.deepEqual(damageSides(plan, true), [8, 8])
})

test('ranged: long range and a foe next to you give disadvantage; no attack out of range', () => {
  const s = heroFirst([hero({ pos: { x: 0, y: 0 } }), monsterUnit(wolf, { id: 'w', pos: { x: 9, y: 0 } }), monsterUnit(wolf, { id: 'w2', pos: { x: 9, y: 9 } })])
  const u = s.units.hero, jav = u.attacks[1]
  assert.equal(canAttack(s, u, jav, s.units.w).mode, 'dis', '45 ft is past 30')
  assert.equal(canAttack(s, u, u.attacks[0], s.units.w).ok, false)
  const s2 = heroFirst([hero({ pos: { x: 0, y: 0 } }), monsterUnit(wolf, { id: 'w', pos: { x: 4, y: 0 } }), monsterUnit(wolf, { id: 'w2', pos: { x: 1, y: 0 } })])
  assert.equal(canAttack(s2, s2.units.hero, jav, s2.units.w).mode, 'dis', 'a wolf is next to you')
})

test('Pack Tactics: a wolf has advantage when its packmate stands next to the hero', () => {
  const s = newFight({ board: board(), units: [hero({ pos: { x: 4, y: 4 } }), monsterUnit(wolf, { id: 'w', pos: { x: 5, y: 4 } }), monsterUnit(wolf, { id: 'w2', pos: { x: 3, y: 4 } })], seed: 3 })
  assert.equal(canAttack(s, s.units.w, s.units.w.attacks[0], s.units.hero).mode, 'adv')
  const alone = newFight({ board: board(), units: [hero({ pos: { x: 4, y: 4 } }), monsterUnit(wolf, { id: 'w', pos: { x: 5, y: 4 } })], seed: 3 })
  assert.equal(canAttack(alone, alone.units.w, alone.units.w.attacks[0], alone.units.hero).mode, 'normal')
})

test('wolf AI: runs at the hero, bites when next to it', () => {
  let s = newFight({ board: board(), units: [hero({ pos: { x: 1, y: 1 }, init: -10 }), monsterUnit(wolf, { id: 'w', pos: { x: 8, y: 1 } })], seed: 5 })
  while (current(s).id !== 'w') s = apply(s, { t: 'end', id: current(s).id }).state
  const i = nextIntent(s)
  assert.equal(i.t, 'move')
  const steps = playMonsterTurn(s, apply)
  const all = steps.flatMap((x) => x.events)
  assert.ok(all.some((e) => e.t === 'move') && all.some((e) => e.t === 'attack' && e.target === 'hero'), '40 ft reaches the hero, then a bite')
  assert.equal(current(steps.at(-1).state).id, 'hero', 'the turn passes back')
})

test('a hurt wolf (≤ 25% HP) runs and leaves the board at the edge', () => {
  let s = newFight({ board: board(), units: [hero({ pos: { x: 4, y: 4 } }), monsterUnit(wolf, { id: 'w', pos: { x: 5, y: 4 }, hp: 11 })], seed: 9 })
  while (current(s).id !== 'hero') s = apply(s, { t: 'end', id: current(s).id }).state
  s = apply(s, { t: 'attack', id: 'hero', target: 'w', attack: 'longsword', faces: [15, 6] }).state // 9 damage → 2 HP
  assert.ok(s.units.w.fleeing)
  s = apply(s, { t: 'end', id: 'hero' }).state
  const steps = playMonsterTurn(s, apply)
  assert.ok(steps.some((x) => x.events.some((e) => e.t === 'fled')), 'ran off the board')
  assert.equal(steps.at(-1).state.over, 'win')
})

test('challenge 1 plays to an end with the AI on both sides (many seeds, no stuck turns)', () => {
  let wins = 0, losses = 0
  for (let seed = 1; seed <= 60; seed++) {
    let s = startChallenge(CHALLENGES[0], { seed })
    for (let turns = 0; turns < 200 && !s.over; turns++) {
      // the hero plays like the wolves: the same simple mind, from its side
      const steps = playMonsterTurn(s, apply)
      s = steps.at(-1).state
    }
    assert.ok(s.over, `seed ${seed} ended`)
    if (s.over === 'win') wins++; else losses++
    assert.ok(CHALLENGES[0].stars(s) >= 0 && CHALLENGES[0].stars(s) <= 3)
  }
  assert.ok(wins > 0 && losses > 0, `winnable but not free: ${wins} wins, ${losses} losses`)
})

test('Second Wind: a bonus action from the sheet, 1d10 + level, uses counted, capped at max HP', () => {
  const d = derive(READY_HEROES.bryn())
  const s0 = startChallenge(CHALLENGES[0], { seed: 1 })
  assert.deepEqual(s0.units.hero.heals, [{ id: 'second-wind', name: 'Second Wind', kind: 'bonus', expr: '1d10+1', uses: 2 }])
  let s = s0
  while (current(s).id !== 'hero') s = apply(s, { t: 'end', id: current(s).id }).state
  s = JSON.parse(JSON.stringify(s)); s.units.hero.hp = 3
  const r = apply(s, { t: 'heal', id: 'hero', heal: 'second-wind', faces: [6] })
  assert.equal(r.state.units.hero.hp, 10)
  assert.equal(r.state.units.hero.heals[0].uses, 1)
  assert.throws(() => apply(r.state, { t: 'heal', id: 'hero', heal: 'second-wind' }), /Bonus action already used/)
  assert.equal(r.state.units.hero.action, true, 'the action is still there')
  assert.ok(d.hp.value === 12)
})

test('quest 1: from the start Bryn can see a wolf (the javelin tip works), and the nook fits one wolf', async () => {
  const { lineOfSight, neighbors, isWall } = await import('../src/board-core.js')
  const s = startChallenge(CHALLENGES[0], { seed: 1 })
  assert.ok(['wolf-1', 'wolf-2'].some((w) => lineOfSight(s.board, s.units.hero.pos, s.units[w].pos)))
  assert.equal(neighbors(s.board, { x: 0, y: 9 }).filter((c) => !isWall(s.board, c)).length, 1)
})
