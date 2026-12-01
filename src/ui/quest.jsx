// Quests: the solo challenges on a game board. Rules in src/rules-core.js, the board in src/board-core.js,
// the wolves' minds in src/monster-ai.js. Tap your hero's lit squares to walk (tap twice: see the path, then go),
// pick an attack and tap a red-ringed enemy. Dice are thrown on screen when 3D dice are on.
import React, { useState, useEffect, useRef, useMemo } from 'react'
import { ICONS } from '../content/icons-data.js'
import { CHALLENGES, startChallenge } from '../challenges.js'
import { apply, current, moves, canAttack, attackPlan, d20Outcome, damageSides, alive, blockers } from '../rules-core.js'
import { nextIntent } from '../monster-ai.js'
import { key, same, path, isWall, isDifficult, center, FT } from '../board-core.js'
import { getSetting, setSetting } from './store.js'
import { load3d } from './dice.jsx'
import { feel } from './fx.js'
import { GameIcon } from './common.jsx'

const S = 40 // one square, in board units
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
const colName = (x) => String.fromCharCode(65 + x)
const where = (c) => `${colName(c.x)}${c.y + 1}`
const ringColor = (u) => (u.hp <= 0 ? '#777' : u.hp <= u.maxHp / 4 ? 'var(--bad)' : u.hp <= u.maxHp / 2 ? 'var(--accent)' : 'var(--ok)')

/** The list of challenges, then the board. */
export function QuestView({ chars, throwOn, onBack }) {
  const [play, setPlay] = useState(null) // { c, ch, n }
  const best = getSetting('quest', {})
  const heroes = (chars || []).filter((c) => !c.draft && c.classId)
  if (play) {
    return <Board key={play.n} c={play.c} ch={play.ch} throwOn={throwOn}
      onRetry={() => setPlay({ ...play, n: play.n + 1 })} onExit={() => setPlay(null)} />
  }
  return (
    <main className="quest-list">
      <header className="char-top quest-top">
        <button className="icon-btn" onClick={onBack} aria-label="Back to the Tavern">‹</button>
        <h1>Quests</h1>
      </header>
      <p className="muted">Short fights on a board, against monsters that move by themselves. Each one teaches a piece of a turn.</p>
      {CHALLENGES.map((c, i) => {
        const locked = i > 0 && !(best[CHALLENGES[i - 1].id] > 0)
        return (
          <section key={c.id} className={`quest-card${locked ? ' locked' : ''}`}>
            <div className="quest-card-head">
              <span className="quest-n">{c.n}</span>
              <div><h2>{c.title}</h2><p className="muted small">{c.blurb}</p></div>
              <span className="quest-stars" aria-label={`${best[c.id] || 0} of 3 stars`}>{[1, 2, 3].map((n) => <span key={n} className={n <= (best[c.id] || 0) ? 'on' : ''}>★</span>)}</span>
            </div>
            {locked ? <p className="muted small">Win the quest before this one to open it.</p> : (
              <>
                <button className="btn primary wide" onClick={() => setPlay({ c, ch: null, n: 1 })}>Play with Bryn, a level 1 fighter</button>
                {heroes.length > 0 && (
                  <label className="field quest-bring"><span className="muted small">Or bring your hero</span>
                    <select className="input" value="" onChange={(e) => { const ch = heroes.find((h) => h.id === e.target.value); if (ch) setPlay({ c, ch, n: 1 }) }} aria-label="Bring your hero">
                      <option value="">Pick a hero…</option>
                      {heroes.map((h) => <option key={h.id} value={h.id}>{h.name || 'Hero'} · level {h.level}</option>)}
                    </select>
                  </label>
                )}
              </>
            )}
          </section>
        )
      })}
      <p className="muted small">More quests are on the way: a goblin ambush, the bandits' bridge, the spider cave, the ogre king.</p>
    </main>
  )
}

function Icon({ id, x, y, size, color }) {
  const body = ICONS[id]
  if (!body) return null
  return <svg x={x} y={y} width={size} height={size} viewBox="0 0 512 512" style={{ color }} aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: body }} />
}

/** One line in words for an event (the log under the board). */
function describe(e, s) {
  const n = (id) => s.units[id]?.name || id
  if (e.t === 'move') return `${n(e.id)} moves ${e.ft} ft.`
  if (e.t === 'dash') return `${n(e.id)} dashes: ${e.ft} ft to move.`
  if (e.t === 'attack') {
    const roll = e.d20.length > 1 ? `d20 ${e.d20.join(' / ')} (${e.mode === 'adv' ? 'advantage' : 'disadvantage'}) → ${e.kept}` : `d20 ${e.kept}`
    return `${n(e.id)} · ${e.attack} → ${n(e.target)}: ${roll} +${e.toHit} = ${e.total} vs AC ${e.ac}. ${e.crit ? `Critical! ${e.damage} damage.` : e.fumble ? 'Natural 1, miss.' : e.hit ? `Hit, ${e.damage} damage.` : 'Miss.'}`
  }
  if (e.t === 'heal') return `${n(e.id)} uses ${e.name}: +${e.amount} HP.`
  if (e.t === 'down') return `${n(e.id)} falls.`
  if (e.t === 'flee') return `${n(e.id)} is hurt and tries to run.`
  if (e.t === 'fled') return `${n(e.id)} runs off into the woods.`
  if (e.t === 'turn') return `Round ${e.round}: ${n(e.id)}'s turn.`
  return null
}

export function Board({ c, ch, throwOn, onRetry, onExit }) {
  const [s, setS] = useState(() => startChallenge(c, { ch }))
  const [mode, setMode] = useState('move') // 'move' or an attack id
  const [preview, setPreview] = useState(null) // a cell: tap again to walk
  const [pops, setPops] = useState([])
  const [log, setLog] = useState([])
  const [tips, setTips] = useState([])
  const tip = tips[0] || null
  const setTip = (t) => setTips(t ? [t] : [])
  const [msg, setMsg] = useState(null)
  const [info, setInfo] = useState(null)
  const [rolling, setRolling] = useState(false)
  const seen = useRef(new Set())
  const me = current(s)
  const myTurn = !s.over && me.side === 'hero' && !rolling
  const hero = Object.values(s.units).find((u) => u.side === 'hero')

  const showTip = (when) => {
    if (seen.current.has(when)) return
    const t = c.tips.find((x) => x.when === when)
    if (t) { seen.current.add(when); setTips((q) => [...q, t.text]) }
  }
  useEffect(() => { showTip('start') }, [])

  const react = (events, st) => {
    const lines = events.map((e) => describe(e, st)).filter(Boolean)
    if (lines.length) setLog((l) => [...lines.reverse(), ...l].slice(0, 30))
    for (const e of events) {
      const u = st.units[e.target || e.id]
      if (e.t === 'move' && st.units[e.id].side === 'hero') showTip('moved')
      if (e.t === 'attack') {
        if (st.units[e.id].side === 'hero') showTip('attacked')
        pop(e.target, e.hit ? (e.crit ? `Critical −${e.damage}` : `−${e.damage}`) : 'Miss', e.hit ? 'hit' : 'miss')
        if (e.hit && u?.side === 'hero') feel('hurt')
        if (e.crit) feel('crit')
      }
      if (e.t === 'heal') { pop(e.id, `+${e.amount}`, 'heal'); feel('heal') }
      if (e.t === 'down') { pop(e.id, 'Down!', 'hit'); feel('down') }
      if (e.t === 'fled') pop(e.id, 'Ran off', 'miss')
      if (e.t === 'turn' && st.units[e.id].side === 'hero') feel('turn')
      if (e.t === 'over') {
        const stars = c.stars(st)
        const best = getSetting('quest', {})
        if (stars > (best[c.id] || 0)) setSetting('quest', { ...best, [c.id]: stars })
        if (e.result === 'win') feel('level')
      }
    }
  }
  const pop = (id, text, kind) => {
    const k = `${Date.now()}${Math.random()}`
    setPops((p) => [...p, { k, id, text, kind }])
    setTimeout(() => setPops((p) => p.filter((x) => x.k !== k)), 1400)
  }
  const act = (intent) => {
    try {
      const r = apply(s, { ...intent, id: me.id })
      react(r.events, r.state)
      setS(r.state)
      setPreview(null); setMsg(null)
      return r
    } catch (e) { setMsg(e.message); return null }
  }

  // the monsters' turns play by themselves, a step at a time
  const turnKey = `${s.round}:${s.turn}:${!!s.over}`
  useEffect(() => {
    if (s.over || current(s).side === 'hero') return
    let stop = false
    ;(async () => {
      showTip('enemy')
      let st = s
      for (let i = 0; i < 12 && !stop; i++) {
        await wait(reduced() ? 250 : 550)
        if (stop) return
        const intent = nextIntent(st)
        let r
        try { r = apply(st, intent) } catch { r = apply(st, { t: 'end', id: current(st).id }) }
        st = r.state
        react(r.events, st)
        setS(st)
        if (intent.t === 'end' || st.over) break
      }
    })()
    return () => { stop = true }
  }, [turnKey])

  const reach = useMemo(() => (myTurn && mode === 'move' ? moves(s, me.id) : new Map()), [s, mode, myTurn])
  const attack = mode !== 'move' ? me.attacks.find((a) => a.id === mode) : null
  const targets = useMemo(() => (myTurn && attack ? Object.values(s.units).filter((t) => canAttack(s, me, attack, t).ok).map((t) => t.id) : []), [s, mode, myTurn])
  const previewPath = useMemo(() => (preview && myTurn ? path(s.board, me.pos, preview, { blocked: blockers(s, me).blocked, maxCost: me.ft }) : null), [preview, s])

  const tapCell = (cell) => {
    if (!myTurn) return
    if (mode === 'move' && reach.has(key(cell)) && !same(cell, me.pos)) {
      if (preview && same(preview, cell)) act({ t: 'move', to: cell })
      else setPreview(cell)
    }
  }
  const tapUnit = async (u) => {
    if (myTurn && attack && targets.includes(u.id)) { await doAttack(u); return }
    setInfo(u.id)
  }
  const doAttack = async (t) => {
    const intent = { t: 'attack', target: t.id, attack: attack.id, id: me.id }
    let faces
    if (throwOn) {
      const plan = attackPlan(s, intent)
      setRolling(true)
      try {
        const D = await load3d()
        const f1 = await D.throwDice(plan.d20s, { reducedMotion: reduced() })
        const o = d20Outcome(plan, f1)
        faces = [...f1]
        let dmg = null
        if (o.hit) { const f2 = await D.throwDice(damageSides(plan, o.crit), { reducedMotion: reduced() }); faces.push(...f2); dmg = f2 }
        const total = o.hit ? `${o.crit ? 'Critical! ' : ''}${dmg.reduce((a, b) => a + b, 0) + (Number(plan.damage.match(/[+-]\d+$/)?.[0]) || 0)} damage` : o.kept === 1 ? 'Natural 1' : 'Miss'
        D.showResult({ title: `${plan.name} → ${t.name}`, total, detail: `d20 ${f1.join(' / ')} → ${o.kept} +${plan.toHit} = ${o.total} vs AC ${plan.ac}`, tone: o.hit ? '#d9b56a' : '#c0564d' })
      } catch { faces = undefined }
      setRolling(false)
    }
    act({ ...intent, faces })
    setMode('move')
  }

  const W = s.board.w * S, H = s.board.h * S
  const cells = []
  for (let y = 0; y < s.board.h; y++) for (let x = 0; x < s.board.w; x++) cells.push({ x, y })
  const pathKeys = new Set((previewPath || []).map(key))
  const stars = s.over ? c.stars(s) : 0

  return (
    <main className="board-screen">
      <header className="board-top">
        <button className="icon-btn" onClick={onExit} aria-label="Leave the quest">‹</button>
        <div className="board-title"><h1>{c.title}</h1><small className="muted">Round {s.round} · {s.over ? 'over' : me.side === 'hero' ? (rolling ? 'rolling…' : 'your turn') : `${me.name}'s turn`}</small></div>
        <button className="icon-btn" onClick={() => setTip(c.tips.map((t) => t.text).join('\n\n'))} aria-label="How to play">?</button>
      </header>
      {tip && !s.over && (
        <div className="tip-bubble tip-inline" role="status">
          <p style={{ whiteSpace: 'pre-line' }}>{tip}</p>
          <button className="btn ghost" onClick={() => setTips((q) => q.slice(1))}>Got it</button>
        </div>
      )}

      <div className="board-wrap">
        <svg className="board" viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`Board, ${s.board.w} by ${s.board.h} squares`}>
          {cells.map((cell) => {
            const k = key(cell), wall = isWall(s.board, cell), mud = isDifficult(s.board, cell)
            const lit = reach.has(k) && !same(cell, me.pos)
            return (
              <g key={k} className={`cell${lit ? ' lit' : ''}${pathKeys.has(k) ? ' on-path' : ''}${preview && same(preview, cell) ? ' chosen' : ''}`}
                onClick={() => tapCell(cell)} {...(lit ? { role: 'button', tabIndex: 0, 'aria-label': `Move to ${where(cell)}, ${reach.get(k)} ft`, onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tapCell(cell) } } } : {})}>
                <rect x={cell.x * S} y={cell.y * S} width={S} height={S} className={wall ? 'tree' : mud ? 'mud' : 'grass'} />
                {wall && <Icon id="board.tree" x={cell.x * S + 4} y={cell.y * S + 3} size={S - 8} color="#5f8a4f" />}
                {mud && <Icon id="board.thorns" x={cell.x * S + 8} y={cell.y * S + 8} size={S - 16} color="#8a7a55" />}
              </g>
            )
          })}
          {Object.values(s.units).filter((u) => !u.gone).sort((a, b) => (alive(a) ? 1 : 0) - (alive(b) ? 1 : 0)).map((u) => {
            const p = center(s.board, u.pos, S)
            const r = S * 0.4, circ = 2 * Math.PI * r
            const isTarget = targets.includes(u.id)
            const label = `${u.name}${u.side === 'hero' ? ' (you)' : ''}, ${u.hp} of ${u.maxHp} HP, AC ${u.ac}${isTarget ? ', tap to attack' : ''}`
            return (
              <g key={u.id} className={`token ${u.side}${alive(u) ? '' : ' down'}${isTarget ? ' target' : ''}${u.id === me.id && !s.over ? ' active' : ''}`}
                style={{ transform: `translate(${p.x}px, ${p.y}px)` }} onClick={() => tapUnit(u)} role="button" tabIndex={0} aria-label={label}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tapUnit(u) } }} data-unit={u.id}>
                <circle r={r + 3} className="token-glow" />
                <circle r={r} className="token-body" />
                <circle r={r} className="token-ring" stroke={ringColor(u)} strokeDasharray={`${circ * Math.max(0, u.hp) / u.maxHp} ${circ}`} transform="rotate(-90)" />
                <Icon id={u.icon || (u.side === 'hero' ? 'class.fighter' : 'g.wolf-head')} x={-r * 0.62} y={-r * 0.62} size={r * 1.24} color={u.side === 'hero' ? '#cfe8c4' : '#f2c2b8'} />
              </g>
            )
          })}
          {pops.map((p) => { const u = s.units[p.id]; if (!u) return null; const c2 = center(s.board, u.pos, S); return <text key={p.k} x={c2.x} y={c2.y - S * 0.55} className={`pop ${p.kind}`} textAnchor="middle">{p.text}</text> })}
        </svg>
      </div>

      <div className="board-hud" aria-live="polite">
        <span className="hud-hero"><strong>{hero.name}</strong> {hero.hp}/{hero.maxHp} HP · AC {hero.ac}</span>
        {myTurn && <span className="hud-turn"><span className={me.action ? 'turn-pip on' : 'turn-pip'}>Action</span><span className={me.bonus ? 'turn-pip on' : 'turn-pip'}>Bonus</span><span className="turn-pip on">Move {me.ft} ft</span></span>}
      </div>
      {msg && <p className="board-msg" role="alert">{msg}</p>}
      {preview && previewPath && <p className="board-msg ok">Tap the square again to walk there ({previewPath.reduce((t, cell) => t + (isDifficult(s.board, cell) ? 2 * FT : FT), 0)} ft).</p>}
      {attack && myTurn && <p className="board-msg">{targets.length ? `${attack.name}: tap a red-ringed enemy.` : Object.values(s.units).some((t) => t.side !== me.side && alive(t) && canAttack(s, me, attack, t).why === 'No line of sight') ? `${attack.name}: trees block your view. Step out to throw, or wait for them to come.` : `${attack.name}: no enemy in reach. Move closer first.`}</p>}

      <nav className="action-bar" aria-label="Your turn">
        {hero.attacks.map((a) => (
          <button key={a.id} className={`act${mode === a.id ? ' on' : ''}`} aria-pressed={mode === a.id} aria-disabled={!myTurn || !hero.action}
            onClick={() => { if (!myTurn) return; if (!hero.action) { setMsg('Action already used this turn'); return } setMode(mode === a.id ? 'move' : a.id); setPreview(null) }}>
            <GameIcon id={`w.${a.id}`} size={22} /><span>{a.name}</span><small>+{a.toHit} · {a.damage}</small>
          </button>
        ))}
        {(hero.heals || []).map((h) => (
          <button key={h.id} className="act" aria-disabled={!myTurn || h.uses < 1 || !(h.kind === 'bonus' ? hero.bonus : hero.action)} onClick={() => myTurn && act({ t: 'heal', heal: h.id })}>
            <GameIcon id="board.heal" size={22} /><span>{h.name}</span><small>{h.expr} · {h.uses} left</small>
          </button>
        ))}
        <button className="act" aria-disabled={!myTurn || !hero.action} onClick={() => myTurn && act({ t: 'dash' })}><GameIcon id="board.dash" size={22} /><span>Dash</span><small>+{hero.speed} ft</small></button>
        <button className="act end" aria-disabled={!myTurn} onClick={() => { if (myTurn) { act({ t: 'end' }); setMode('move') } }}><span>End turn</span></button>
      </nav>

      <ol className="board-log" aria-label="What happened">{log.slice(0, 5).map((l, i) => <li key={i} className={i ? 'muted' : ''}>{l}</li>)}</ol>

      {info && s.units[info] && (() => { const u = s.units[info]; return (
        <div className="tip-bubble unit-card" role="dialog" aria-label={u.name}>
          <h3>{u.name}</h3>
          <p>{u.hp}/{u.maxHp} HP · AC {u.ac} · Speed {u.speed} ft{u.traits?.includes('pack-tactics') ? ' · Pack Tactics' : ''}</p>
          <ul className="muted small">{u.attacks.map((a) => <li key={a.id}>{a.name}: +{a.toHit} to hit, {a.damage} {a.type}{a.range ? ` (${a.range.normal}/${a.range.long} ft)` : ''}</li>)}</ul>
          <button className="btn ghost" onClick={() => setInfo(null)}>Close</button>
        </div>
      ) })()}
      {s.over && (
        <div className="board-over" role="dialog" aria-label={s.over === 'win' ? 'Victory' : 'Defeated'}>
          <h2>{s.over === 'win' ? 'Victory!' : 'Defeated'}</h2>
          <p className="quest-stars big" aria-label={`${stars} of 3 stars`}>{[1, 2, 3].map((n) => <span key={n} className={n <= stars ? 'on' : ''}>★</span>)}</p>
          <p className="muted small">★ win · ★ half your HP left · ★ in 4 rounds or fewer</p>
          {s.over === 'lose' && <p className="muted">Tip: the nook between the trees lets only one wolf reach you, so no Pack Tactics.</p>}
          <button className="btn primary wide" onClick={onRetry}>{s.over === 'win' ? 'Play again' : 'Try again'}</button>
          <button className="btn ghost wide" onClick={onExit}>Back to quests</button>
        </div>
      )}
    </main>
  )
}
