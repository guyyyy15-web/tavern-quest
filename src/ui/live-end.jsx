// The end of a live board fight (co-op, 2026-12-02): win, loss or the DM ending it, and what goes back to the sheets.
// Each player saves their own heroes (HP, temp HP, spell slots, class uses) after seeing the short list; the DM can
// send HP back for heroes whose player wasn't connected (the DM's quick actions: HP and temp HP only).
import React, { useState, useRef } from 'react'
import { derive } from '../engine/engine.js'
import { sheetChanges } from '../fight-sheet.js'
import { CHALLENGES } from '../challenges.js'
import { getSetting, setSetting } from './store.js'

export function LiveEnd({ s, live, ended, chars, onSaveChar, onDmPatch, onExit }) {
  const [saved, setSaved] = useState({})
  const [err, setErr] = useState(null)
  const myChars = new Set(live.info?.chars || [])
  const heroes = Object.values(s.units).filter((u) => u.side === 'hero' && !u.ai && !u.summon && u.charId)
  // what changed, worked out once from the sheets as they were when the fight ended (saving updates the sheet)
  const first = useRef({})
  const mine = heroes.filter((u) => myChars.has(u.charId)).map((u) => {
    if (first.current[u.id]) return first.current[u.id]
    const ch = (chars || []).find((c) => c.id === u.charId)
    let x = { u, ch: null }
    if (ch) { try { x = { u, ch, ...sheetChanges(ch, derive(ch), u) } } catch { /* a sheet the board can't read */ } }
    return (first.current[u.id] = x)
  })
  const away = live.info?.role === 'dm' ? heroes.filter((u) => !myChars.has(u.charId) && !live.online.has(u.charId)) : []
  const title = s.over === 'win' ? 'Victory!' : s.over === 'lose' ? 'Defeated' : 'Fight over'
  // a quest played together: everyone's phone keeps the stars (and the next quest opens)
  const quest = live.info?.mode === 'quest' && CHALLENGES.find((q) => q.id === s.intro)
  const stars = quest && s.over === 'win' ? quest.stars(s) : 0
  const kept = useRef(false)
  if (quest && stars && !kept.current) { kept.current = true; const best = getSetting('quest', {}); if ((best[quest.id] || 0) < stars) setSetting('quest', { ...best, [quest.id]: stars }) }
  const save = async (x) => {
    try { await onSaveChar({ ...x.ch, state: { ...x.ch.state, ...x.patch } }); setSaved({ ...saved, [x.u.id]: true }) } catch (e) { setErr(e.message) }
  }
  const sendHp = async (u) => {
    try { await onDmPatch(u.charId, { hp: Math.max(0, u.hp), temp: u.shape ? 0 : Math.max(0, u.temp || 0) }); setSaved({ ...saved, [u.id]: true }) } catch (e) { setErr(e.status === 0 ? 'No connection' : e.message) }
  }
  return (
    <div className="board-over live-end" role="dialog" aria-label={title}>
      <h2>{title}</h2>
      {quest && <p className="quest-stars big" aria-label={`${stars} of 3 stars`}>{[1, 2, 3].map((n) => <span key={n} className={n <= stars ? 'on' : ''}>★</span>)}</p>}
      {!s.over && <p className="muted">{live.why === 'idle' ? 'Closed: nobody played for a long while.' : live.why === 'new fight' ? 'A new fight started at this table.' : 'The DM ended the fight.'}</p>}
      {mine.length > 0 && <h3 className="res-h">Your sheet</h3>}
      {mine.map((x) => (
        <div key={x.u.id} className="live-save">
          <b>{x.u.name}</b>
          {!x.ch ? <p className="muted small">This hero's sheet isn't on this phone.</p>
            : x.lines.length ? <ul className="small">{x.lines.map((l) => <li key={l}>{l}</li>)}</ul> : <p className="muted small">Nothing changed.</p>}
          {x.ch && x.lines.length > 0 && (saved[x.u.id] ? <p className="ok-line">✓ Saved to the sheet</p>
            : <button className="btn primary wide" onClick={() => save(x)}>Save to {x.u.name}'s sheet</button>)}
        </div>
      ))}
      {away.length > 0 && <h3 className="res-h">Players who weren't here</h3>}
      {away.map((u) => (
        <div key={u.id} className="live-save">
          <b>{u.name}</b> <span className="muted small">HP {Math.max(0, u.hp)}/{u.maxHp}</span>
          {saved[u.id] ? <p className="ok-line">✓ HP sent to their sheet</p> : <button className="btn wide" onClick={() => sendHp(u)}>Send the HP to {u.name}'s sheet</button>}
        </div>
      ))}
      {err && <p className="warn-line" role="status">{err}</p>}
      <button className="btn ghost wide" onClick={onExit}>Back</button>
    </div>
  )
}
