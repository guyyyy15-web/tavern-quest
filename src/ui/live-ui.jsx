// Finding and starting a live board fight (2026-12-02, Guy: "as a player I don't see how to join the DM's map"):
// a Join button wherever the table shows (the home card, the character sheet), and for the DM a short way to start
// one: a map and creatures (or a saved fight), the party comes from the table.
import React, { useState } from 'react'
import { Sheet } from './common.jsx'
import { findCreatures } from '../forge-core.js'
import { monsterById } from '../content/monsters.js'
import { getSetting } from './store.js'
import { listRooms } from './sync.js'
import { useLiveStatus, startTableFight, startQuestTogether } from './live.js'
import { MapPicker } from './map-picker.jsx'

/** A table's live board fight: Join when one is on; for the DM, Start one. */
export function LiveJoin({ room, canStart, onStart, compact = false }) {
  const st = useLiveStatus(room)
  if (!room) return null
  if (st?.open && !st.over) {
    const here = (st.online || []).length + (st.dm ? 1 : 0)
    return (
      <a className={`btn primary wide live-join${compact ? ' small' : ''}`} href={`#/live/${room.id}`}>
        ▦ Join the board fight <small>{st.round ? `round ${st.round}` : ''}{here ? ` · ${here} here` : ''}</small>
      </a>
    )
  }
  return canStart ? <button className="btn ghost wide live-start" onClick={onStart}>▦ Start a board fight <small>everyone plays from their phone</small></button> : null
}

/** The DM's sheet to start a board fight for a table: a saved fight, or a map and creatures. */
export function StartBoardFight({ room, onClose }) {
  const saved = getSetting('fights', [])
  const [mapId, setMapId] = useState('map:clearing')
  const [creatures, setCreatures] = useState([{ id: 'goblin-warrior', count: 3 }])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [dmPlays, setDmPlays] = useState(true) // who plays the creatures
  const add = (id) => setCreatures(creatures.some((c) => c.id === id) ? creatures.map((c) => (c.id === id ? { ...c, count: Math.min(12, c.count + 1) } : c)) : [...creatures, { id, count: 1 }])
  const go = async (plan) => {
    setBusy(true); setErr(null)
    try { await startTableFight(room, { ...plan, dmCreatures: dmPlays }); onClose() } catch (e) { setErr(e.status === 0 ? 'No connection' : e.message) } finally { setBusy(false) }
  }
  const results = q.trim().length >= 2 ? findCreatures(q, 8) : []
  return (
    <Sheet title={`Board fight: ${room.name}`} onClose={onClose}>
      <p className="muted small">The table's heroes and these creatures go on the map. Each player joins from their own phone (a Join button on their table and sheet); you keep the DM tools and play heroes whose player isn't there.</p>
      {saved.length > 0 && (
        <>
          <h3 className="res-h">Your saved fights</h3>
          <div className="opt-list">{saved.slice(0, 5).map((f) => <button key={f.id} className="btn wide" disabled={busy} onClick={() => go({ mapId: f.mapId, creatures: f.creatures })}>{f.name} <small className="muted">· {f.creatures.map((c) => `${c.count}× ${monsterById(c.id)?.name}`).join(', ')}</small></button>)}</div>
          <h3 className="res-h">Or a new one</h3>
        </>
      )}
      <MapPicker value={mapId} onChange={setMapId} />
      <ul className="forge-creatures">
        {creatures.map((c) => { const m = monsterById(c.id); return (
          <li key={c.id}>
            <span>{m?.name} <small className="muted">CR {m?.cr}</small></span>
            <span className="forge-count">
              <button className="icon-btn" onClick={() => setCreatures(creatures.map((x) => (x.id === c.id ? { ...x, count: x.count - 1 } : x)).filter((x) => x.count > 0))} aria-label={`One ${m?.name} less`}>−</button>
              <b>{c.count}</b>
              <button className="icon-btn" onClick={() => add(c.id)} aria-label={`One ${m?.name} more`}>+</button>
            </span>
          </li>
        ) })}
      </ul>
      <input className="input" placeholder="Add a creature (2+ letters)…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search creatures" />
      <ul className="forge-results">{results.map((m) => <li key={m.id}><button className="btn ghost wide" onClick={() => { add(m.id); setQ('') }}>+ {m.name} <small className="muted">CR {m.cr} · {m.hp} HP</small></button></li>)}</ul>
      <CreatureControl value={dmPlays} onChange={setDmPlays} />
      {err && <p className="warn-line" role="alert">{err}</p>}
      <button className="btn primary wide" disabled={busy || !creatures.length} onClick={() => go({ mapId, creatures })}>{busy ? 'Starting…' : '▦ Start the board fight'}</button>
    </Sheet>
  )
}

/** The tables this phone runs (DM or Initiative link): where a fight can go live. */
export const tablesIRun = () => listRooms().filter((r) => r.dmKey || r.initKey)

/** Pick one of the tables you run, then start this fight live there. */
export function LiveWithTable({ plan, onClose }) {
  const tables = tablesIRun()
  const [dmPlays, setDmPlays] = useState(true)
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState(null)
  const go = async (r) => { setBusy(r.id); setErr(null); try { await startTableFight(r, { ...plan, dmCreatures: dmPlays }); onClose() } catch (e) { setErr(e.status === 0 ? 'No connection' : e.message) } finally { setBusy(null) } }
  return (
    <Sheet title="Play it live with a table" onClose={onClose}>
      <CreatureControl value={dmPlays} onChange={setDmPlays} />
      <p className="muted small">This fight's map and creatures, with the table's own heroes (not the ones picked here). Every player joins from their phone.</p>
      {tables.length ? <div className="opt-list">{tables.map((r) => <button key={r.id} className="btn wide" disabled={!!busy} onClick={() => go(r)}>{busy === r.id ? 'Starting…' : r.name}</button>)}</div>
        : <p className="muted">You don't run a table yet. Make one under Tables on the home screen (you become its DM), share the invite, and the players bring their heroes.</p>}
      {err && <p className="warn-line" role="alert">{err}</p>}
    </Sheet>
  )
}

/** Who plays the creatures in a live fight: the DM (default) or the computer. */
export function CreatureControl({ value, onChange }) {
  return (
    <div className="seg creature-control" role="radiogroup" aria-label="Who plays the creatures">
      <button role="radio" aria-checked={value} aria-pressed={value} onClick={() => onChange(true)}>🎮 I play the creatures</button>
      <button role="radio" aria-checked={!value} aria-pressed={!value} onClick={() => onChange(false)}>🤖 The computer does</button>
    </div>
  )
}

/** Play a quest together with one of your tables: everyone joins from their phone with their own hero. */
export function QuestTogether({ quest, onClose }) {
  const tables = listRooms()
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState(null)
  const go = async (r) => { setBusy(r.id); setErr(null); try { await startQuestTogether(r, quest); onClose() } catch (e) { setErr(e.status === 409 ? 'A fight is already on at that table: join it from the table card' : e.status === 0 ? 'No connection' : e.message) } finally { setBusy(null) } }
  return (
    <Sheet title={`Together: ${quest.title}`} onClose={onClose}>
      <p className="muted small">Your table's heroes take the quest's places; each player joins from their own phone (a Join button on the table card). No DM: the computer plays the creatures, and anyone can play a hero whose player isn't there.</p>
      {tables.length ? <div className="opt-list">{tables.map((r) => <button key={r.id} className="btn wide" disabled={!!busy} onClick={() => go(r)}>{busy === r.id ? 'Starting…' : r.name}</button>)}</div>
        : <p className="muted">You're not at a table yet. Make one under Tables on the home screen (or open a friend's invite), and bring your hero.</p>}
      {err && <p className="warn-line" role="alert">{err}</p>}
    </Sheet>
  )
}
