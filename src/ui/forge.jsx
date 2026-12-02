// The DM's fight builder: saved fights (play, edit, delete) and an editor: a map, heroes (the ready ones at a level,
// or the player's own), creatures from the SRD bestiary with counts. Playing opens the board with the DM's tools on.
// The rules of building and changing fights are in src/forge-core.js.
import React, { useState } from 'react'
import { MAPS, findCreatures, buildFight } from '../forge-core.js'
import { READY_HEROES } from '../challenges.js'
import { monsterById } from '../content/monsters.js'
import { getSetting, setSetting } from './store.js'
import { Sheet } from './common.jsx'
import { Board } from './quest.jsx'
import { useBack } from './back.js'
import { LiveWithTable } from './live-ui.jsx'
import { MapPicker } from './map-picker.jsx'

const READY = Object.keys(READY_HEROES).filter((k) => !/\d$/.test(k)).map((k) => ({ id: k, ch: READY_HEROES[k]() }))
const newPlan = () => ({ id: `f${Date.now().toString(36)}`, name: 'My fight', mapId: 'map:clearing', heroes: [{ ready: 'bryn', level: 3 }, { ready: 'mira', level: 3 }], creatures: [{ id: 'goblin-warrior', count: 3 }] })

export function ForgeView({ chars, throwOn, onBack }) {
  const [fights, setFightsState] = useState(() => getSetting('fights', []))
  const [edit, setEdit] = useState(null) // a plan being edited
  const [play, setPlay] = useState(null) // { plan, state, key }
  const [msg, setMsg] = useState(null)
  const [liveFor, setLiveFor] = useState(null) // a plan to play live with one of your tables
  const setFights = (l) => { setFightsState(l); setSetting('fights', l) }
  const mine = (chars || []).filter((c) => !c.draft && c.classId)
  useBack(() => setPlay(null), !!play)
  useBack(() => setEdit(null), !!edit && !play)

  const start = (plan) => {
    try {
      const plan2 = { ...plan, heroes: plan.heroes.map((h) => (h.mine ? { ch: mine.find((c) => c.id === h.mine) } : h)).filter((h) => h.ready || h.ch) }
      if (!plan2.heroes.length) throw new Error('Pick at least one hero')
      if (!plan2.creatures.length) throw new Error('Add at least one creature')
      setPlay({ plan, state: buildFight(plan2), key: Date.now() }); setMsg(null)
    } catch (e) { setMsg(e.message) }
  }
  if (play) {
    return <Board key={play.key} start={play.state} throwOn={throwOn} dm run={false}
      c={{ id: 'forge', n: 0, title: play.plan.name || 'A DM\'s fight', blurb: '', teaches: [], heroes: [], tips: [], starRules: ['Win'], stars: (s) => (s.over === 'win' ? 1 : 0), noRecord: true }}
      onRetry={() => start(play.plan)} onExit={() => setPlay(null)} />
  }
  if (edit) return <ForgeEditor plan={edit} mine={mine} msg={msg} onBack={() => setEdit(null)}
    onSave={(p) => { setFights([p, ...fights.filter((f) => f.id !== p.id)]); setEdit(null) }}
    onPlay={(p) => { setFights([p, ...fights.filter((f) => f.id !== p.id)]); start(p) }}
    onLive={(p) => { setFights([p, ...fights.filter((f) => f.id !== p.id)]); setEdit(null); setLiveFor(p) }} />

  return (
    <main className="forge">
      <header className="char-top quest-top">
        <button className="icon-btn" onClick={onBack} aria-label="Back to the quests">‹</button>
        <h1>DM: fights</h1>
      </header>
      <p className="muted">Build a fight: a map, heroes and creatures from the SRD. <b>Play</b> runs it on this screen (you play everyone). <b>Live</b> puts it on the board for one of your tables: the players join from their own phones with their own heroes. During a fight, 🛠 changes HP and conditions, moves, adds or removes creatures.</p>
      <button className="btn primary wide" onClick={() => setEdit(newPlan())}>+ A new fight</button>
      {msg && <p className="board-msg" role="alert">{msg}</p>}
      <ul className="forge-list">
        {fights.map((f) => (
          <li key={f.id}>
            <div><strong>{f.name}</strong><small className="muted">{MAPS.find((m) => m.id === f.mapId)?.name} · {f.creatures.map((c) => `${c.count}× ${monsterById(c.id)?.name}`).join(', ')}</small></div>
            <div className="forge-actions">
              <button className="btn" onClick={() => start(f)} aria-label={`Play ${f.name} on this screen`}>Play</button>
              <button className="btn primary" onClick={() => setLiveFor(f)} aria-label={`Play ${f.name} live with a table`}>▦ Live</button>
              <button className="btn ghost" onClick={() => setEdit(f)} aria-label={`Edit ${f.name}`}>Edit</button>
              <button className="btn ghost" onClick={() => setFights(fights.filter((x) => x.id !== f.id))} aria-label={`Delete ${f.name}`}>✕</button>
            </div>
          </li>
        ))}
        {!fights.length && <li className="muted small">No saved fights yet.</li>}
      </ul>
      {liveFor && <LiveWithTable plan={{ mapId: liveFor.mapId, creatures: liveFor.creatures }} onClose={() => setLiveFor(null)} />}
    </main>
  )
}

function ForgeEditor({ plan, mine, msg, onBack, onSave, onPlay, onLive }) {
  const [p, setP] = useState(plan)
  const [q, setQ] = useState('')
  const set = (o) => setP({ ...p, ...o })
  const hasReady = (id) => p.heroes.find((h) => h.ready === id)
  const toggleReady = (id) => set({ heroes: hasReady(id) ? p.heroes.filter((h) => h.ready !== id) : [...p.heroes, { ready: id, level: 1 }] })
  const hasMine = (id) => p.heroes.some((h) => h.mine === id)
  const toggleMine = (id) => set({ heroes: hasMine(id) ? p.heroes.filter((h) => h.mine !== id) : [...p.heroes, { mine: id }] })
  const addCreature = (id) => set({ creatures: p.creatures.some((c) => c.id === id) ? p.creatures.map((c) => (c.id === id ? { ...c, count: Math.min(12, c.count + 1) } : c)) : [...p.creatures, { id, count: 1 }] })
  const results = q.trim().length >= 2 ? findCreatures(q, 12) : []
  return (
    <main className="forge">
      <header className="char-top quest-top">
        <button className="icon-btn" onClick={onBack} aria-label="Back to the fights">‹</button>
        <h1>{plan.name === 'My fight' ? 'A new fight' : 'Edit the fight'}</h1>
      </header>
      <label className="field"><span className="muted small">Name</span><input className="input" value={p.name} onChange={(e) => set({ name: e.target.value.slice(0, 40) })} /></label>
      <MapPicker value={p.mapId} onChange={(mapId) => set({ mapId })} />
      <section className="forge-sec">
        <h2>Heroes</h2>
        {READY.map(({ id, ch }) => {
          const h = hasReady(id)
          return (
            <div key={id} className="forge-hero">
              <label><input type="checkbox" checked={!!h} onChange={() => toggleReady(id)} /> {ch.name} <small className="muted">({ch.classId})</small></label>
              {h && <label className="forge-level"><span className="muted small">Level</span><input className="input" type="number" min="1" max="10" value={h.level || 1} onChange={(e) => set({ heroes: p.heroes.map((x) => (x.ready === id ? { ...x, level: Math.max(1, Math.min(10, Number(e.target.value) || 1)) } : x)) })} aria-label={`${ch.name}'s level`} /></label>}
            </div>
          )
        })}
        {mine.map((c) => <div key={c.id} className="forge-hero"><label><input type="checkbox" checked={hasMine(c.id)} onChange={() => toggleMine(c.id)} /> {c.name || 'Hero'} <small className="muted">(yours, level {c.level})</small></label></div>)}
      </section>
      <section className="forge-sec">
        <h2>Creatures</h2>
        <ul className="forge-creatures">
          {p.creatures.map((c) => { const m = monsterById(c.id); return (
            <li key={c.id}>
              <span>{m?.name} <small className="muted">CR {m?.cr} · {m?.size}</small></span>
              <span className="forge-count">
                <button className="icon-btn" onClick={() => set({ creatures: p.creatures.map((x) => (x.id === c.id ? { ...x, count: x.count - 1 } : x)).filter((x) => x.count > 0) })} aria-label={`One ${m?.name} less`}>−</button>
                <b>{c.count}</b>
                <button className="icon-btn" onClick={() => addCreature(c.id)} aria-label={`One ${m?.name} more`}>+</button>
              </span>
            </li>
          ) })}
        </ul>
        <input className="input" placeholder="Search the SRD creatures (2+ letters)…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search creatures" />
        <ul className="forge-results">
          {results.map((m) => <li key={m.id}><button className="btn ghost wide" onClick={() => { addCreature(m.id); setQ('') }}>+ {m.name} <small className="muted">CR {m.cr} · {m.size} · {m.hp} HP</small></button></li>)}
        </ul>
      </section>
      {msg && <p className="board-msg" role="alert">{msg}</p>}
      <div className="forge-actions">
        <button className="btn primary wide" onClick={() => onPlay(p)}>Save and play here</button>
        <button className="btn primary wide" onClick={() => onLive(p)}>Save and play live with a table</button>
        <button className="btn wide" onClick={() => onSave(p)}>Save</button>
      </div>
    </main>
  )
}

/** The DM's card for one creature during a fight: HP, conditions, move, remove. */
export function DmCard({ u, onEdit, onMove, onClose, onTake }) {
  const conds = [['prone', 'Prone'], ['restrained', 'Restrained'], ['paralyzed', 'Paralyzed'], ['blessed', 'Blessed'], ['marked', 'Marked']]
  return (
    <Sheet title={`DM: ${u.name}`} onClose={onClose}>
      <p>{u.hp}/{u.maxHp} HP · AC {u.ac}</p>
      {onTake && <button className={`btn wide${u.dm ? '' : ' primary'}`} onClick={() => onTake(!u.dm)}>{u.dm ? '🤖 Let it play by itself' : '🎮 I play this one'}</button>}
      <div className="dm-hpbar">
        {[-10, -5, -1, 1, 5, 10].map((d) => <button key={d} className="btn" onClick={() => onEdit({ op: 'hp', id: u.id, delta: d })}>{d > 0 ? `+${d}` : d}</button>)}
      </div>
      <div className="dm-conds">
        {conds.map(([c, label]) => { const on = !!u[c]; return <button key={c} className={`chip${on ? ' on' : ''}`} aria-pressed={on} onClick={() => onEdit({ op: 'cond', id: u.id, cond: c, on: !on })}>{label}</button> })}
      </div>
      <button className="btn wide" onClick={onMove}>Move it (then tap a square)</button>
      <button className="btn danger wide" onClick={() => onEdit({ op: 'remove', id: u.id }, true)}>Remove from the fight</button>
    </Sheet>
  )
}

/** Add a creature mid-fight: search the SRD. */
export function DmAdd({ onAdd, onClose }) {
  const [q, setQ] = useState('')
  const results = q.trim().length >= 2 ? findCreatures(q, 12) : []
  return (
    <Sheet title="DM: add a creature" onClose={onClose}>
      <input className="input" autoFocus placeholder="Search the SRD creatures…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search creatures" />
      <ul className="forge-results">{results.map((m) => <li key={m.id}><button className="btn ghost wide" onClick={() => onAdd(m.id)}>+ {m.name} <small className="muted">CR {m.cr} · {m.size}</small></button></li>)}</ul>
    </Sheet>
  )
}
