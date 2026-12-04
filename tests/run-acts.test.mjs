// The run in five acts (2026-12-03): act themes, act bosses scaled to the party, the boss's second phase, legendary
// and lair actions, a long rest and loot after an act's boss, the last boss wins the run, old runs move to the new road.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newRun, goTo, encounterFor, startRunFight, afterFight, unitOf, fightXp, ACTS, ACT_LEN, actOf, upgradeRun, scaleFoe, xpMultFor, THEMES, XP_MULT } from '../src/run-core.js'
import { READY_HEROES } from '../src/challenges.js'
import { apply, current, useBestiary, monsterUnit } from '../src/rules-core.js'
import { monsterById } from '../src/content/monsters.js'
import { playMonsterTurn } from '../src/monster-ai.js'

useBestiary(monsterById)
const party = (level = 1) => ['bryn', 'wren', 'mira'].map((k) => ({ ...READY_HEROES[k](), level }))
const bossFight = (act, level, seed = 5) => {
  const run = newRun({ seed, heroes: party(level) })
  const node = run.map.nodes[run.map.stages[act * ACT_LEN][0]]
  return { run, node, ...startRunFight(run, node, { seed }) }
}
const bossOf = (s) => Object.values(s.units).find((u) => u.boss)

test('five acts with their own themes and bosses; every creature exists', () => {
  assert.equal(ACTS.length, 5)
  assert.equal(actOf(1).id, 'wildwood'); assert.equal(actOf(6).id, 'wildwood'); assert.equal(actOf(7).id, 'warrens'); assert.equal(actOf(30).id, 'lair')
  assert.ok(ACTS[4].boss.final && ACTS[4].boss.legendary && ACTS[4].boss.lair)
  for (const a of ACTS) {
    for (const id of [a.boss.monster, ...a.boss.guards, ...(a.boss.phase2.summon || [])]) assert.ok(monsterById(id), `${a.id}: ${id}`)
    assert.ok(THEMES[a.theme].every((id) => monsterById(id)), a.theme)
  }
  // a fight in act 4 comes from the dead (or the neighbor theme)
  const run = newRun({ seed: 3, heroes: party(8) })
  const seen = new Set()
  for (let i = 0; i < 20; i++) seen.add(encounterFor(run, { id: `20-${i}`, stage: 20, kind: 'fight' }).theme)
  assert.ok([...seen].every((t) => ['dead', 'kobolds'].includes(t)), [...seen].join())
})

test('a boss fight: the act\'s boss (named, scaled to the party) and its guards, on the act\'s map', () => {
  const low = bossOf(bossFight(5, 6).state), high = bossOf(bossFight(5, 12).state)
  assert.equal(low.monster, 'young-red-dragon'); assert.equal(low.name, 'Cindermaw')
  assert.ok(high.maxHp > low.maxHp, 'a stronger party meets a tougher dragon')
  const { state, encounter } = bossFight(2, 4)
  assert.equal(bossOf(state).monster, 'hobgoblin-captain')
  assert.ok(encounter.creatures.filter((c) => !c.boss).every((c) => ACTS[1].boss.guards.includes(c.monster)))
  assert.equal(state.board.theme, 'cave')
  assert.equal(bossFight(5, 10).state.board.theme, 'lair')
  assert.ok(bossFight(3, 6).state.board.built, 'the fort')
  assert.equal(state.boss.name, 'Grask')
})

test('scaleFoe: HP, to hit and damage dice follow the factor', () => {
  const u = scaleFoe(monsterUnit(monsterById('owlbear'), { id: 'o', pos: { x: 0, y: 0 } }), 0.25)
  assert.ok(u.maxHp < 59 && u.maxHp >= 59 * 0.4 - 1); assert.ok(u.attacks[0].toHit < 7); assert.equal(u.attacks[0].damage, '1d8+5')
  const big = scaleFoe(monsterUnit(monsterById('owlbear'), { id: 'o', pos: { x: 0, y: 0 } }), 2)
  assert.ok(big.maxHp > 59 && big.attacks[0].toHit > 7)
})

test('bloodied at half HP: help arrives next to the boss and acts right after it; once', () => {
  let { state: s } = bossFight(1, 3)
  const b = bossOf(s)
  const hero = Object.values(s.units).find((u) => u.side === 'hero')
  b.hp = Math.floor(b.maxHp / 2) + 1; b.ac = -10
  hero.pos = { ...hero.pos }
  // put the hero next to the boss and let it hit
  while (current(s).id !== hero.id) s = apply(s, { t: 'end', id: current(s).id }).state
  const sb = s.units[b.id]
  sb.ac = -10; sb.hp = Math.floor(sb.maxHp / 2) + 1
  const spot = [{ x: sb.pos.x, y: sb.pos.y + sb.size }, { x: sb.pos.x - 1, y: sb.pos.y }, { x: sb.pos.x + sb.size, y: sb.pos.y }].find((c) => !Object.values(s.units).some((u) => u.id !== hero.id && u.pos.x === c.x && u.pos.y === c.y))
  s.units[hero.id].pos = spot
  const r = apply(s, { t: 'attack', id: hero.id, target: b.id, attack: s.units[hero.id].attacks[0].id, faces: [18, 8, 8, 8, 8] })
  const ph = r.events.find((e) => e.t === 'phase')
  assert.ok(ph, 'phase 2')
  assert.equal(ph.summoned.length, ACTS[0].boss.phase2.summon.length)
  const st = r.state
  for (const x of ph.summoned) { assert.ok(st.units[x.id]); assert.equal(st.order[st.order.indexOf(b.id) + 1 + ph.summoned.indexOf(x)], x.id) }
  assert.equal(st.units[b.id].boss.phase2.done, true)
  assert.equal(st.order[st.turn], hero.id, 'still the hero\'s turn')
})

test('the last boss: a legendary action after a hero\'s turn, back on its own turn; the lair erupts each round', () => {
  let { state: s } = bossFight(5, 10, 7)
  const b = bossOf(s)
  assert.equal(b.boss.legendary.left, b.boss.legendary.max)
  let legend = 0, lair = 0, refilled = false
  for (let i = 0; i < 60 && !s.over; i++) {
    const steps = playMonsterTurn(s, apply)
    for (const st of steps) for (const e of st.events) { if (e.t === 'legendary') legend++; if (e.t === 'lair') lair++; if (e.t === 'turn' && e.id === b.id && st.state.units[b.id].boss.legendary.left === b.boss.legendary.max) refilled = true }
    s = steps.at(-1).state
  }
  assert.ok(legend > 0 && lair > 0 && refilled, `${legend} legendary, ${lair} lair`)
})

test('after an act\'s boss: a long rest and loot; the last boss wins the run', () => {
  const { run, node, state } = bossFight(1, 3)
  const s = JSON.parse(JSON.stringify(state))
  s.units.hero.hp = 1
  for (const u of Object.values(s.units)) if (u.side === 'enemy') u.hp = 0
  let r = afterFight(goTo({ ...run, at: run.map.stages[ACT_LEN - 1][0], stage: ACT_LEN - 1 }, node.id), s, { unitOf, xp: fightXp(s) })
  assert.equal(r.party[0].hp, null, 'full HP')
  assert.equal(r.actDone, 1); assert.deepEqual(r.acts, [1]); assert.ok(!r.over)
  assert.ok(r.loot.length >= 2 && r.loot.some((l) => l.kind === 'item'), 'its treasure')
  const f = bossFight(5, 10)
  const s5 = JSON.parse(JSON.stringify(f.state))
  for (const u of Object.values(s5.units)) if (u.side === 'enemy') u.hp = 0
  r = afterFight({ ...f.run, at: f.node.id, stage: 30 }, s5, { unitOf, xp: fightXp(s5) })
  assert.equal(r.over, 'won')
})

test('XP: about a level every two fights; an old 20-stage run moves to the new road with its party', () => {
  assert.ok(xpMultFor(1) >= XP_MULT && xpMultFor(5) > xpMultFor(1))
  const old = { ...newRun({ seed: 4, heroes: party(5) }), v: 1, stage: 13, at: '13-0', done: ['1-0'], bag: [{ id: 'potion-healing' }] }
  const up = upgradeRun(old)
  assert.equal(up.v, 2); assert.equal(up.stage, 0); assert.equal(up.at, null); assert.deepEqual(up.done, [])
  assert.equal(up.party[0].ch.level, 5); assert.equal(up.bag.length, 1); assert.ok(up.upgraded)
  assert.equal(Object.values(up.map.nodes).filter((n) => n.kind === 'boss').length, 5)
  assert.equal(upgradeRun(up), up)
})
