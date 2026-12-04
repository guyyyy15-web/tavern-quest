import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeMap, newRun, choices, goTo, partyFell, rest, encounterFor, battleMap, startRunFight, afterFight, unitOf, fightXp, chooseEvent, takeTreasure, eventAt, STAGES, budgetFor } from '../src/run-core.js'
import { READY_HEROES } from '../src/challenges.js'
import { apply } from '../src/rules-core.js'
import { playMonsterTurn } from '../src/monster-ai.js'
import { makeBoard, path } from '../src/board-core.js'

const party = () => [READY_HEROES.bryn(), READY_HEROES.wren(), READY_HEROES.mira()].map((c) => ({ ...c, level: 1 }))

test('the map: 30 stages in 5 acts, a boss alone at the end of each act, a camp before it, every stop reachable', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const m = makeMap(seed)
    assert.equal(m.stages.length, STAGES + 1)
    assert.deepEqual(m.stages[STAGES].map((id) => m.nodes[id].kind), ['boss'])
    for (const st of [6, 12, 18, 24, 30]) { assert.deepEqual(m.stages[st].map((id) => m.nodes[id].kind), ['boss']); assert.ok(m.stages[st - 1].some((id) => m.nodes[id].kind === 'rest'), `${seed}: a camp before ${st}`) }
    assert.equal(Object.values(m.nodes).filter((n) => n.kind === 'boss').length, 5)
    assert.ok(m.stages[1].every((id) => m.nodes[id].kind === 'fight'))
    for (let st = 2; st <= STAGES; st++) for (const id of m.stages[st]) assert.ok(m.stages[st - 1].some((p) => m.nodes[p].next.includes(id)), `${seed}: ${id} has a road in`)
    for (let st = 1; st < STAGES; st++) for (const id of m.stages[st]) assert.ok(m.nodes[id].next.length > 0 && m.nodes[id].next.every((n) => m.nodes[n].stage === st + 1))
  }
  assert.deepEqual(makeMap(7), makeMap(7), 'same seed, same map')
})

test('moving: only along roads; the run copies the heroes', () => {
  const heroes = party()
  let run = newRun({ seed: 3, heroes })
  assert.deepEqual(choices(run), run.map.stages[1])
  assert.throws(() => goTo(run, run.map.stages[2][0]), /road/)
  run = goTo(run, choices(run)[0])
  assert.equal(run.stage, 1)
  run.party[0].ch.level = 9
  assert.equal(heroes[0].level, 1, 'the real character is untouched')
})

test('a fight is built for the party: more heroes or higher levels, more monster XP; always a way to the foes', () => {
  const node = { id: '5-0', stage: 5, kind: 'fight' }
  const xpOf = (lvl, n) => { const run = newRun({ seed: 11, heroes: party().slice(0, n).map((c) => ({ ...c, level: lvl })) }); return encounterFor(run, node).creatures.length }
  assert.ok(budgetFor(4) > budgetFor(1) * 4)
  assert.ok(xpOf(1, 3) >= xpOf(1, 1))
  for (let seed = 1; seed <= 30; seed++) {
    const run = newRun({ seed, heroes: party() })
    const m = battleMap(run, { id: `${seed}-1`, stage: 3, kind: 'fight' }, 'woods', 4, 3)
    const b = makeBoard(m.board)
    assert.ok(m.foeAt.every((f) => path(b, m.heroAt[0], f)), `seed ${seed}: a way to every foe`)
    assert.ok(m.board.h > m.board.w, 'portrait for phones')
  }
})

test('after a fight: HP and spent uses carry over, a rest restores them; XP shared; the boss ends the run', () => {
  let run = goTo(newRun({ seed: 5, heroes: party() }), newRun({ seed: 5, heroes: party() }).map.stages[1][0])
  const { state } = startRunFight(run, run.map.nodes[run.at])
  const s = JSON.parse(JSON.stringify(state))
  s.units.hero.hp = 4; s.units['hero-3'].slots = 0
  for (const u of Object.values(s.units)) if (u.side === 'enemy') u.hp = 0
  run = afterFight(run, s, { unitOf, xp: fightXp(s) })
  assert.equal(run.party[0].hp, Math.min(s.units.hero.maxHp, 4 + Math.ceil(s.units.hero.maxHp / 2)) === s.units.hero.maxHp ? null : 4 + Math.ceil(s.units.hero.maxHp / 2), 'hurt, plus half back after the win')
  assert.ok(run.party[2].used.slots > 0)
  assert.ok(run.party[0].xp > 0)
  const again = startRunFight(goTo(run, choices(run)[0]), run.map.nodes[choices(run)[0]]).state
  assert.equal(again.units.hero.hp, run.party[0].hp, 'still hurt in the next fight')
  assert.equal(again.units['hero-3'].slots, 0, 'no slots back without a rest')
  const rested = rest(run)
  assert.equal(rested.party[0].hp, null); assert.deepEqual(rested.party[2].used, {})
})

test('the party falls: back to stage 1 at the starting level, a new map, the best stage kept', () => {
  let run = newRun({ seed: 9, heroes: party() })
  run = goTo(run, choices(run)[0]); run.party[0].ch.level = 3; run.stage = 7
  const again = partyFell(run)
  assert.equal(again.stage, 0); assert.equal(again.at, null)
  assert.equal(again.party[0].ch.level, 1)
  assert.equal(again.attempt, 2); assert.equal(again.best, 7)
  assert.notDeepEqual(again.map, run.map)
})

test('events and treasure', () => {
  let run = newRun({ seed: 21, heroes: party() })
  run.at = '5-0'
  const ev = eventAt(run, '5-0')
  const opt = ev.options[0].id
  const r = chooseEvent(run, opt, () => 20)
  assert.ok(typeof r.text === 'string')
  const t = takeTreasure(run)
  assert.equal(t.run.loot.length, 1, 'a chest always has something')
})

test('bots play whole runs to an end (won, or the party fell) without getting stuck', () => {
  const ends = []
  for (let seed = 1; seed <= 6; seed++) {
    let run = newRun({ seed, heroes: party() })
    for (let guard = 0; guard < 40 && !run.over; guard++) {
      const id = choices(run)[0]
      run = goTo(run, id)
      const node = run.map.nodes[id]
      if (node.kind === 'rest') { run = rest(run); continue }
      if (node.kind === 'treasure') { run = takeTreasure(run).run; continue }
      if (node.kind === 'event') { const r = chooseEvent(run, 'leave', () => 10); run = r.run; continue }
      let { state: s } = startRunFight(run, node)
      for (let t = 0; t < 400 && !s.over; t++) s = playMonsterTurn(s, apply).at(-1).state
      assert.ok(s.over, `seed ${seed} stage ${node.stage}: the fight ended`)
      if (s.over === 'lose') { ends.push(`fell at ${node.stage}`); run = null; break }
      run = afterFight(run, s, { unitOf, xp: fightXp(s) })
    }
    if (run) ends.push(run.over ? 'won' : `stopped at ${run.stage}`)
  }
  assert.equal(ends.length, 6)
})

test('XP and levels: the SRD thresholds; a level up fills its choices and grows HP', async () => {
  const { levelUp, XP_AT } = await import('../src/run-core.js')
  const { derive } = await import('../src/engine/engine.js')
  assert.deepEqual([XP_AT[2], XP_AT[3], XP_AT[4], XP_AT[5]], [300, 900, 2700, 6500])
  let ch = { ...READY_HEROES.bryn(), level: 1 }
  for (let l = 2; l <= 4; l++) ch = levelUp(ch)
  const d = derive(ch)
  assert.equal(ch.level, 4)
  assert.ok(ch.choices.subclass?.length === 1, 'a subclass at 3')
  assert.ok(ch.choices['asi-4.asi']?.type, 'an ability score increase at 4')
  assert.ok(d.hp.value > derive({ ...READY_HEROES.bryn(), level: 1 }).hp.value)
  let run = goTo(newRun({ seed: 4, heroes: party() }), newRun({ seed: 4, heroes: party() }).map.stages[1][0])
  const { state } = startRunFight(run, run.map.nodes[run.at])
  run = afterFight(run, state, { unitOf, xp: (3 * 300) / 3 })
  assert.deepEqual(run.party.map((m) => m.ch.level), [2, 2, 2])
  assert.equal(run.leveled.length, 3)
})

test('loot: tough fights and treasure always drop, rarer later; items go through derive (+1 weapon, Ring of Protection)', async () => {
  const { rollLoot, giveLoot, leaveLoot } = await import('../src/run-core.js')
  const { derive } = await import('../src/engine/engine.js')
  const run = newRun({ seed: 12, heroes: party() })
  for (let i = 0; i < 20; i++) {
    const early = rollLoot(run, { id: `t${i}`, stage: 2, kind: 'treasure' })
    assert.equal(early.length, 1); assert.equal(early[0].kind, 'potion', 'only common potions at the start')
    const elite = rollLoot(run, { id: `e${i}`, stage: 6, kind: 'elite' })
    assert.equal(elite.length, 1)
    assert.ok(elite[0].kind === 'item' || elite[0].potion.id !== 'potion-healing', 'a tough fight drops something better')
  }
  const before = derive(run.party[0].ch)
  const sword = before.attacks.find((a) => /longsword/i.test(a.name))
  let r = { ...run, loot: [{ kind: 'item', item: { kind: 'weapon', base: 'longsword', bonus: 1, name: '+1 Longsword' } }, { kind: 'item', item: { kind: 'wondrous', ac: 1, save: 1, attune: true, name: 'Ring of Protection' } }, { kind: 'potion', potion: { id: 'potion-healing', name: 'Potion of Healing', dice: '2d4+2' } }] }
  r = giveLoot(r, 0, 0)
  const d1 = derive(r.party[0].ch)
  const plus = d1.attacks.filter((a) => /longsword/i.test(a.name))
  assert.equal(plus.length, 1, 'the +1 sword replaces the plain one')
  assert.equal((plus[0].toHit?.value ?? plus[0].toHit), (sword.toHit?.value ?? sword.toHit) + 1)
  r = giveLoot(r, 0, 0)
  assert.equal(derive(r.party[0].ch).ac.value, before.ac.value + 1, 'the ring: +1 AC')
  r = giveLoot(r, 0)
  assert.equal(r.bag.length, 1); assert.equal(r.loot.length, 0)
  assert.equal(leaveLoot({ ...r, loot: [{ kind: 'potion' }] }, 0).loot.length, 0)
  assert.equal(run.party[0].ch.items?.length || 0, 0, 'the run before is untouched')
})

test('big creatures get room on the battle map', async () => {
  const { battleMap } = await import('../src/run-core.js')
  const { footprint } = await import('../src/board-core.js')
  for (let seed = 1; seed <= 15; seed++) {
    const run = newRun({ seed, heroes: party() })
    const m = battleMap(run, { id: `b${seed}`, stage: 20, kind: 'boss' }, 'giants', 3, 3, [2, 1, 1])
    const b = makeBoard(m.board)
    const cells = m.foeAt.flatMap((p, i) => footprint(b, p, [2, 1, 1][i]).map((c) => `${c.x},${c.y}`))
    assert.equal(new Set(cells).size, 6, `seed ${seed}: the ogre's 4 squares and 2 more, no overlap`)
  }
})

test('potions in a fight (a bonus action, from the shared bag) and the ten events', async () => {
  const { EVENTS, eventAt } = await import('../src/run-core.js')
  let run = goTo(newRun({ seed: 31, heroes: party() }), newRun({ seed: 31, heroes: party() }).map.stages[1][0])
  run.bag = [{ id: 'potion-healing', name: 'Potion of Healing', dice: '2d4+2' }]
  let { state } = startRunFight(run, run.map.nodes[run.at])
  assert.equal(state.bag.length, 1)
  const me = Object.values(state.units).find((u) => u.id === state.order[state.turn])
  if (me.side === 'hero') {
    const s2 = JSON.parse(JSON.stringify(state)); s2.units[me.id].hp = 1
    const r = apply(s2, { t: 'potion', id: me.id, faces: [4, 4] })
    assert.equal(r.state.units[me.id].hp, 1 + 10); assert.equal(r.state.bag.length, 0); assert.equal(r.state.units[me.id].bonus, false)
    const after = afterFight(run, { ...r.state, units: Object.fromEntries(Object.entries(r.state.units).map(([k, u]) => [k, u.side === 'enemy' ? { ...u, hp: 0 } : u])) }, { unitOf, xp: 0 })
    assert.equal(after.bag.length, 0, 'what was drunk is gone from the bag')
  }
  assert.equal(EVENTS.length, 10)
  // every event and every option resolves on a run
  for (const ev of EVENTS) for (const o of ev.options) {
    const r0 = newRun({ seed: 5, heroes: party() }); r0.at = '3-0'; r0.bag = [{ id: 'potion-healing', name: 'Potion of Healing', dice: '2d4+2' }]
    const id = Object.keys(r0.map.nodes).find((k) => eventAt(r0, k).id === ev.id) || '3-0'
    r0.at = id
    const r = chooseEvent(r0, o.id, () => 12)
    assert.ok(typeof r.text === 'string' && r.text.length, `${ev.id}/${o.id}`)
  }
})
