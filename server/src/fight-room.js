// One live board fight per group (co-op, 2026-12-02): a Durable Object (SQLite-backed, free plan) with WebSocket
// Hibernation. The rules run here (src/live-core.js → rules-core + monster-ai, the same code as on the phones).
// Phones get a one-time ticket from the Worker (which checks the group's keys and which characters are theirs), then
// open a WebSocket with it. Never logs message bodies.
import { DurableObject } from 'cloudflare:workers'
import { openRoom, handle, tick } from '../../src/live-core.js'
import { dmEdit } from '../../src/forge-core.js'
import { useBestiary } from '../../src/rules-core.js'
import { monsterById } from '../../src/content/monsters.js'

useBestiary(monsterById) // Wild Shape and the DM's "add a creature"

const TICKET_MS = 60e3
const MAX_MSG = 64 * 1024

export class FightRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.room = undefined
  }

  async load() {
    if (this.room === undefined) this.room = (await this.ctx.storage.get('room')) || null
    return this.room
  }
  async save() { await this.ctx.storage.put('room', this.room) }

  async fetch(req) {
    const url = new URL(req.url)
    const p = url.pathname
    if (p === '/open' && req.method === 'POST') {
      const { state, name, mode, dmCreatures } = await req.json()
      this.room = openRoom(state, { name, mode, dmCreatures })
      await this.save()
      // phones of an older fight in this group: tell them it ended
      for (const ws of this.ctx.getWebSockets()) { try { ws.send(JSON.stringify({ t: 'closed', why: 'new fight' })); ws.close(4000, 'new fight') } catch { /* gone */ } }
      return Response.json({ ok: true })
    }
    if (p === '/status') {
      const r = await this.load()
      return Response.json(r ? { open: true, over: !!r.over, round: r.state.round, seq: r.seq, name: r.name, mode: r.mode || 'dm', online: [...this.online()], dm: this.dmOnline() } : { open: false })
    }
    if (p === '/close' && req.method === 'POST') {
      this.room = null
      await this.ctx.storage.delete('room')
      for (const ws of this.ctx.getWebSockets()) { try { ws.send(JSON.stringify({ t: 'closed', why: 'ended' })); ws.close(4001, 'ended') } catch { /* gone */ } }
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
    if (msg.t === 'ping') { ws.send('{"t":"pong"}'); return }
    if (!(await this.load())) { ws.send(JSON.stringify({ t: 'closed', why: 'ended' })); return }
    const res = handle(this.room, a.who || {}, msg, { online: this.online(), now: Date.now(), edit: dmEdit })
    if (msg.t !== 'hello' || res.out.length > 1) await this.save()
    this.send(a.id, res.out)
    if (this.room.pending) await this.ctx.storage.setAlarm(this.room.pending.until)
  }

  async alarm() {
    if (!(await this.load()) || !this.room.pending) return
    const res = tick(this.room, { online: this.online(), now: Date.now() })
    if (res.out.length) { await this.save(); this.send(null, res.out) }
    if (this.room.pending) await this.ctx.storage.setAlarm(this.room.pending.until)
  }

  async webSocketClose(ws) { this.presence(ws) }
  async webSocketError(ws) { this.presence(ws) }
}
