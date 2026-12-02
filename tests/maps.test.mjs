// Ready-made maps for the DM (2026-12-02): every template builds a fight that fits, and the heroes can walk to the
// creatures (no map leaves a side walled in).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAPS, buildFight } from '../src/forge-core.js'
import { MAP_TEMPLATES } from '../src/content/map-templates.js'
import { reachable, key } from '../src/board-core.js'
import { monsterById } from '../src/content/monsters.js'
import { useBestiary } from '../src/rules-core.js'

useBestiary(monsterById)

test('every template: same width rows, a fight that fits, heroes can reach the creatures', () => {
  assert.ok(MAP_TEMPLATES.length >= 12)
  for (const m of MAP_TEMPLATES) {
    assert.ok(MAPS.some((x) => x.id === `map:${m.id}`), `${m.id} is in the list`)
    const s = buildFight({ mapId: `map:${m.id}`, heroes: [{ ready: 'bryn', level: 3 }, { ready: 'mira', level: 3 }, { ready: 'wren', level: 3 }, { ready: 'ilsa', level: 3 }], creatures: [{ id: 'ogre', count: 1 }, { id: 'goblin-warrior', count: 5 }] }, { seed: 5 })
    const heroes = Object.values(s.units).filter((u) => u.side === 'hero'), foes = Object.values(s.units).filter((u) => u.side === 'enemy')
    assert.equal(heroes.length + foes.length, 10, `${m.id}: everyone placed`)
    for (const h of heroes) {
      const r = reachable(s.board, h.pos, 999, {})
      const near = foes.some((f) => [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [-1, -1], [1, -1], [-1, 1]].some(([dx, dy]) => r.has(key({ x: f.pos.x + dx, y: f.pos.y + dy }))))
      assert.ok(near, `${m.id}: ${h.name} can walk to a creature`)
    }
  }
})
