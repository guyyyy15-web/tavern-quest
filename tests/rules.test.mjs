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

// ---- phase 2: opportunity attacks, cover, Sneak Attack, spells, helpers ----
const goblin = monsterById('goblin-warrior'), bandit = monsterById('bandit')
const atTurn = (s, id) => { for (let i = 0; i < 20 && current(s).id !== id; i++) s = apply(s, { t: 'end', id: current(s).id }).state; return s }

test('opportunity attack: leaving a foe\'s reach gives it a swing; Disengage (Cunning Action) prevents it', async () => {
  const { heroUnit } = await import('../src/rules-core.js')
  const wren = heroUnit({ id: 'hero', name: 'Wren', d: derive(READY_HEROES.wren()), pos: { x: 4, y: 4 }, ch: READY_HEROES.wren() })
  let s = atTurn(newFight({ board: board(), units: [wren, monsterUnit(wolf, { id: 'w', pos: { x: 5, y: 4 } })], seed: 2 }), 'hero')
  const r = apply(s, { t: 'move', id: 'hero', to: { x: 1, y: 4 } })
  assert.ok(r.events.some((e) => e.t === 'opportunity' && e.id === 'w') && r.events.some((e) => e.t === 'attack' && e.opportunity))
  assert.equal(r.state.units.w.reaction, false, 'one reaction a round')
  const d = apply(s, { t: 'disengage', id: 'hero', bonus: true })
  assert.equal(d.state.units.hero.action, true, 'Cunning Action: the bonus action, not the action')
  const r2 = apply(d.state, { t: 'move', id: 'hero', to: { x: 1, y: 4 } })
  assert.ok(!r2.events.some((e) => e.t === 'opportunity'))
  assert.throws(() => apply(atTurn(newFight({ board: board(), units: [hero(), monsterUnit(wolf, { id: 'w', pos: { x: 5, y: 4 } })], seed: 2 }), 'hero'), { t: 'disengage', id: 'hero', bonus: true }), /Cunning Action/)
})

test('cover: a log between gives +2 AC to ranged attacks; water stops feet, not arrows', async () => {
  const { makeBoard: mb, hasCover, reachable: reach, lineOfSight: los } = await import('../src/board-core.js')
  const b = mb({ w: 10, h: 10, cover: ['5,4'], water: ['3,0', '3,1', '3,2'] })
  assert.equal(hasCover(b, { x: 1, y: 4 }, { x: 6, y: 4 }), true)
  assert.equal(hasCover(b, { x: 4, y: 4 }, { x: 8, y: 4 }), false, 'leaning over your own log')
  const s = newFight({ board: b, units: [hero({ pos: { x: 1, y: 4 } }), monsterUnit(wolf, { id: 'w', pos: { x: 6, y: 4 } })], seed: 1 })
  assert.equal(canAttack(s, s.units.hero, s.units.hero.attacks[1], s.units.w).cover, 2)
  assert.equal(attackPlan(atTurn(s, 'hero'), { id: 'hero', target: 'w', attack: 'javelin' }).ac, 14)
  assert.ok(!reach(b, { x: 2, y: 1 }, 5).has('3,1') && los(b, { x: 2, y: 1 }, { x: 5, y: 1 }))
})

test('Sneak Attack: +1d6 once a turn when a friend is next to the target', async () => {
  const { heroUnit, sneakApplies } = await import('../src/rules-core.js')
  const wren = heroUnit({ id: 'hero', name: 'Wren', d: derive(READY_HEROES.wren()), pos: { x: 4, y: 4 }, ch: READY_HEROES.wren() })
  assert.equal(wren.sneak, '1d6')
  const dog = monsterUnit(monsterById('mastiff'), { id: 'dog', name: 'Biscuit', pos: { x: 6, y: 5 }, side: 'hero' })
  assert.ok(dog.ai)
  let s = atTurn(newFight({ board: board(), units: [wren, dog, monsterUnit(goblin, { id: 'g', pos: { x: 5, y: 5 } })], seed: 4 }), 'hero')
  const sword = s.units.hero.attacks.find((a) => a.id === 'shortsword')
  assert.ok(sneakApplies(s, s.units.hero, sword, s.units.g, 'normal'))
  const r = apply(s, { t: 'attack', id: 'hero', target: 'g', attack: 'shortsword', faces: [15, 4, 6] })
  const e = r.events.find((x) => x.t === 'attack')
  assert.ok(e.hit && e.sneak); assert.equal(e.damage, 4 + 3 + 6)
  assert.equal(r.state.units.hero.sneakUsed, true)
  const alone = atTurn(newFight({ board: board(), units: [wren, monsterUnit(goblin, { id: 'g', pos: { x: 5, y: 5 } })], seed: 4 }), 'hero')
  assert.equal(sneakApplies(alone, alone.units.hero, sword, alone.units.g, 'normal'), false)
})

test('goblins: Nimble Escape disengages as a bonus action, then steps back to shoot', () => {
  let s = newFight({ board: board(), units: [hero({ pos: { x: 4, y: 4 } }), monsterUnit(goblin, { id: 'g', pos: { x: 5, y: 4 } })], seed: 6 })
  s = atTurn(s, 'g')
  assert.ok(s.units.g.archer && s.units.g.traits.includes('nimble-escape'))
  const steps = playMonsterTurn(s, apply)
  const all = steps.flatMap((x) => x.events)
  assert.ok(all.some((e) => e.t === 'disengage' && e.bonus), 'disengaged')
  assert.ok(!all.some((e) => e.t === 'opportunity'), 'no free swing for the hero')
  assert.ok(all.some((e) => e.t === 'attack' && e.attack === 'Shortbow'), 'shot from range')
})

test('Mira: Bless adds 1d4 to her friends\' attacks, Healing Word brings a fallen friend up, slots counted', () => {
  let s = startChallenge(CHALLENGES[2], { seed: 11 })
  const mira = Object.values(s.units).find((u) => u.name === 'Mira')
  assert.deepEqual(mira.spells.map((x) => x.id).sort(), ['bless', 'cure-wounds', 'guiding-bolt', 'healing-word', 'sacred-flame'])
  assert.deepEqual([mira.slots, mira.spellDC, mira.spellAttack], [3, 13, 5])
  s = atTurn(s, mira.id)
  let r = apply(s, { t: 'cast', id: mira.id, spell: 'bless' })
  assert.ok(r.state.units.hero.blessed === mira.id && r.state.units[mira.id].conc === 'bless')
  assert.equal(r.state.units[mira.id].slots, 2)
  // Bryn falls; Healing Word as a bonus action brings him back
  const s2 = JSON.parse(JSON.stringify(r.state)); s2.units.hero.hp = 0
  assert.throws(() => apply(s2, { t: 'cast', id: mira.id, spell: 'healing-word', target: 'hero' }), /One spell slot a turn/) // 2024: one slot a turn
  s2.units[mira.id].slotUsed = false // …so on her next turn
  r = apply(s2, { t: 'cast', id: mira.id, spell: 'healing-word', target: 'hero', faces: [3, 2] })
  assert.equal(r.state.units.hero.hp, 3 + 2 + 3, '2d4 + WIS')
  assert.ok(r.events.some((e) => e.t === 'heal' && e.up))
  assert.throws(() => apply(r.state, { t: 'cast', id: mira.id, spell: 'healing-word', target: 'hero' }), /Bonus action already used/)
})

test('Bless: the d4 rides on the attack; concentration breaks on a failed CON save', () => {
  let s = startChallenge(CHALLENGES[2], { seed: 11 })
  const mid = Object.values(s.units).find((u) => u.name === 'Mira').id
  s = atTurn(s, mid)
  s = apply(s, { t: 'cast', id: mid, spell: 'bless' }).state
  s = JSON.parse(JSON.stringify(s)); s.units.hero.pos = { x: 8, y: 4 } // next to the Tough
  s = apply(s, { t: 'end', id: mid }).state
  s = atTurn(s, 'hero')
  const r = apply(s, { t: 'attack', id: 'hero', target: 'tough-1', attack: 'longsword', faces: [5, 4, 6] })
  const e = r.events.find((x) => x.t === 'attack')
  assert.equal(e.bless, 4); assert.equal(e.total, 5 + 5 + 4)
  // hurt Mira by 30: DC 15, a 1 fails, Bless ends for everyone
  const t = JSON.parse(JSON.stringify(r.state)); t.units[mid].conc = 'bless'
  const u = atTurn(t, 'tough-1')
  const st = JSON.parse(JSON.stringify(u)); st.units[mid].pos = { x: 10, y: 4 }; st.units['tough-1'].pos = { x: 9, y: 4 }; st.units['tough-1'].traits = [] // no Pack Tactics: one d20
  const hit = apply(st, { t: 'attack', id: 'tough-1', target: mid, attack: 'a1', faces: [20, 6, 6, 1] })
  assert.ok(hit.events.some((x) => x.t === 'conc' && !x.kept) && hit.events.some((x) => x.t === 'conc-end'))
  assert.equal(hit.state.units.hero.blessed, null)
})

test('Guiding Bolt lights the target: the next attack against it has advantage; Sacred Flame is a DEX save', () => {
  let s = startChallenge(CHALLENGES[2], { seed: 5 })
  const mid = Object.values(s.units).find((u) => u.name === 'Mira').id
  s = atTurn(s, mid)
  let r = apply(s, { t: 'cast', id: mid, spell: 'guiding-bolt', target: 'bandit-1', faces: [18, 1, 1, 1, 1] })
  assert.ok(r.events.some((e) => e.t === 'attack' && e.hit) && r.state.units['bandit-1'].marked)
  const plan = canAttack(r.state, r.state.units.hero, r.state.units.hero.attacks[1], r.state.units['bandit-1'])
  assert.equal(plan.mode, 'normal', 'advantage (lit up) and disadvantage (long range) cancel out')
  const near = JSON.parse(JSON.stringify(r.state)); near.units.hero.pos = { x: 9, y: 2 }
  assert.equal(canAttack(near, near.units.hero, near.units.hero.attacks[1], near.units['bandit-1']).mode, 'adv')
  r = apply(s, { t: 'cast', id: mid, spell: 'sacred-flame', target: 'bandit-1', faces: [2, 7] })
  const sv = r.events.find((e) => e.t === 'save')
  assert.deepEqual([sv.total, sv.dc, sv.saved, sv.damage], [3, 13, false, 7])
})

test('javelins run out after five throws', () => {
  let s = heroFirst([hero({ pos: { x: 0, y: 0 } }), monsterUnit(monsterById('tough'), { id: 't', pos: { x: 4, y: 0 }, hp: 999 })])
  s.units.hero.attacks[1].ammo = 1
  s = apply(s, { t: 'attack', id: 'hero', target: 't', attack: 'javelin' }).state
  assert.equal(s.units.hero.attacks[1].ammo, 0)
  assert.equal(canAttack(s, s.units.hero, s.units.hero.attacks[1], s.units.t).ok, false)
})

test('every quest plays to an end with bots on both sides, and the helper hound is not a player', () => {
  for (const c of CHALLENGES) {
    let wins = 0
    for (let seed = 1; seed <= 25; seed++) {
      let s = startChallenge(c, { seed })
      for (let t = 0; t < 300 && !s.over; t++) s = playMonsterTurn(s, apply).at(-1).state
      assert.ok(s.over, `${c.id} seed ${seed} ended`)
      if (s.over === 'win') wins++
      const st = c.stars(s); assert.ok(st >= 0 && st <= 3)
    }
    assert.ok(wins > 0 && wins < 25 || c.id === 'bridge', `${c.id}: winnable, not free (${wins}/25)`)
  }
  const s = startChallenge(CHALLENGES[1], { seed: 1 })
  const t = JSON.parse(JSON.stringify(s)); t.units.hero.hp = 0
  assert.ok(Object.values(t.units).some((u) => u.ai && u.side === 'hero'))
})

test('high ground (table rule): a ranged attack down at a lower target has advantage; climbing spends feet', () => {
  const hb = makeBoard({ kind: 'square', w: 10, h: 10, height: { '1,1': 2, '2,1': 1 } })
  let s
  for (let seed = 1; ; seed++) { s = newFight({ board: hb, units: [hero({ pos: { x: 1, y: 1 } }), monsterUnit(wolf, { id: 'w', pos: { x: 5, y: 1 } })], seed }); if (current(s).id === 'hero') break }
  const jav = s.units.hero.attacks.find((a) => a.id === 'javelin')
  const c = canAttack(s, s.units.hero, jav, s.units.w)
  assert.equal(c.ok, true); assert.equal(c.high, true); assert.equal(c.mode, 'adv')
  const r = apply(s, { t: 'attack', id: 'hero', target: 'w', attack: 'javelin', faces: [15, 3, 4] })
  assert.equal(r.events.find((e) => e.t === 'attack').high, true)
  // the wolf shooting back up would have no advantage; walking up the ledge costs extra
  const up = apply(r.state, { t: 'end', id: 'hero' }).state
  const w = up.units.w
  assert.equal(canAttack(up, w, w.attacks[0], up.units.hero, { x: 2, y: 1 }).ok, true, 'bite from the step below')
  const m = moves(up, 'w')
  assert.equal(m.get('2,1'), 15 + 5, 'three squares of ground and one 5 ft ledge')
})

test('sizes (SRD): Large covers 2×2, Huge 3×3; reach, blocking and moving count the whole body', async () => {
  const { footprint, fits } = await import('../src/board-core.js')
  const { SIZES, cellsOf, gap } = await import('../src/rules-core.js')
  const b = makeBoard({ kind: 'square', w: 10, h: 10, walls: ['5,5'] })
  assert.equal(footprint(b, { x: 2, y: 2 }, 2).length, 4); assert.equal(footprint(b, { x: 2, y: 2 }, 3).length, 9)
  assert.equal(fits(b, { x: 4, y: 4 }, 2), false, 'the tree at 5,5 is in the way'); assert.equal(fits(b, { x: 9, y: 0 }, 2), false, 'off the board')
  assert.equal(SIZES[monsterById('ogre').size], 2)
  const ogre = monsterUnit(monsterById('ogre'), { id: 'o', pos: { x: 3, y: 1 } })
  assert.equal(ogre.size, 2)
  let s = heroFirst([hero({ pos: { x: 5, y: 1 } }), ogre])
  assert.equal(cellsOf(s, s.units.o).length, 4)
  assert.equal(gap(s, s.units.hero, s.units.o), 1, 'next to its right side (it covers 3–4)')
  const sword = s.units.hero.attacks.find((a) => a.id === 'longsword')
  assert.equal(canAttack(s, s.units.hero, sword, s.units.o).ok, true)
  const m = moves(s, 'hero')
  assert.ok(!m.has('4,2') && !m.has('3,1'), 'no walking into its body')
  // the ogre moves as a whole: never onto the tree
  s = { ...s, turn: s.order.indexOf('o') }; s.units.o.ft = 40; s.units.o.action = true
  const om = moves(s, 'o')
  for (const k of om.keys()) { const [x, y] = k.split(',').map(Number); assert.ok(fits(s.board, { x, y }, 2, new Set(['5,1'])), `${k} fits`) }
})

test('class features on the board: Extra Attack, Action Surge, Rage, Divine Smite, Hunter\'s Mark, Magic Missile, cantrips that grow', async () => {
  const { heroUnit, scaleCantrip, BOARD_SPELLS } = await import('../src/rules-core.js')
  const { newCharacter } = await import('../src/engine/engine.js')
  const mk = (classId, level, extra = {}) => { const ch = { ...newCharacter(), name: classId, classId, level, speciesId: 'human', scoreMethod: 'standard', scores: { STR: 16, DEX: 14, CON: 14, INT: 10, WIS: 12, CHA: 14 }, equipment: { armor: 'chain-mail', shield: false, weapons: ['longsword'] }, ...extra }; return heroUnit({ id: 'hero', name: classId, d: derive(ch), pos: { x: 1, y: 1 }, ch }) }
  const ogreAt = (x, y) => monsterUnit(monsterById('ogre'), { id: 'o', pos: { x, y } })
  const fight = (u, foe) => { for (let seed = 1; ; seed++) { const s = newFight({ board: makeBoard({ w: 10, h: 10 }), units: [u, foe], seed }); if (current(s).id === 'hero') return s } }
  // Extra Attack (fighter 5): two swings in one Attack action
  let s = fight(mk('fighter', 5), ogreAt(2, 1))
  assert.equal(s.units.hero.perAction, 2)
  s = apply(s, { t: 'attack', id: 'hero', target: 'o', attack: 'longsword', faces: [2] }).state
  assert.equal(s.units.hero.attacksLeft, 1)
  s = apply(s, { t: 'attack', id: 'hero', target: 'o', attack: 'longsword', faces: [2] }).state
  assert.throws(() => apply(s, { t: 'attack', id: 'hero', target: 'o', attack: 'longsword' }), /Action/)
  // Action Surge: the action again, once
  s = apply(s, { t: 'surge', id: 'hero' }).state
  assert.equal(s.units.hero.action, true)
  assert.throws(() => apply(s, { t: 'surge', id: 'hero' }), /Surge/)
  // Rage: +2 damage on melee weapon hits, half damage from slashing
  let r = fight(mk('barbarian', 1), ogreAt(2, 1))
  r = apply(r, { t: 'rage', id: 'hero' }).state
  const hit = apply(r, { t: 'attack', id: 'hero', target: 'o', attack: 'longsword', faces: [15, 4] }).events.find((e) => e.t === 'attack')
  assert.ok(hit.rage && hit.damage === 4 + 3 + 2, `longsword 4 + STR 3 + rage 2 (${hit.damage})`)
  // Divine Smite (paladin 2): ready it, the next melee hit spends a slot: +2d8
  let p = fight(mk('paladin', 2), ogreAt(2, 1))
  const slots = p.units.hero.slots
  p = apply(p, { t: 'smite', id: 'hero' }).state
  const sm = apply(p, { t: 'attack', id: 'hero', target: 'o', attack: 'longsword', faces: [15, 4, 5, 6] })
  const se = sm.events.find((e) => e.t === 'attack')
  assert.ok(se.smite && se.damage === 4 + 3 + 5 + 6, `${se.damage}`)
  assert.equal(sm.state.units.hero.slots, slots - 1); assert.equal(sm.state.units.hero.bonus, false)
  // Hunter's Mark (rangers have it): +1d6 on weapon hits against the marked foe
  let g = fight(mk('ranger', 2, { equipment: { armor: 'leather', weapons: ['longbow'] } }), ogreAt(6, 1))
  assert.ok(g.units.hero.spells.some((x) => x.id === 'hunters-mark'))
  g = apply(g, { t: 'cast', id: 'hero', spell: 'hunters-mark', target: 'o' }).state
  const bow = g.units.hero.attacks[0]
  const mh = apply(g, { t: 'attack', id: 'hero', target: 'o', attack: bow.id, faces: [15, 5, 3] }).events.find((e) => e.t === 'attack')
  assert.ok(mh.hit && mh.damage >= 5 + 3, 'the mark adds a d6')
  // Magic Missile never misses; Eldritch Blast fires two beams at level 5; Fire Bolt rolls 2d10 at 5
  assert.equal(scaleCantrip({ id: 'eldritch-blast', ...BOARD_SPELLS['eldritch-blast'] }, 5).beams, 2)
  assert.equal(scaleCantrip({ id: 'fire-bolt', ...BOARD_SPELLS['fire-bolt'] }, 5).dice, '2d10')
  assert.equal(scaleCantrip({ id: 'fire-bolt', ...BOARD_SPELLS['fire-bolt'] }, 4).dice, '1d10')
})

test('monster abilities (SRD 5.2): Multiattack, Prone, a ghoul\'s paralysis, breath in a cone, webs, Parry, Undead Fortitude', async () => {
  const { cone } = await import('../src/board-core.js')
  const at = (id, pos, o = {}) => ({ ...monsterUnit(monsterById(id), { id: id.split('-')[0], pos }), ...o })
  const fight = (units, first) => { for (let seed = 1; ; seed++) { const s = newFight({ board: makeBoard({ w: 10, h: 10 }), units, seed }); if (current(s).id === first) return s } }
  // the owlbear: two Rends in one action
  let s = fight([hero({ pos: { x: 3, y: 1 } }), at('owlbear', { x: 1, y: 1 })], 'owlbear')
  assert.equal(s.units.owlbear.perAction, 2)
  s = apply(s, { t: 'attack', id: 'owlbear', target: 'hero', attack: 'a0', faces: [2] }).state
  assert.equal(s.units.owlbear.attacksLeft, 1)
  // a wolf's bite knocks a Medium hero Prone; standing up costs half the speed
  let w = fight([hero({ pos: { x: 2, y: 1 } }), at('wolf', { x: 1, y: 1 }, { traits: [] })], 'wolf')
  const bite = apply(w, { t: 'attack', id: 'wolf', target: 'hero', attack: 'a0', faces: [15, 3] })
  assert.ok(bite.events.some((e) => e.t === 'prone') && bite.state.units.hero.prone)
  const hs = apply(bite.state, { t: 'end', id: 'wolf' }).state
  assert.equal(hs.units.hero.ft, 15, 'stood up: half of 30 ft left'); assert.equal(hs.units.hero.prone, false)
  // a ghoul's claw: CON DC 10 or Paralyzed until the end of its next turn; hits from next to it are critical
  let g = fight([hero({ pos: { x: 2, y: 1 }, saves: { CON: 0 } }), at('ghoul', { x: 1, y: 1 })], 'ghoul')
  const claw = g.units.ghoul.attacks.find((a) => a.name === 'Claw')
  g = apply(g, { t: 'attack', id: 'ghoul', target: 'hero', attack: claw.id, faces: [15, 3, 2] }).state
  assert.equal(g.units.hero.paralyzed, true)
  // the green wyrmling breathes a 15-ft cone: everyone in it saves, half on a success
  const b = makeBoard({ w: 10, h: 10 })
  const c = cone(b, [{ x: 1, y: 1 }], { x: 4, y: 1 }, 15)
  assert.ok(c.some((x) => x.x === 2 && x.y === 1) && c.some((x) => x.x === 4 && x.y === 1) && !c.some((x) => x.x === 5))
  let d = fight([hero({ pos: { x: 3, y: 1 }, saves: { CON: 0 } }), at('green-dragon-wyrmling', { x: 1, y: 1 })], 'green')
  const br = apply(d, { t: 'breath', id: 'green', target: 'hero', faces: [3, 3, 3, 3, 3, 3, 15] })
  const sv = br.events.find((e) => e.t === 'save')
  assert.ok(sv.saved && sv.damage === 9, `18 halved (${sv.damage})`)
  assert.equal(br.state.units.green.breath.ready, false)
  // a giant spider's web: Restrained (attacks against it have advantage) until torn
  let sp = fight([hero({ pos: { x: 6, y: 1 }, saves: { DEX: 0 } }), at('giant-spider', { x: 1, y: 1 })], 'giant')
  sp = apply(sp, { t: 'web', id: 'giant', target: 'hero', faces: [2] }).state
  assert.ok(sp.units.hero.restrained)
  // Undead Fortitude: a zombie dropped to 0 by a slash may stay at 1 HP
  let z = fight([hero({ pos: { x: 2, y: 1 } }), at('zombie', { x: 1, y: 1 }, { hp: 3 })], 'hero')
  const zr = apply(z, { t: 'attack', id: 'hero', target: 'zombie', attack: 'longsword', faces: [15, 3, 20] })
  assert.ok(zr.events.some((e) => e.t === 'fortitude')); assert.equal(zr.state.units.zombie.hp, 1)
  // Parry: the bandit captain turns a melee hit by less than 2 into a miss
  let p = fight([hero({ pos: { x: 2, y: 1 } }), at('bandit-captain', { x: 1, y: 1 })], 'hero')
  const ac = p.units.bandit.ac
  const pr = apply(p, { t: 'attack', id: 'hero', target: 'bandit', attack: 'longsword', faces: [ac - 5] })
  assert.ok(pr.events.find((e) => e.t === 'attack').parried)
})

test('area spells (SRD 5.2): shapes, everyone in the area saves, half on a success, friends too; slots by level; Spirit Guardians', async () => {
  const { sphere, cube, cone } = await import('../src/board-core.js')
  const { BOARD_SPELLS, areaCells, caughtIn, hasSlot, spendSlot } = await import('../src/rules-core.js')
  const b = makeBoard({ w: 10, h: 10 })
  assert.equal(sphere(b, { x: 5, y: 5 }, 10).length, 25, 'a 10-ft radius: 5×5 squares')
  assert.equal(cube(b, [{ x: 1, y: 5 }], { x: 6, y: 5 }, 15).length, 9, 'a 15-ft cube: 3×3 squares')
  assert.ok(cube(b, [{ x: 1, y: 5 }], { x: 6, y: 5 }, 15).every((c) => c.x >= 2 && c.x <= 4), 'on the side it points to')
  assert.equal(cone(b, [{ x: 1, y: 5 }], { x: 6, y: 5 }, 15).length, 7)
  // slots by level: a level-3 spell needs a slot of 3 or higher; the lowest that fits is spent
  const u = { slots: 3, slotsBy: { 1: 2, 3: 1 } }
  assert.equal(hasSlot(u, 2), true); assert.equal(spendSlot(u, 2), 3); assert.equal(hasSlot(u, 2), false); assert.equal(u.slots, 2)
  // a wizard's Fireball at two goblins and a friend standing too close
  const caster = hero({ id: 'hero', pos: { x: 1, y: 8 }, spells: [{ id: 'fireball', ...BOARD_SPELLS.fireball }], slots: 1, slotsBy: { 3: 1 }, spellDC: 15 })
  const gob = (id, x, y) => ({ ...monsterUnit(monsterById('goblin-warrior'), { id, pos: { x, y } }), saves: { DEX: 0 } })
  const friend = hero({ id: 'hero-2', name: 'Bryn', pos: { x: 6, y: 3 }, saves: { DEX: 0 } })
  let s = heroFirst([caster, gob('g1', 5, 2), gob('g2', 6, 2), friend])
  const who = caughtIn(s, s.units.hero, BOARD_SPELLS.fireball, areaCells(s, s.units.hero, BOARD_SPELLS.fireball, { x: 5, y: 2 }))
  assert.deepEqual(who.map((x) => x.id).sort(), ['g1', 'g2', 'hero-2'])
  // 8d6 all 4s = 32: g1 fails (2), g2 saves (20: half 16), Bryn fails (3)
  const r = apply(s, { t: 'cast', id: 'hero', spell: 'fireball', at: { x: 5, y: 2 }, faces: [4, 4, 4, 4, 4, 4, 4, 4, 2, 20, 3] })
  const saves = r.events.filter((e) => e.t === 'save')
  assert.equal(saves.length, 3)
  assert.equal(saves.find((e) => e.id === 'g2').damage, 16)
  assert.equal(r.state.units['hero-2'].hp, Math.max(0, friend.hp - 32), 'friends burn too')
  assert.equal(r.state.units.hero.slots, 0)
  assert.equal(r.state.over, 'win', 'both goblins burned')
  // Thunderwave pushes a failed saver 10 ft away
  const tw = hero({ id: 'hero', pos: { x: 3, y: 3 }, spells: [{ id: 'thunderwave', ...BOARD_SPELLS.thunderwave }], slots: 1, slotsBy: { 1: 1 }, spellDC: 15 })
  let t = heroFirst([tw, { ...gob('g1', 4, 3), saves: { CON: 0 } }]) // (row 5 has the test board's tree)
  const tr = apply(t, { t: 'cast', id: 'hero', spell: 'thunderwave', at: { x: 4, y: 3 }, faces: [1, 1, 2] })
  assert.ok(tr.events.some((e) => e.t === 'pushed')); assert.equal(tr.state.units.g1.pos.x, 6)
  // Spirit Guardians: a foe ending its turn in the aura saves (WIS) and takes radiant damage
  const cl = hero({ id: 'hero', pos: { x: 3, y: 5 }, spells: [{ id: 'spirit-guardians', ...BOARD_SPELLS['spirit-guardians'] }], slots: 1, slotsBy: { 3: 1 }, spellDC: 14 })
  let g = heroFirst([cl, { ...gob('g1', 4, 5), saves: { WIS: 0 } }])
  g = apply(g, { t: 'cast', id: 'hero', spell: 'spirit-guardians' }).state
  g = apply(g, { t: 'end', id: 'hero' }).state
  const gEnd = apply(g, { t: 'end', id: current(g).id, faces: [2, 3, 3, 3] })
  assert.ok(gEnd.events.some((e) => e.t === 'save' && e.spell === 'Spirit Guardians' && !e.saved && e.damage === 9))
})

test('every quest: each creature starts on open squares that fit its whole body, none overlapping', async () => {
  const { inBounds, isBlocked, key } = await import('../src/board-core.js')
  const { cellsOf } = await import('../src/rules-core.js')
  for (const c of CHALLENGES) {
    const s = startChallenge(c, { seed: 1 })
    const taken = new Set()
    for (const u of Object.values(s.units)) for (const x of cellsOf(s, u)) {
      assert.ok(inBounds(s.board, x) && !isBlocked(s.board, x), `${c.id}: ${u.name} on a blocked square ${key(x)}`)
      assert.ok(!taken.has(key(x)), `${c.id}: ${u.name} overlaps at ${key(x)}`); taken.add(key(x))
    }
  }
})

test('spells as the SRD 5.2 says: darts and beams split, Bless on saves, Guiding Bolt and Vicious Mockery wear off, marks move, Chromatic Orb leaps', async () => {
  const { BOARD_SPELLS, scaleCantrip } = await import('../src/rules-core.js')
  const sp = (id, level = 1) => scaleCantrip({ id, ...BOARD_SPELLS[id] }, level)
  const gob = (id, x, y, o = {}) => ({ ...monsterUnit(monsterById('goblin-warrior'), { id, pos: { x, y }, hp: 30 }), maxHp: 30, ...o })
  const caster = (spells, o = {}) => hero({ id: 'hero', pos: { x: 1, y: 1 }, spells, slots: 4, slotsBy: { 1: 4 }, spellAttack: 6, spellDC: 14, spellMod: 3, ...o })
  const board = makeBoard({ w: 10, h: 10 })
  const first = (units) => { for (let seed = 1; ; seed++) { const s = newFight({ board, units, seed }); if (current(s).id === 'hero') return s } }
  const until = (s, id) => { for (let i = 0; i < 12 && current(s).id !== id; i++) s = apply(s, { t: 'end', id: current(s).id }).state; return s }
  // Magic Missile: three darts, each 1d4 + 1, to one creature or several
  let s = first([caster([sp('magic-missile')]), gob('g1', 5, 1), gob('g2', 6, 3)])
  let r = apply(s, { t: 'cast', id: 'hero', spell: 'magic-missile', targets: ['g1', 'g1', 'g2'], faces: [1, 1, 4] })
  const autos = r.events.filter((e) => e.t === 'auto')
  assert.deepEqual(autos.map((e) => [e.target, e.darts, e.damage]), [['g1', 2, 4], ['g2', 1, 5]])
  assert.equal(r.state.units.g1.hp, 26); assert.equal(r.state.units.g2.hp, 25)
  // Eldritch Blast at level 5: two beams, two attack rolls, two different targets
  s = first([caster([sp('eldritch-blast', 5)]), gob('g1', 5, 1, { ac: 10 }), gob('g2', 6, 3, { ac: 10 })])
  r = apply(s, { t: 'cast', id: 'hero', spell: 'eldritch-blast', targets: ['g1', 'g2'], faces: [15, 4, 15, 6] })
  assert.deepEqual(r.events.filter((e) => e.t === 'attack').map((e) => [e.target, e.damage]), [['g1', 4], ['g2', 6]])
  // Bless adds 1d4 to saving throws too (a blessed hero in a Fireball)
  const wiz = hero({ id: 'hero', pos: { x: 1, y: 8 }, spells: [{ id: 'fireball', ...BOARD_SPELLS.fireball }], slots: 1, slotsBy: { 3: 1 }, spellDC: 15 })
  const friend = hero({ id: 'hero-2', name: 'Bryn', pos: { x: 5, y: 2 }, saves: { DEX: 0 }, blessed: 'x' })
  s = first([wiz, gob('g1', 5, 3), friend])
  r = apply(s, { t: 'cast', id: 'hero', spell: 'fireball', at: { x: 5, y: 2 }, faces: [3, 3, 3, 3, 3, 3, 3, 3, 10, 4, 10] })
  const bs = r.events.find((e) => e.t === 'save' && e.id === 'hero-2')
  assert.ok(bs.bless >= 1 && bs.total === bs.roll + bs.bless, 'the d4 rides on the save')
  // Guiding Bolt's light lasts until the end of the caster's next turn
  s = first([caster([sp('guiding-bolt')]), gob('g1', 5, 1, { ac: 5 })])
  s = apply(s, { t: 'cast', id: 'hero', spell: 'guiding-bolt', target: 'g1', faces: [15, 1, 1, 1, 1] }).state
  assert.ok(s.units.g1.marked)
  s = apply(s, { t: 'end', id: 'hero' }).state; s = until(s, 'hero')
  assert.ok(s.units.g1.marked, 'still lit through the goblin\'s turn')
  s = apply(s, { t: 'end', id: 'hero' }).state
  assert.ok(!s.units.g1.marked, 'gone at the end of the caster\'s next turn')
  // Vicious Mockery: disadvantage only until the end of the target's next turn
  s = first([caster([sp('vicious-mockery')]), gob('g1', 5, 1, { saves: { WIS: 0 } })])
  s = apply(s, { t: 'cast', id: 'hero', spell: 'vicious-mockery', target: 'g1', faces: [1, 3] }).state
  assert.ok(s.units.g1.mocked)
  s = apply(s, { t: 'end', id: 'hero' }).state; s = apply(s, { t: 'end', id: 'g1' }).state
  assert.ok(!s.units.g1.mocked, 'worn off at the end of its turn')
  // Hunter's Mark adds its d6 to a spell attack's hit too, and moves without a new slot when its creature drops
  s = first([caster([sp('hunters-mark'), sp('fire-bolt')]), gob('g1', 5, 1, { ac: 5, hp: 3, maxHp: 3 }), gob('g2', 6, 3)])
  s = apply(s, { t: 'cast', id: 'hero', spell: 'hunters-mark', target: 'g1' }).state
  const fb = apply(s, { t: 'cast', id: 'hero', spell: 'fire-bolt', target: 'g1', faces: [15, 1, 2] })
  assert.equal(fb.events.find((e) => e.t === 'attack').damage, 1 + 2, 'Fire Bolt 1 + the mark\'s 2')
  s = apply(fb.state, { t: 'end', id: 'hero' }).state; s = until(s, 'hero')
  const slots = s.units.hero.slots
  s = apply(s, { t: 'cast', id: 'hero', spell: 'hunters-mark', target: 'g2' }).state
  assert.equal(s.units.hero.slots, slots, 'moved for free'); assert.equal(s.units.hero.markTarget, 'g2')
  // Chromatic Orb: two matching damage dice and it leaps to another creature within 30 ft
  s = first([caster([sp('chromatic-orb')]), gob('g1', 5, 1, { ac: 5 }), gob('g2', 6, 2, { ac: 5 })])
  r = apply(s, { t: 'cast', id: 'hero', spell: 'chromatic-orb', target: 'g1', faces: [15, 4, 4, 1, 15, 2, 3, 5] })
  assert.ok(r.events.some((e) => e.t === 'leap' && e.target === 'g2'))
  assert.equal(r.events.filter((e) => e.t === 'attack').length, 2)
})
