import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeBoard, distance, feet, neighbors, reachable, path, pathCost, lineOfSight, line, toAxial, fromAxial, key, adjacent } from '../src/board-core.js'

const sq = (o = {}) => makeBoard({ kind: 'square', w: 10, h: 10, ...o })
const hx = (o = {}) => makeBoard({ kind: 'hex', w: 10, h: 10, ...o })

test('square distance: diagonals cost 5 ft like straight steps', () => {
  const b = sq()
  assert.equal(distance(b, { x: 0, y: 0 }, { x: 3, y: 3 }), 3)
  assert.equal(feet(b, { x: 0, y: 0 }, { x: 5, y: 2 }), 25)
  assert.ok(adjacent(b, { x: 4, y: 4 }, { x: 5, y: 5 }))
  assert.equal(neighbors(b, { x: 0, y: 0 }).length, 3, 'corner has 3 neighbours')
  assert.equal(neighbors(b, { x: 5, y: 5 }).length, 8)
})

test('hex: odd-r ↔ axial round trip, 6 neighbours, distance', () => {
  const b = hx()
  for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) assert.deepEqual(fromAxial(toAxial({ x, y })), { x, y })
  assert.equal(neighbors(b, { x: 5, y: 5 }).length, 6)
  for (const n of neighbors(b, { x: 4, y: 4 })) assert.equal(distance(b, { x: 4, y: 4 }, n), 1)
  assert.equal(distance(b, { x: 0, y: 0 }, { x: 0, y: 4 }), 4)
  assert.equal(distance(b, { x: 0, y: 0 }, { x: 3, y: 0 }), 3)
})

test('reachable: 30 ft = 6 cells; walls block; difficult terrain costs double', () => {
  const b = sq()
  const r = reachable(b, { x: 0, y: 0 }, 30)
  assert.ok(r.has('6,6') && !r.has('7,0'))
  const walled = sq({ walls: ['1,0', '1,1', '0,1'] })
  assert.equal(reachable(walled, { x: 0, y: 0 }, 30).size, 1, 'boxed in')
  const mud = sq({ difficult: ['1,0', '2,0'] })
  assert.equal(reachable(mud, { x: 0, y: 0 }, 30, {}).get('2,0'), 15, 'around through 1,1, then 10 ft into the mud')
  assert.equal(reachable(mud, { x: 0, y: 0 }, 10).get('1,0'), 10)
})

test('reachable: enemies block, allies can be crossed but not ended in', () => {
  const b = sq({ walls: ['1,1', '1,2'] })
  const r = reachable(b, { x: 0, y: 1 }, 10, { blocked: new Set(['1,0']), noStop: new Set(['0,2']) })
  assert.ok(!r.has('1,0') && !r.has('0,2') && r.has('0,3'), 'stepped through the ally to 0,3')
})

test('path: A* around a wall, cost matches', () => {
  const b = sq({ walls: ['2,0', '2,1', '2,2', '2,3'] })
  const p = path(b, { x: 0, y: 0 }, { x: 4, y: 0 })
  assert.ok(p && p.every((c) => !(c.x === 2 && c.y < 4)))
  assert.equal(pathCost(b, p), p.length * 5)
  assert.equal(p.length, 8, 'down to row 4 and back up: 4 + 4 diagonal-friendly steps')
  assert.equal(path(b, { x: 0, y: 0 }, { x: 2, y: 0 }), null, 'into a wall')
  const hp = path(hx(), { x: 0, y: 0 }, { x: 5, y: 5 })
  assert.equal(hp.length, distance(hx(), { x: 0, y: 0 }, { x: 5, y: 5 }))
})

test('line of sight: walls between block, open lines and corners pass', () => {
  const b = sq({ walls: ['3,3'] })
  assert.equal(lineOfSight(b, { x: 0, y: 3 }, { x: 6, y: 3 }), false)
  assert.equal(lineOfSight(b, { x: 0, y: 0 }, { x: 6, y: 0 }), true)
  assert.equal(lineOfSight(b, { x: 2, y: 2 }, { x: 4, y: 4 }), false, 'straight through the wall diagonally')
  const l = line(b, { x: 0, y: 0 }, { x: 4, y: 2 })
  assert.deepEqual(l[0], { x: 0, y: 0 }); assert.deepEqual(l.at(-1), { x: 4, y: 2 })
  const h = hx({ walls: [key({ x: 2, y: 0 })] })
  assert.equal(lineOfSight(h, { x: 0, y: 0 }, { x: 4, y: 0 }), false)
})

test('height: climbing a ledge costs 5 ft more a level, stairs are free, going down is free', async () => {
  const { stepCost, level, highGround, hasCover } = await import('../src/board-core.js')
  const b = makeBoard({ w: 5, h: 1, height: { '2,0': 1, '3,0': 2 }, stairs: ['3,0'] })
  assert.equal(level(b, { x: 2, y: 0 }), 1)
  assert.equal(stepCost(b, { x: 2, y: 0 }, { x: 1, y: 0 }), 10, 'up one level: 5 + 5')
  assert.equal(stepCost(b, { x: 1, y: 0 }, { x: 2, y: 0 }), 5, 'down is free')
  assert.equal(stepCost(b, { x: 3, y: 0 }, { x: 2, y: 0 }), 5, 'onto stairs: free')
  assert.equal(reachable(b, { x: 0, y: 0 }, 15).get('2,0'), 15)
  assert.equal(pathCost(b, [{ x: 1, y: 0 }, { x: 2, y: 0 }], { x: 0, y: 0 }), 15)
  assert.equal(pathCost(b, [{ x: 2, y: 0 }]), 5, 'without a start the first step counts no climb')
  assert.equal(highGround(b, { x: 2, y: 0 }, { x: 0, y: 0 }), true)
  assert.equal(highGround(b, { x: 0, y: 0 }, { x: 2, y: 0 }), false)
  assert.equal(hasCover(b, { x: 0, y: 0 }, { x: 2, y: 0 }), true, 'a ledge hides whoever stands on top from below')
  assert.equal(hasCover(b, { x: 1, y: 0 }, { x: 2, y: 0 }), false, 'not when you are right below them')
})

test('height: from above you see over trees and logs; a hill between blocks sight', async () => {
  const { hasCover } = await import('../src/board-core.js')
  const b = makeBoard({ w: 6, h: 1, walls: ['2,0'], cover: ['3,0'], height: { '0,0': 1 } })
  assert.equal(lineOfSight(b, { x: 1, y: 0 }, { x: 5, y: 0 }), false, 'the tree blocks on the ground')
  assert.equal(lineOfSight(b, { x: 0, y: 0 }, { x: 5, y: 0 }), true, 'up on the rock: over the tree')
  assert.equal(hasCover(b, { x: 0, y: 0 }, { x: 5, y: 0 }), false, 'shooting down over the log')
  const hill = makeBoard({ w: 5, h: 1, height: { '2,0': 2 } })
  assert.equal(lineOfSight(hill, { x: 0, y: 0 }, { x: 4, y: 0 }), false)
  const hex = makeBoard({ kind: 'hex', w: 6, h: 3, walls: ['2,1'], height: { '0,1': 1 } })
  assert.equal(lineOfSight(hex, { x: 1, y: 1 }, { x: 4, y: 1 }), false)
  assert.equal(lineOfSight(hex, { x: 0, y: 1 }, { x: 4, y: 1 }), true, 'hex boards climb the same way')
})
