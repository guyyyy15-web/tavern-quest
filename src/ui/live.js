// The phone's side of a live board fight (co-op, 2026-12-02): open / status / end through the group's API, and a
// WebSocket connection with a one-time ticket that reconnects by itself. The room (server/src/fight-room.js) runs
// the rules; the board sends intents and plays the events it gets back.
import { useEffect, useRef, useState } from 'react'
import { api, apiBase, runKey, fetchRoom } from './sync.js'
import { buildFight } from '../forge-core.js'
import { startChallenge } from '../challenges.js'
import { reactPrefs } from './turn-panel.jsx'

const keyFor = (r) => runKey(r) || r.playerKey
export const openLive = (r, state, name, opts = {}) => api(`/rooms/${r.id}/live`, { method: 'POST', key: runKey(r) || r.playerKey, body: { state, name, ...opts } })
export const liveStatus = (r) => api(`/rooms/${r.id}/live`, { key: keyFor(r) })
export const endLive = (r) => api(`/rooms/${r.id}/live`, { method: 'DELETE', key: runKey(r) || r.playerKey })

/** Is this unit mine to play? (my character, or the DM's for heroes whose player isn't here) */
export const mineFn = (info, online) => (u) => !!u && (u.dm ? info?.role === 'dm' : u.side === 'hero' && !u.ai && (!!(u.charId && info?.chars?.includes(u.charId)) || ((info?.role === 'dm' || info?.mode === 'quest') && !(u.charId && online.has(u.charId)))))

/**
 * A live connection to the group's board fight. Returns { status, info (the welcome), online, send, listen }.
 * status: 'connecting' | 'open' | 'retrying' | 'ended' | 'error'. listen(fn) gets every message; returns an unlisten.
 */
export function useLive(r) {
  const [status, setStatus] = useState('connecting')
  const [info, setInfo] = useState(null)
  const [online, setOnline] = useState(new Set())
  const [why, setWhy] = useState(null) // why the room closed: 'ended' (the DM), 'idle', 'over', 'new fight'
  const ws = useRef(null), fns = useRef(new Set()), stop = useRef(false), tries = useRef(0)
  useEffect(() => {
    stop.current = false
    let timer = null, ping = null
    const connect = async () => {
      if (stop.current) return
      setStatus(tries.current ? 'retrying' : 'connecting')
      let ticket
      try { ticket = (await api(`/rooms/${r.id}/live/ticket`, { method: 'POST', key: keyFor(r), owner: true })).ticket } catch (e) {
        if (e.status === 403 || e.status === 404) { setStatus('error'); return }
        return retry()
      }
      const sock = new WebSocket(`${apiBase().replace(/^http/, 'ws')}/rooms/${r.id}/live/ws?t=${ticket}`)
      ws.current = sock
      sock.onopen = () => {
        tries.current = 0
        sock.send(JSON.stringify({ t: 'hello' }))
        sock.send(JSON.stringify({ t: 'prefs', react: reactPrefs() }))
        ping = setInterval(() => { try { sock.send('{"t":"ping"}') } catch { /* closing */ } }, 30000)
      }
      sock.onmessage = (ev) => {
        let m
        try { m = JSON.parse(ev.data) } catch { return }
        if (m.t === 'welcome') { setInfo(m); setOnline(new Set(m.online || [])); setStatus('open') }
        if (m.t === 'presence') setOnline(new Set(m.online || []))
        if (m.t === 'closed') { stop.current = true; setWhy(m.why || 'ended'); setStatus('ended') }
        for (const fn of fns.current) fn(m)
      }
      sock.onclose = (ev) => {
        clearInterval(ping)
        if (ws.current === sock) ws.current = null
        if (ev.code === 4000 || ev.code === 4001) { stop.current = true; setStatus('ended'); return }
        retry()
      }
    }
    const retry = () => {
      if (stop.current) return
      tries.current++
      setStatus('retrying')
      timer = setTimeout(connect, Math.min(10000, 800 * 2 ** Math.min(tries.current, 4)))
    }
    connect()
    return () => { stop.current = true; clearTimeout(timer); clearInterval(ping); try { ws.current?.close(1000, 'bye') } catch { /* closed */ } }
  }, [r.id])
  const send = (m) => { if (ws.current?.readyState === 1) { ws.current.send(JSON.stringify(m)); return true } return false }
  const listen = (fn) => { fns.current.add(fn); return () => fns.current.delete(fn) }
  return { status, info, online, why, send, listen }
}

/** Is a board fight on in this group? Polled every 15 s while the page is visible: { open, over, round, online, dm } or null. */
export function useLiveStatus(r, ms = 15000) {
  const [st, setSt] = useState(null)
  useEffect(() => {
    if (!r) return
    let on = true
    const load = () => { if (!document.hidden) liveStatus(r).then((j) => on && setSt(j)).catch(() => {}) }
    load()
    const i = setInterval(load, ms)
    const vis = () => { if (!document.hidden) load() }
    document.addEventListener('visibilitychange', vis)
    return () => { on = false; clearInterval(i); document.removeEventListener('visibilitychange', vis) }
  }, [r?.id])
  return st
}

/**
 * The DM starts a board fight for the table: the party's characters (as saved in the group) and these creatures on
 * this map; every player then joins from their own phone. Opens the board on this phone.
 */
export async function startTableFight(r, { mapId, creatures, dmCreatures = true }) {
  const j = await fetchRoom(r, 'run')
  const heroes = (j.characters || []).filter((c) => c.data && !c.data.draft && c.data.classId).map((c) => ({ ch: { ...c.data, id: c.id } }))
  if (!heroes.length) throw new Error('No heroes at this table yet: players bring their characters first')
  if (!creatures?.length) throw new Error('Add at least one creature')
  const state = buildFight({ mapId, heroes, creatures })
  await openLive(r, state, r.name, { dmCreatures })
  location.hash = `#/live/${r.id}`
}

/** The table plays a quest together (no DM): the table's heroes take the quest's hero spots; anyone may start it. */
export async function startQuestTogether(r, c) {
  const j = runKey(r) ? await fetchRoom(r, 'run') : await fetchRoom(r, false, { sheets: true })
  const chs = (j.characters || []).filter((x) => x.data && !x.data.draft && x.data.classId).map((x) => ({ ...x.data, id: x.id }))
  if (!chs.length) throw new Error('No heroes at this table yet: bring a character first')
  const state = startChallenge(c, { chs })
  await openLive(r, state, `${c.title}`, { mode: 'quest' })
  location.hash = `#/live/${r.id}`
}
