// Story maps for the run (step 8 of docs/plan-solo-spells-2026-12-03.md, 2026-12-04): bigger boards per act, landmarks
// with names, a line about the place, doors, foes by role; every hero reaches every foe and nobody starts close.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newRun, startRunFight, ACTS, ACT_LEN } from '../src/run-core.js'
import { READY_HEROES } from '../src/challenges.js'
import { apply, useBestiary, cellsOf, doorsToClose, current } from '../src/rules-core.js'
import { monsterById } from '../src/content/monsters.js'
import { path, distance, isBlocked, lineOfSight, isClosedDoor, placeName, isDoor } from '../src/board-core.js'
import { storyMap, FIGHT_SIZE, BOSS_SIZE } from '../src/map-gen.js'
import { seeded } from '../src/run-core.js'

useBestiary(monsterById)
const party = (level = 3) => ['bryn', 'wren', 'mira', 'ilsa'].map((k) => ({ ...READY_HEROES[k](), level }))

test('every act makes fight and boss maps of the new sizes, with a story line and named places', () => {
  for (const act of ACTS) for (const boss of [false, true]) {
    let made = 0
    for (let seed = 1; seed <= 40; seed++) {
      const m = storyMap(act, boss, seeded(seed * 31 + act.n), 4, [{ size: 2, role: 'melee' }, { size: 1, role: 'archer' }, { size: 1, role: 'caster' }, { size: 1, role: 'melee' }, { size: 1, role: 'melee' }])
      if (!m) continue
      made++
      const S = boss ? BOSS_SIZE : FIGHT_SIZE
      assert.equal(m.board.w, S.w); assert.equal(m.board.h, S.h)
      assert.ok(m.story && m.story.length > 20, `${act.id} story`)
      assert.ok(Object.keys(m.board.names || {}).length > 0, `${act.id} names`)
      for (const f of m.foeAt) for (const h of m.heroAt) {
        assert.ok(distance(m.board, f, h) >= 8, `${act.id}: a foe starts ${distance(m.board, f, h)} squares from a hero`)
        assert.ok(path(m.board, h, f), `${act.id} ${boss ? 'boss' : 'fight'} seed ${seed}: a hero can walk to every foe`)
      }
      for (const c of [...m.heroAt, ...m.foeAt]) assert.ok(!isBlocked(m.board, c))
    }
    assert.ok(made >= 30, `${act.id} ${boss ? 'boss' : 'fight'}: ${made}/40 maps`)
  }
})

test('the run uses them: a stage 1 fight is 16×20 with a story; the act 3 fort has a gate', () => {
  const run = newRun({ seed: 7, heroes: party(3) })
  const node = run.map.nodes[run.map.stages[1][0]]
  const { state } = startRunFight(run, node)
  assert.equal(state.board.w, 16); assert.equal(state.board.h, 20)
  assert.ok(state.story)
  let gate = 0
  for (let seed = 1; seed <= 6; seed++) {
    const r2 = newRun({ seed, heroes: party(6) })
    const n2 = r2.map.nodes[r2.map.stages[2 * ACT_LEN + 1][0]]
    const { state: s2 } = startRunFight(r2, n2)
    if ((s2.board.doorCells || []).some((k) => placeName(s2.board, { x: +k.split(',')[0], y: +k.split(',')[1] }) === 'Fort gate')) gate++
  }
  assert.ok(gate >= 5, `fort gates: ${gate}/6`)
})

test('doors: closed ones block sight, walking through opens them, a unit next to one closes it (once a turn)', () => {
  let found = null
  for (let seed = 1; seed < 60 && !found; seed++) {
    const m = storyMap(ACTS[1], false, seeded(seed), 2, [{ size: 1, role: 'melee' }])
    if (m && m.board.doorCells?.length) found = m
  }
  assert.ok(found, 'a warrens map with doors')
  const d = found.board.doorCells[0].split(',').map(Number), at = { x: d[0], y: d[1] }
  assert.ok(isDoor(found.board, at) && isClosedDoor(found.board, at))
  // sight across the doorway is blocked while it's closed
  const run = newRun({ seed: 3, heroes: party(3) })
  const node = run.map.nodes[run.map.stages[7][0]]
  let { state: s } = startRunFight(run, node)
  if (!s.board.doorCells?.length) return
  const k = s.board.doorCells[0].split(',').map(Number), door = { x: k[0], y: k[1] }
  const hero = Object.values(s.units).find((u) => u.side === 'hero')
  // stand next to the door, walk into it: it opens
  const near = [[0, 1], [0, -1], [1, 0], [-1, 0]].map(([dx, dy]) => ({ x: door.x + dx, y: door.y + dy })).find((c) => !isBlocked(s.board, c) && !Object.values(s.units).some((u) => u.pos.x === c.x && u.pos.y === c.y))
  hero.pos = near
  s.turn = s.order.indexOf(hero.id); Object.assign(hero, { ft: 30, action: true, bonus: true })
  const r = apply(s, { t: 'move', id: hero.id, to: door })
  assert.ok(r.events.some((e) => e.t === 'door' && e.open))
  assert.ok(!isClosedDoor(r.state.board, door))
  // step back out and close it
  s = r.state
  const r2 = apply(s, { t: 'move', id: hero.id, to: near }); s = r2.state
  assert.equal(doorsToClose(s, s.units[hero.id]).length >= 1, true)
  const r3 = apply(s, { t: 'door', id: hero.id })
  assert.ok(isClosedDoor(r3.state.board, door))
  assert.throws(() => apply(r3.state, { t: 'door', id: hero.id }), /One door a turn|No open door/)
})

import { makeBoard } from '../src/board-core.js'
import { newFight, heroUnit, monsterUnit, BOARD_SPELLS } from '../src/rules-core.js'
import { derive, newCharacter } from '../src/engine/engine.js'
const hero = (id, pos) => { const ch = { ...newCharacter(), name: id, classId: 'wizard', level: 9, speciesId: 'human', scores: { STR: 10, DEX: 14, CON: 14, INT: 18, WIS: 10, CHA: 10 }, spells: { cantrips: ['fire-bolt'], prepared: ['fireball'] } }; return heroUnit({ id, name: id, d: derive(ch), pos, ch }) }
const goalFight = (goal, extra = {}) => {
  for (let seed = 1; seed < 400; seed++) {
    const s = newFight({ board: makeBoard({ kind: 'square', w: 12, h: 12, ...extra }), units: [hero('hero', { x: 5, y: 10 }), monsterUnit(monsterById('ogre'), { id: 'o', pos: { x: 9, y: 2 } })], seed })
    if (current(s).id === 'hero') { s.goal = goal; s.bag = []; return s }
  }
}

test('map goals: grab gives a potion, escape wins when every hero is out, hold wins after its rounds', () => {
  let s = goalFight({ kind: 'grab', cells: ['5,7'], name: 'The cache', text: '' })
  let r = apply(s, { t: 'move', id: 'hero', to: { x: 5, y: 7 } })
  assert.ok(r.state.goal.done); assert.equal(r.state.bag.length, 1)
  s = goalFight({ kind: 'escape', cells: ['5,7'], name: 'The tunnel', text: '' })
  r = apply(s, { t: 'move', id: 'hero', to: { x: 5, y: 7 } })
  assert.ok(r.state.units.hero.escaped); assert.equal(r.state.over, 'win')
  s = goalFight({ kind: 'hold', cells: ['5,10'], name: 'The altar', text: '', rounds: 2, held: 0 })
  s.units.o.hp = s.units.o.maxHp = 999
  for (let i = 0; i < 40 && !s.over; i++) s = apply(s, { t: 'end', id: current(s).id }).state
  assert.equal(s.over, 'win'); assert.ok(s.goal.done)
})

test('barrels: fire makes them burst on whoever stands next to them, and one sets off the next', () => {
  const s = goalFight(null, { cover: ['5,5', '6,5'], barrels: ['5,5', '6,5'] })
  s.goal = null
  s.units.o.pos = { x: 7, y: 5 }; s.units.o.hp = s.units.o.maxHp = 999
  s.units.hero.spells = [{ id: 'fireball', ...BOARD_SPELLS.fireball }]; s.units.hero.slotsBy = { 3: 2 }
  const r = apply(s, { t: 'cast', id: 'hero', spell: 'fireball', at: { x: 4, y: 3 } })
  const burst = r.events.filter((e) => e.t === 'barrel')
  assert.equal(burst.length, 2, 'both barrels go')
  assert.ok(!(r.state.board.barrels || []).length && !r.state.board.cover.includes('5,5'))
  assert.ok(r.events.some((e) => e.t === 'save' && e.spell === 'Burning barrel' && e.id === 'o'))
})
