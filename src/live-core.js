// A live fight room (co-op, 2026-12-02): the same rules on the server as on the phone. Pure, no I/O: the Durable
// Object (server/src/fight-room.js) keeps a `room`, feeds it messages from phones and sends what `handle` returns.
//
// Who plays what: a player controls the heroes whose character (`unit.charId`) is theirs; the DM controls heroes whose
// player isn't connected, and the DM tools; monsters and helpers are played by the room (monster-ai), one action at a
// time, each sent as its own message so every phone animates it. A reaction (Shield, Uncanny Dodge, an opportunity
// attack set to Ask) pauses the room: the question goes to that hero's phone; no answer in ASK_MS, or nobody there → Yes.
// 2026-12-02 (Guy): by default the DM plays every creature (`dmCreatures`; "computer plays this turn" or "computer
// plays all" hand them back), and a quest can be played together (`mode: 'quest'`): no DM, the creatures are the
// computer's, and a hero whose player isn't here can be played by anyone at the table.
import { apply, current, isAI } from './rules-core.js'
import { nextIntent } from './monster-ai.js'

export const ASK_MS = 30000
export const LOG_KEEP = 40 // events kept in the state sent to phones (the board's log)
const MAX_AI_STEPS = 200

/** A new room from a fight state the DM built on their phone. */
export function openRoom(state, { now = Date.now(), name = '', mode = 'dm', dmCreatures = false } = {}) {
  if (mode !== 'quest' && dmCreatures) for (const u of Object.values(state.units)) if (isAI(u)) u.dm = true
  return { v: 1, name, mode: mode === 'quest' ? 'quest' : 'dm', state, seq: 0, pending: null, openedAt: now, over: !!state.over }
}

/** The state phones get: the board's log trimmed. */
export const slim = (state) => ({ ...state, log: (state.log || []).slice(-LOG_KEEP) })

/** Who may act for this unit now. who = { role: 'dm' | 'player', chars: [charId…] }; online = charIds with a phone connected. */
export function controls(room, who, u, online = new Set()) {
  if (!u) return false
  if (u.dm) return who.role === 'dm' // a creature the DM took over
  if (isAI(u)) return false
  if (u.charId && (who.chars || []).includes(u.charId)) return true
  const away = !(u.charId && online.has(u.charId))
  if (room.mode === 'quest') return away // a quest together: anyone plays a hero whose player isn't here
  return who.role === 'dm' && away
}

/** The phones that answer for this unit: its player if connected, else the DM. */
const answerer = (u, online) => (u?.charId && online.has(u.charId) ? { chars: [u.charId] } : 'dm')

/**
 * One message from a phone (`edit`: forge-core's dmEdit for the DM tools). Returns { out: [{ to, msg }] } and changes `room` in place.
 * to: 'all' | 'me' | 'dm' | { chars: [...] }.
 */
export function handle(room, who, msg, { online = new Set(), now = Date.now(), edit = null } = {}) {
  const out = []
  const err = (text) => { out.push({ to: 'me', msg: { t: 'error', error: text } }); return { out } }
  if (msg.t === 'hello') {
    out.push({ to: 'me', msg: welcome(room, who, online) })
    // the monsters may go first: the room plays them once someone is there to watch
    if (!room.over && !room.pending) runAI(room, { online, now, out })
    return { out }
  }
  if (msg.t === 'prefs') {
    // a phone's reaction prefs (Ask / Always / Never) for its own heroes
    for (const u of Object.values(room.state.units)) if (u.side === 'hero' && !isAI(u) && u.charId && (who.chars || []).includes(u.charId)) u.react = cleanPrefs(msg.react)
    return { out }
  }
  if (room.over) return err('The fight is over')
  if (msg.t === 'intent') {
    if (room.pending) return err('Waiting for a reaction')
    const cur = current(room.state)
    if (!controls(room, who, cur, online)) return err("It isn't your turn")
    const intent = { ...msg.intent, id: cur.id }
    delete intent.react
    return step(room, intent, {}, { online, now, out, from: who })
  }
  if (msg.t === 'answer') {
    const p = room.pending
    if (!p || p.ask.key !== msg.key) return err('Nothing to answer')
    if (!controls(room, who, room.state.units[p.ask.id], online)) return err('Not your reaction')
    room.pending = null
    return step(room, p.intent, { ...p.react, [p.ask.key]: !!msg.yes }, { online, now, out, ai: p.ai })
  }
  if (msg.t === 'auto') {
    // the computer plays this turn for the one whose turn it is (a creature the DM plays, a hero nobody is playing)
    if (room.pending) return err('Waiting for a reaction')
    const cur = current(room.state)
    if (!controls(room, who, cur, online)) return err("It isn't your turn")
    for (let i = 0; i < 30 && !room.over && !room.pending && current(room.state).id === cur.id; i++) step1(room, nextIntent(room.state), { online, now, out })
    return runAI(room, { online, now, out })
  }
  if (msg.t === 'takeAll') {
    // the DM plays every creature (on) or hands them all to the computer (off)
    if (who.role !== 'dm') return err('DM only')
    for (const u of Object.values(room.state.units)) if (isAI(u)) { if (msg.on) u.dm = true; else delete u.dm }
    room.seq++
    out.push({ to: 'all', msg: { t: 'events', seq: room.seq, events: [{ t: 'dm', id: current(room.state).id, text: msg.on ? 'DM: the DM plays the creatures' : 'DM: the computer plays the creatures' }], state: slim(room.state) } })
    if (!room.pending && !room.over) runAI(room, { online, now, out })
    return { out }
  }
  if (msg.t === 'skip') {
    // the DM (or, in a quest together, anyone) ends the turn of someone who isn't there or takes too long
    if (who.role !== 'dm' && room.mode !== 'quest') return err('DM only')
    if (room.pending) return err('Waiting for a reaction')
    const cur = current(room.state)
    if (roomPlays(cur, room)) return err('The monsters play by themselves')
    return step(room, { t: 'end', id: cur.id }, {}, { online, now, out })
  }
  if (msg.t === 'take') {
    // the DM plays a creature (or gives it back to the room's AI)
    if (who.role !== 'dm') return err('DM only')
    const u = room.state.units[msg.id]
    if (!u || !isAI(u)) return err('Only creatures and helpers')
    if (msg.on) u.dm = true; else delete u.dm
    room.seq++
    out.push({ to: 'all', msg: { t: 'events', seq: room.seq, events: [{ t: 'dm', id: u.id, text: msg.on ? `DM: the DM plays ${u.name}` : `DM: ${u.name} plays by itself again` }], state: slim(room.state) } })
    if (!room.pending && !room.over) runAI(room, { online, now, out })
    return { out }
  }
  if (msg.t === 'dm') {
    if (who.role !== 'dm') return err('DM only')
    if (room.pending || roomPlays(current(room.state), room)) return err('Wait until the monsters finish their turn')
    try {
      if (!edit) throw new Error('No DM tools here')
      const r = edit(room.state, msg.op) // forge-core's dmEdit, passed in by the caller
      commit(room, r, out)
    } catch (e) { return err(e.message) }
    return { out }
  }
  return err('Unknown message')
}

/** Time passes (the DO's alarm): a reaction nobody answered in time is a Yes. */
export function tick(room, { online = new Set(), now = Date.now() } = {}) {
  const p = room.pending
  if (!p || now < p.until) return { out: [] }
  room.pending = null
  return step(room, p.intent, { ...p.react, [p.ask.key]: true }, { online, now, out: [], ai: p.ai })
}

export function welcome(room, who, online = new Set()) {
  const mine = Object.values(room.state.units).filter((u) => controls(room, who, u, online)).map((u) => u.id)
  return { t: 'welcome', seq: room.seq, state: slim(room.state), mine, role: who.role, mode: room.mode || 'dm', chars: who.chars || [], online: [...online], name: room.name, pending: room.pending ? { ask: room.pending.ask, until: room.pending.until } : null }
}

// apply an intent; a reaction set to Ask pauses the room (unless nobody can answer: then Yes); then the room plays AI turns
function step(room, intent, react, { online, now, out, ai = false }) {
  for (let k = 0; k < 8; k++) {
    let r
    try { r = apply(room.state, { ...intent, react }) } catch (e) {
      if (ai) { r = apply(room.state, { t: 'end', id: current(room.state).id }) } else { out.push({ to: 'me', msg: { t: 'error', error: e.message } }); return { out } }
    }
    if (r.ask) {
      const u = room.state.units[r.ask.id], to = answerer(u, online)
      if (to === 'dm' && room.mode === 'quest') { react = { ...react, [r.ask.key]: true }; continue }
      room.pending = { intent, react, ask: r.ask, until: now + ASK_MS, ai }
      out.push({ to, msg: { t: 'ask', ask: r.ask, until: room.pending.until } })
      out.push({ to: 'all', msg: { t: 'waiting', id: r.ask.id, until: room.pending.until } })
      return { out }
    }
    commit(room, r, out)
    break
  }
  return runAI(room, { online, now, out })
}

function runAI(room, { online, now, out }) {
  for (let i = 0; i < MAX_AI_STEPS && !room.over && !room.pending && roomPlays(current(room.state), room); i++) {
    const intent = nextIntent(room.state)
    step1(room, intent, { online, now, out })
  }
  return { out }
}

// one AI action (with its own reaction handling), without recursing into runAI
function step1(room, intent, { online, now, out }) {
  let react = {}
  for (let k = 0; k < 8; k++) {
    let r
    try { r = apply(room.state, { ...intent, react }) } catch { r = apply(room.state, { t: 'end', id: current(room.state).id }) }
    if (r.ask) {
      const u = room.state.units[r.ask.id]
      if (answerer(u, online) === 'dm' && room.mode === 'quest') { react = { ...react, [r.ask.key]: true }; continue }
      room.pending = { intent, react, ask: r.ask, until: now + ASK_MS, ai: true }
      out.push({ to: answerer(u, online), msg: { t: 'ask', ask: r.ask, until: room.pending.until } })
      out.push({ to: 'all', msg: { t: 'waiting', id: r.ask.id, until: room.pending.until } })
      return
    }
    commit(room, r, out)
    return
  }
}

function commit(room, r, out) {
  room.state = r.state
  room.seq++
  room.over = !!r.state.over
  out.push({ to: 'all', msg: { t: 'events', seq: room.seq, events: r.events, state: slim(r.state) } })
}

const PREF = new Set(['ask', 'always', 'never'])
function cleanPrefs(p) {
  const o = {}
  for (const k of ['oa', 'shield', 'uncanny', 'deflect']) if (PREF.has(p?.[k])) o[k] = p[k]
  return o
}

/**
 * A unit the room plays itself: monsters and helpers, unless the DM plays them, and the DM's creatures too while no
 * DM is connected (`room.dmHere === false`, set by the Durable Object) so a fight never waits for a DM who left.
 */
export const roomPlays = (u, room = null) => !!u && isAI(u) && (!u.dm || room?.dmHere === false)

/** Let the room play what is its to play now (the DM just left on a creature's turn). */
export function resume(room, { online = new Set(), now = Date.now() } = {}) {
  if (room.over || room.pending) return { out: [] }
  return runAI(room, { online, now, out: [] })
}
