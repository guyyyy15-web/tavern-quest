// The DM's tools (pure; tests in tests/forge.test.mjs): build a fight (a map, heroes, SRD creatures, placed so
// every body fits) and change a fight while it runs (HP, conditions, moving, removing or adding a creature).
// The rules of the fight itself stay in rules-core; a DM change is not a turn and never spends anything.
import { makeBoard, footprint, fits, key, inBounds } from './board-core.js'
import { monsterById, MONSTERS } from './content/monsters.js'
import { heroUnit, monsterUnit, newFight, SIZES, alive, cellsOf, current } from './rules-core.js'
import { derive } from './engine/engine.js'
import { avatarLook } from './engine/avatar.js'
import { CHALLENGES, READY_HEROES } from './challenges.js'
import { MAP_TEMPLATES } from './content/map-templates.js'
import { battleMap, levelUp, newRun } from './run-core.js'

export const THEMES = ['woods', 'goblins', 'bandits', 'dead', 'kobolds']
/** Maps a DM can fight on: every quest's map, and a fresh random one per theme. */
export const MAPS = [
  ...MAP_TEMPLATES.map((m) => ({ id: `map:${m.id}`, name: m.name, blurb: m.blurb, group: 'Ready maps' })),
  ...CHALLENGES.map((c) => ({ id: `quest:${c.id}`, name: `Quest ${c.n}: ${c.title}`, group: 'Quest maps' })),
  ...THEMES.map((t) => ({ id: `random:${t}`, name: `A random map (${t})`, group: 'Random' })),
]
/** The board of a map without creatures (the pickers draw it small). */
export const mapPreview = (mapId) => boardFor(mapId, 7)
/** Creatures to pick from: the SRD bestiary with attacks the board can play, by name. */
export const findCreatures = (q, max = 30) => {
  const s = q.trim().toLowerCase()
  return MONSTERS.filter((m) => (m.attacks || []).some((a) => a.toHit != null && a.dice) && (!s || m.name.toLowerCase().includes(s))).slice(0, max)
}
const clone = (o) => JSON.parse(JSON.stringify(o))

/** A board for a map id. */
export function boardFor(mapId, seed = 1, sizes = [], heroes = 1) {
  if (mapId.startsWith('map:')) { const m = MAP_TEMPLATES.find((x) => `map:${x.id}` === mapId); if (m) return clone(m.board) }
  if (mapId.startsWith('quest:')) { const c = CHALLENGES.find((x) => `quest:${x.id}` === mapId); return clone(c.board) }
  const theme = mapId.split(':')[1] || 'woods'
  return battleMap(newRun({ seed, heroes: [] }), { id: `forge-${seed}`, stage: 5, kind: 'fight' }, theme, Math.max(1, sizes.length), heroes, sizes).board
}

/** Places bodies: heroes on the near side, creatures on the far side (a wide square board: west and east). */
export function place(b, heroSizes, foeSizes) {
  const taken = new Set()
  const wide = b.kind !== 'hex' && b.w > b.h
  // rows (or columns) from one side
  const cells = []
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) cells.push({ x, y })
  const nearScore = (c) => (wide ? c.x : b.h - 1 - c.y), farScore = (c) => (wide ? b.w - 1 - c.x : c.y)
  const pick = (size, score) => {
    const spot = [...cells].sort((p, q) => score(p) - score(q) || Math.abs(p.x - b.w / 2) - Math.abs(q.x - b.w / 2)).find((c) => fits(b, c, size, taken))
    if (spot) for (const x of footprint(b, spot, size)) taken.add(key(x))
    return spot || null
  }
  // the big ones first, where they fit
  const foeOrder = foeSizes.map((s, i) => [s, i]).sort((a, b2) => b2[0] - a[0])
  const foes = new Array(foeSizes.length)
  for (const [s, i] of foeOrder) foes[i] = pick(s, farScore)
  const heroes = heroSizes.map((s) => pick(s, nearScore))
  return { heroes, foes }
}

/**
 * A fight from a DM's plan: { mapId, heroes: [{ ready, level } | { ch }], creatures: [{ id, count, name? }] }.
 * Returns the rules-core state (or throws when it can't place everyone).
 */
export function buildFight(plan, { seed = (Date.now() >>> 0) || 1 } = {}) {
  const foes = plan.creatures.flatMap((c) => Array.from({ length: Math.max(1, Math.min(12, c.count || 1)) }, () => c))
  const foeSizes = foes.map((c) => SIZES[monsterById(c.id)?.size] || 1)
  const b = makeBoard(boardFor(plan.mapId, seed, foeSizes, plan.heroes.length))
  const spots = place(b, plan.heroes.map(() => 1), foeSizes)
  if (spots.heroes.some((s) => !s) || spots.foes.some((s) => !s)) throw new Error('Too many creatures for this map')
  const units = plan.heroes.map((h, i) => {
    let ch = h.ch ? clone(h.ch) : READY_HEROES[h.ready]()
    while (h.level && ch.level < h.level) ch = levelUp(ch)
    const d = derive(ch)
    const u = heroUnit({ id: i ? `hero-${i + 1}` : 'hero', name: ch.name || 'Hero', d, pos: spots.heroes[i], charId: ch.id, ch, icon: `class.${ch.classId}` })
    const l = avatarLook(ch)
    u.look = { cls: ch.classId, skin: `#${l.skin}`, hair: `#${l.hairColor}`, long: l.hair.startsWith('long') }
    return u
  })
  const count = {}
  foes.forEach((c, i) => {
    const m = monsterById(c.id)
    const name = c.name || m.name
    count[name] = (count[name] || 0) + 1
    const many = foes.filter((x) => (x.name || monsterById(x.id).name) === name).length > 1
    units.push({ ...monsterUnit(m, { id: `${m.id}-${i + 1}`, name: `${name}${many ? ` ${count[name]}` : ''}`, pos: spots.foes[i] }), look: { kind: m.id }, xp: m.xp })
  })
  return newFight({ board: b, units, seed })
}

/**
 * A DM's change to a running fight → { state, events }. ops: hp { id, delta } · cond { id, cond, on } (prone,
 * restrained, paralyzed, blessed, marked) · move { id, to } · remove { id } · add { monster, name? }.
 */
export function dmEdit(prev, op) {
  const s = clone(prev), events = []
  const u = op.id ? s.units[op.id] : null
  if (op.op !== 'add' && !u) throw new Error('No such creature')
  if (op.op === 'hp') {
    const before = u.hp
    u.hp = Math.max(0, Math.min(u.maxHp, u.hp + op.delta))
    events.push({ t: 'dm', id: u.id, text: `DM: ${u.name} ${op.delta >= 0 ? '+' : '−'}${Math.abs(op.delta)} HP (${u.hp}/${u.maxHp}).`, hp: u.hp })
    if (before > 0 && u.hp === 0) { u.fell = true; events.push({ t: 'down', id: u.id }) }
  } else if (op.op === 'cond') {
    const on = !!op.on
    if (op.cond === 'restrained') u.restrained = on ? { hp: 5 } : null
    else if (['prone', 'paralyzed', 'marked'].includes(op.cond)) u[op.cond] = on
    else if (op.cond === 'blessed') u.blessed = on ? 'dm' : null
    else throw new Error('Unknown condition')
    events.push({ t: 'dm', id: u.id, text: `DM: ${u.name} ${on ? 'is now' : 'is no longer'} ${op.cond}.` })
  } else if (op.op === 'move') {
    const others = new Set(Object.values(s.units).filter((x) => x.id !== u.id && alive(x)).flatMap((x) => cellsOf(s, x).map(key)))
    if (!inBounds(s.board, op.to) || !fits(s.board, op.to, u.size || 1, others)) throw new Error('It doesn\'t fit there')
    u.pos = { ...op.to }
    events.push({ t: 'dm', id: u.id, text: `DM: ${u.name} is moved.`, pos: u.pos })
  } else if (op.op === 'remove') {
    if (current(s).id === u.id) throw new Error('Not on its own turn: end the turn first')
    u.gone = true
    events.push({ t: 'dm', id: u.id, text: `DM: ${u.name} leaves the fight.` })
  } else if (op.op === 'add') {
    const m = monsterById(op.monster)
    if (!m) throw new Error('Unknown creature')
    const size = SIZES[m.size] || 1
    const taken = new Set(Object.values(s.units).filter((x) => alive(x)).flatMap((x) => cellsOf(s, x).map(key)))
    let at = null
    for (let y = 0; y < s.board.h && !at; y++) for (let x = 0; x < s.board.w && !at; x++) if (fits(s.board, { x, y }, size, taken)) at = { x, y }
    if (!at) throw new Error('No room for it')
    const n = Object.values(s.units).filter((x) => x.monster === m.id).length + 1
    const id = `${m.id}-dm${n}`
    s.units[id] = { ...monsterUnit(m, { id, name: op.name || `${m.name} ${n}`, pos: at }), look: { kind: m.id }, xp: m.xp, ft: 0, action: false, bonus: false, reaction: true, roll: 10 }
    s.order.push(id)
    events.push({ t: 'dm', id, text: `DM: ${s.units[id].name} joins the fight (last in the order).`, added: true })
  } else throw new Error('Unknown DM change')
  // the fight may be over now
  const heroes = Object.values(s.units).filter((x) => x.side === 'hero' && !x.ai && !x.summon), foes = Object.values(s.units).filter((x) => x.side === 'enemy')
  if (!s.over && foes.every((x) => !alive(x))) { s.over = 'win'; events.push({ t: 'over', result: 'win', round: s.round }) }
  else if (!s.over && heroes.every((x) => !alive(x))) { s.over = 'lose'; events.push({ t: 'over', result: 'lose', round: s.round }) }
  return { state: s, events }
}
