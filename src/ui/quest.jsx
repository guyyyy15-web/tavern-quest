// Quests: solo fights on a game board. Rules in src/rules-core.js, the board in src/board-core.js, the minds of
// monsters and helpers in src/monster-ai.js, the quests in src/challenges.js.
// The journey map lists the quests; the board: tap your hero's lit squares to walk (tap twice: see the path, then go),
// pick an attack or a spell and tap a ringed target. Dice are thrown on screen when 3D dice are on.
import React, { useState, useEffect, useRef, useMemo } from 'react'
import { ICONS } from '../content/icons-data.js'
import { CHALLENGES, startChallenge } from '../challenges.js'
import { apply, current, moves, canAttack, attackPlan, d20Outcome, damageSides, alive, blockers, isAI, spellTargets } from '../rules-core.js'
import { nextIntent } from '../monster-ai.js'
import { key, same, path, isWall, isDifficult, isWater, isCover, center, FT } from '../board-core.js'
import { getSetting, setSetting } from './store.js'
import { load3d } from './dice.jsx'
import { feel } from './fx.js'
import { GameIcon, Sheet } from './common.jsx'

const S = 40 // one square, in board units
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
const where = (c) => `${String.fromCharCode(65 + c.x)}${c.y + 1}`
const ringColor = (u) => (u.hp <= 0 ? '#777' : u.hp <= u.maxHp / 4 ? 'var(--bad)' : u.hp <= u.maxHp / 2 ? 'var(--accent)' : 'var(--ok)')
const spellName = (id) => id.replace(/(^|-)(\w)/g, (m, d, c) => (d ? ' ' : '') + c.toUpperCase())
const players = (s) => Object.values(s.units).filter((u) => u.side === 'hero' && !u.ai)

// Quests still to come (shown locked on the map, from the plan)
const LATER = [
  { n: 4, title: 'The spider cave', blurb: 'Difficult ground, spells that fill an area.', icon: 'board.spider' },
  { n: 5, title: 'The ogre king', blurb: 'A boss, its minions, and a plan for every turn.', icon: 'board.ogre' },
]

/** The journey map, then the board. */
export function QuestView({ chars, throwOn, onBack }) {
  const [play, setPlay] = useState(null) // { c, ch, n }
  const [open, setOpen] = useState(null) // a quest's card
  const [best, setBest] = useState(() => getSetting('quest', {}))
  const heroes = (chars || []).filter((c) => !c.draft && c.classId)
  if (play) {
    const i = CHALLENGES.indexOf(play.c)
    return <Board key={play.n} c={play.c} ch={play.ch} throwOn={throwOn}
      onRetry={() => setPlay({ ...play, n: play.n + 1 })} onExit={() => { setPlay(null); setBest(getSetting('quest', {})) }}
      onNext={CHALLENGES[i + 1] ? () => setPlay({ c: CHALLENGES[i + 1], ch: null, n: play.n + 1 }) : null} />
  }
  const unlocked = (i) => i === 0 || best[CHALLENGES[i - 1].id] > 0
  const total = CHALLENGES.reduce((t, c) => t + (best[c.id] || 0), 0)
  const stops = [...CHALLENGES.map((c, i) => ({ c, i, locked: !unlocked(i) })), ...LATER.map((l) => ({ later: l, locked: true }))]
  return (
    <main className="quest-list">
      <header className="char-top quest-top">
        {onBack && <button className="icon-btn" onClick={onBack} aria-label="Back to the Tavern">‹</button>}
        <h1>Quests</h1>
        <span className="quest-total" aria-label={`${total} of ${CHALLENGES.length * 3} stars`}>★ {total}/{CHALLENGES.length * 3}</span>
      </header>
      <p className="muted">Short fights on a board. Monsters move by themselves; each quest teaches a piece of a turn.</p>
      <ol className="journey" aria-label="The road">
        {stops.map((st, k) => {
          const c = st.c, l = st.later
          const stars = c ? best[c.id] || 0 : 0
          const next = c && !st.locked && !stars
          return (
            <li key={c ? c.id : l.title} className={`stop ${k % 2 ? 'right' : 'left'}${st.locked ? ' locked' : ''}${next ? ' next' : ''}${stars ? ' done' : ''}`}>
              <button className="stop-btn" onClick={() => c && !st.locked && setOpen(c)} aria-disabled={st.locked}
                aria-label={c ? `Quest ${c.n}: ${c.title}${st.locked ? ', locked' : `, ${stars} of 3 stars`}` : `Quest ${l.n}: ${l.title}, coming later`}>
                <span className="stop-n">{st.locked ? <GameIcon id="board.lock" size={20} /> : c.n}</span>
                <span className="stop-text">
                  <strong>{c ? c.title : l.title}</strong>
                  <small className="muted">{c ? c.blurb : `Coming later · ${l.blurb}`}</small>
                  {c && <span className="quest-stars" aria-hidden>{[1, 2, 3].map((n) => <span key={n} className={n <= stars ? 'on' : ''}>★</span>)}</span>}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
      {open && (
        <Sheet title={`Quest ${open.n}: ${open.title}`} onClose={() => setOpen(null)}>
          <p>{open.blurb}</p>
          <p className="chips">{open.teaches.map((t) => <span key={t} className="chip">{t}</span>)}</p>
          <p className="muted small">Stars: {open.starRules.map((r) => `★ ${r}`).join(' · ')}</p>
          <button className="btn primary wide" onClick={() => { setOpen(null); setPlay({ c: open, ch: null, n: 1 }) }}>
            Play{open.heroes.length > 1 ? ' with the ready heroes' : ''}
          </button>
          {heroes.length > 0 && open.heroes.length === 1 && (
            <label className="field quest-bring"><span className="muted small">Or bring your hero</span>
              <select className="input" value="" onChange={(e) => { const ch = heroes.find((h) => h.id === e.target.value); if (ch) { setOpen(null); setPlay({ c: open, ch, n: 1 }) } }} aria-label="Bring your hero">
                <option value="">Pick a hero…</option>
                {heroes.map((h) => <option key={h.id} value={h.id}>{h.name || 'Hero'} · level {h.level}</option>)}
              </select>
            </label>
          )}
        </Sheet>
      )}
    </main>
  )
}

function Icon({ id, x, y, size, color, opacity }) {
  const body = ICONS[id]
  if (!body) return null
  return <svg x={x} y={y} width={size} height={size} viewBox="0 0 512 512" style={{ color, opacity }} aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: body }} />
}

/** One line in words for an event (the log under the board). */
function describe(e, s) {
  const n = (id) => s.units[id]?.name || id
  if (e.t === 'move') return `${n(e.id)} moves ${e.ft} ft${e.stopped ? ' and is stopped' : ''}.`
  if (e.t === 'dash') return `${n(e.id)} dashes${e.bonus ? ' (bonus action)' : ''}: ${e.ft} ft to move.`
  if (e.t === 'disengage') return `${n(e.id)} disengages${e.bonus ? ' (bonus action)' : ''}: no opportunity attacks this turn.`
  if (e.t === 'opportunity') return `${n(e.target)} leaves ${n(e.id)}'s reach: opportunity attack!`
  if (e.t === 'attack') {
    const roll = e.d20.length > 1 ? `d20 ${e.d20.join(' / ')} (${e.mode === 'adv' ? 'advantage' : 'disadvantage'}) → ${e.kept}` : `d20 ${e.kept}`
    const vs = `vs AC ${e.ac}${e.cover ? ' (cover)' : ''}`
    return `${n(e.id)} · ${e.attack} → ${n(e.target)}: ${roll} +${e.toHit}${e.bless ? ` +${e.bless} Bless` : ''} = ${e.total} ${vs}. ${e.crit ? `Critical! ${e.damage} damage.` : e.fumble ? 'Natural 1, miss.' : e.hit ? `Hit, ${e.damage} damage${e.sneak ? ' with Sneak Attack' : ''}.` : 'Miss.'}`
  }
  if (e.t === 'cast') return `${n(e.id)} casts ${e.name}${e.target && e.target !== e.id ? ` at ${n(e.target)}` : ''}.`
  if (e.t === 'save') return `${n(e.id)} rolls a ${e.ability} save: ${e.roll} → ${e.total} vs DC ${e.dc}. ${e.saved ? 'Saved.' : `Failed: ${e.damage} ${e.type}.`}`
  if (e.t === 'blessed') return `Blessed: ${e.who.map(n).join(', ')} add 1d4 to attack rolls.`
  if (e.t === 'conc') return `${n(e.id)} keeps concentration? CON save ${e.total} vs DC ${e.dc}: ${e.kept ? 'kept' : 'lost'}.`
  if (e.t === 'conc-end') return `${n(e.id)}'s ${spellName(e.spell || 'spell')} ends.`
  if (e.t === 'heal') return `${n(e.id)} ${e.by && e.by !== e.id ? `is healed by ${n(e.by)}'s ${e.name}` : `uses ${e.name}`}: +${e.amount} HP${e.up ? ', back on their feet' : ''}.`
  if (e.t === 'down') return `${n(e.id)} falls.`
  if (e.t === 'flee') return `${n(e.id)} is hurt and tries to run.`
  if (e.t === 'fled') return `${n(e.id)} runs off.`
  if (e.t === 'turn') return `Round ${e.round}: ${n(e.id)}'s turn.`
  return null
}

export function Board({ c, ch, throwOn, onRetry, onExit, onNext }) {
  const [s, setS] = useState(() => startChallenge(c, { ch }))
  const [mode, setMode] = useState('move') // 'move', an attack id, or 'spell:<id>'
  const [preview, setPreview] = useState(null) // a cell: tap again to walk
  const [pops, setPops] = useState([])
  const [log, setLog] = useState([])
  const [tips, setTips] = useState([])
  const [msg, setMsg] = useState(null)
  const [info, setInfo] = useState(null)
  const [rolling, setRolling] = useState(false)
  const seen = useRef(new Set())
  const lastHero = useRef(players(s)[0].id)
  const cur = current(s)
  if (!isAI(cur)) lastHero.current = cur.id
  const me = s.units[lastHero.current] // the hero whose buttons show (the one playing, or the last one who did)
  const myTurn = !s.over && !isAI(cur) && !rolling
  const tip = tips[0] || null

  const showTip = (when) => {
    if (seen.current.has(when)) return
    const t = c.tips.filter((x) => x.when === when)
    if (t.length) { seen.current.add(when); setTips((q) => [...q, ...t.map((x) => x.text)]) }
  }
  useEffect(() => { showTip('start') }, [])

  const pop = (id, text, kind) => {
    const k = `${Date.now()}${Math.random()}`
    setPops((p) => [...p, { k, id, text, kind }])
    setTimeout(() => setPops((p) => p.filter((x) => x.k !== k)), 1500)
  }
  const react = (events, st) => {
    const lines = events.map((e) => describe(e, st)).filter(Boolean)
    if (lines.length) setLog((l) => [...lines.reverse(), ...l].slice(0, 40))
    for (const e of events) {
      const actor = st.units[e.id]
      if (e.t === 'move' && actor && !isAI(actor)) showTip('moved')
      if (e.t === 'opportunity') pop(e.id, 'Opportunity!', 'miss')
      if (e.t === 'attack') {
        if (actor && !isAI(actor)) showTip('attacked')
        pop(e.target, e.hit ? (e.crit ? `Critical −${e.damage}` : `−${e.damage}${e.sneak ? ' sneak!' : ''}`) : 'Miss', e.hit ? 'hit' : 'miss')
        if (e.hit && st.units[e.target]?.side === 'hero') feel('hurt')
        if (e.crit) feel('crit')
      }
      if (e.t === 'cast') { if (actor && !isAI(actor)) showTip('attacked'); pop(e.id, e.name, 'spell') }
      if (e.t === 'save') pop(e.id, e.saved ? 'Saved' : `−${e.damage}`, e.saved ? 'miss' : 'hit')
      if (e.t === 'blessed') for (const id of e.who) pop(id, '+1d4', 'spell')
      if (e.t === 'conc-end') pop(e.id, `${spellName(e.spell || '')} ends`, 'miss')
      if (e.t === 'heal') { pop(e.id, e.up ? `Back up! +${e.amount}` : `+${e.amount}`, 'heal'); feel('heal') }
      if (e.t === 'down') { pop(e.id, 'Down!', 'hit'); feel('down') }
      if (e.t === 'fled') pop(e.id, 'Ran off', 'miss')
      if (e.t === 'turn' && st.units[e.id] && !isAI(st.units[e.id])) feel('turn')
      if (e.t === 'over') {
        const stars = c.stars(st)
        const best = getSetting('quest', {})
        if (stars > (best[c.id] || 0)) setSetting('quest', { ...best, [c.id]: stars })
        if (e.result === 'win') feel('level')
      }
    }
  }
  const act = (intent) => {
    try {
      const r = apply(s, { ...intent, id: cur.id })
      react(r.events, r.state)
      setS(r.state)
      setPreview(null); setMsg(null)
      return r
    } catch (e) { setMsg(e.message); return null }
  }

  // monsters' and helpers' turns play by themselves, a step at a time
  const turnKey = `${s.round}:${s.turn}:${!!s.over}`
  useEffect(() => {
    if (s.over || !isAI(current(s))) return
    let stop = false
    ;(async () => {
      if (current(s).side === 'enemy') showTip('enemy')
      let st = s
      for (let i = 0; i < 14 && !stop; i++) {
        await wait(reduced() ? 250 : 520)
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
  // a new turn: back to moving
  useEffect(() => { setMode('move'); setPreview(null) }, [turnKey])

  const reach = useMemo(() => (myTurn && mode === 'move' ? moves(s, cur.id) : new Map()), [s, mode, myTurn])
  const attack = mode !== 'move' && !mode.startsWith('spell:') ? me.attacks.find((a) => a.id === mode) : null
  const spell = mode.startsWith('spell:') ? (me.spells || []).find((x) => `spell:${x.id}` === mode) : null
  const targets = useMemo(() => {
    if (!myTurn) return []
    if (attack) return Object.values(s.units).filter((t) => canAttack(s, cur, attack, t).ok).map((t) => t.id)
    if (spell) return spellTargets(s, cur, spell)
    return []
  }, [s, mode, myTurn])
  const previewPath = useMemo(() => (preview && myTurn ? path(s.board, cur.pos, preview, { blocked: blockers(s, cur).blocked, maxCost: cur.ft }) : null), [preview, s])

  const tapCell = (cell) => {
    if (!myTurn) return
    if (mode === 'move' && reach.has(key(cell)) && !same(cell, cur.pos)) {
      if (preview && same(preview, cell)) act({ t: 'move', to: cell })
      else setPreview(cell)
    }
  }
  const tapUnit = async (u) => {
    if (myTurn && (attack || spell) && targets.includes(u.id)) {
      if (attack) await doAttack(u)
      else { act({ t: 'cast', spell: spell.id, target: u.id }); setMode('move') }
      return
    }
    setInfo(u.id)
  }
  const doAttack = async (t) => {
    const intent = { t: 'attack', target: t.id, attack: attack.id, id: cur.id }
    let faces
    if (throwOn) {
      const plan = attackPlan(s, intent)
      setRolling(true)
      try {
        const D = await load3d()
        const f1 = await D.throwDice([...plan.d20s, ...plan.bless], { reducedMotion: reduced() })
        const d20s = f1.slice(0, plan.d20s.length), bless = plan.bless.length ? f1[plan.d20s.length] : 0
        const o = d20Outcome(plan, d20s, bless)
        faces = [...f1]
        let dmg = null
        if (o.hit) { const f2 = await D.throwDice(damageSides(plan, o.crit), { reducedMotion: reduced() }); faces.push(...f2); dmg = f2 }
        const bonus = (plan.damage.match(/[+-]\d+(?!d)/g) || []).reduce((a, b) => a + Number(b), 0)
        const total = o.hit ? `${o.crit ? 'Critical! ' : ''}${dmg.reduce((a, b) => a + b, 0) + bonus} damage${plan.sneak ? ' (Sneak Attack)' : ''}` : o.kept === 1 ? 'Natural 1' : 'Miss'
        D.showResult({ title: `${plan.name} → ${t.name}`, total, detail: `d20 ${d20s.join(' / ')} → ${o.kept} +${plan.toHit}${bless ? ` +${bless} Bless` : ''} = ${o.total} vs AC ${plan.ac}${plan.cover ? ' (cover)' : ''}`, tone: o.hit ? '#d9b56a' : '#c0564d' })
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
  const bridge = new Set(s.board.bridge || [])
  const stars = s.over ? c.stars(s) : 0
  const canBonusMove = me.cunning
  const order = s.order.map((id) => s.units[id]).filter((u) => !u.gone)
  const moveBtnOff = !myTurn || !(canBonusMove ? cur.bonus || cur.action : cur.action)

  return (
    <main className="board-screen">
      <header className="board-top">
        <button className="icon-btn" onClick={onExit} aria-label="Leave the quest">‹</button>
        <div className="board-title"><h1>{c.title}</h1><small className="muted">Round {s.round} · {s.over ? 'over' : !isAI(cur) ? (rolling ? 'rolling…' : players(s).length > 1 ? `${cur.name}'s turn` : 'your turn') : `${cur.name}'s turn`}</small></div>
        <button className="icon-btn" onClick={() => setTips(c.tips.map((t) => t.text))} aria-label="How to play">?</button>
      </header>
      {tip && !s.over && (
        <div className="tip-bubble tip-inline" role="status">
          <p style={{ whiteSpace: 'pre-line' }}>{tip}</p>
          <button className="btn ghost" onClick={() => setTips((q) => q.slice(1))}>{tips.length > 1 ? `Next (${tips.length - 1})` : 'Got it'}</button>
        </div>
      )}

      <ol className="fight-order" aria-label="Fight order" tabIndex={0}>
        {order.map((u) => (
          <li key={u.id} className={`${u.side}${u.ai ? ' helper' : ''}${u.id === cur.id && !s.over ? ' now' : ''}${alive(u) ? '' : ' down'}`}>
            <GameIcon id={u.icon || 'class.fighter'} size={18} /><span>{u.name.replace(/^Goblin Warrior/, 'Goblin').replace(/^Goblin Minion/, 'Minion')}</span>
          </li>
        ))}
      </ol>

      <div className="board-wrap">
        <svg className="board" viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`Board, ${s.board.w} by ${s.board.h} squares`}>
          <defs>
            <pattern id="planks" width="10" height="40" patternUnits="userSpaceOnUse"><rect width="10" height="40" fill="#6b4a2e" /><rect width="1.5" height="40" fill="#3d2a1a" /></pattern>
          </defs>
          {cells.map((cell) => {
            const k = key(cell), wall = isWall(s.board, cell), mud = isDifficult(s.board, cell), water = isWater(s.board, cell), log = isCover(s.board, cell)
            const lit = reach.has(k) && !same(cell, cur.pos)
            const cls = wall ? 'tree' : water ? 'water' : mud ? 'mud' : bridge.has(k) ? 'planks' : 'grass'
            return (
              <g key={k} className={`cell${lit ? ' lit' : ''}${pathKeys.has(k) ? ' on-path' : ''}${preview && same(preview, cell) ? ' chosen' : ''}`}
                onClick={() => tapCell(cell)} {...(lit ? { role: 'button', tabIndex: 0, 'aria-label': `Move to ${where(cell)}, ${reach.get(k)} ft`, onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tapCell(cell) } } } : {})}>
                <rect x={cell.x * S} y={cell.y * S} width={S} height={S} className={cls} fill={cls === 'planks' ? 'url(#planks)' : undefined} />
                {wall && <Icon id="board.tree" x={cell.x * S + 4} y={cell.y * S + 3} size={S - 8} color="#5f8a4f" />}
                {water && <Icon id="board.waves" x={cell.x * S + 7} y={cell.y * S + 7} size={S - 14} color="#7fb2d6" opacity={0.55} />}
                {log && <Icon id="board.log" x={cell.x * S + 3} y={cell.y * S + 3} size={S - 6} color="#b08655" />}
                {mud && <Icon id="board.thorns" x={cell.x * S + 8} y={cell.y * S + 8} size={S - 16} color="#8a7a55" />}
              </g>
            )
          })}
          {Object.values(s.units).filter((u) => !u.gone).sort((a, b) => (alive(a) ? 1 : 0) - (alive(b) ? 1 : 0)).map((u) => {
            const p = center(s.board, u.pos, S)
            const r = S * 0.4, circ = 2 * Math.PI * r
            const isTarget = targets.includes(u.id)
            const label = `${u.name}${!isAI(u) ? ' (hero)' : u.ai ? ' (helper)' : ''}, ${u.hp} of ${u.maxHp} HP, AC ${u.ac}${u.blessed ? ', blessed' : ''}${u.marked ? ', lit by Guiding Bolt' : ''}${isTarget ? ', tap to target' : ''}`
            return (
              <g key={u.id} className={`token ${u.side}${u.ai && u.side === 'hero' ? ' helper' : ''}${alive(u) ? '' : ' down'}${isTarget ? (spell && spell.aim !== 'foe' ? ' target friend' : ' target') : ''}${u.id === cur.id && !s.over ? ' active' : ''}`}
                style={{ transform: `translate(${p.x}px, ${p.y}px)` }} onClick={() => tapUnit(u)} role="button" tabIndex={0} aria-label={label}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tapUnit(u) } }} data-unit={u.id}>
                <circle r={r + 3} className="token-glow" />
                {u.blessed && <circle r={r + 6} className="token-bless" />}
                <circle r={r} className="token-body" />
                <circle r={r} className="token-ring" stroke={ringColor(u)} strokeDasharray={`${circ * Math.max(0, u.hp) / u.maxHp} ${circ}`} transform="rotate(-90)" />
                <Icon id={u.icon || 'g.wolf-head'} x={-r * 0.62} y={-r * 0.62} size={r * 1.24} color={u.side === 'hero' ? (u.ai ? '#e8d9a8' : '#cfe8c4') : '#f2c2b8'} />
                {u.marked && <circle r={r * 0.22} cx={r * 0.72} cy={-r * 0.72} className="token-mark" />}
                {u.conc && <text x={-r * 0.95} y={-r * 0.5} className="token-conc" aria-hidden>◆</text>}
              </g>
            )
          })}
          {pops.map((p) => { const u = s.units[p.id]; if (!u) return null; const c2 = center(s.board, u.pos, S); return <text key={p.k} x={c2.x} y={c2.y - S * 0.55} className={`pop ${p.kind}`} textAnchor="middle">{p.text}</text> })}
        </svg>
      </div>

      <div className="board-hud" aria-live="polite">
        <span className="hud-hero"><strong>{me.name}</strong> {me.hp}/{me.maxHp} HP · AC {me.ac}{me.spells?.length ? ` · ${me.slots} slot${me.slots === 1 ? '' : 's'}` : ''}{me.conc ? ` · ${spellName(me.conc)}` : ''}</span>
        {myTurn && <span className="hud-turn"><span className={cur.action ? 'turn-pip on' : 'turn-pip'}>Action</span><span className={cur.bonus ? 'turn-pip on' : 'turn-pip'}>Bonus</span><span className="turn-pip on">Move {cur.ft} ft</span></span>}
      </div>
      {msg && <p className="board-msg" role="alert">{msg}</p>}
      {preview && previewPath && <p className="board-msg ok">Tap the square again to walk there ({previewPath.reduce((t, cell) => t + (isDifficult(s.board, cell) ? 2 * FT : FT), 0)} ft).</p>}
      {attack && myTurn && <p className="board-msg">{targets.length ? `${attack.name}: tap a red-ringed enemy.` : attack.ammo === 0 && !Object.values(s.units).some((t) => t.side !== cur.side && alive(t) && canAttack(s, cur, attack, t).ok) ? `No ${attack.name.toLowerCase()}s left to throw.` : Object.values(s.units).some((t) => t.side !== cur.side && alive(t) && canAttack(s, cur, attack, t).why === 'No line of sight') ? `${attack.name}: trees block your view. Step out, or wait for them to come.` : `${attack.name}: no enemy in reach. Move closer first.`}</p>}
      {spell && myTurn && <p className="board-msg">{targets.length ? `${spellName(spell.id)}: tap a ${spell.aim === 'foe' ? 'red' : 'green'}-ringed ${spell.aim === 'foe' ? 'enemy' : 'friend'} (${spell.range} ft).` : `${spellName(spell.id)}: nobody in range (${spell.range} ft).`}</p>}

      <nav className="action-bar" aria-label="Your turn">
        {me.attacks.map((a) => (
          <button key={a.id} className={`act${mode === a.id ? ' on' : ''}`} aria-pressed={mode === a.id} aria-disabled={!myTurn || !cur.action}
            onClick={() => { if (!myTurn) return; if (!cur.action) { setMsg('Action already used this turn'); return } setMode(mode === a.id ? 'move' : a.id); setPreview(null) }}>
            <GameIcon id={`w.${a.id}`} size={22} /><span>{a.name}</span><small>+{a.toHit} · {a.damage}{a.ammo != null ? ` · ${a.ammo} left` : ''}</small>
          </button>
        ))}
        {(me.spells || []).map((sp) => {
          const part = sp.time === 'bonus' ? cur.bonus : cur.action
          const off = !myTurn || !part || (sp.level > 0 && me.slots < 1)
          return (
            <button key={sp.id} className={`act spell${mode === `spell:${sp.id}` ? ' on' : ''}`} aria-pressed={mode === `spell:${sp.id}`} aria-disabled={off}
              onClick={() => {
                if (!myTurn) return
                if (off) { setMsg(sp.level > 0 && me.slots < 1 ? 'No spell slots left' : sp.time === 'bonus' ? 'Bonus action already used' : 'Action already used'); return }
                if (sp.aim === 'self') { act({ t: 'cast', spell: sp.id }); setMode('move'); return }
                setMode(mode === `spell:${sp.id}` ? 'move' : `spell:${sp.id}`); setPreview(null)
              }}>
              <GameIcon id={`spell.${sp.id}`} size={22} /><span>{spellName(sp.id)}</span><small>{sp.time === 'bonus' ? 'bonus · ' : ''}{sp.level ? 'slot' : 'cantrip'} · {sp.dice}</small>
            </button>
          )
        })}
        {(me.heals || []).map((h) => (
          <button key={h.id} className="act" aria-disabled={!myTurn || h.uses < 1 || !(h.kind === 'bonus' ? cur.bonus : cur.action)} onClick={() => myTurn && act({ t: 'heal', heal: h.id })}>
            <GameIcon id="board.heal" size={22} /><span>{h.name}</span><small>{h.expr} · {h.uses} left</small>
          </button>
        ))}
        <button className="act" aria-disabled={moveBtnOff} onClick={() => myTurn && act({ t: 'dash', bonus: canBonusMove && cur.bonus })}>
          <GameIcon id="board.dash" size={22} /><span>Dash</span><small>+{me.speed} ft{canBonusMove ? ' · bonus' : ''}</small>
        </button>
        <button className="act" aria-disabled={moveBtnOff || cur.disengaged} onClick={() => myTurn && act({ t: 'disengage', bonus: canBonusMove && cur.bonus })}>
          <GameIcon id="board.disengage" size={22} /><span>Disengage</span><small>walk away safely{canBonusMove ? ' · bonus' : ''}</small>
        </button>
        <button className="act end" aria-disabled={!myTurn} onClick={() => { if (myTurn) { act({ t: 'end' }); setMode('move') } }}><span>End turn</span></button>
      </nav>

      <ol className="board-log" aria-label="What happened">{log.slice(0, 6).map((l, i) => <li key={i} className={i ? 'muted' : ''}>{l}</li>)}</ol>

      {info && s.units[info] && (() => { const u = s.units[info]; return (
        <div className="tip-bubble unit-card" role="dialog" aria-label={u.name}>
          <h3>{u.name}</h3>
          <p>{u.hp}/{u.maxHp} HP · AC {u.ac} · Speed {u.speed} ft{u.traits?.includes('pack-tactics') ? ' · Pack Tactics' : ''}{u.traits?.includes('nimble-escape') ? ' · Nimble Escape' : ''}{u.blessed ? ' · Blessed (+1d4)' : ''}{u.marked ? ' · Lit up (next attack has advantage)' : ''}</p>
          <ul className="muted small">{u.attacks.map((a) => <li key={a.id}>{a.name}: +{a.toHit} to hit, {a.damage} {a.type}{a.range ? ` (${a.range.normal}/${a.range.long} ft)` : ''}</li>)}</ul>
          <button className="btn ghost" onClick={() => setInfo(null)}>Close</button>
        </div>
      ) })()}
      {s.over && (
        <div className="board-over" role="dialog" aria-label={s.over === 'win' ? 'Victory' : 'Defeated'}>
          <h2>{s.over === 'win' ? 'Victory!' : 'Defeated'}</h2>
          <p className="quest-stars big" aria-label={`${stars} of 3 stars`}>{[1, 2, 3].map((n) => <span key={n} className={n <= stars ? 'on' : ''} style={{ animationDelay: `${n * 0.25}s` }}>★</span>)}</p>
          <ul className="star-rules">{c.starRules.map((r, i) => <li key={r} className={i < stars ? 'on' : ''}>★ {r}</li>)}</ul>
          {s.over === 'lose' && c.id === 'wolves' && <p className="muted">Tip: the nook between the trees lets only one wolf reach you, so no Pack Tactics.</p>}
          {s.over === 'lose' && c.id === 'goblins' && <p className="muted">Tip: fight next to Biscuit for Sneak Attack, and Disengage before you walk away.</p>}
          {s.over === 'lose' && c.id === 'bridge' && <p className="muted">Tip: Bless first, and keep Healing Word for whoever falls.</p>}
          {s.over === 'win' && onNext && <button className="btn primary wide" onClick={onNext}>Next quest</button>}
          <button className={`btn ${s.over === 'win' && onNext ? 'ghost' : 'primary'} wide`} onClick={onRetry}>{s.over === 'win' ? 'Play again' : 'Try again'}</button>
          <button className="btn ghost wide" onClick={onExit}>Back to the map</button>
        </div>
      )}
    </main>
  )
}
