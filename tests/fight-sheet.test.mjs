// After a board fight: HP, temp HP, spell slots and class uses go back to the sheet (co-op, 2026-12-02).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { heroUnit } from '../src/rules-core.js'
import { derive, newCharacter } from '../src/engine/engine.js'
import { sheetChanges } from '../src/fight-sheet.js'

const char = (o) => ({ ...newCharacter(), name: 'Hero', speciesId: 'human', scores: { STR: 14, DEX: 14, CON: 14, INT: 10, WIS: 16, CHA: 14 }, ...o })

test('a cleric 5 after a fight: HP, a level 2 slot, Channel Divinity', () => {
  const ch = char({ classId: 'cleric', level: 5, spells: { cantrips: ['sacred-flame'], prepared: ['bless', 'hold-person'] } })
  const d = derive(ch)
  const u = heroUnit({ id: 'h', name: 'Hero', d, pos: { x: 0, y: 0 }, ch })
  u.hp -= 9; u.slotsBy[2]--; u.slots--; if (u.channel) u.channel.uses--
  const { patch, lines } = sheetChanges(ch, d, u)
  assert.equal(patch.hp, d.hp.value - 9)
  assert.equal(patch.used['slot-2'], 1); assert.ok(!patch.used['slot-1'])
  if (u.channel) assert.equal(patch.used['channel-divinity'], 1)
  assert.ok(lines.some((l) => /HP \d+ → \d+/.test(l)) && lines.some((l) => /1 × level 2/.test(l)), lines.join(' | '))
})

test('a fighter: Second Wind and Action Surge; nothing spent = nothing changes', () => {
  const ch = char({ classId: 'fighter', level: 3 })
  const d = derive(ch)
  const u = heroUnit({ id: 'h', name: 'Hero', d, pos: { x: 0, y: 0 }, ch })
  const same = sheetChanges(ch, d, structuredClone(u))
  assert.deepEqual(same.lines, []); assert.equal(same.patch.hp, d.hp.value)
  u.surge = undefined; u.heals[0].uses--
  const { patch, lines } = sheetChanges(ch, d, u)
  assert.equal(patch.used['action-surge'], 1)
  assert.ok(Object.values(patch.used).filter((n) => n > 0).length >= 2, JSON.stringify(patch.used))
  assert.ok(lines.length >= 2)
})

test('a fallen hero stays at 0 HP; Wild Shape temp HP does not stay', () => {
  const ch = char({ classId: 'druid', level: 2 })
  const d = derive(ch)
  const u = heroUnit({ id: 'h', name: 'Hero', d, pos: { x: 0, y: 0 }, ch })
  u.hp = -3; u.temp = 2; u.shape = { form: 'wolf' }
  const { patch, lines } = sheetChanges(ch, d, u)
  assert.equal(patch.hp, 0); assert.equal(patch.temp, 0)
  assert.ok(lines[0].includes('death saves'))
})
