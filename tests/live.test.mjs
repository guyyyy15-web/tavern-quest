// The live fight room (co-op): who may act, monsters played by the room, reactions asked on the right phone.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeBoard } from '../src/board-core.js'
import { newFight, current, heroUnit, monsterUnit, useBestiary } from '../src/rules-core.js'
import { monsterById } from '../src/content/monsters.js'
import { derive, newCharacter } from '../src/engine/engine.js'
import { dmEdit } from '../src/forge-core.js'
import { openRoom, handle, tick, controls, ASK_MS, LOG_KEEP } from '../src/live-core.js'

useBestiary(monsterById)
const char = (o) => ({ ...newCharacter(), speciesId: 'human', scores: { STR: 16, DEX: 16, CON: 14, INT: 10, WIS: 12, CHA: 10 }, ...o })
const hero = (id, charId, o, pos) => { const ch = char({ id: charId, name: id, ...o }); return heroUnit({ id, name: id, d: derive(ch), pos, ch, charId }) }
const foe = (id, pos) => monsterUnit(monsterById('goblin-warrior'), { id, pos })
const DM = { role: 'dm', chars: [] }, ANN = { role: 'player', chars: ['c-ann'] }, BEN = { role: 'player', chars: ['c-ben'] }
const both = new Set(['c-ann', 'c-ben'])
/** A room where `first` acts first. */
function room(first = 'ann') {
  for (let seed = 1; seed < 800; seed++) {
    const s = newFight({ board: makeBoard({ kind: 'square', w: 10, h: 10 }), seed, units: [
      hero('ann', 'c-ann', { classId: 'rogue', level: 5 }, { x: 1, y: 1 }), hero('ben', 'c-ben', { classId: 'fighter', level: 5 }, { x: 1, y: 3 }), foe('g', { x: 2, y: 1 }),
    ] })
    if (current(s).id === first) return openRoom(s)
  }
  throw new Error('no seed')
}
const toAll = (r) => r.out.filter((o) => o.to === 'all').map((o) => o.msg)
const errors = (r) => r.out.filter((o) => o.msg.t === 'error').map((o) => o.msg.error)

test('only the player whose hero it is acts; the DM plays heroes whose player is away', () => {
  const r = room('ann')
  assert.deepEqual(errors(handle(r, BEN, { t: 'intent', intent: { t: 'dash' } }, { online: both })), ["It isn't your turn"])
  assert.deepEqual(errors(handle(r, DM, { t: 'intent', intent: { t: 'dash' } }, { online: both })), ["It isn't your turn"])
  assert.equal(controls(r, DM, r.state.units.ann, new Set(['c-ben'])), true, 'Ann is away: the DM may play her')
  assert.equal(controls(r, DM, r.state.units.g, both), false, 'monsters are the room\'s')
  const ok = handle(r, ANN, { t: 'intent', intent: { t: 'dash', id: 'ben' } }, { online: both })
  assert.equal(errors(ok).length, 0)
  const ev = toAll(ok)[0]
  assert.equal(ev.t, 'events'); assert.equal(ev.seq, 1); assert.ok(ev.events.some((e) => e.t === 'dash' && e.id === 'ann'), 'the intent is for the unit whose turn it is')
  assert.ok(ev.state.log.length <= LOG_KEEP)
})

test('the welcome says which heroes are mine', () => {
  const r = room('ann')
  const w = handle(r, ANN, { t: 'hello' }, { online: both }).out[0].msg
  assert.equal(w.t, 'welcome'); assert.deepEqual(w.mine, ['ann']); assert.equal(w.role, 'player')
  assert.deepEqual(handle(r, DM, { t: 'hello' }, { online: new Set(['c-ann']) }).out[0].msg.mine, ['ben'])
})

test('after the heroes, the room plays the monsters, one message per action', () => {
  const r = room('ann')
  let n = 0
  for (let i = 0; i < 6 && !r.over; i++) {
    const cur = current(r.state)
    const who = cur.id === 'ann' ? ANN : BEN
    const res = handle(r, who, { t: 'intent', intent: { t: 'end' } }, { online: both })
    if (r.pending) handle(r, r.pending.ask.id === 'ann' ? ANN : BEN, { t: 'answer', key: r.pending.ask.key, yes: true }, { online: both })
    n += toAll(res).filter((m) => m.t === 'events').length
  }
  assert.ok(n >= 3, `events sent: ${n}`)
  assert.ok(r.seq >= n)
  assert.ok(r.state.round >= 2 || r.over, 'the round went on')
})

test('reactions: asked on the right phone, nobody else answers, a timeout is a Yes', () => {
  // play until a monster attack asks Ann (Uncanny Dodge, AC 1 so it hits)
  for (let tries = 0; tries < 40; tries++) {
    const r = room('ann')
    r.state.units.ann.react = { uncanny: 'ask', oa: 'never' }; r.state.units.ann.ac = 1; r.state.units.ben.react = { oa: 'never' }
    let asked = null
    for (let i = 0; i < 6 && !asked && !r.over; i++) {
      const cur = current(r.state)
      const res = handle(r, cur.id === 'ann' ? ANN : BEN, { t: 'intent', intent: { t: 'end' } }, { online: both })
      asked = res.out.find((o) => o.msg.t === 'ask')
    }
    if (!asked) continue
    assert.deepEqual(asked.to, { chars: ['c-ann'] }, "the question goes to Ann's phone")
    assert.equal(asked.msg.ask.kind, 'uncanny')
    assert.deepEqual(errors(handle(r, BEN, { t: 'answer', key: asked.msg.ask.key, yes: true }, { online: both })), ['Not your reaction'])
    assert.deepEqual(errors(handle(r, ANN, { t: 'intent', intent: { t: 'end' } }, { online: both })), ['Waiting for a reaction'])
    const seq = r.seq
    assert.equal(tick(r, { online: both, now: Date.now() }).out.length, 0, 'not yet')
    const t = tick(r, { online: both, now: Date.now() + ASK_MS + 1 })
    assert.ok(r.seq > seq && !r.pending, 'a timeout answers Yes and the fight goes on')
    assert.ok(t.out.some((o) => o.msg.t === 'events' && o.msg.events.some((e) => e.t === 'reaction' && e.kind === 'uncanny')))
    return
  }
  assert.fail('no reaction came up')
})

test("a reaction for a hero whose player is away goes to the DM", () => {
  for (let tries = 0; tries < 40; tries++) {
    const r = room('ann')
    r.state.units.ann.react = { uncanny: 'ask', oa: 'never' }; r.state.units.ann.ac = 1; r.state.units.ben.react = { oa: 'never' }
    const online = new Set(['c-ben'])
    let asked = null
    for (let i = 0; i < 6 && !asked && !r.over; i++) {
      const cur = current(r.state)
      asked = handle(r, cur.id === 'ann' ? DM : BEN, { t: 'intent', intent: { t: 'end' } }, { online }).out.find((o) => o.msg.t === 'ask')
    }
    if (!asked) continue
    assert.equal(asked.to, 'dm')
    const a = handle(r, DM, { t: 'answer', key: asked.msg.ask.key, yes: false }, { online })
    assert.equal(errors(a).length, 0); assert.equal(r.pending, null)
    return
  }
  assert.fail('no reaction came up')
})

test('DM tools only for the DM; prefs only for your own heroes', () => {
  const r = room('ann')
  assert.deepEqual(errors(handle(r, ANN, { t: 'dm', op: { op: 'hp', id: 'g', delta: -1 } }, { online: both, edit: dmEdit })), ['DM only'])
  const hp = r.state.units.g.hp
  const d = handle(r, DM, { t: 'dm', op: { op: 'hp', id: 'g', delta: -1 } }, { online: both, edit: dmEdit })
  assert.equal(errors(d).length, 0, errors(d).join()); assert.equal(r.state.units.g.hp, hp - 1)
  handle(r, BEN, { t: 'prefs', react: { shield: 'always', oa: 'bogus' } }, { online: both })
  assert.deepEqual(r.state.units.ben.react, { shield: 'always' }); assert.equal(r.state.units.ann.react, undefined)
})

test('the DM skips a turn; players cannot', () => {
  const r = room('ann')
  assert.deepEqual(errors(handle(r, ANN, { t: 'skip' }, { online: both })), ['DM only'])
  const res = handle(r, DM, { t: 'skip' }, { online: both })
  assert.equal(errors(res).length, 0)
  assert.ok(toAll(res)[0].events.some((e) => e.t === 'end' && e.id === 'ann'), "Ann's turn ended")
})

test('the DM takes over a creature: the room stops playing it, the DM plays it, then gives it back', () => {
  const r = room('ann')
  assert.deepEqual(errors(handle(r, BEN, { t: 'take', id: 'g', on: true }, { online: both })), ['DM only'])
  assert.deepEqual(errors(handle(r, DM, { t: 'take', id: 'ann', on: true }, { online: both })), ['Only creatures and helpers'])
  handle(r, DM, { t: 'take', id: 'g', on: true }, { online: both })
  assert.equal(r.state.units.g.dm, true)
  // play on until it's the goblin's turn: the room waits for the DM
  for (let i = 0; i < 4 && current(r.state).id !== 'g'; i++) handle(r, current(r.state).id === 'ann' ? ANN : BEN, { t: 'intent', intent: { t: 'end' } }, { online: both })
  assert.equal(current(r.state).id, 'g', "the goblin's turn waits")
  assert.deepEqual(errors(handle(r, ANN, { t: 'intent', intent: { t: 'end' } }, { online: both })), ["It isn't your turn"])
  const seq = r.seq
  const dash = handle(r, DM, { t: 'intent', intent: { t: 'dash' } }, { online: both })
  assert.equal(errors(dash).length, 0); assert.ok(r.seq > seq)
  // given back on its own turn: the room plays it at once
  const back = handle(r, DM, { t: 'take', id: 'g', on: false }, { online: both })
  assert.equal(r.state.units.g.dm, undefined)
  assert.ok(toAll(back).length >= 2 && current(r.state).id !== 'g', 'the room finished the goblin\'s turn')
})

test('the DM plays the creatures by default; "computer plays this turn" and "computer plays all"', () => {
  let r = null
  for (let seed = 1; seed < 800 && !r; seed++) {
    const s = newFight({ board: makeBoard({ kind: 'square', w: 10, h: 10 }), seed, units: [hero('ann', 'c-ann', { classId: 'rogue', level: 5 }, { x: 1, y: 1 }), foe('g', { x: 6, y: 6 }), foe('h', { x: 7, y: 7 })] })
    if (current(s).id === 'ann') r = openRoom(s, { dmCreatures: true })
  }
  assert.equal(r.state.units.g.dm, true)
  handle(r, ANN, { t: 'intent', intent: { t: 'end' } }, { online: both })
  assert.ok(['g', 'h'].includes(current(r.state).id), 'a creature\'s turn: the room waits for the DM')
  assert.deepEqual(errors(handle(r, ANN, { t: 'auto' }, { online: both })), ["It isn't your turn"])
  const first = current(r.state).id
  const a = handle(r, DM, { t: 'auto' }, { online: both })
  assert.equal(errors(a).length, 0); assert.notEqual(current(r.state).id, first, 'the computer played that turn')
  handle(r, DM, { t: 'takeAll', on: false }, { online: both })
  assert.ok(!r.state.units.g.dm && !r.state.units.h.dm)
})

test('a quest together: no DM, anyone plays a hero whose player is away, reactions for them are a Yes, anyone may skip', () => {
  let r = null
  for (let seed = 1; seed < 800 && !r; seed++) {
    const s = newFight({ board: makeBoard({ kind: 'square', w: 10, h: 10 }), seed, units: [hero('ann', 'c-ann', { classId: 'rogue', level: 5 }, { x: 1, y: 1 }), hero('ben', 'c-ben', { classId: 'fighter', level: 5 }, { x: 1, y: 3 }), foe('g', { x: 8, y: 8 })] })
    if (current(s).id === 'ben') r = openRoom(s, { mode: 'quest', dmCreatures: true })
  }
  assert.equal(r.mode, 'quest'); assert.ok(!r.state.units.g.dm, 'no DM: the creatures are the computer\'s')
  const onlyAnn = new Set(['c-ann'])
  assert.equal(errors(handle(r, ANN, { t: 'intent', intent: { t: 'dash' } }, { online: onlyAnn })).length, 0, "Ann plays Ben's hero while Ben is away")
  assert.deepEqual(errors(handle(r, ANN, { t: 'intent', intent: { t: 'end' } }, { online: both })), ["It isn't your turn"], 'not once Ben is here')
  assert.equal(errors(handle(r, ANN, { t: 'skip' }, { online: both })).length, 0, 'anyone may skip in a quest')
  assert.equal(handle(r, ANN, { t: 'hello' }, { online: onlyAnn }).out[0].msg.mode, 'quest')
})

test("the DM's creatures: the computer plays them while no DM is connected, and the DM again when back", () => {
  let r = null
  for (let seed = 1; seed < 800 && !r; seed++) {
    const s = newFight({ board: makeBoard({ kind: 'square', w: 10, h: 10 }), seed, units: [hero('ann', 'c-ann', { classId: 'rogue', level: 5 }, { x: 1, y: 1 }), foe('g', { x: 6, y: 6 })] })
    if (current(s).id === 'ann') r = openRoom(s, { dmCreatures: true })
  }
  r.dmHere = false
  handle(r, ANN, { t: 'intent', intent: { t: 'end' } }, { online: both })
  assert.equal(current(r.state).id, 'ann', 'no DM: the goblin played by itself and it is Ann again')
  r.dmHere = true
  handle(r, ANN, { t: 'intent', intent: { t: 'end' } }, { online: both })
  assert.equal(current(r.state).id, 'g', 'the DM is back: the goblin waits for the DM')
})
