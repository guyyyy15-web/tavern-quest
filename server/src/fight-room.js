// One live board fight per group (co-op, 2026-12-02): a Durable Object (SQLite-backed, free plan) with WebSocket
// Hibernation. The rules run here (src/live-core.js → rules-core + monster-ai, the same code as on the phones).
// Phones get a one-time ticket from the Worker (which checks the group's keys and which characters are theirs), then
// open a WebSocket with it. Never logs message bodies.
//
// Idle rooms close by themselves (Guy, 2026-12-02: no sockets left running for nothing): no message from a phone for
// LIVE_IDLE_MS (default 2 hours), or LIVE_OVER_MS (default 15 minutes) after the fight is over → the phones are told
// and disconnected, the room's storage is deleted and the group's Initiative fight drops its "on the board" flag.
// Pings are answered by Cloudflare without waking the room (setWebSocketAutoResponse), so an open tab neither costs
// anything nor keeps a room alive.
import { DurableObject } from 'cloudflare:workers'
import { openRoom, handle, tick, resume } from '../../src/live-core.js'
import { dmEdit } from '../../src/forge-core.js'
import { useBestiary } from '../../src/rules-core.js'
import { monsterById } from '../../src/content/monsters.js'

useBestiary(monsterById) // Wild Shape and the DM's "add a creature"

const TICKET_MS = 60e3
const MAX_MSG = 64 * 1024
const IDLE_MS = 2 * 3600e3
const OVER_MS = 15 * 60e3

export class FightRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.room = undefined
    this.idleMs = Number(env.LIVE_IDLE_MS) || IDLE_MS
    this.overMs = Number(env.LIVE_OVER_MS) || OVER_MS
    // the phones' keep-alive pings: answered at the edge, the room stays asleep
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"t":"ping"}', '{"t":"pong"}'))
  }

  async load() {
    if (this.room === undefined) this.room = (await this.ctx.storage.get('room')) || null
    return this.room
  }
  async save() { await this.ctx.storage.put('room', this.room) }

  /** The next wake-up: a reaction's timeout, or the moment the room counts as idle. */
  async schedule() {
    if (!this.room) return
    const idleAt = (this.room.lastAt || this.room.openedAt || Date.now()) + (this.room.over ? this.overMs : this.idleMs)
    await this.ctx.storage.setAlarm(Math.min(idleAt, this.room.pending?.until ?? Infinity))
  }

  /** End the room: tell the phones, disconnect them, delete everything this room stored. */
  async closeRoom(why) {
    const roomId = this.room?.roomId
    this.room = null
    for (const ws of this.ctx.getWebSockets()) { try { ws.send(JSON.stringify({ t: 'closed', why })); ws.close(4001, why) } catch { /* gone */ } }
    await this.ctx.storage.deleteAlarm()
    await this.ctx.storage.deleteAll() // the fight and any unused tickets
    // the group's Initiative fight no longer points at a board fight
    if (roomId && this.env.DB) { try { await this.env.DB.prepare("UPDATE encounters SET data = json_remove(data, '$.live') WHERE room_id = ?").bind(roomId).run() } catch { /* no encounter */ } }
  }

  async fetch(req) {
    const url = new URL(req.url)
    const p = url.pathname
    if (p === '/open' && req.method === 'POST') {
      const { state, name, mode, dmCreatures, roomId } = await req.json()
      // phones of an older fight in this group: tell them it ended
      for (const ws of this.ctx.getWebSockets()) { try { ws.send(JSON.stringify({ t: 'closed', why: 'new fight' })); ws.close(4000, 'new fight') } catch { /* gone */ } }
      this.room = { ...openRoom(state, { name, mode, dmCreatures }), roomId: roomId || null, lastAt: Date.now() }
      await this.save()
      await this.schedule()
      return Response.json({ ok: true })
    }
    if (p === '/status') {
      const r = await this.load()
      return Response.json(r ? { open: true, over: !!r.over, round: r.state.round, seq: r.seq, name: r.name, mode: r.mode || 'dm', online: [...this.online()], dm: this.dmOnline() } : { open: false })
    }
    if (p === '/close' && req.method === 'POST') {
      await this.load()
      await this.closeRoom('ended')
      return Response.json({ ok: true })
    }
    if (p === '/ticket' && req.method === 'POST') {
      const who = await req.json()
      const ticket = crypto.randomUUID()
      await this.ctx.storage.put(`t:${ticket}`, { who, until: Date.now() + TICKET_MS })
      return Response.json({ ticket })
    }
    if (p === '/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('websocket only', { status: 426 })
      const t = url.searchParams.get('t') || ''
      const rec = await this.ctx.storage.get(`t:${t}`)
      if (rec) await this.ctx.storage.delete(`t:${t}`)
      if (!rec || rec.until < Date.now()) return new Response('bad ticket', { status: 403 })
      if (!(await this.load())) return new Response('no fight', { status: 404 })
      const pair = new WebSocketPair()
      this.ctx.acceptWebSocket(pair[1])
      pair[1].serializeAttachment({ who: rec.who, id: crypto.randomUUID() })
      this.presence()
      return new Response(null, { status: 101, webSocket: pair[0] })
    }
    return new Response('not found', { status: 404 })
  }

  /** Characters whose player has a phone connected. */
  online(except = null) {
    const set = new Set()
    for (const ws of this.ctx.getWebSockets()) if (ws !== except) for (const c of ws.deserializeAttachment()?.who?.chars || []) set.add(c)
    return set
  }
  dmOnline(except = null) { return this.ctx.getWebSockets().some((ws) => ws !== except && ws.deserializeAttachment()?.who?.role === 'dm') }
  presence(except = null) {
    const msg = JSON.stringify({ t: 'presence', online: [...this.online(except)].filter(Boolean), dm: this.dmOnline(except) })
    for (const ws of this.ctx.getWebSockets()) if (ws !== except) { try { ws.send(msg) } catch { /* gone */ } }
  }

  send(meId, out) {
    const sockets = this.ctx.getWebSockets()
    for (const o of out) {
      const text = JSON.stringify(o.msg)
      for (const ws of sockets) {
        const a = ws.deserializeAttachment() || {}, who = a.who || {}
        const hit = o.to === 'all' || (o.to === 'me' && a.id === meId) || (o.to === 'dm' && who.role === 'dm') || (o.to?.chars && (who.chars || []).some((c) => o.to.chars.includes(c)))
        if (hit) { try { ws.send(text) } catch { /* gone */ } }
      }
    }
  }

  async webSocketMessage(ws, data) {
    if (typeof data !== 'string' || data.length > MAX_MSG) return
    let msg
    try { msg = JSON.parse(data) } catch { return }
    if (!msg || typeof msg.t !== 'string') return
    const a = ws.deserializeAttachment() || {}
    if (msg.t === 'ping') { ws.send('{"t":"pong"}'); return } // (normally answered at the edge, see the constructor)
    if (!(await this.load())) { ws.send(JSON.stringify({ t: 'closed', why: 'ended' })); return }
    this.room.dmHere = this.dmOnline() // the DM's creatures are the computer's while no DM is connected
    const res = handle(this.room, a.who || {}, msg, { online: this.online(), now: Date.now(), edit: dmEdit })
    this.room.lastAt = Date.now() // a phone did something: the room isn't idle
    if (msg.t !== 'hello' || res.out.length > 1) await this.save()
    this.send(a.id, res.out)
    await this.schedule()
  }

  async alarm() {
    if (!(await this.load())) { await this.ctx.storage.deleteAll(); return } // nothing left: clear stray tickets
    const now = Date.now()
    if (this.room.pending && now >= this.room.pending.until) {
      this.room.dmHere = this.dmOnline()
      const res = tick(this.room, { online: this.online(), now })
      if (res.out.length) { this.room.lastAt = now; await this.save(); this.send(null, res.out) }
    }
    const idleFor = now - (this.room.lastAt || this.room.openedAt || now)
    if (idleFor >= (this.room.over ? this.overMs : this.idleMs)) { await this.closeRoom(this.room.over ? 'over' : 'idle'); return }
    await this.schedule()
  }

  async webSocketClose(ws) {
    this.presence(ws)
    // the DM left on a creature's turn: the computer plays on (and until the DM is back)
    if (!(await this.load())) return
    this.room.dmHere = this.dmOnline(ws)
    if (this.room.dmHere) return
    const res = resume(this.room, { online: this.online(ws), now: Date.now() })
    if (res.out.length) { await this.save(); this.send(null, res.out); await this.schedule() }
  }
  async webSocketError(ws) { this.presence(ws) }
}
