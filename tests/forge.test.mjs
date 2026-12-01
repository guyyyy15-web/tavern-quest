import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAPS, findCreatures, buildFight, dmEdit } from '../src/forge-core.js'
import { cellsOf, current, apply } from '../src/rules-core.js'
import { key, isBlocked, inBounds } from '../src/board-core.js'

const fitsAll = (s) => { const seen = new Set(); for (const u of Object.values(s.units)) for (const c of cellsOf(s, u)) { if (!inBounds(s.board, c) || isBlocked(s.board, c) || seen.has(key(c))) return false; seen.add(key(c)) } return true }

test('the DM builds a fight on any map: heroes near, creatures far, every body fits', () => {
  assert.ok(MAPS.length >= 12)
  assert.ok(findCreatures('ogre').some((m) => m.id === 'ogre'))
  for (const m of MAPS) {
    const s = buildFight({ mapId: m.id, heroes: [{ ready: 'bryn', level: 3 }, { ready: 'ilsa', level: 3 }], creatures: [{ id: 'ogre', count: 1 }, { id: 'goblin-warrior', count: 3 }] }, { seed: 7 })
    assert.ok(fitsAll(s), `${m.id}: everyone on open squares`)
    assert.equal(Object.values(s.units).filter((u) => u.side === 'enemy').length, 4)
    assert.equal(s.units.hero.level, 3)
  }
  assert.throws(() => buildFight({ mapId: 'quest:wolves', heroes: [{ ready: 'bryn' }], creatures: [{ id: 'ogre', count: 12 }, { id: 'brown-bear', count: 12 }, { id: 'giant-spider', count: 12 }] }), /Too many/)
})

test('the DM changes a running fight: HP, conditions, moving, removing, adding; no turn is spent', () => {
  let s = buildFight({ mapId: 'random:woods', heroes: [{ ready: 'bryn' }], creatures: [{ id: 'wolf', count: 2 }] }, { seed: 3 })
  const turn = s.turn
  s = dmEdit(s, { op: 'hp', id: 'wolf-1', delta: -5 }).state
  assert.equal(s.units['wolf-1'].hp, 11 - 5)
  s = dmEdit(s, { op: 'cond', id: 'hero', cond: 'prone', on: true }).state
  assert.equal(s.units.hero.prone, true)
  const free = { x: 0, y: 0 }
  const moved = dmEdit(s, { op: 'move', id: 'wolf-2', to: free })
  if (moved) s = moved.state
  s = dmEdit(s, { op: 'add', monster: 'dire-wolf' }).state
  assert.ok(Object.values(s.units).some((u) => u.monster === 'dire-wolf'))
  assert.equal(s.turn, turn, 'still the same turn')
  const who = current(s).id
  const other = ['wolf-1', 'wolf-2'].find((x) => x !== who)
  s = dmEdit(s, { op: 'remove', id: other }).state
  assert.equal(s.units[other].gone, true)
  // knocking every foe out ends the fight
  for (const u of Object.values(s.units)) if (u.side === 'enemy' && !u.gone) s = dmEdit(s, { op: 'hp', id: u.id, delta: -999 }).state
  assert.equal(s.over, 'win')
  assert.throws(() => apply(s, { t: 'end', id: current(s).id }), /over/)
})
