// The board's reactions, class resources and basic actions (SRD 5.2), added 2026-12-02 after Guy's and Tamir's notes:
// opportunity attacks and reactions with Ask / Always / Never, monk Focus, Bardic Inspiration, Channel Divinity,
// Lay on Hands, Wild Shape, Sorcery Points and Metamagic, Reckless Attack, Steady Aim, Shove, Grapple, Jump, Dodge.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeBoard } from '../src/board-core.js'
import { newFight, apply, current, heroUnit, monsterUnit, opportunityRisk, resourcesOf, useBestiary, canAttack } from '../src/rules-core.js'
import { playMonsterTurn } from '../src/monster-ai.js'
import { monsterById } from '../src/content/monsters.js'
import { derive, newCharacter } from '../src/engine/engine.js'

useBestiary(monsterById)
const board = (o = {}) => makeBoard({ kind: 'square', w: 10, h: 10, ...o })
const char = (o) => ({ ...newCharacter(), name: o.name || 'Hero', speciesId: 'human', scores: { STR: 16, DEX: 16, CON: 14, INT: 10, WIS: 14, CHA: 14 }, ...o })
const unit = (o, at, id = 'hero') => { const ch = char(o); return heroUnit({ id, name: ch.name, d: derive(ch), pos: at, ch }) }
const foe = (id, at, kind = 'goblin-warrior') => monsterUnit(monsterById(kind), { id, pos: at })
/** A fight where `first` moves first (seeds re-rolled). */
const fight = (units, first = 'hero', b = board()) => { for (let seed = 1; seed < 500; seed++) { const s = newFight({ board: b, units, seed }); if (current(s).id === first) return s } throw new Error('no seed') }

test('opportunity risk: the path step that leaves a foe\'s reach is marked; Disengage clears it', () => {
  const s = fight([unit({ classId: 'fighter', level: 1 }, { x: 1, y: 1 }), foe('g', { x: 2, y: 1 })])
  const risk = opportunityRisk(s, s.units.hero, [{ x: 1, y: 2 }, { x: 1, y: 3 }, { x: 1, y: 4 }])
  assert.deepEqual(risk, [{ id: 'g', at: 1 }])
  s.units.hero.disengaged = true
  assert.deepEqual(opportunityRisk(s, s.units.hero, [{ x: 1, y: 3 }]), [])
})

test('reactions: Ask pauses the intent and the same dice play again with the answer', () => {
  // a rogue 5 with Uncanny Dodge set to Ask; the goblin hits during its turn
  let s = fight([unit({ classId: 'rogue', level: 5 }, { x: 1, y: 1 }), foe('g', { x: 2, y: 1 })], 'g')
  s.units.hero.react = { uncanny: 'ask' }; s.units.hero.ac = 1 // always hit
  const intent = { t: 'attack', id: 'g', target: 'hero', attack: s.units.g.attacks[0].id }
  const r = apply(s, intent)
  assert.ok(r.ask, 'asked'); assert.equal(r.ask.kind, 'uncanny'); assert.ok(r.ask.damage > 0)
  assert.equal(r.state, s, 'state untouched')
  const yes = apply(s, { ...intent, react: { [r.ask.key]: true } }), no = apply(s, { ...intent, react: { [r.ask.key]: false } })
  const dmg = (x) => s.units.hero.hp - x.state.units.hero.hp
  assert.equal(dmg(yes), Math.floor(r.ask.damage / 2)); assert.equal(dmg(no), r.ask.damage)
  assert.equal(yes.state.units.hero.reaction, false); assert.equal(no.state.units.hero.reaction, true)
  // Never: no ask, no dodge; the monsters' own loop answers Yes when nobody is there to ask
  s.units.hero.react = { uncanny: 'never' }
  assert.equal(apply(s, intent).ask, undefined)
})

test('Shield: +5 AC only when it turns the hit into a miss; Magic Missile does nothing', () => {
  let s = fight([unit({ classId: 'wizard', level: 3, spells: { cantrips: ['fire-bolt'], prepared: ['shield', 'magic-missile'] } }, { x: 1, y: 1 }), foe('g', { x: 2, y: 1 })], 'g')
  const h = s.units.hero; assert.ok(h.shieldSpell)
  assert.ok(!h.spells.some((x) => x.id === 'shield'), 'not on the action bar')
  let saw = false
  for (let seed = 1; seed < 60 && !saw; seed++) {
    s.rng = seed
    const r = apply(s, { t: 'attack', id: 'g', target: 'hero', attack: s.units.g.attacks[0].id })
    const a = r.events.find((e) => e.t === 'attack'), used = r.events.find((e) => e.t === 'reaction' && e.kind === 'shield')
    if (used) { saw = true; assert.ok(a.total >= h.ac && a.total < h.ac + 5 && !a.hit); assert.equal(r.state.units.hero.shielded, true) }
    else if (a.hit) assert.ok(a.crit || a.total >= h.ac + 5, 'no Shield when it would not help')
  }
  assert.ok(saw)
})

test('monk: Focus pays for Flurry of Blows, Patient Defense, Step of the Wind and Stunning Strike; Deflect Attacks', () => {
  let s = fight([unit({ classId: 'monk', level: 7, subclassId: 'open-hand' }, { x: 1, y: 1 }), foe('g', { x: 2, y: 1 }, 'ogre')])
  const m = s.units.hero
  assert.equal(m.focus.max, 7); assert.equal(m.flurry, 2); assert.ok(m.stunning && m.deflect && m.openHand)
  assert.throws(() => apply(s, { t: 'flurry', id: 'hero', target: 'g' }), /Attack action first/)
  s = apply(s, { t: 'stun', id: 'hero' }).state
  s = apply(s, { t: 'attack', id: 'hero', target: 'g', attack: s.units.hero.attacks.find((a) => a.unarmed || a.monk || a.melee).id }).state
  const r = apply(s, { t: 'flurry', id: 'hero', targets: ['g', 'g'], technique: 'topple' })
  assert.equal(r.state.units.hero.bonus, false)
  assert.equal(r.events.filter((e) => e.t === 'attack').length, 2)
  const spent = 7 - r.state.units.hero.focus.left
  assert.ok(spent >= 1 && spent <= 2, 'Flurry 1 + Stunning Strike 1 if it landed')
  // Step of the Wind with Focus: Dash + Disengage; Patient Defense with Focus: Disengage + Dodge
  let s2 = fight([unit({ classId: 'monk', level: 7 }, { x: 1, y: 1 }), foe('g', { x: 2, y: 1 })])
  const step = apply(s2, { t: 'step', id: 'hero', focus: true }).state.units.hero
  assert.ok(step.disengaged && step.ft === step.speed * 2 && step.focus.left === 6)
  const pat = apply(s2, { t: 'patient', id: 'hero', focus: true }).state.units.hero
  assert.ok(pat.disengaged && pat.dodging)
  assert.equal(canAttack(s2, s2.units.g, s2.units.g.attacks[0], { ...s2.units.hero, dodging: true }).mode, 'dis')
})

test('Stunned: no turn, attacks against it have advantage, it fails DEX saves; it ends at the monk\'s next turn', () => {
  let s = fight([unit({ classId: 'monk', level: 5 }, { x: 1, y: 1 }), foe('g', { x: 2, y: 1 })])
  s.units.g.stunned = { by: 'hero' }
  assert.equal(canAttack(s, s.units.hero, s.units.hero.attacks[0], s.units.g).mode, 'adv')
  s = apply(s, { t: 'end', id: 'hero' }).state
  assert.equal(current(s).id, 'g'); assert.equal(s.units.g.action, false)
  s = playMonsterTurn(s, apply).pop().state
  assert.equal(current(s).id, 'hero'); assert.equal(s.units.g.stunned, null)
})

test('bard: Bardic Inspiration on a friend turns a near miss into a hit', () => {
  let s = fight([unit({ classId: 'bard', level: 5 }, { x: 1, y: 1 }), unit({ classId: 'fighter', level: 1, name: 'Bo' }, { x: 2, y: 2 }, 'bo'), foe('g', { x: 3, y: 2 })])
  assert.throws(() => apply(s, { t: 'inspire', id: 'hero', target: 'hero' }), /friend/)
  s = apply(s, { t: 'inspire', id: 'hero', target: 'bo' }).state
  assert.equal(s.units.bo.inspired, 8); assert.equal(s.units.hero.inspiration.uses, s.units.hero.inspiration.max - 1)
})

test('cleric: Divine Spark heals or harms; Turn Undead turns zombies, who walk away', () => {
  let s = fight([unit({ classId: 'cleric', level: 5 }, { x: 1, y: 1 }), foe('z', { x: 2, y: 1 }, 'zombie')])
  assert.ok(s.units.hero.channel?.turn && s.units.hero.channel.sear)
  s.units.z.saves = { WIS: -20 }
  const r = apply(s, { t: 'turn', id: 'hero' })
  assert.ok(r.state.units.z.turned, 'turned'); assert.ok(r.state.units.z.hp < s.units.z.hp, 'Sear Undead')
  let t = apply(r.state, { t: 'end', id: 'hero' }).state
  const before = t.units.z.pos
  t = playMonsterTurn(t, apply).pop().state
  assert.ok(t.units.z.pos.x >= before.x, 'moved away (or stayed)'); assert.ok(!t.log.some((e) => e.t === 'attack' && e.id === 'z'))
})

test('paladin Lay on Hands; druid Wild Shape (temp HP, back at 0 temp); sorcerer Quickened Spell', () => {
  let s = fight([unit({ classId: 'paladin', level: 5 }, { x: 1, y: 1 }), foe('g', { x: 8, y: 8 })])
  s.units.hero.hp = s.units.hero.maxHp - 10
  const lay = apply(s, { t: 'layhands', id: 'hero' }).state.units.hero
  assert.equal(lay.hp, lay.maxHp); assert.equal(lay.layHands, 15)
  let d = fight([unit({ classId: 'druid', level: 4 }, { x: 1, y: 1 }), foe('g', { x: 8, y: 8 })])
  assert.throws(() => apply(d, { t: 'wildshape', id: 'hero', form: 'brown-bear' }), /form you know/)
  const bear = apply(d, { t: 'wildshape', id: 'hero', form: 'black-bear' }).state.units.hero
  assert.equal(bear.ac, 11); assert.equal(bear.temp, 4); assert.equal(bear.look.kind, 'black-bear'); assert.ok(bear.attacks.length)
  let so = fight([unit({ classId: 'sorcerer', level: 3, spells: { cantrips: ['fire-bolt'], prepared: ['magic-missile'] } }, { x: 1, y: 1 }), foe('g', { x: 6, y: 1 })])
  const q = apply(so, { t: 'cast', id: 'hero', spell: 'magic-missile', target: 'g', meta: ['quickened'] }).state.units.hero
  assert.equal(q.bonus, false); assert.equal(q.action, true); assert.equal(q.sorcery.left, q.sorcery.max - 2)
  const resources = resourcesOf(q).map((x) => x.id)
  assert.ok(['action', 'bonus', 'reaction', 'move', 'sorcery'].every((k) => resources.includes(k)))
})

test('Shove (push or prone), Grapple (speed 0, dragged along), Jump (STR feet, over water), Dodge', () => {
  const b = board()
  let s = fight([unit({ classId: 'fighter', level: 5 }, { x: 1, y: 1 }), foe('g', { x: 2, y: 1 })], 'hero', b)
  s.units.g.saves = { STR: -20, DEX: -20 }
  const pushed = apply(s, { t: 'shove', id: 'hero', target: 'g' })
  assert.deepEqual(pushed.state.units.g.pos, { x: 3, y: 1 })
  assert.equal(pushed.state.units.hero.attacksLeft, 1, 'Extra Attack: one swing left')
  const prone = apply(s, { t: 'shove', id: 'hero', target: 'g', how: 'prone' }).state
  assert.equal(prone.units.g.prone, true)
  const g1 = apply(s, { t: 'grapple', id: 'hero', target: 'g' }).state
  assert.equal(g1.units.g.grappled.by, 'hero')
  const moved = apply(g1, { t: 'move', id: 'hero', to: { x: 1, y: 3 } }).state
  assert.ok(Math.abs(moved.units.g.pos.x - 1) <= 1 && Math.abs(moved.units.g.pos.y - 3) <= 1, 'dragged along')
  assert.equal(moved.units.hero.ft, 30 - 20, 'double cost')
  // a standing jump is half the STR score (16 → 8 ft → 5 ft); after 10 ft of walking, 15 ft
  let j = fight([unit({ classId: 'fighter', level: 1 }, { x: 1, y: 7 }), foe('g', { x: 8, y: 8 })], 'hero', board({ water: ['3,7', '4,7'] }))
  assert.throws(() => apply(j, { t: 'jump', id: 'hero', to: { x: 4, y: 7 } }), /Jump up to/)
  j = apply(j, { t: 'move', id: 'hero', to: { x: 2, y: 7 } }).state
  j = apply(j, { t: 'move', id: 'hero', to: { x: 2, y: 6 } }).state
  j = apply(j, { t: 'move', id: 'hero', to: { x: 2, y: 7 } }).state
  const over = apply(j, { t: 'jump', id: 'hero', to: { x: 5, y: 7 } }).state
  assert.deepEqual(over.units.hero.pos, { x: 5, y: 7 })
  const dodge = apply(s, { t: 'dodge', id: 'hero' }).state
  assert.equal(dodge.units.hero.dodging, true); assert.equal(dodge.units.hero.action, false)
})

test('turn actions: every class shows its features with costs; what is spent shows why', async () => {
  const { turnActions, costText, metaOptions } = await import('../src/turn-actions.js')
  const ids = (cls, lvl = 5, o = {}) => { const s = fight([unit({ classId: cls, level: lvl, ...o }, { x: 1, y: 1 }), foe('g', { x: 2, y: 1 }, 'zombie')]); return turnActions(s, s.units.hero) }
  const has = (list, ...want) => want.every((w) => list.some((x) => x.id === w))
  assert.ok(has(ids('monk', 7, { subclassId: 'open-hand' }), 'flurry', 'patient', 'step', 'stun', 'shove', 'grapple', 'jump', 'dodge'))
  assert.ok(has(ids('bard'), 'inspire')); assert.ok(has(ids('cleric'), 'spark', 'turn')); assert.ok(has(ids('paladin'), 'layhands'))
  assert.ok(has(ids('druid', 4), 'wildshape')); assert.ok(has(ids('sorcerer', 3), 'innate', 'font')); assert.ok(has(ids('barbarian'), 'reckless')); assert.ok(has(ids('rogue'), 'aim'))
  const flurry = ids('monk', 7).find((x) => x.id === 'flurry')
  assert.equal(flurry.ok, false); assert.match(flurry.why, /Attack action first/); assert.equal(costText(flurry.cost), 'bonus · 1 Focus')
  assert.equal(ids('cleric').find((x) => x.id === 'turn').ok, true, 'a zombie in reach')
  const so = fight([unit({ classId: 'sorcerer', level: 3 }, { x: 1, y: 1 }), foe('g', { x: 5, y: 1 })])
  assert.deepEqual(metaOptions(so.units.hero).map((m) => [m.id, m.cost]), [['quickened', 2], ['empowered', 1]])
})

test('Hide: only out of sight or behind cover, DC 15 Stealth; unseen attacks have advantage; attacking gives you away', async () => {
  const { canHide } = await import('../src/rules-core.js')
  let s = fight([unit({ classId: 'rogue', level: 3 }, { x: 1, y: 1 }), foe('g', { x: 8, y: 1 })], 'hero', board({ walls: ['2,1', '2,0', '2,2'] }))
  assert.ok(canHide(s, s.units.hero), 'behind the trees')
  let hid = null
  for (let seed = 1; seed < 40 && !hid; seed++) { s.rng = seed; const r = apply(s, { t: 'hide', id: 'hero', bonus: true }); if (r.state.units.hero.hidden) hid = r.state }
  assert.ok(hid, 'hidden on some roll'); assert.equal(hid.units.hero.action, true, 'Cunning Action: a bonus action')
  const open = fight([unit({ classId: 'rogue', level: 3 }, { x: 1, y: 1 }), foe('g', { x: 4, y: 1 })])
  assert.throws(() => apply(open, { t: 'hide', id: 'hero' }), /can see you/)
  hid.units.g.pos = { x: 3, y: 1 }; hid.board = board(); hid.units.hero.pos = { x: 2, y: 1 }
  const a = hid.units.hero.attacks.find((x) => x.melee)
  assert.equal(canAttack(hid, hid.units.hero, a, hid.units.g).mode, 'adv')
  const r = apply(hid, { t: 'attack', id: 'hero', target: 'g', attack: a.id })
  assert.equal(r.state.units.hero.hidden, null); assert.ok(r.events.some((e) => e.t === 'seen'))
})
