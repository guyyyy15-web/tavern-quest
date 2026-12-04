// Quests: solo fights on a game board. Rules in src/rules-core.js, the board in src/board-core.js, the minds of
// monsters and helpers in src/monster-ai.js, the quests in src/challenges.js.
// The journey map lists the quests; the board: tap your hero's lit squares to walk (tap twice: see the path, then go),
// pick an attack or a spell and tap a ringed target. Dice are thrown on screen when 3D dice are on.
import React, { useState, useEffect, useRef, useMemo } from 'react'
import { CHALLENGES, startChallenge } from '../challenges.js'
import { apply, current, moves, canAttack, attackPlan, d20Outcome, damageSides, alive, blockers, isAI, spellTargets, gap, hasSlot, areaCells, caughtIn, opportunityRisk, upcast, condName, zoneCells } from '../rules-core.js'
import { nextIntent } from '../monster-ai.js'
import { footprint, key, same, path, pathCost, distance, level, isStairs, isWall, isDifficult, isWater, isCover, isDark, isDoor, isClosedDoor, placeName, FT } from '../board-core.js'
import { makeView, pts, INK, TERRAIN, groundFill, GroundMarks, Prop, Fx, weaponFx } from './board-art.jsx'
import { Sprite } from './sprites.jsx'
import { weaponOdds, spellOdds, bestOdds, diceRange } from '../odds.js'

/** Damage (or healing) range and the chance in a word: what a button or a target shows. */
const OddsLine = ({ o, heal }) => (o ? <small className="odds-line">{heal ? '+' : ''}{o.lo}–{o.hi}{o.word ? <> · <b className={`odds ${o.word.toLowerCase()}`}>{o.word}</b></> : null}</small> : null)
import { getSetting, setSetting } from './store.js'
import { load3d } from './dice.jsx'
import { feel, soundsOn, setSounds } from './fx.js'
import { GameIcon, Sheet } from './common.jsx'
import { RunView } from './run.jsx'
import { ForgeView, DmCard, DmAdd } from './forge.jsx'
import { dmEdit } from '../forge-core.js'
import { useBack } from './back.js'
import { BoardCam, isBig } from './board-cam.jsx'

/** Columns of the action bar: 4 on a phone, 8 on a wide screen (so the bar stays within 2 rows). */
function useCols() {
  const q = '(min-width: 700px)'
  const [wide, setWide] = useState(() => typeof matchMedia === 'function' && matchMedia(q).matches)
  useEffect(() => {
    if (typeof matchMedia !== 'function') return
    const m = matchMedia(q), on = () => setWide(m.matches)
    m.addEventListener?.('change', on)
    return () => m.removeEventListener?.('change', on)
  }, [])
  return wide ? 8 : 4
}

/** One button of the action bar. A long press (or hover on a desktop) tells what it does, in one line, instead of
 *  always-on text; a tap does it. */
function Act({ info, onTap, onInfo, className = '', children, ...rest }) {
  const timer = useRef(null), held = useRef(false)
  const clear = () => { clearTimeout(timer.current); timer.current = null }
  return (
    <button {...rest} className={`act ${className}`.trim()} title={info || undefined}
      onPointerDown={() => { held.current = false; clear(); if (info) timer.current = setTimeout(() => { held.current = true; onInfo?.(info) }, 450) }}
      onPointerUp={clear} onPointerLeave={clear} onPointerCancel={clear}
      onContextMenu={(e) => { if (info) e.preventDefault() }}
      onClick={(e) => { if (held.current) { held.current = false; e.preventDefault(); return } onTap?.(e) }}>
      {children}
    </button>
  )
}

const S = 40 // one square, in board units
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
// Animations on the board: 'full' (walking, dice rolling, effects) by default, even when the phone asks to reduce motion
// (Guy, 2026-12-01: the game's movement is the point); 'fast' skips them. Set from the board's ⏩ button.
const reduced = () => getSetting('motion', 'full') === 'fast'
/** While a board or the run map is open with full animations, the app-wide Reduce motion rule stands aside. */
export function useMotionClass(fast) {
  useEffect(() => {
    const html = document.documentElement
    html.classList.toggle('motion-full', !fast)
    return () => html.classList.remove('motion-full')
  }, [fast])
}
const where = (c) => `${String.fromCharCode(65 + c.x)}${c.y + 1}`
const spellName = (id) => id.replace(/(^|-)(\w)/g, (m, d, c) => (d ? ' ' : '') + c.toUpperCase()).replace(/ (Of|The|And|From) /g, (m) => m.toLowerCase())
const players = (s) => Object.values(s.units).filter((u) => u.side === 'hero' && !u.ai && !u.summon)

// A line after a lost quest: the way through, in short
const LOSE_TIP = {
  wolves: 'Fight from the nook between the trees: one wolf at a time, no Pack Tactics.',
  goblins: 'Fight next to Biscuit for Sneak Attack; Disengage before you walk away.',
  bridge: 'Bless first; keep Healing Word for whoever falls.',
}

// Quests still to come (shown locked on the map, from the plan)
const LATER = [

]

/** The journey map, then the board. */
export function QuestView({ chars, throwOn, onBack, startRun = false, startForge = false }) {
  const [play, setPlay] = useState(null) // { c, ch, n }
  const [open, setOpen] = useState(null) // a quest's card
  const [together, setTogether] = useState(null) // a quest to play together with a table (live)
  const [best, setBest] = useState(() => getSetting('quest', {}))
  const [inRun, setInRun] = useState(startRun)
  const [inForge, setInForge] = useState(startForge)
  useBack(() => (startForge ? onBack?.() : setInForge(false)), inForge) // Back in the DM's builder: to the quests
  useBack(() => { setPlay(null); setBest(getSetting('quest', {})) }, !!play)
  const heroes = (chars || []).filter((c) => !c.draft && c.classId)
  if (inForge) return <ForgeView chars={chars} throwOn={throwOn} onBack={() => (startForge ? onBack?.() : setInForge(false))} />
  if (inRun) return <RunView chars={chars} throwOn={throwOn} onBack={() => (startRun ? onBack?.() : setInRun(false))} />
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
      <button className="run-entry forge-entry" onClick={() => setInForge(true)}>
        <strong>DM: fights</strong>
        <small>Any map, heroes and creatures</small>
      </button>
      <button className="run-entry" onClick={() => setInRun(true)}>
        <strong>Training run</strong>
        <small>20 stages · XP · level ups</small>
      </button>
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
          <p className="muted small">{open.starRules.map((r) => `★ ${r}`).join('  ')}</p>
          <button className="btn primary wide" onClick={() => { setOpen(null); setPlay({ c: open, ch: null, n: 1 }) }}>
            Play{open.heroes.length > 1 ? ' with the ready heroes' : ''}
          </button>
          <button className="btn wide quest-together" onClick={() => { setTogether(open); setOpen(null) }}>👥 Play together with your table</button>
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
      {together && (
        <QuestTogether quest={together} onClose={() => setTogether(null)} />
      )}
    </main>
  )
}

/** Living effects for a creature's conditions (pure SVG + CSS animations; the words stay in its label and card). */
function Conditions({ u, markedBy }) {
  const motes = (cls, n = 3) => [...Array(n)].map((_, i) => <circle key={i} className={`mote ${cls}`} cx={(i - 1) * 9} cy={-6} r="1.8" style={{ animationDelay: `${i * 0.45}s` }} />)
  const reticle = (cls) => <g className={`reticle ${cls}`} transform="translate(0 -22)"><circle r="11" /><path d="M0 -15 V-8 M0 8 V15 M-15 0 H-8 M8 0 H15" /></g>
  return (
    <g className="tok-conds" aria-hidden="true">
      {u.aura && <g className="aura-ring"><ellipse rx="130" ry="70" /><ellipse rx="118" ry="62" className="inner" /></g>}
      {u.raging && <ellipse className="rage-glow" cx="0" cy="-20" rx="17" ry="24" />}
      {u.blessed && motes('gold')}
      {u.slowed > 0 && <g className="frost"><ellipse cx="0" cy="-20" rx="15" ry="22" /><path d="M-12 -40 l3 3 m-3 0 l3 -3 M10 -30 l3 3 m-3 0 l3 -3" /></g>}
      {u.marked && reticle('gold')}
      {markedBy && reticle(markedBy === 'hex' ? 'purple' : 'green')}
      {u.conc && <g className="conc-orbit"><circle cx="16" cy="-44" r="2.6" /></g>}
      {u.mocked && <g className="mock-cloud" transform="translate(0 -52)"><path d="M-9 0 q2 -6 8 -4 q5 -4 9 1 q5 1 2 6 h-17 q-4 -1 -2 -3z" /></g>}
      {u.smiteArmed && <circle className="smite-glow" cx="13" cy="-18" r="6" />}
      {u.stunned && <g className="stun-stars" transform="translate(0 -56)">{[0, 1, 2].map((i) => <path key={i} d="M0 -3 L.9 -.9 L3 0 L.9 .9 L0 3 L-.9 .9 L-3 0 L-.9 -.9Z" transform={`rotate(${i * 120}) translate(8 0)`} />)}</g>}
      {u.grappled && <g className="grab-mark" transform="translate(-12 -14)"><path d="M0 0 q-3 -6 1 -8 q2 -1 3 2 q1 -4 3 -3 q3 1 1 5 q3 -1 3 2 q0 3 -5 6 q-4 2 -6 -4z" /></g>}
      {u.dodging && <ellipse className="dodge-ghost" cx="-5" cy="-20" rx="12" ry="22" />}
      {u.shielded && <path className="shield-dome" d="M0 -54 L15 -46 L15 -26 Q15 -10 0 -2 Q-15 -10 -15 -26 L-15 -46Z" />}
      {u.turned && <g className="turned-mark" transform="translate(0 -56)"><circle r="5" /><path d="M-8 0 h-4 M8 0 h4 M0 -8 v-4" /></g>}
      {u.inspired > 0 && <g className="inspired-note" transform="translate(12 -46)"><ellipse cx="0" cy="3" rx="2.6" ry="2" /><path d="M2.4 3 V-5 q3 1 4 4" /></g>}
      {u.reckless && <ellipse className="rage-glow reckless" cx="0" cy="-20" rx="15" ry="22" />}
      {u.temp > 0 && <circle className="temp-dot" cx="-14" cy="-44" r="3" />}
      {u.blinded && <rect className="blind-band" x="-9" y="-41" width="18" height="4" rx="2" />}
      {u.poisoned && <g className="poison-bubbles" transform="translate(-13 -40)"><circle r="2.4" /><circle cx="4" cy="-6" r="1.8" /><circle cx="-1" cy="-11" r="1.3" /></g>}
      {u.paralyzed && <ellipse className="held-ring" cx="0" cy="-20" rx="16" ry="24" />}
      {u.restrained?.spell && <path className="vine-wrap" d="M-11 -6 q11 -8 22 0 M-11 -15 q11 -8 22 0" />}
      {(u.incap || u.unconscious) && <text className="zzz" x="10" y="-50">z</text>}
      {u.charmed && <path className="charm-heart" transform="translate(0 -58)" d="M0 3 L-4 -1 A2.2 2.2 0 0 1 0 -3.5 A2.2 2.2 0 0 1 4 -1Z" />}
      {u.frightened && <text className="fear-mark" x="-15" y="-46">!</text>}
      {u.outlined && <ellipse className="faerie-glow" cx="0" cy="-20" rx="16" ry="24" />}
      {u.images > 0 && <g className="mirror-ghosts">{Array.from({ length: u.images }, (_, i) => <ellipse key={i} cx={(i - 1) * 10} cy="-20" rx="9" ry="21" />)}</g>}
      {u.blur && <ellipse className="dodge-ghost blur" cx="5" cy="-20" rx="12" ry="22" />}
      {(u.buffs || []).some((b) => b.ac || b.acMin) && <path className="faith-shield" transform="translate(14 -30)" d="M0 -6 L5 -4 L5 0 Q5 4 0 6 Q-5 4 -5 0 L-5 -4Z" />}
      {u.dying && <g className={`death-pips${u.dying.stable ? ' stable' : ''}`} transform="translate(0 -52)" aria-hidden>{[0, 1, 2].map((i) => <circle key={`o${i}`} cx={-14 + i * 6} cy="0" r="2.4" className={i < (u.dying.ok || 0) ? 'ok on' : 'ok'} />)}{[0, 1, 2].map((i) => <circle key={`f${i}`} cx={2 + i * 6} cy="0" r="2.4" className={i < (u.dying.fail || 0) ? 'fail on' : 'fail'} />)}</g>}
      {u.prone && <g className="dizzy" transform="translate(-4 -20)">{[0, 1, 2].map((i) => <path key={i} d="M0 -3 L.9 -.9 L3 0 L.9 .9 L0 3 L-.9 .9 L-3 0 L-.9 -.9Z" transform={`rotate(${i * 120}) translate(9 0)`} />)}</g>}
    </g>
  )
}

/** One line in words for an event (the log under the board). */
function describe(e, s) {
  const n = (id) => s.units[id]?.name || id
  const bonus = e.bonus ? ' (bonus)' : ''
  if (e.t === 'move') return `${n(e.id)} moves ${e.ft} ft${e.stopped ? ', stopped' : ''}`
  if (e.t === 'dash') return `${n(e.id)} dashes${bonus}: ${e.ft} ft`
  if (e.t === 'disengage') return `${n(e.id)} disengages${bonus}`
  if (e.t === 'opportunity') return `${n(e.id)}: opportunity attack on ${n(e.target)}!`
  if (e.t === 'attack') {
    const roll = e.d20.length > 1 ? `${e.d20.join('/')} ${e.mode === 'adv' ? 'adv' : 'dis'}` : `${e.kept}`
    const sum = `${roll} +${e.toHit}${e.bless ? ` +${e.bless}` : ''} = ${e.total} vs AC ${e.ac}${e.cover ? ' (cover)' : ''}${e.high ? ' (high ground)' : ''}`
    const head = `${n(e.id)} · ${e.attack} → ${n(e.target)}`
    if (e.parried) return `${head}: parried`
    const extra = [e.sneak && 'Sneak Attack', e.smite && 'Smite', e.rage && 'Rage', e.resisted && 'halved'].filter(Boolean).join(', ')
    return `${head}: ${sum} · ${e.crit ? `Crit! −${e.damage}` : e.fumble ? 'Nat 1, miss' : e.hit ? `Hit −${e.damage}` : 'Miss'}${(e.crit || e.hit) && extra ? ` (${extra})` : ''}`
  }
  if (e.t === 'cast' && e.countered) return `${n(e.id)} casts ${e.name}…`
  if (e.t === 'counter') return `${n(e.id)}: Counterspell! ${n(e.target)} · CON save ${e.total} vs DC ${e.dc}: ${e.saved ? 'the spell goes through' : 'the spell fails'}`
  if (e.t === 'cast' && e.ready) return `${n(e.id)} casts ${e.name}: ready to use`
  if (e.t === 'cast' && e.none) return `${n(e.id)} casts ${e.name}: ${e.none.toLowerCase()}`
  if (e.t === 'cast') return `${n(e.id)} casts ${e.name}${e.target && e.target !== e.id ? ` → ${n(e.target)}` : ''}${e.slot && e.dm ? ` (L${e.slot})` : ''}${e.free ? ' (free)' : ''}${e.dm ? ' · DM decides' : ''}`
  if (e.t === 'save') return `${n(e.id)} · ${e.ability} save ${e.total} vs DC ${e.dc}: ${e.saved ? (e.damage ? `half −${e.damage}` : 'saved') : `failed −${e.damage} ${e.type}${e.mocked ? ', disadvantage next' : ''}`}`
  if (e.t === 'dm') return e.text
  if (e.t === 'area') return `${n(e.id)} casts ${e.name}!`
  if (e.t === 'aura') return e.name === 'Spirit Guardians' ? `${n(e.id)}: Spirit Guardians (foes nearby slowed, hurt each turn)` : `${n(e.id)}: ${e.name} (foes nearby hurt each turn)`
  if (e.t === 'pushed') return `${n(e.id)} is pushed back`
  if (e.t === 'breath') return `${n(e.id)}: ${e.name}, a cone of ${e.type}!`
  if (e.t === 'web') return `${n(e.id)} webs ${n(e.target)}: DEX ${e.total} vs DC ${e.dc} · ${e.saved ? 'dodged' : 'restrained'}`
  if (e.t === 'break') return `${n(e.id)} tears ${e.target === e.id ? 'the web' : `${n(e.target)}'s web`}: ${e.hit ? `−${e.damage}${e.freed ? ', free!' : ', holds'}` : 'missed'}`
  if (e.t === 'cond') return `${n(e.id)} · ${e.ability} save ${e.total} vs DC ${e.dc}: ${e.saved ? 'resisted' : `${e.cond} till its next turn`}`
  if (e.t === 'paralyzed') return `${n(e.id)} is paralyzed: no turn`
  if (e.t === 'prone') return `${n(e.id)} is knocked prone`
  if (e.t === 'phase') return `${n(e.id)} is bloodied! ${e.say}`.trim()
  if (e.t === 'legendary') return `${n(e.id)}: ${e.name} (legendary)`
  if (e.t === 'lair') return `The lair: ${e.name}!`
  if (e.t === 'stand') return `${n(e.id)} stands up (half speed)`
  if (e.t === 'exposed') return `${n(e.id)} is exposed: next attack has advantage`
  if (e.t === 'drained') return `${n(e.id)}: max HP −${e.amount}`
  if (e.t === 'fortitude') return `${n(e.id)} won't stay down (CON ${e.total} vs DC ${e.dc}): 1 HP`
  if (e.t === 'rampage') return `${n(e.id)} rampages: one more Rend!`
  if (e.t === 'recharge') return `${n(e.id)}: ${e.what} ready (rolled ${e.roll})`
  if (e.t === 'blessed') return `Blessed: ${e.who.map(n).join(', ')} (+1d4)`
  if (e.t === 'conc') return `${n(e.id)} · concentration CON ${e.total} vs DC ${e.dc}: ${e.kept ? 'kept' : 'lost'}`
  if (e.t === 'conc-end') return `${n(e.id)}: ${spellName(e.spell || 'spell')} ends`
  if (e.t === 'heal') return `${n(e.id)} +${e.amount} HP (${e.name}${e.by && e.by !== e.id ? `, from ${n(e.by)}` : ''})${e.up ? ', back up!' : ''}`
  if (e.t === 'down') return e.dying ? `${n(e.id)} falls: Unconscious, death saves` : e.dead ? `${n(e.id)} falls and dies` : `${n(e.id)} falls`
  if (e.t === 'scaled') return `Scaled to your party: ${e.extra ? `+${e.extra} creature${e.extra > 1 ? 's' : ''}` : ''}${e.extra && e.hpMul > 1 ? ', ' : ''}${e.hpMul > 1 ? `creatures' HP ×${e.hpMul}` : ''}${e.hit ? `, +${e.hit} to hit, +${e.dmg} damage` : ''}`
  if (e.t === 'death-save') return `${n(e.id)}: death save ${e.roll}${e.result === 'up' ? ', a 20: back up with 1 HP!' : e.result === 'stable' ? ', stable' : e.result === 'dead' ? ': dies' : ` (✓${e.ok} ✗${e.fail})`}`
  if (e.t === 'death-fail') return `${n(e.id)} is hit while down: ${e.dead ? 'dies' : `death save failure${e.crit ? ' ×2' : ''} (✗${e.fail})`}`
  if (e.t === 'revived') return `${n(e.id)} is back up`
  if (e.t === 'stabilize') return `${n(e.id)} ${e.ok ? 'stabilizes' : 'fails to stabilize'} ${n(e.target)}${e.total != null ? ` (Medicine ${e.total} vs 10)` : ''}`
  if (e.t === 'mastery') return `${n(e.id)}: ${e.name}${e.damage ? ` (−${e.damage})` : ''} → ${n(e.target)}`
  if (e.t === 'flee') return `${n(e.id)} is hurt and runs`
  if (e.t === 'fled') return `${n(e.id)} runs off`
  if (e.t === 'turn') return `Round ${e.round} · ${n(e.id)}`
  if (e.t === 'surge') return `${n(e.id)}: Action Surge, one more action`
  if (e.t === 'rage') return `${n(e.id)} rages: +damage, half weapon damage taken`
  if (e.t === 'smite-ready') return e.on ? `${n(e.id)} readies Divine Smite` : `${n(e.id)} holds the smite`
  if (e.t === 'auto') return `${n(e.id)} · ${e.name} → ${n(e.target)}: ${e.darts > 1 ? `${e.darts} darts, ` : ''}−${e.damage} ${e.type} (never misses)`
  if (e.t === 'leap') return `${n(e.id)}: ${e.name} leaps from ${n(e.from)} to ${n(e.target)}!`
  if (e.t === 'marked') return e.moved ? `${n(e.id)} moves ${e.name} → ${n(e.target)}` : `${n(e.id)}: ${e.name} on ${n(e.target)} (+1d6 a hit)`
  if (e.t === 'reaction' && e.kind === 'rebuke') return `${n(e.id)}: Hellish Rebuke on ${n(e.by)}!`
  if (e.t === 'reaction' && e.kind === 'feather') return `${n(e.id)}: Feather Fall, ${n(e.target)} drifts down ${e.ft} ft unhurt`
  if (e.t === 'reaction') return e.kind === 'shield' ? `${n(e.id)}: Shield (reaction), +5 AC, miss` : e.kind === 'uncanny' ? `${n(e.id)}: Uncanny Dodge, only −${e.damage}` : `${n(e.id)}: Deflect −${e.cut}${e.damage ? `, −${e.damage} gets through` : ''}`
  if (e.t === 'jump') return `${n(e.id)} jumps ${e.ft} ft`
  if (e.t === 'fall') return `${n(e.id)} falls ${e.ft} ft: −${e.damage}, Prone`
  if (e.t === 'flurry') return `${n(e.id)}: Flurry of Blows (1 Focus)`
  if (e.t === 'patient') return `${n(e.id)}: Patient Defense${e.focus ? ', Disengage + Dodge' : ', Disengage'}`
  if (e.t === 'step') return `${n(e.id)}: Step of the Wind, ${e.ft} ft${e.focus ? ', Disengage, jump ×2' : ''}`
  if (e.t === 'stun-ready') return e.on ? `${n(e.id)} readies Stunning Strike` : `${n(e.id)} holds the Stunning Strike`
  if (e.t === 'stunned-turn') return `${n(e.id)} is Stunned: loses the turn`
  if (e.t === 'unstunned') return `${n(e.id)} is no longer Stunned`
  if (e.t === 'inspire') return `${n(e.id)} inspires ${n(e.target)} (d${e.die})`
  if (e.t === 'inspired') return `${n(e.id)}: Inspiration +${e.roll} on the ${e.what}`
  if (e.t === 'turn-undead') return `${n(e.id)}: Turn Undead!`
  if (e.t === 'unturned') return `${n(e.id)} is hurt: stops fleeing`
  if (e.t === 'zone') return e.quiet ? `${e.name} stays on the ground` : e.drift ? `${e.name} drifts` : `${n(e.id)}: ${e.name}${e.moved ? ' moves' : ''}`
  if (e.t === 'retch') return `${n(e.id)} retches in the ${e.name}: no action this turn`
  if (e.t === 'zone-end') return `${e.name} fades`
  if (e.t === 'lose-turn') return `${n(e.id)} is ${e.cond === 'commanded' ? 'commanded' : "charmed and won't fight"}: loses the turn`
  if (e.t === 'confused') return `${n(e.id)} is Confused (d10: ${e.roll})${e.lost ? ': loses the turn' : ': acts'}`
  if (e.t === 'pw') return `${n(e.id)}: ${e.name} → ${n(e.target)}: ${e.result === 'dies' ? 'it dies!' : e.result === 'hurt' ? `too strong, −${e.damage} psychic` : e.result === 'stunned' ? 'Stunned!' : 'too strong: rooted to the spot'}`
  if (e.t === 'sanctuary') return `${n(e.id)} can't bring itself to attack ${n(e.target)} (Sanctuary)`
  if (e.t === 'ward') return `${n(e.id)}: Resistance −${e.roll}`
  if (e.t === 'bond') return `${n(e.id)} shares ${n(e.target)}'s pain (Warding Bond): −${e.damage}`
  if (e.t === 'fire-shield') return `${n(e.target)} is burned by ${n(e.id)}'s Fire Shield: −${e.damage}`
  if (e.t === 'blink') return e.back ? `${n(e.id)} blinks back` : e.gone ? `${n(e.id)} blinks away (d6: ${e.roll})` : `${n(e.id)} stays (Blink d6: ${e.roll})`
  if (e.t === 'timestop') return e.broke ? `${n(e.id)}: time starts again` : e.start ? `${n(e.id)} stops time: ${e.left} more turns` : `${n(e.id)}: time is still stopped (${e.left} more)`
  if (e.t === 'cond-hurt') return `${n(e.id)}: ${e.name} −${e.damage}${e.type ? ` ${e.type}` : ''}`
  if (e.t === 'immune') return `${n(e.id)} can't be ${e.name}`
  if (e.t === 'graze') return `${n(e.id)} · ${e.name} misses ${n(e.target)} but splashes: −${e.damage}`
  if (e.t === 'returns' && e.unsealed) return `${n(e.id)}'s sphere breaks`
  if (e.t === 'spikes') return `${n(e.id)} walks on spikes: −${e.damage}`
  if (e.t === 'smite-ready') return `${n(e.id)} readies ${e.name}`
  if (e.t === 'smite-hit') return `${n(e.id)}: ${e.name}!`
  if (e.t === 'haste-end') return `${n(e.id)}: Haste ends, a lost turn is coming`
  if (e.t === 'lethargy') return `${n(e.id)} is sluggish after Haste: loses the turn`
  if (e.t === 'dispelled') return `${n(e.id)}: ${e.count ? `${e.count} spell${e.count > 1 ? 's' : ''} dispelled` : 'nothing to dispel'}`
  if (e.t === 'returns') return `${n(e.id)} is back from Banishment`
  if (e.t === 'cond-on') return `${n(e.id)} is ${e.name}${e.spell ? ` (${spellName(e.spell)})` : ''}`
  if (e.t === 'cond-off') return `${n(e.id)} is no longer ${e.name}${e.why === 'cured' ? ' (cured)' : e.why === 'escape' ? ' (broke free)' : ''}`
  if (e.t === 'buff') return `${n(e.id)}: ${e.name}${e.ac ? ` +${e.ac} AC` : ''}${e.maxHp ? ` +${e.maxHp} HP max` : ''}${e.temp ? `, ${e.temp} temp HP` : ''}`
  if (e.t === 'buff-end') return `${n(e.id)}: ${e.name} ends`
  if (e.t === 'teleport') return `${n(e.id)}: ${e.name}`
  if (e.t === 'goal') return e.kind === 'grab' ? `${n(e.id)} grabs ${e.name}: a Potion of Greater Healing for the bag` : e.kind === 'escape' ? `${n(e.id)} gets away: ${e.name}` : `${e.name}: ${e.held}/${e.rounds} rounds`
  if (e.t === 'barrel') return `A barrel bursts into flame: ${e.damage} fire`
  if (e.t === 'door') return `${n(e.id)} ${e.open ? 'opens' : 'closes'} a door`
  if (e.t === 'summon') return `${n(e.id)}: ${e.name}, ${e.units.map((x) => x.name).join(', ')} join${e.units.length > 1 ? '' : 's'} the fight`
  if (e.t === 'unsummon') return `${n(e.id)} ${e.why === 'conc' ? 'fades (concentration ended)' : 'is gone'}`
  if (e.t === 'image') return `${n(e.by)} hits a mirror image of ${n(e.id)} (${e.left} left)`
  if (e.t === 'deathward') return `${n(e.id)}: Death Ward, stays at 1 HP`
  if (e.t === 'incap-turn') return `${n(e.id)} is ${e.cond === 'unconscious' ? 'asleep' : 'Incapacitated'}: loses the turn`
  if (e.t === 'resist' && e.immune) return `${n(e.id)} is immune to ${e.type}`
  if (e.t === 'resist') return `${n(e.id)} resists ${e.type}: only ${e.damage}`
  if (e.t === 'shape') return e.form ? `${n(e.id)} becomes a ${e.name}` : `${n(e.id)} is back in their own shape`
  if (e.t === 'grappled') return `${n(e.by)} grapples ${n(e.id)}: speed 0`
  if (e.t === 'ungrappled') return `${n(e.id)} is free`
  if (e.t === 'dragged') return `${n(e.by)} drags ${n(e.id)}`
  if (e.t === 'escape') return `${n(e.id)} breaks free? ${e.total} vs DC ${e.dc}: ${e.ok ? 'free!' : 'held'}`
  if (e.t === 'temp') return `${n(e.id)}: temp HP soak ${e.soak}`
  if (e.t === 'shift') return `${n(e.id)}: Tactical Shift (no opportunity attacks)`
  if (e.t === 'dodge') return `${n(e.id)} dodges`
  if (e.t === 'reckless') return `${n(e.id)} attacks recklessly`
  if (e.t === 'aim') return `${n(e.id)}: Steady Aim`
  if (e.t === 'innate') return `${n(e.id)}: Innate Sorcery (DC +1, adv)`
  if (e.t === 'font') return `${n(e.id)}: ${e.cost} SP → a level ${e.level} slot`
  if (e.t === 'meta') return `${n(e.id)}: ${e.roll ? `Seeking Spell (${e.roll})` : `Metamagic: ${e.meta}`}`
  if (e.t === 'hidden') return e.ok ? `${n(e.id)} hides (Stealth ${e.total})` : `${n(e.id)} fails to hide (${e.total} vs 15)`
  if (e.t === 'seen') return `${n(e.id)} is seen`
  return null
}

const parseKey = (k) => { const [x, y] = k.split(',').map(Number); return { x, y } }
/** How many separate shots a spell has (Magic Missile's darts, Eldritch Blast's beams). */
const shotsOf = (sp) => (sp ? sp.darts || (sp.beams > 1 ? sp.beams : 0) || (sp.multi && sp.targets > 1 ? sp.targets : 0) : 0)
/** A short line for a spell without damage dice (Hold Person: Paralyzed; Shield of Faith: +2 AC; Misty Step: 30 ft). */
const spellLine = (sp) => sp.kind === 'teleport' ? `${sp.range} ft` : sp.kind === 'cure' ? 'cures' : sp.kind === 'buff' ? (sp.buff.ac ? `+${sp.buff.ac} AC` : sp.buff.acMin ? `AC ${sp.buff.acMin}` : sp.buff.maxHp ? `+${sp.buff.maxHp} HP` : sp.buff.images ? '3 images' : sp.buff.invisible ? 'invisible' : sp.buff.resist ? 'resist' : sp.buff.temp ? `${sp.buff.temp} temp` : sp.buff.weapon ? '+1 weapon' : sp.buff.favor ? `+${sp.buff.favor}` : 'buff') : sp.cond && !sp.dice ? condName(sp.cond.id) : null
const aimsSquare = (sp) => sp?.kind === 'area' || sp?.kind === 'teleport' || sp?.kind === 'zone' || sp?.kind === 'summon'
const STEP = 190 // ms a square when walking (matches .token's transition in style.css)

/** The kind of ground of a square, for drawing. */
function kindOf(b, cell, bridge) {
  if (isWall(b, cell)) return 'tree'
  if (isWater(b, cell)) return 'water'
  if (bridge.has(key(cell))) return 'bridge'
  if (isStairs(b, cell)) return 'stairs'
  if ((b.difficult || []).includes(key(cell))) return 'brambles'
  return 'grass'
}
/** What a spell's zone does to a square, in a few words (the terrain probe). */
const ZONE_WHAT = (z) => [z.terrain?.wall && 'a solid wall', z.terrain?.glass && 'an invisible wall', z.terrain?.dark && 'no sight in or through', z.terrain?.rough && 'every 5 ft costs 20', z.terrain?.d && 'difficult ground', z.terrain?.wind && 'arrows can’t pass', z.silence && 'no sound, no spoken spells', z.keepOut && 'foes can’t step in', z.perMove && 'hurts every 5 ft', z.dice && !z.perMove && `${z.dice} ${z.type || ''}`.trim(), z.cond && condName(z.cond.id).toLowerCase(), z.drift && 'drifts'].filter(Boolean).join(', ')
const zoneClass = (z) => `zone-cell ${z.spell}${Object.keys(z.terrain || {}).map((k) => ` z-${k}`).join('')}${z.silence ? ' z-silence' : ''}${z.keepOut ? ' z-shell' : ''}`

import { ReactionAsk, ResourceRow, ResourceSheet, ReactionPrefs, OptionSheet, MetaBar, withPrefs, reactPrefs } from './turn-panel.jsx'
import { turnActions, costText } from '../turn-actions.js'
import { SpellSheet } from './spell-sheet.jsx'
import { MASTERY } from '../content/basics.js'
import { mineFn } from './live.js'
import { QuestTogether } from './live-ui.jsx'
import { LiveEnd } from './live-end.jsx'

/** A fight on the board. `start`: a ready fight state (the training run builds its own); `run`: the end screen only goes back, with the final state. */
export function Board({ c, ch, start, run, dm, throwOn, onRetry, onExit, onNext, live, ended, chars, onSaveChar, onDmPatch }) {
  const [s, setS] = useState(() => start || startChallenge(c, { ch })) // the rules' state (always up to date)
  const [view, setView] = useState(s) // what the board shows: catches up with s as the animations play
  const [busy, setBusy] = useState(false)
  const [fx, setFx] = useState([])
  const [anim, setAnim] = useState({}) // unit id → { walk, hurt, lunge, face, fade }
  const [showOver, setShowOver] = useState(false)
  const [mode, setMode] = useState('move') // 'move', an attack id, or 'spell:<id>'
  const [preview, setPreview] = useState(null) // a cell: tap again to walk
  const [pops, setPops] = useState([])
  const [log, setLog] = useState([])
  const [tips, setTips] = useState([])
  const [msg, setMsg] = useState(null)
  const [info, setInfo] = useState(null)
  const [rolling, setRolling] = useState(false)
  const [terrainAt, setTerrainAt] = useState(null) // a tapped cell: what it is shows under the board
  const [clsPick, setClsPick] = useState(null) // a class feature or basic action being aimed: { x, patch }
  const [optFor, setOptFor] = useState(null) // the action whose options sheet is open
  const [ask, setAsk] = useState(null) // a reaction question: { ask, res }
  const [resOpen, setResOpen] = useState(false)
  const [prefsOpen, setPrefsOpen] = useState(false)
  const [meta, setMeta] = useState([]) // Metamagic for the next spell
  const [spellsOpen, setSpellsOpen] = useState(false) // every spell (the Spells sheet)
  const [castAt, setCastAt] = useState(null)
  const [castForm, setCastForm] = useState(null) // { id, form }: a summon's form picked in the spell sheet
  const [turnAt, setTurnAt] = useState(() => Date.now()) // live fights: how long this turn has taken
  const [, setTick] = useState(0) // { id, level }: the next cast of that spell uses a higher slot
  const [fast, setFast] = useState(() => reduced())
  const [sound, setSound] = useState(() => soundsOn())
  const [aimAt, setAimAt] = useState(null) // an area spell's spot
  const [picks, setPicks] = useState([]) // the targets chosen so far for darts or beams
  const [dmOn, setDmOn] = useState(false) // the DM's tools (fights built by the DM)
  const [dmCard, setDmCard] = useState(null) // a creature's id
  const [dmMove, setDmMove] = useState(null) // a creature waiting for a square
  const [dmAdd, setDmAdd] = useState(false)
  const [logOpen, setLogOpen] = useState(false) // the whole fight log (the board shows only the last line)
  const [helpOpen, setHelpOpen] = useState(false) // "?": how to play and this quest's tips
  const [moreOpen, setMoreOpen] = useState(false) // the action bar's rarer actions
  const [explain, setExplain] = useState(null) // what a long-pressed button does, one line
  const cols = useCols()
  useMotionClass(fast)
  const seen = useRef(new Set())
  const viewRef = useRef(s), queue = useRef([]), playing = useRef(false), mounted = useRef(true), popsRef = useRef([])
  useEffect(() => () => { mounted.current = false }, [])
  // a live fight (co-op): the room runs the rules; this phone plays its own heroes (the DM: heroes whose player is away)
  const mine = live ? mineFn(live.info, live.online) : null
  const lastHero = useRef((mine && players(s).find(mine) || players(s)[0]).id)
  const cur = current(s)
  if (mine ? mine(cur) : !isAI(cur)) lastHero.current = cur.id
  const me = s.units[lastHero.current] // the hero whose buttons show (the one playing, or the last one who did)
  const myTurn = !s.over && !ended && (mine ? mine(cur) : !isAI(cur)) && !rolling && !busy
  const tip = tips[0] || null
  const v = useMemo(() => makeView(s.board), [s.board.w, s.board.h])
  const bridge = useMemo(() => new Set(s.board.bridge || []), [s.board])
  // a creature on screen: the middle of its whole body (Large 2×2…), its scale grows with its size
  const bodyOf = (u, at = u.pos) => footprint(s.board, at, u.size || 1)
  const midOf = (u, at = u.pos) => { const ps = bodyOf(u, at).map((c) => v.mid(c)); return { x: ps.reduce((a, p) => a + p.x, 0) / ps.length, y: Math.max(...ps.map((p) => p.y)) - (ps.length > 1 ? (Math.max(...ps.map((p) => p.y)) - Math.min(...ps.map((p) => p.y))) / 2 : 0) } }
  const scaleOf = (u, at = u.pos) => { const ps = bodyOf(u, at); return (ps.reduce((a, c) => a + v.scale(c), 0) / ps.length) * (1 + ((u.size || 1) - 1) * 0.9) }
  const nearOf = (u, at = u.pos) => Math.max(...bodyOf(u, at).map((c) => v.shown(c).y))

  // a quest's tips show once per player (remembered in tq.tipsSeen); "?" lists them all again
  const showTip = (when) => {
    if (seen.current.has(when)) return
    seen.current.add(when)
    const t = (c.tips || []).filter((x) => x.when === when)
    const done = getSetting('tipsSeen', {}), mine = done[c.id] || []
    if (!t.length || mine.includes(when)) return
    setSetting('tipsSeen', { ...done, [c.id]: [...mine, when] })
    setTips((q) => [...q, ...t.map((x) => x.text)])
  }
  useEffect(() => { showTip('start') }, [])
  useEffect(() => { if (s.story && s.round === 1) setTips((q) => [s.story, ...q]) }, []) // a run map says where you are

  // floating words: each unit's words stack in lanes, so two never sit on each other
  const pop = (id, text, kind) => {
    const k = `${Date.now()}${Math.random()}`
    const used = new Set(popsRef.current.filter((p) => p.id === id).map((p) => p.lane))
    let lane = 0; while (used.has(lane)) lane++
    popsRef.current = [...popsRef.current, { k, id, text, kind, lane }]
    setPops(popsRef.current)
    setTimeout(() => { popsRef.current = popsRef.current.filter((x) => x.k !== k); if (mounted.current) setPops(popsRef.current) }, 1400)
  }
  const flag = (id, p) => setAnim((a) => ({ ...a, [id]: { ...a[id], ...p } }))
  const spawn = (f) => {
    const k = `${Date.now()}${Math.random()}`
    setFx((l) => [...l, { ...f, k }])
    setTimeout(() => mounted.current && setFx((l) => l.filter((x) => x.k !== k)), (f.dur || 400) + 80)
    return wait(f.dur || 400)
  }

  // the stars are saved as soon as the rules end the fight (even if the player leaves during the last animation)
  const record = (st) => {
    if (!st.over || run || c.noRecord) return
    const stars = c.stars(st)
    const best = getSetting('quest', {})
    if (stars > (best[c.id] || 0)) setSetting('quest', { ...best, [c.id]: stars })
  }
  // the log, tips and phone buzzes, said when the event plays on the board
  const narrate = (e, st) => {
    const line = describe(e, st)
    if (line) setLog((l) => [line, ...l].slice(0, 40))
    const actor = st.units[e.id]
    if (e.t === 'move' && actor && !isAI(actor)) showTip('moved')
    if ((e.t === 'attack' || e.t === 'cast') && actor && !isAI(actor)) showTip('attacked')
    if (e.t === 'attack' && e.hit && st.units[e.target]?.side === 'hero') feel('hurt')
    if (e.t === 'attack' && e.crit) feel('crit')
    if (e.t === 'heal') feel('heal')
    if (e.t === 'down') feel('down')
    if (e.t === 'turn' && actor && !isAI(actor)) feel('turn')
    if (e.t === 'over' && e.result === 'win') feel('level')
  }

  /** Play one action's events on the board, one after another: walk square by square, swing, shoot, cast. */
  const play = async (events, final) => {
    const fast = reduced()
    let sh = viewRef.current
    const show = (id, p) => { sh = { ...sh, units: { ...sh.units, [id]: { ...sh.units[id], ...p } } }; viewRef.current = sh; setView(sh) }
    const at = (id) => { const u = sh.units[id]; const m = midOf(u), k = scaleOf(u); return { foot: m, chest: { x: m.x, y: m.y - 20 * k }, k } }
    const evs = [...events]
    for (let i = 0; i < evs.length; i++) {
      if (!mounted.current) return
      const e = evs[i]
      if (e.t !== 'move-rest') narrate(e, final)
      if (e.id && !sh.units[e.id] && e.t !== 'turn') continue
      if (e.t === 'move' || e.t === 'move-rest') {
        let steps = e.path || []
        if (e.t === 'move') {
          // an opportunity attack hits as the walker steps away: take one step, let it land, then walk on
          const oi = evs.findIndex((x, j) => j > i && x.t === 'opportunity' && x.target === e.id)
          if (oi > -1 && steps.length > 1) {
            let j = evs.findIndex((x, n) => n > oi && (x.t === 'fled' || x.t === 'over')); if (j < 0) j = evs.length
            evs.splice(j, 0, { t: 'move-rest', id: e.id, path: steps.slice(1) })
            steps = steps.slice(0, 1)
          }
        }
        flag(e.id, { walk: true, walkY: Math.max(nearOf(sh.units[e.id]), ...steps.map((c) => nearOf(sh.units[e.id], c))) })
        for (const cell of steps) {
          const was = sh.units[e.id].pos
          const sx = midOf(sh.units[e.id], cell).x - midOf(sh.units[e.id], was).x // facing follows the screen, whichever way the board is turned
          if (Math.abs(sx) > 1) flag(e.id, { face: sx > 0 ? 1 : -1 })
          show(e.id, { pos: cell })
          if (!fast) feel(s.board.built || s.board.theme === 'cave' ? 'step-stone' : 'step')
          await wait(fast ? 40 : STEP)
        }
        flag(e.id, { walk: false, walkY: undefined })
      } else if (e.t === 'attack') {
        const A = at(e.id), T = at(e.target)
        const dx = T.foot.x - A.foot.x, dy = T.foot.y - A.foot.y, len = Math.hypot(dx, dy) || 1
        const ranged = distance(final.board, sh.units[e.id].pos, sh.units[e.target].pos) > 1
        const kind = weaponFx(e.attack, ranged)
        if (Math.abs(dx) > 1) flag(e.id, { face: dx > 0 ? 1 : -1 })
        flag(e.id, { weapon: e.attack }) // the sprite holds what it attacks with
        feel(ranged ? (kind === 'fire' ? 'fire' : 'arrow') : kind === 'bite' ? 'bite' : 'swing')
        if (!fast) {
          flag(e.id, { lunge: { x: (dx / len) * (ranged ? 3 : 10), y: (dy / len) * (ranged ? 2 : 7) } })
          await wait(ranged ? 110 : 140)
          if (ranged) {
            const to = e.hit ? T.chest : { x: T.chest.x + (dx / len) * 16 - (dy / len) * 10, y: T.chest.y - 12 + (dy / len) * 8 }
            await spawn({ kind, from: A.chest, to, dur: Math.round(Math.min(560, 240 + len * 1.1)) })
          } else {
            spawn({ kind, at: T.chest, k: T.k, dir: dx < 0 ? -1 : 1, dur: 340 })
            await wait(170)
          }
          flag(e.id, { lunge: null })
        }
        if (e.hit) {
          feel((sh.units[e.target]?.ac || 0) >= 15 ? 'hit-armor' : 'hit')
          flag(e.target, { hurt: true }); setTimeout(() => mounted.current && flag(e.target, { hurt: false }), 380)
          if (!fast) spawn({ kind: 'impact', at: T.chest, k: T.k * (e.crit ? 1.7 : 1.1), color: e.crit ? '#ffd36a' : undefined, dur: 380 })
          if (!fast && e.smite) spawn({ kind: 'flame', at: T.foot, k: T.k, dur: 620 })
          show(e.target, { hp: Math.max(0, sh.units[e.target].hp - e.damage) })
        } else { feel('miss'); if (!fast) spawn({ kind: 'whiff', at: { x: T.chest.x, y: T.chest.y - 10 }, k: T.k, dur: 420 }) }
        pop(e.target, e.hit ? (e.crit ? `Critical −${e.damage}` : `−${e.damage}${e.sneak ? ' sneak!' : e.smite ? ' smite!' : ''}`) : e.parried ? 'Parried!' : e.fumble ? 'Miss (1)' : 'Miss', e.hit ? 'hit' : 'miss')
        await wait(fast ? 200 : 460)
      } else if (e.t === 'cast') {
        const A = at(e.id)
        feel('spell')
        if (!fast) spawn({ kind: 'glow', at: A.foot, k: A.k, color: /heal|cure/.test(e.spell) ? '#8fe38a' : e.spell === 'bless' ? '#f6d77a' : e.spell === 'fire-bolt' ? '#ff9a4a' : '#fff1a8', dur: 520 })
        pop(e.id, e.name, 'spell')
        await wait(fast ? 150 : 430)
      } else if (e.t === 'save') {
        const T = at(e.id)
        if (!fast && !e.area) { spawn({ kind: /mockery/i.test(e.spell) ? 'mock' : 'flame', at: T.foot, k: T.k, dur: 720 }); await wait(320) }
        if (e.damage) { flag(e.id, { hurt: true }); setTimeout(() => mounted.current && flag(e.id, { hurt: false }), 380); show(e.id, { hp: Math.max(0, sh.units[e.id].hp - e.damage) }) }
        pop(e.id, e.saved ? (e.damage ? `Half −${e.damage}` : 'Saved') : `−${e.damage}`, e.saved && !e.damage ? 'miss' : 'hit')
        await wait(fast ? 150 : e.area ? 260 : 480)
      } else if (e.t === 'heal') {
        if (/potion/i.test(e.name)) feel('potion')
        const T = at(e.id), u = sh.units[e.id]
        if (!fast) spawn({ kind: 'sparkle', at: T.foot, k: T.k, dur: 800 })
        show(e.id, { hp: Math.min(u.maxHp, u.hp + e.amount) })
        pop(e.id, e.up ? `Back up! +${e.amount}` : `+${e.amount}`, 'heal')
        await wait(fast ? 200 : 520)
      } else if (e.t === 'blessed') {
        feel('chime')
        for (const id of e.who) { const T = at(id); if (!fast) spawn({ kind: 'bless', at: T.foot, k: T.k, dur: 900 }); show(id, { blessed: e.id }); pop(id, '+1d4', 'spell') }
        await wait(fast ? 200 : 600)
      } else if (['death-save', 'death-fail', 'revived', 'stabilize', 'mastery'].includes(e.t)) {
        const who = e.t === 'stabilize' || e.t === 'mastery' ? e.target : e.id
        if (e.t === 'death-save' || e.t === 'death-fail') show(e.id, { dying: e.result === 'up' || e.dead || e.result === 'dead' ? null : { ok: e.ok ?? sh.units[e.id].dying?.ok ?? 0, fail: e.fail, stable: e.result === 'stable' }, ...(e.result === 'up' ? { hp: 1 } : {}) })
        if (e.t === 'stabilize' && e.ok) show(e.target, { dying: { ...(sh.units[e.target].dying || {}), stable: true } })
        if (e.t === 'mastery' && e.damage) show(e.target, { hp: Math.max(0, sh.units[e.target].hp - e.damage) })
        feel(e.t === 'death-fail' || (e.t === 'death-save' && !e.result && e.roll < 10) ? 'hit' : 'spell')
        const words = { 'death-save': e.result === 'up' ? 'Back up!' : e.result === 'stable' ? 'Stable' : e.result === 'dead' ? 'Dead' : `Death save ${e.roll}`, 'death-fail': e.dead ? 'Dead' : 'Death save ✗', revived: 'Back up!', stabilize: e.ok ? 'Stable' : 'Not yet', mastery: e.name + (e.damage ? ` −${e.damage}` : '') }
        pop(who, words[e.t], e.t === 'death-fail' || e.result === 'dead' ? 'hit' : 'spell')
        await wait(fast ? 100 : 380)
      } else if (e.t === 'down') {
        const T = at(e.id)
        show(e.id, { hp: 0, ...(e.dying ? { dying: { ok: 0, fail: 0 } } : {}) })
        if (!fast) spawn({ kind: 'dust', at: T.foot, k: T.k, dur: 520 })
        pop(e.id, 'Down!', 'hit')
        await wait(fast ? 200 : 520)
      } else if (e.t === 'opportunity') {
        const A = at(e.id)
        if (!fast) spawn({ kind: 'alert', at: { x: A.foot.x, y: A.foot.y - 58 * A.k }, k: A.k, dur: 500 })
        pop(e.id, 'Opportunity!', 'miss')
        await wait(fast ? 100 : 280)
      } else if (e.t === 'dash' || e.t === 'disengage') {
        const A = at(e.id)
        if (!fast) spawn({ kind: 'speed', at: A.foot, k: A.k, dir: (anim[e.id]?.face || 1), dur: 420 })
        pop(e.id, e.t === 'dash' ? 'Dash!' : 'Disengage', 'spell')
        await wait(fast ? 100 : 320)
      } else if (e.t === 'conc-end') {
        pop(e.id, `${spellName(e.spell || '')} ends`, 'miss')
        await wait(fast ? 100 : 300)
      } else if (e.t === 'flee') {
        pop(e.id, 'Runs!', 'miss')
      } else if (e.t === 'summon') {
        feel('spell')
        for (const x of e.units || []) {
          const u = final?.units?.[x.id]
          if (!u) continue
          show(x.id, { ...u, hp: u.maxHp, pos: x.pos })
          if (!fast) { const B = at(x.id); spawn({ kind: 'puff', at: B.foot, k: B.k, dur: 520 }) }
          pop(x.id, 'Summoned!', 'spell')
          await wait(fast ? 60 : 260)
        }
      } else if (e.t === 'unsummon') {
        flag(e.id, { fade: true })
        pop(e.id, 'Gone', 'miss')
        await wait(fast ? 100 : 380)
      } else if (e.t === 'fled') {
        flag(e.id, { fade: true })
        pop(e.id, 'Ran off', 'miss')
        await wait(fast ? 100 : 420)
      } else if (e.t === 'area' || e.t === 'aura') {
        const A = at(e.id)
        feel(e.type === 'fire' ? 'fire' : e.type === 'thunder' ? 'thunder' : 'spell')
        if (!fast && e.t === 'area') { spawn({ kind: 'area', cells: e.cells.map((k2) => v.tile(parseKey(k2))), color: e.type === 'fire' ? '#ff7a2a' : '#9fd0ea', dur: 900 }); if (e.shape === 'sphere') await spawn({ kind: 'fire', from: A.chest, to: v.mid(e.at), dur: 380 }); else await wait(300) }
        if (!fast && e.t === 'aura') spawn({ kind: 'bless', at: A.foot, k: A.k * 1.6, dur: 900 })
        pop(e.id, e.name, 'spell')
        await wait(fast ? 100 : 300)
      } else if (e.t === 'pushed') {
        show(e.id, { pos: e.to }); pop(e.id, 'Pushed', 'miss'); await wait(fast ? 60 : 260)
      } else if (e.t === 'breath') {
        // the cone lights its squares, then the spray
        const A = at(e.id), T = at(e.target)
        feel(e.type === 'fire' ? 'fire' : 'gas')
        if (!fast) {
          spawn({ kind: 'area', cells: e.cells.map((k2) => v.tile(parseKey(k2))), color: e.type === 'fire' ? '#ff7a2a' : '#8fd06b', dur: 900 })
          spawn({ kind: e.type === 'fire' ? 'fire' : 'gas', from: A.chest, to: T.chest, dur: 420 })
          await wait(480)
        }
        pop(e.id, e.name, 'spell')
      } else if (e.t === 'phase') {
        // half HP: the boss roars, help steps out next to it
        const A = at(e.id)
        feel('roar'); if (!fast) spawn({ kind: 'sunburst', at: A.foot, k: A.k * 1.4, dur: 700 })
        pop(e.id, 'Bloodied!', 'hit')
        if (e.temp) show(e.id, { temp: e.temp })
        await wait(fast ? 150 : 520)
        for (const x of e.summoned || []) {
          const u = final?.units?.[x.id]
          if (!u) continue
          show(x.id, { ...u, hp: u.maxHp, pos: x.pos })
          if (!fast) { const B = at(x.id); spawn({ kind: 'puff', at: B.foot, k: B.k, dur: 520 }) }
          pop(x.id, 'Joins the fight!', 'spell')
          await wait(fast ? 80 : 300)
        }
      } else if (e.t === 'legendary') {
        const A = at(e.id)
        feel(/fire|cinder/i.test(e.name) ? 'fire' : 'swing')
        pop(e.id, e.name, 'spell')
        if (!fast) for (const id of e.who) { const T = at(id); spawn({ kind: /fire|cinder/i.test(e.name) ? 'fire' : 'slash', from: A.chest, to: T.chest, at: T.chest, k: T.k, dur: 380 }) }
        await wait(fast ? 120 : 420)
      } else if (e.t === 'lair') {
        feel('fire')
        if (!fast) { spawn({ kind: 'area', cells: e.cells.map((c) => v.tile(c)), color: '#ff5a1a', dur: 1000 }); await wait(420) }
        if (e.id && sh.units[e.id]) pop(e.id, e.name, 'spell')
        await wait(fast ? 80 : 200)
      } else if (e.t === 'web') {
        const A = at(e.id), T = at(e.target)
        feel('web')
        if (!fast) await spawn({ kind: 'web', from: A.chest, to: T.chest, dur: 420 })
        if (!e.saved) show(e.target, { restrained: { hp: 5 } })
        pop(e.target, e.saved ? 'Dodged' : 'Webbed!', e.saved ? 'miss' : 'hit')
        await wait(fast ? 150 : 380)
      } else if (e.t === 'break') {
        if (e.freed) show(e.target, { restrained: null })
        pop(e.target, e.freed ? 'Free!' : e.hit ? 'The web holds' : 'Missed the web', e.freed ? 'heal' : 'miss')
        await wait(fast ? 150 : 380)
      } else if (e.t === 'cond' || e.t === 'prone' || e.t === 'exposed' || e.t === 'drained' || e.t === 'fortitude' || e.t === 'rampage' || e.t === 'stand' || e.t === 'paralyzed' || e.t === 'recharge' || e.t === 'unparalyzed') {
        const words = { prone: 'Prone!', exposed: 'Exposed', drained: `Max HP −${e.amount}`, fortitude: 'Won\'t stay down!', rampage: 'Rampage!', stand: 'Stands up', paralyzed: 'Paralyzed', recharge: `${e.what} ready`, unparalyzed: 'Can move again' }
        if (e.t === 'cond' && !e.saved) show(e.id, { [e.cond]: e.cond === 'stunned' ? { by: e.by } : true })
        if (e.t === 'cond' && !e.saved && e.cond === 'stunned' && !fast) { const T = at(e.id); spawn({ kind: 'stars', at: { x: T.foot.x, y: T.foot.y - 56 * T.k }, k: T.k, dur: 800 }) }
        if (e.t === 'prone') show(e.id, { prone: true })
        if (e.t === 'stand') show(e.id, { prone: false })
        if (e.t === 'unparalyzed') show(e.id, { paralyzed: false })
        if (e.t === 'fortitude') show(e.id, { hp: 1 })
        if (e.t === 'drained') show(e.id, { maxHp: Math.max(1, sh.units[e.id].maxHp - e.amount) })
        pop(e.id, e.t === 'cond' ? (e.saved ? 'Resisted' : `${e.cond[0].toUpperCase()}${e.cond.slice(1)}!`) : words[e.t], ['prone', 'paralyzed', 'drained', 'rampage'].includes(e.t) || (e.t === 'cond' && !e.saved) ? 'hit' : 'spell')
        if (e.t === 'prone' && !fast) { const T = at(e.id); spawn({ kind: 'dust', at: T.foot, k: T.k, dur: 420 }) }
        feel(e.t === 'prone' ? 'thud' : e.t === 'cond' && !e.saved ? 'zap' : e.t === 'fortitude' || e.t === 'rampage' ? 'roar' : e.t === 'recharge' ? 'spell' : null)
        await wait(fast ? 100 : 320)
      } else if (e.t === 'surge' || e.t === 'rage' || e.t === 'smite-ready') {
        const A = at(e.id)
        if (!fast) spawn({ kind: 'glow', at: A.foot, k: A.k, color: e.t === 'rage' ? '#e0533f' : e.t === 'surge' ? '#f2c94c' : '#fff1a8', dur: 520 })
        feel(e.t === 'rage' ? 'roar' : 'chime')
        pop(e.id, e.t === 'surge' ? 'Action Surge!' : e.t === 'rage' ? 'RAGE!' : e.on ? 'Smite ready' : 'Smite off', e.t === 'rage' ? 'hit' : 'spell')
        await wait(fast ? 100 : 380)
      } else if (e.t === 'reaction') {
        const T = at(e.id)
        feel(e.kind === 'shield' ? 'chime' : 'swing')
        if (!fast) spawn({ kind: e.kind === 'shield' ? 'shield' : e.kind === 'deflect' ? 'deflect' : 'afterimage', at: T.foot, k: T.k, dur: 620 })
        if (e.kind === 'shield') show(e.id, { shielded: true, reaction: false }); else show(e.id, { reaction: false })
        pop(e.id, e.kind === 'shield' ? 'Shield! +5 AC' : e.kind === 'uncanny' ? 'Uncanny Dodge' : `Deflect −${e.cut}`, 'spell')
        await wait(fast ? 120 : 420)
      } else if (e.t === 'jump') {
        // a hop: the token lifts along an arc while it moves across
        const from = e.from, to = e.to, u0 = sh.units[e.id]
        const sx = midOf(u0, to).x - midOf(u0, from).x
        if (Math.abs(sx) > 1) flag(e.id, { face: sx > 0 ? 1 : -1 })
        feel('swing')
        if (!fast) { flag(e.id, { hop: true }); await wait(120) }
        show(e.id, { pos: to })
        if (!fast) { await wait(260); flag(e.id, { hop: false }); const T = at(e.id); spawn({ kind: 'dust', at: T.foot, k: T.k * 0.8, dur: 380 }) }
        pop(e.id, `Jump ${e.ft} ft`, 'spell')
        await wait(fast ? 80 : 200)
      } else if (e.t === 'fall') {
        const T = at(e.id)
        feel('thud'); if (!fast) spawn({ kind: 'dust', at: T.foot, k: T.k * 1.3, dur: 520 })
        show(e.id, { hp: Math.max(0, sh.units[e.id].hp - e.damage), prone: true }); flag(e.id, { hurt: true }); setTimeout(() => mounted.current && flag(e.id, { hurt: false }), 380)
        pop(e.id, `Fall −${e.damage}`, 'hit')
        await wait(fast ? 150 : 460)
      } else if (e.t === 'flurry' || e.t === 'stun-ready' || e.t === 'patient' || e.t === 'step' || e.t === 'dodge' || e.t === 'reckless' || e.t === 'aim' || e.t === 'innate' || e.t === 'font' || e.t === 'shift' || e.t === 'meta') {
        const A = at(e.id)
        const fx2 = { flurry: 'fist', 'stun-ready': 'stars', patient: 'afterimage', step: 'speed', dodge: 'afterimage', reckless: 'glow', aim: 'glow', innate: 'glow', font: 'glow', shift: 'speed', meta: 'glow' }[e.t]
        if (!fast) spawn({ kind: fx2, at: A.foot, k: A.k, dir: (anim[e.id]?.face || 1), color: e.t === 'reckless' ? '#e0533f' : e.t === 'aim' ? '#f2c94c' : '#c3a6f7', dur: 520 })
        const words = { flurry: 'Flurry!', 'stun-ready': e.on ? 'Stun ready' : 'Stun off', patient: e.focus ? 'Disengage + Dodge' : 'Disengage', step: e.focus ? 'Wind step!' : 'Dash!', dodge: 'Dodge', reckless: 'Reckless!', aim: 'Steady Aim', innate: 'Innate Sorcery', font: `+Level ${e.level} slot`, shift: 'Tactical Shift', meta: e.roll ? 'Seeking!' : 'Metamagic' }
        if (e.t === 'dodge' || (e.t === 'patient' && e.focus)) show(e.id, { dodging: true })
        if (e.t === 'reckless') show(e.id, { reckless: true })
        feel(e.t === 'reckless' ? 'roar' : e.t === 'flurry' ? 'swing' : 'chime')
        pop(e.id, words[e.t], 'spell')
        await wait(fast ? 100 : 340)
      } else if (e.t === 'inspire' || e.t === 'inspired') {
        const T = at(e.t === 'inspire' ? e.target : e.id)
        feel('chime')
        if (!fast) { if (e.t === 'inspire') await spawn({ kind: 'missile', from: at(e.id).chest, to: T.chest, dur: 380 }); spawn({ kind: 'notes', at: T.foot, k: T.k, dur: 900 }) }
        if (e.t === 'inspire') show(e.target, { inspired: e.die }); else show(e.id, { inspired: 0 })
        pop(e.t === 'inspire' ? e.target : e.id, e.t === 'inspire' ? `d${e.die} Inspired` : `+${e.roll} Inspiration`, 'spell')
        await wait(fast ? 120 : 480)
      } else if (e.t === 'turn-undead') {
        const A = at(e.id)
        feel('spell'); if (!fast) spawn({ kind: 'sunburst', at: A.foot, k: A.k * 2.2, dur: 900 })
        pop(e.id, 'Turn Undead!', 'spell')
        await wait(fast ? 120 : 520)
      } else if (e.t === 'stunned-turn' || e.t === 'unstunned' || e.t === 'unturned' || e.t === 'grappled' || e.t === 'ungrappled' || e.t === 'escape' || e.t === 'dragged' || e.t === 'temp') {
        const T = at(e.id)
        if (e.t === 'grappled') { feel('thud'); if (!fast) spawn({ kind: 'grab', at: T.foot, k: T.k, dur: 520 }); show(e.id, { grappled: { by: e.by } }) }
        if (e.t === 'ungrappled' || (e.t === 'escape' && e.ok)) show(e.id, { grappled: null })
        if (e.t === 'unstunned') show(e.id, { stunned: null })
        if (e.t === 'unturned') show(e.id, { turned: null })
        if (e.t === 'dragged') show(e.id, { pos: e.to })
        if (e.t === 'stunned-turn' && !fast) spawn({ kind: 'stars', at: { x: T.foot.x, y: T.foot.y - 56 * T.k }, k: T.k, dur: 700 })
        const words = { 'stunned-turn': 'Stunned', unstunned: 'Not stunned', unturned: 'Stops fleeing', grappled: 'Grappled!', ungrappled: 'Free', escape: e.ok ? 'Broke free!' : 'Still held', dragged: 'Dragged', temp: `Temp −${e.soak}` }
        pop(e.id, words[e.t], ['grappled', 'stunned-turn'].includes(e.t) ? 'hit' : 'spell')
        await wait(fast ? 80 : 300)
      } else if (e.t === 'hidden' || e.t === 'seen') {
        const T = at(e.id)
        if (!fast) spawn({ kind: e.t === 'hidden' ? 'puff' : 'alert', at: e.t === 'hidden' ? T.foot : { x: T.foot.x, y: T.foot.y - 58 * T.k }, k: T.k * 0.8, dur: 520 })
        if (e.t === 'hidden' && e.ok) show(e.id, { hidden: { total: e.total } }); if (e.t === 'seen') show(e.id, { hidden: null })
        pop(e.id, e.t === 'seen' ? 'Spotted!' : e.ok ? `Hidden (${e.total})` : `Seen (${e.total})`, e.t === 'seen' || !e.ok ? 'miss' : 'spell')
        await wait(fast ? 100 : 380)
      } else if (e.t === 'zone' || e.t === 'zone-end') {
        const A = at(e.id)
        feel('spell'); if (!fast && e.t === 'zone') spawn({ kind: 'glow', at: A.foot, k: A.k, color: '#cfe8ff', dur: 480 })
        if (e.t === 'zone') pop(e.id, e.name, 'spell')
        await wait(fast ? 80 : 320)
      } else if (['spikes', 'smite-ready', 'smite-hit', 'haste-end', 'lethargy', 'dispelled', 'returns'].includes(e.t)) {
        const T = at(e.id)
        if (e.t === 'spikes') { flag(e.id, { hurt: true }); setTimeout(() => mounted.current && flag(e.id, { hurt: false }), 300); show(e.id, { hp: Math.max(0, sh.units[e.id].hp - e.damage) }); feel('hit') }
        if (e.t === 'returns') show(e.id, { gone: false, pos: e.to })
        if (e.t === 'smite-hit' && !fast) spawn({ kind: 'sunburst', at: at(e.target).foot, k: at(e.target).k, dur: 600 })
        const words = { spikes: `−${e.damage} spikes`, 'smite-ready': e.name, 'smite-hit': e.name, 'haste-end': 'Haste ends', lethargy: 'Sluggish', dispelled: 'Dispelled', returns: 'Back!' }
        pop(e.id, words[e.t], e.t === 'spikes' || e.t === 'lethargy' ? 'hit' : 'spell')
        await wait(fast ? 80 : 300)
      } else if (e.t === 'teleport') {
        const A = at(e.id)
        feel('spell'); if (!fast) { spawn({ kind: 'puff', at: A.foot, k: A.k, dur: 560 }); await wait(200) }
        show(e.id, { pos: e.to })
        if (!fast) { const B = at(e.id); spawn({ kind: 'puff', at: B.foot, k: B.k, dur: 560 }) }
        pop(e.id, e.name, 'spell')
        await wait(fast ? 120 : 420)
      } else if (['cond-on', 'cond-off', 'buff', 'buff-end', 'image', 'deathward', 'incap-turn', 'resist'].includes(e.t)) {
        const T = at(e.id)
        const words = { 'cond-on': e.name, 'cond-off': `No longer ${e.name}`, buff: e.name, 'buff-end': `${e.name} ends`, image: 'Mirror image!', deathward: 'Death Ward!', 'incap-turn': e.cond === 'unconscious' ? 'Asleep' : 'Incapacitated', resist: 'Resisted' }
        if (e.t === 'cond-on') { feel('zap'); show(e.id, { [e.cond]: e.cond === 'charmed' || e.cond === 'frightened' ? { by: e.by } : e.cond === 'restrained' ? { spell: e.spell } : true }) }
        if (e.t === 'cond-off') show(e.id, { [e.cond]: e.cond === 'charmed' || e.cond === 'frightened' || e.cond === 'restrained' ? null : false })
        if (e.t === 'buff') { feel('spell'); if (!fast) spawn({ kind: 'glow', at: T.foot, k: T.k, color: '#9fd8ff', dur: 520 }) }
        if (e.t === 'image' && !fast) spawn({ kind: 'afterimage', at: T.foot, k: T.k, dur: 520 })
        pop(e.id, words[e.t], e.t === 'cond-on' || e.t === 'incap-turn' ? 'hit' : e.t === 'buff-end' || e.t === 'cond-off' ? 'miss' : 'spell')
        await wait(fast ? 80 : 300)
      } else if (e.t === 'shape') {
        const T = at(e.id)
        feel('roar'); if (!fast) { spawn({ kind: 'puff', at: T.foot, k: T.k * 1.2, dur: 640 }); await wait(220) }
        show(e.id, { look: { ...(sh.units[e.id].look || {}), kind: e.form || undefined }, shape: e.form ? { form: e.form } : null })
        pop(e.id, e.form ? e.name : 'Back to self', 'spell')
        await wait(fast ? 120 : 460)
      } else if (e.t === 'auto') {
        const A = at(e.id), T = at(e.target)
        if (!fast) { for (let d = 0; d < 3; d++) { spawn({ kind: 'missile', from: { x: A.chest.x + (d - 1) * 6, y: A.chest.y - 4 }, to: T.chest, dur: 380 + d * 60 }) } await wait(460); spawn({ kind: 'impact', at: T.chest, k: T.k, color: '#c3a6f7', dur: 360 }) }
        flag(e.target, { hurt: true }); setTimeout(() => mounted.current && flag(e.target, { hurt: false }), 380)
        show(e.target, { hp: Math.max(0, sh.units[e.target].hp - e.damage) })
        pop(e.target, `−${e.damage}`, 'hit')
        await wait(fast ? 200 : 420)
      } else if (e.t === 'marked') {
        const T = at(e.target)
        if (!fast) spawn({ kind: 'glow', at: T.foot, k: T.k, color: '#7fd36b', dur: 600 })
        pop(e.target, 'Marked', 'spell')
        await wait(fast ? 100 : 380)
      } else if (e.t === 'turn') {
        await wait(fast ? 0 : 140)
      }
    }
  }
  /** Queue an action's events; resolves when they have played. */
  const enqueue = (events, state) => new Promise((done) => {
    queue.current.push({ events, state, done })
    if (playing.current) return
    playing.current = true; setBusy(true)
    ;(async () => {
      while (queue.current.length && mounted.current) {
        const item = queue.current.shift()
        try { await play(item.events, item.state) } catch { /* a drawing hiccup never stops the game */ }
        viewRef.current = item.state
        if (mounted.current) setView(item.state)
        item.done()
      }
      playing.current = false
      if (mounted.current) setBusy(false)
    })()
  })

  /** A DM's change: applied at once, shown like any other event; only between turns of the monsters. */
  const doDm = (op, close) => {
    if (busy || (isAI(cur) && !cur.dm)) { setMsg('Wait until the monsters finish their turn'); return }
    if (live) { live.send({ t: 'dm', op }); setMsg(null); if (close) setDmCard(null); return }
    try { const r = dmEdit(s, op); setS(r.state); enqueue(r.events, r.state); setMsg(null); if (close) setDmCard(null) } catch (e) { setMsg(e.message) }
  }
  // the room's messages: events to animate, a reaction to answer, a fresh state after reconnecting
  const onLive = useRef(null)
  onLive.current = (m) => {
    if (m.t === 'events') { setS(m.state); enqueue(m.events, m.state) }
    else if (m.t === 'welcome') { setS(m.state); viewRef.current = m.state; setView(m.state) }
    else if (m.t === 'ask') setAsk({ ask: m.ask, res: (yes) => { live.send({ t: 'answer', key: m.ask.key, yes }); live.send({ t: 'prefs', react: reactPrefs() }) } })
    else if (m.t === 'waiting') { if (!mine?.(s.units[m.id])) setMsg(`Waiting for ${s.units[m.id]?.name || 'a hero'} to react…`) }
    else if (m.t === 'error') setMsg(m.error)
  }
  useEffect(() => (live ? live.listen((m) => onLive.current(m)) : undefined), [!!live])
  const askUser = (q) => new Promise((res) => setAsk({ ask: q, res }))
  const applyAsking = async (st, intent) => {
    let react = {}
    for (let k = 0; k < 8; k++) {
      const r = apply(withPrefs(st), { ...intent, react })
      if (!r.ask) return r
      react = { ...react, [r.ask.key]: await askUser(r.ask) }
    }
    return apply(st, intent)
  }
  const act = async (intent) => {
    try {
      if (intent.t === 'cast' && meta.length) { intent = { ...intent, meta }; setMeta([]) }
      if (intent.t === 'cast' && !intent.slot && castAt?.id === intent.spell) intent = { ...intent, slot: castAt.level }
      if (intent.t === 'cast' && !intent.form && castForm?.id === intent.spell) intent = { ...intent, form: castForm.form }
      if (intent.t === 'cast') { setCastAt(null); setCastForm(null) }
      if (live) { if (!live.send({ t: 'intent', intent: { ...intent, id: cur.id } })) setMsg('Reconnecting…'); setPreview(null); return null }
      const r = await applyAsking(s, { ...intent, id: cur.id })
      record(r.state)
      setS(r.state)
      enqueue(r.events, r.state)
      setPreview(null); setMsg(null)
      return r
    } catch (e) { setMsg(e.message); return null }
  }

  // monsters' and helpers' turns play by themselves, an action at a time, each one shown before the next
  const turnKey = `${s.round}:${s.turn}:${!!s.over}`
  useEffect(() => {
    if (live || s.over || !isAI(current(s))) return
    let stop = false
    ;(async () => {
      if (current(s).side === 'enemy') showTip('enemy')
      let st = s
      for (let i = 0; i < 14 && !stop; i++) {
        await wait(reduced() ? 120 : 260)
        if (stop) return
        const intent = nextIntent(st)
        let r
        try { r = await applyAsking(st, intent) } catch { r = apply(st, { t: 'end', id: current(st).id }) }
        if (stop) return
        st = r.state
        record(st)
        setS(st)
        await enqueue(r.events, st)
        if (intent.t === 'end' || st.over) break
      }
    })()
    return () => { stop = true }
  }, [turnKey])
  // a new turn: back to moving
  useEffect(() => { setMode('move'); setPreview(null); setAimAt(null); setPicks([]); setMoreOpen(false); setExplain(null); setClsPick(null); setMeta([]); setCastAt(null); setSpellsOpen(false); setTurnAt(Date.now()) }, [turnKey])
  useEffect(() => { if (!live) return; const i = setInterval(() => setTick((n) => n + 1), 1000); return () => clearInterval(i) }, [!!live])
  useEffect(() => { setPicks([]); setExplain(null) }, [mode])
  useEffect(() => { if (!explain) return; const t = setTimeout(() => setExplain(null), 4000); return () => clearTimeout(t) }, [explain])
  // the end screen waits until the last blow has landed and its numbers have floated away
  useEffect(() => {
    if (!view.over || busy) return
    const t = setTimeout(() => setShowOver(true), reduced() ? 250 : 1100)
    return () => clearTimeout(t)
  }, [view.over, busy])

  const reach = useMemo(() => (myTurn && mode === 'move' ? moves(s, cur.id) : new Map()), [s, mode, myTurn])
  const attack = mode !== 'move' && !mode.startsWith('spell:') ? me.attacks.find((a) => a.id === mode) : null
  const spell0 = mode.startsWith('spell:') ? (me.spells || []).find((x) => `spell:${x.id}` === mode) : null
  const spell = spell0 && castAt?.id === spell0.id ? upcast(spell0, castAt.level) : spell0
  const targets = useMemo(() => {
    if (!myTurn) return []
    if (attack) return Object.values(s.units).filter((t) => canAttack(s, cur, attack, t).ok).map((t) => t.id)
    if (spell) return spellTargets(s, cur, spell)
    if (mode === 'potion') return Object.values(s.units).filter((f) => f.side === cur.side && !f.gone && (f.id === cur.id || gap(s, cur, f) <= 1)).map((f) => f.id)
    return []
  }, [s, mode, myTurn])
  const cls = mode.startsWith('cls:') && clsPick ? clsPick.x : null
  const clsTargets = useMemo(() => {
    if (!myTurn || !cls) return []
    const all = Object.values(s.units).filter((x) => alive(x) && !x.gone)
    if (cls.aim === 'foe') { const a = cur.attacks.find((x) => x.unarmed) || cur.attacks.find((x) => x.melee); return all.filter((x) => x.side !== cur.side && a && canAttack(s, cur, a, x).ok).map((x) => x.id) }
    if (cls.aim === 'foe-range') return all.filter((x) => x.side !== cur.side && gap(s, cur, x) * FT <= cls.range).map((x) => x.id)
    if (cls.aim === 'adjacent-foe') return all.filter((x) => x.side !== cur.side && gap(s, cur, x) === 1).map((x) => x.id)
    if (cls.aim === 'friend-far') return all.filter((x) => x.side === cur.side && x.id !== cur.id && gap(s, cur, x) <= 12).map((x) => x.id)
    if (cls.aim === 'friend-touch') return Object.values(s.units).filter((x) => x.side === cur.side && !x.gone && (x.id === cur.id || gap(s, cur, x) <= 1)).map((x) => x.id)
    if (cls.aim === 'any') return all.filter((x) => gap(s, cur, x) <= 6).map((x) => x.id)
    return []
  }, [s, mode, clsPick, myTurn])
  const jumpCells = useMemo(() => {
    if (!myTurn || cls?.aim !== 'square') return []
    const out = []
    for (let y = 0; y < s.board.h; y++) for (let x = 0; x < s.board.w; x++) { const c2 = { x, y }; if (same(c2, cur.pos) || distance(s.board, cur.pos, c2) * 5 > (cls.range || 0)) continue; try { apply(s, { t: 'jump', id: cur.id, to: c2 }); out.push(c2) } catch { /* not a landing spot */ } }
    return out
  }, [s, mode, clsPick, myTurn])
  /** Pick a class feature or basic action from the bar: options first, then aim (or do it at once). */
  const pickCls = (x, patch = null) => {
    if (!myTurn) return
    if (!x.ok) { setMsg(x.why); return }
    if (x.options && !patch) { setOptFor(x); return }
    const full = { ...x.intent, ...(patch || {}) }
    if (x.aim === 'none') { act(full); setMode('move'); setClsPick(null); return }
    if (mode === `cls:${x.id}` && !patch) { setMode('move'); setClsPick(null); return }
    setClsPick({ x, patch: full }); setMode(`cls:${x.id}`); setPreview(null); setPicks([])
  }
  const previewPath = useMemo(() => (preview && myTurn ? path(s.board, cur.pos, preview, { blocked: blockers(s, cur).blocked, maxCost: cur.ft }) : null), [preview, s])

  const tapCell = (cell) => {
    setMoreOpen(false)
    if (dmMove) { doDm({ op: 'move', id: dmMove, to: cell }); setDmMove(null); return }
    if (myTurn && cls?.aim === 'square') { if (jumpCells.some((j) => same(j, cell))) { act({ ...clsPick.patch, to: cell }); setMode('move'); setClsPick(null) } else setMsg('Pick a lit square to land on'); return }
    // an area spell: the first tap shows the template, a second tap on the same spot casts it
    if (myTurn && aimsSquare(spell)) { if (aimAt && same(aimAt, cell)) { act({ t: 'cast', spell: spell.id, at: cell }); setAimAt(null); setMode('move') } else setAimAt(cell); return }
    const walk = myTurn && mode === 'move' && reach.has(key(cell)) && !same(cell, cur.pos)
    setTerrainAt(walk ? null : cell)
    if (walk) {
      if (preview && same(preview, cell)) act({ t: 'move', to: cell })
      else setPreview(cell)
    }
  }
  const tapUnit = async (u) => {
    setMoreOpen(false)
    if (dmOn) { setDmCard(u.id); return }
    if (myTurn && aimsSquare(spell)) { tapCell(u.pos); return }
    if (myTurn && mode === 'potion' && targets.includes(u.id)) { act({ t: 'potion', target: u.id }); setMode('move'); return }
    if (myTurn && cls && clsTargets.includes(u.id)) {
      if ((cls.shots || 1) > 1) {
        const next = [...picks, u.id]
        if (next.length >= cls.shots) { act({ ...clsPick.patch, target: next[0], targets: next }); setPicks([]); setMode('move'); setClsPick(null) } else setPicks(next)
      } else { act({ ...clsPick.patch, target: u.id }); setMode('move'); setClsPick(null) }
      return
    }
    if (myTurn && (attack || spell) && targets.includes(u.id)) {
      if (attack) await doAttack(u)
      else if (shotsOf(spell) > 1) {
        // Magic Missile's darts / Eldritch Blast's beams: one tap per shot (the same creature or different ones)
        const next = [...picks, u.id]
        if (next.length >= shotsOf(spell)) { act({ t: 'cast', spell: spell.id, target: next[0], targets: next }); setPicks([]); setMode('move') } else setPicks(next)
      } else { act({ t: 'cast', spell: spell.id, target: u.id }); setMode('move') }
      return
    }
    setInfo(u.id)
  }
  const doAttack = async (t) => {
    const intent = { t: 'attack', target: t.id, attack: attack.id, id: cur.id, bonus: bonusFist(attack) || undefined }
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
    const r = await act({ ...intent, faces })
    setMode(live ? attack.id : r && r.state.units[cur.id].attacksLeft > 0 && !r.state.over ? attack.id : 'move')
  }

  // ---- drawing ----
  const V = view
  const curV = current(V)
  const cells = []
  for (let y = 0; y < s.board.h; y++) for (let x = 0; x < s.board.w; x++) cells.push({ x, y })
  const pathKeys = new Set((previewPath || []).map(key))
  const oaRisk = previewPath && myTurn ? opportunityRisk(s, cur, previewPath) : []
  const stars = s.over ? c.stars(s) : 0
  const canBonusMove = me.cunning
  const order = V.order.map((id) => V.units[id]).filter((u) => !u.gone)
  const meV = V.units[me.id]
  const moveBtnOff = !myTurn || !(canBonusMove ? cur.bonus || cur.action : cur.action)
  const gapOf = (a, b) => gap(s, a, b)
  // a swing: the action (Extra Attack: more in it), or a monk's bonus Unarmed Strike
  const bonusFist = (a) => !!(a.unarmed && cur.martial && cur.bonus && !cur.action && !(cur.attacksLeft > 0))
  const canSwing = (a) => cur.action || cur.attacksLeft > 0 || cur.extraAttack > 0 || bonusFist(a)
  const swingLabel = (a) => (myTurn && cur.attacksLeft > 0 ? ` (${(cur.perAction || 1) - cur.attacksLeft + 1}/${cur.perAction})` : myTurn && bonusFist(a) ? ' (bonus)' : '')
  // nothing useful left this turn: End turn lights up
  const bonusLeft = cur.bonus && (canBonusMove || (me.spells || []).some((sp) => sp.time === 'bonus' && (!sp.level || hasSlot(me, sp.level))) || (me.heals || []).some((h) => h.kind === 'bonus' && h.uses > 0))
  const turnSpent = myTurn && !cur.action && !(cur.attacksLeft > 0) && !bonusLeft && reach.size <= 1
  const unitsShown = Object.values(V.units).filter((u) => !u.gone || u.sealed)
  const up = (u) => alive(u) || !!u.sealed
  const ringed = new Set([...targets, ...clsTargets])
  const lvl = (cell) => level(s.board, cell)

  // one cell: its cliff faces, its top, what lies on it, the light when you can walk there
  const drawCell = (cell, xray) => {
    const k = key(cell), kind = kindOf(s.board, cell, bridge)
    const lit = !xray && reach.has(k) && !same(cell, cur.pos)
    const T = v.tile(cell), z = lvl(cell), roof = s.board.built && z > 0 && kind !== 'stairs'
    const inB = (c2) => c2.x >= 0 && c2.y >= 0 && c2.x < s.board.w && c2.y < s.board.h
    const up = v.nb(cell, 0, -1), down = v.nb(cell, 0, 1)
    const north = inB(up) ? kindOf(s.board, up, bridge) : 'grass'
    const body = (
      <>
        {v.faces(cell).map((f, i) => <polygon key={i} className={`cliff${f.front ? ' front' : ''}${f.edge && z <= 0 ? ' slab' : ''}${s.board.built && z > 0 ? ' wall' : ''}`} points={pts(f.p)} />)}
        <polygon className="ground-cell" points={pts(T)} fill={roof ? (z >= 3 ? '#8a6a48' : '#9a7650') : groundFill(kind, cell, s.board.theme)} />
        {z > 0 && <polygon className="raised" points={pts(T)} style={{ opacity: Math.min(0.24, z * 0.08) }} />}
        <g className={`marks${s.board.theme === 'lair' ? ' lava' : ''}`}><GroundMarks v={v} c={cell} kind={roof ? 'bridge' : cave && (kind === 'grass' || kind === 'tree') ? 'stone' : kind} north={north} across={kind === 'bridge' && (isWater(s.board, up) || isWater(s.board, down))} /></g>
      </>
    )
    if (xray) return <g key={`x${k}`}>{body}</g>
    return (
      <g key={k} className={`cell ${kind}${lit ? ' lit' : ''}${pathKeys.has(k) ? ' on-path' : ''}${preview && same(preview, cell) ? ' chosen' : ''}`}
        data-cell={k} onClick={() => tapCell(cell)} {...(lit ? { role: 'button', tabIndex: 0, 'aria-label': `Move to ${where(cell)}, ${reach.get(k)} ft${z ? `, level ${z}` : ''}`, onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tapCell(cell) } } } : {})}>
        {body}
        {lit && <polygon className="lit-fill" points={pts(T)} />}
        {pathKeys.has(k) && (() => { const m = v.mid(cell); return <circle className="step-dot" cx={m.x} cy={m.y} r={2.6 * v.scale(cell)} /> })()}
        {terrainAt && same(terrainAt, cell) && <polygon className="probe" points={pts(T)} />}
      </g>
    )
  }
  // the things standing on a cell: a tree, a log, brambles, bridge rails
  const cave = ['cave', 'crypt', 'lair'].includes(s.board.theme) // stone floors: rocks for trees, rubble or webs for brambles
  const drawProps = (cell, pre = '') => {
    const k = key(cell), kind = kindOf(s.board, cell, bridge), m = v.mid(cell), sc = v.scale(cell)
    const out = []
    const at = (node, n) => out.push(<g key={`${pre}${k}:${n}`} className="prop" transform={`translate(${m.x.toFixed(1)} ${m.y.toFixed(1)}) scale(${sc.toFixed(3)})`}>{node}</g>)
    if (isCover(s.board, cell)) at(<Prop kind={(s.board.barrels || []).includes(key(cell)) ? 'barrel' : s.board.built ? 'crate' : 'log'} c={cell} />, (s.board.barrels || []).includes(key(cell)) ? 'barrel' : 'log')
    if (isDoor(s.board, cell)) at(<Prop kind={isClosedDoor(s.board, cell) ? 'door' : 'door-open'} c={cell} />, `door${isClosedDoor(s.board, cell) ? 'c' : 'o'}`)
    if (kind === 'tree') at(<Prop kind={cave ? 'rock' : 'tree'} c={cell} />, 'tree')
    if (kind === 'brambles') at(<Prop kind={cave ? 'webfloor' : 'brambles'} c={cell} />, 'bramble')
    if (kind === 'bridge' && !v.hex) {
      const T = v.tile(cell), rails = []
      const w = (dx, dy) => isWater(s.board, v.nb(cell, dx, dy))
      if (w(0, -1) || w(0, 1)) { if (w(0, -1)) rails.push({ a: T[0], b: T[1] }); if (w(0, 1)) rails.push({ a: T[3], b: T[2] }) }
      else { if (w(-1, 0)) rails.push({ a: T[0], b: T[3] }); if (w(1, 0)) rails.push({ a: T[1], b: T[2] }) }
      if (rails.length) out.push(<g key={`${pre}${k}:rail`} className="prop"><Prop kind="rail" c={cell} rails={rails} /></g>)
    }
    return out
  }
  // the ground, row by row from the far edge: lower cells first in a row, then the things standing in that row
  const big = isBig(s.board, typeof window === 'undefined' ? 390 : window.innerWidth)
  const miniFill = (c) => isWall(s.board, c) ? '#2a2622' : isWater(s.board, c) ? (s.board.theme === 'lair' ? '#d0552a' : '#3d6f9a') : isCover(s.board, c) ? '#6b5a44' : isDifficult(s.board, c) ? '#7a6a3a' : level(s.board, c) > 0 ? '#8fa05a' : s.board.theme === 'cave' ? '#6b6560' : s.board.theme === 'crypt' ? '#55525a' : s.board.theme === 'lair' ? '#5a3a30' : '#5d7a3e'
  const miniMap = big ? {
    cells: Array.from({ length: s.board.w * s.board.h }, (_, i) => { const c = { x: i % s.board.w, y: Math.floor(i / s.board.w) }; return { c, fill: miniFill(c) } }),
    dots: Object.values(V.units).filter((u) => alive(u) && u.pos).map((u) => ({ id: u.id, side: u.side, ...midOf(u) })),
  } : null
  const ground = []
  const shownRows = new Map()
  for (const cell of cells) { const y = v.shown(cell).y; if (!shownRows.has(y)) shownRows.set(y, []); shownRows.get(y).push(cell) }
  for (const y of [...shownRows.keys()].sort((a, b) => a - b)) {
    const row = shownRows.get(y).sort((a, b) => lvl(a) - lvl(b) || v.shown(a).x - v.shown(b).x)
    for (const cell of row) ground.push(drawCell(cell))
    for (const cell of row) ground.push(...drawProps(cell))
  }
  // x-ray: trees, logs and raised ground nearer than a creature that would hide it, drawn again see-through
  const xray = new Map()
  for (const u of unitsShown) {
    if (!alive(u)) continue
    const ul = lvl(u.pos)
    for (const cell of cells) {
      const d = v.shown(cell), du = { x: v.shown(u.pos).x, y: nearOf(u) } // nearer on screen, and close to it across
      if (d.y <= du.y || d.y > du.y + 3 || Math.abs(d.x - du.x) > (u.size || 1)) continue
      const tall = isWall(s.board, cell) || lvl(cell) > ul || (isCover(s.board, cell) && d.y === du.y + 1)
      if (tall) xray.set(key(cell), cell)
    }
  }
  const xrayCells = [...xray.values()].sort((a, b) => v.shown(a).y - v.shown(b).y || lvl(a) - lvl(b) || v.shown(a).x - v.shown(b).x)
  const depth = (u) => (anim[u.id]?.walkY ?? nearOf(u))
  const tokens = unitsShown.sort((a, b) => depth(a) - depth(b) || (alive(a) ? 1 : 0) - (alive(b) ? 1 : 0) || a.id.localeCompare(b.id)).map((u) => {
    const m = midOf(u), sc = scaleOf(u), an = anim[u.id] || {}
    const isTarget = ringed.has(u.id)
    const label = `${u.name}${!isAI(u) ? ' (hero)' : u.ai ? ' (helper)' : ''}, ${u.hp} of ${u.maxHp} HP, AC ${u.ac}${lvl(u.pos) ? `, on level ${lvl(u.pos)}` : ''}${u.prone ? ', prone' : ''}${u.dying ? (u.dying.stable ? ', unconscious and stable' : `, dying: ${u.dying.ok || 0} saves, ${u.dying.fail || 0} failures`) : u.dead ? ', dead' : ''}${u.paralyzed ? ', paralyzed' : ''}${u.blinded ? ', blinded' : ''}${u.poisoned ? ', poisoned' : ''}${u.charmed ? ', charmed' : ''}${u.frightened ? ', frightened' : ''}${u.incap ? ', incapacitated' : ''}${u.unconscious ? ', unconscious' : ''}${u.outlined ? ', outlined' : ''}${u.invisible ? ', invisible' : ''}${u.restrained ? ', caught in a web' : ''}${u.sealed ? ', sealed in a sphere of force' : ''}${V.board.zt && isDark(V.board, u.pos) ? ', in darkness' : ''}${u.blessed ? ', blessed' : ''}${u.marked ? ', lit by Guiding Bolt' : ''}${isTarget ? `, tap to target${(() => { const o = attack ? weaponOdds(s, cur, attack, s.units[u.id]) : spell ? spellOdds(s, cur, spell, s.units[u.id]) : null; return o ? `: ${o.lo} to ${o.hi}${o.word ? `, ${o.word.toLowerCase()} chance` : ''}` : '' })()}` : ''}`
    return (
      <g key={u.id} className={`token ${u.side}${u.ai && u.side === 'hero' ? ' helper' : ''}${up(u) ? '' : ' down'}${an.walk ? ' walking' : ''}${an.hop ? ' jumping' : ''}${u.stunned ? ' stunned' : ''}${u.hidden || u.invisible || u.ethereal ? ' unseen' : ''}${u.levitated ? ' floating' : ''}${an.lunge ? ' lunging' : ''}${u.prone ? ' prone' : ''}${u.paralyzed ? ' paralyzed' : ''}${u.restrained ? ' webbed' : ''}${u.sealed ? ' sealed' : ''}${V.board.zt && isDark(V.board, u.pos) ? ' in-dark' : ''}${an.hurt ? ' hurt' : ''}${an.fade ? ' fading' : ''}${isTarget ? ((spell && spell.aim !== 'foe') || mode === 'potion' || (cls && /friend/.test(cls.aim)) || (cls?.aim === 'any' && u.side === cur.side) ? ' target friend' : ' target') : ''}${u.id === curV.id && !V.over ? ' active' : ''}`}
        style={{ transform: `translate(${m.x.toFixed(1)}px, ${m.y.toFixed(1)}px)` }} onClick={() => tapUnit(s.units[u.id])} role="button" tabIndex={0} aria-label={label}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tapUnit(s.units[u.id]) } }} data-unit={u.id} data-x={u.pos.x} data-y={u.pos.y}>
        <g className="token-scale" style={{ transform: `scale(${sc.toFixed(3)})` }}>
          <ellipse className="token-glow" rx="18" ry="7" />
          <ellipse className="token-hit" rx="17" ry="8" />
          <g className="token-lunge" style={{ transform: an.lunge ? `translate(${an.lunge.x}px, ${an.lunge.y}px)` : 'translate(0px, 0px)' }}>
            <Sprite u={u} facing={an.face || 1} active={u.id === curV.id && !V.over && up(u)} down={!up(u)} weapon={an.weapon} />
            {up(u) && <Conditions u={u} markedBy={Object.values(V.units).find((o) => o.markTarget === u.id && o.conc)?.conc} />}
            {u.restrained && up(u) && <path className="web-over" d="M-14 -34 L14 -6 M14 -34 L-14 -6 M0 -40 V-2 M-16 -20 H16 M-9 -30 Q0 -24 9 -30 M-11 -12 Q0 -18 11 -12" />}
            {u.sealed && <ellipse className="seal-over" cx="0" cy="-20" rx="20" ry="24" />}
            {u.paralyzed && up(u) && <path className="para-over" d="M-12 -44 l4 4 l-3 2 l5 5 M10 -42 l-3 4 l3 2 l-4 5" />}
          </g>
        </g>
      </g>
    )
  })
  const probe = terrainAt && (() => {
    const z = lvl(terrainAt)
    const k0 = isCover(s.board, terrainAt) ? ((s.board.barrels || []).includes(key(terrainAt)) ? 'barrel' : s.board.built ? 'crate' : 'log') : s.board.built && z > 0 && !isStairs(s.board, terrainAt) ? 'roof' : kindOf(s.board, terrainAt, bridge)
    const kind = cave ? ({ tree: 'rock', brambles: 'webs', grass: 'stone', ...(s.board.theme === 'lair' ? { water: 'lava' } : {}) }[k0] || k0) : k0
    const who = unitsShown.find((u) => same(u.pos, terrainAt))
    const zs = (V.zones || []).filter((zz) => zoneCells(V, zz).some((c) => same(c, terrainAt))).map((zz) => ` · ${zz.name}: ${ZONE_WHAT(zz)}`).join('')
    const dk = isDoor(s.board, terrainAt) ? (isClosedDoor(s.board, terrainAt) ? 'door' : 'door-open') : null, nm = placeName(s.board, terrainAt)
    return `${where(terrainAt)}${nm ? ` · ${nm}` : ''} · ${TERRAIN[dk || kind].name}: ${TERRAIN[dk || kind].what}${zs}${z ? ` · ▲ ${z * 5} ft${isStairs(s.board, terrainAt) ? '' : ' (climb +5 ft a level)'}` : ''}${who ? ` · ${who.name}` : ''}`
  })()

  // ---- the action bar: one list, the main actions shown, the rarer ones (and any overflow) behind "More" ----
  // Each entry: { key, rare, on, node }. New actions (reactions, Focus, Inspiration, Shove…) go in this list:
  // rare: true sends one behind More; the bar keeps to 2 rows (4 columns on a phone, End turn takes the rest).
  const tell = (t) => setExplain(t)
  const turnNote = (txt) => { setMsg(txt) }
  const acts = []
  if (cur.restrained && myTurn) acts.push({ key: 'tear', node: (
    <Act key="tear" className="on" info="Tear the web: your action, AC 10" onInfo={tell} aria-disabled={!cur.action} onTap={() => act({ t: 'break' })}>
      <GameIcon id="board.disengage" size={22} /><span>Tear web</span><small>{cur.restrained.hp} HP left</small>
    </Act>) })
  if (myTurn) for (const f of Object.values(s.units).filter((f) => f.side === cur.side && f.id !== cur.id && f.restrained && alive(f) && gapOf(cur, f) <= 1)) acts.push({ key: `web-${f.id}`, node: (
    <Act key={`web-${f.id}`} info={`Free ${f.name}: tear the web (your action)`} onInfo={tell} aria-disabled={!cur.action} onTap={() => act({ t: 'break', target: f.id })}>
      <GameIcon id="board.disengage" size={22} /><span>Free {f.name}</span><small>tear web</small>
    </Act>) })
  for (const a of me.attacks) acts.push({ key: a.id, on: mode === a.id, node: (
    <Act key={a.id} className={mode === a.id ? 'on' : ''} aria-pressed={mode === a.id} aria-disabled={!myTurn || !canSwing(a)} onInfo={tell}
      info={`${a.name}: +${a.toHit} to hit, ${a.damage}${a.type ? ` ${a.type}` : ''}${a.range ? `, ${a.range.normal}/${a.range.long} ft` : ', melee'}${a.ammo != null ? `, ${a.ammo} left` : ''}${a.mastery ? ` · Mastery ${a.mastery[0].toUpperCase() + a.mastery.slice(1)}: ${MASTERY[a.mastery] || ''}` : ''}`}
      onTap={() => { if (!myTurn) return; if (!canSwing(a)) { turnNote('Action used'); return } setMode(mode === a.id ? 'move' : a.id); setPreview(null) }}>
      <GameIcon id={`w.${a.id}`} size={22} /><span>{a.name}{swingLabel(a)}</span>{a.mastery && <i className="mastery-chip" aria-hidden>{a.mastery}</i>}<OddsLine o={bestOdds(s, me, (tg) => weaponOdds(s, me, a, tg), a.damage)} />{a.ammo != null && <i className="act-badge" aria-label={`${a.ammo} left`}>×{a.ammo}</i>}
    </Act>) })
  // the bar shows the spells the board plays; every spell (and the slot to cast it with) is in the Spells sheet
  if ((me.spells || []).length) acts.push({ key: 'spells', on: spellsOpen, node: (
    <Act key="spells" className="spell" info="All your fight spells: what each costs, slots left, cast with a higher slot" onInfo={tell} onTap={() => setSpellsOpen(true)}>
      <GameIcon id="board.spells" size={22} /><span>Spells</span><small>{me.spells.length} · {Object.values(cur.slotsBy || me.slotsBy || {}).reduce((a, b) => a + b, 0)} slots</small>
    </Act>) })
  // the first six the board plays (cantrips first); every spell is in the Spells sheet
  for (const sp of (me.spells || []).filter((x) => x.kind !== 'dm' && x.time !== 'reaction').slice(0, 6)) {
    const again = sp.again && cur.conc === sp.id // cast again while concentrating: that part of the turn, no slot
    const part = again ? (sp.again === 'bonus' ? cur.bonus : cur.action) : sp.time === 'bonus' ? cur.bonus : cur.action
    const off = !myTurn || !part || (!again && sp.level > 0 && !hasSlot(me, sp.level))
    const on = mode === `spell:${sp.id}`
    const what = sp.kind === 'bless' ? '+1d4 to hit and saves, 3 allies (concentration)' : sp.kind === 'mark' ? `+${sp.dice} on each hit (concentration)` : sp.darts ? `${sp.darts} darts of ${sp.dice}, never miss` : sp.kind === 'area' ? `${sp.dice}, ${sp.size}-ft ${sp.shape}` : sp.kind === 'aura' ? `${sp.dice} to foes near you each turn` : sp.kind === 'heal' ? `heals ${sp.dice}${sp.addMod && me.spellMod ? `+${me.spellMod}` : ''}` : sp.dice ? `${sp.dice}` : spellLine(sp) || ''
    acts.push({ key: `spell:${sp.id}`, on, node: (
      <Act key={sp.id} className={`spell${on ? ' on' : ''}`} aria-pressed={on} aria-disabled={off} onInfo={tell}
        info={`${spellName(sp.id)}: ${what}${sp.range ? ` · ${sp.range} ft` : ''} · ${sp.time === 'bonus' ? 'bonus action' : 'action'}${sp.level ? ', a slot' : ''}`}
        onTap={() => {
          if (!myTurn) return
          if (off) { turnNote(sp.level > 0 && !hasSlot(me, sp.level) ? 'No slots left' : sp.time === 'bonus' ? 'Bonus action used' : 'Action used'); return }
          if (sp.aim === 'self' || (sp.readyOnly && cur.conc !== sp.id)) { act({ t: 'cast', spell: sp.id }); setMode('move'); return }
          setMode(on ? 'move' : `spell:${sp.id}`); setPreview(null)
        }}>
        <GameIcon id={`spell.${sp.id}`} size={22} /><span>{spellName(sp.id)}</span>{spellLine(sp) ? <small className="odds-line">{spellLine(sp)}</small> : sp.kind === 'bless' ? <small className="odds-line">+1d4 · 3 allies</small> : sp.kind === 'mark' ? <small className="odds-line">+{sp.dice} a hit</small> : sp.darts ? <small className="odds-line">{sp.darts}×{sp.dice} · <b className="odds sure">Sure</b></small> : sp.kind === 'area' || sp.kind === 'aura' ? <small className="odds-line">{diceRange(sp.dice).join('–')} · {sp.kind === 'aura' ? 'aura' : sp.shape}</small> : sp.kind === 'heal' ? <OddsLine heal o={(() => { const [lo, hi] = diceRange(`${sp.dice}${sp.addMod && me.spellMod ? `+${me.spellMod}` : ''}`); return { lo, hi } })()} /> : <OddsLine o={bestOdds(s, me, (tg) => spellOdds(s, me, sp, tg), sp.dice)} />}<i className="act-badge">{again ? `again · ${sp.again}` : sp.time === 'bonus' ? 'bonus' : sp.level ? 'slot' : 'free'}</i>
      </Act>) })
  }
  for (const h of me.heals || []) acts.push({ key: `heal-${h.id}`, node: (
    <Act key={h.id} info={`${h.name}: heal ${h.expr} · ${h.kind === 'bonus' ? 'bonus action' : 'action'} · ${h.uses} left`} onInfo={tell} aria-disabled={!myTurn || h.uses < 1 || !(h.kind === 'bonus' ? cur.bonus : cur.action)} onTap={() => myTurn && act({ t: 'heal', heal: h.id })}>
      <GameIcon id="board.heal" size={22} /><span>{h.name}</span><OddsLine heal o={(() => { const [lo, hi] = diceRange(h.expr); return { lo, hi } })()} /><i className="act-badge" aria-label={`${h.uses} left`}>×{h.uses}</i>
    </Act>) })
  if (me.rage) acts.push({ key: 'rage', on: !!cur.raging, node: (
    <Act key="rage" className={cur.raging ? 'on' : ''} aria-pressed={!!cur.raging} info={`Rage: +${me.rage.bonus} melee damage, half weapon damage taken · bonus action · ${me.rage.uses} left`} onInfo={tell} aria-disabled={!myTurn || cur.raging || !cur.bonus || me.rage.uses < 1} onTap={() => myTurn && act({ t: 'rage' })}>
      <GameIcon id="board.heal" size={22} /><span>{cur.raging ? 'Raging' : 'Rage'}</span><small>+{me.rage.bonus} dmg</small><i className="act-badge">×{me.rage.uses}</i>
    </Act>) })
  if (me.smite) acts.push({ key: 'smite', on: !!cur.smiteArmed, node: (
    <Act key="smite" className={`spell${cur.smiteArmed ? ' on' : ''}`} aria-pressed={!!cur.smiteArmed} info="Divine Smite: +2d8 on your next melee hit · bonus action and a slot" onInfo={tell} aria-disabled={!myTurn || (!cur.smiteArmed && (!hasSlot(me, 1) || !cur.bonus))} onTap={() => myTurn && act({ t: 'smite' })}>
      <GameIcon id="spell.guiding-bolt" size={22} /><span>Smite</span><small>{cur.smiteArmed ? 'next hit' : '+2d8'}</small><i className="act-badge">bonus</i>
    </Act>) })
  if (me.surge > 0) acts.push({ key: 'surge', rare: true, node: (
    <Act key="surge" info="Action Surge: one more action this turn" onInfo={tell} aria-disabled={!myTurn || cur.surged || cur.action || cur.attacksLeft > 0} onTap={() => myTurn && act({ t: 'surge' })}>
      <GameIcon id="board.dash" size={22} /><span>Action Surge</span><small>+1 action</small><i className="act-badge">×{me.surge}</i>
    </Act>) })
  if (s.bag?.length > 0) acts.push({ key: 'potion', rare: true, on: mode === 'potion', node: (
    <Act key="potion" className={mode === 'potion' ? 'on' : ''} aria-pressed={mode === 'potion'} info={`${s.bag[0].name}: heal ${s.bag[0].dice}, you or a friend next to you · bonus action`} onInfo={tell} aria-disabled={!myTurn || !cur.bonus}
      onTap={() => { if (!myTurn) return; if (!cur.bonus) { turnNote('Bonus action used'); return } setMode(mode === 'potion' ? 'move' : 'potion'); setPreview(null) }}>
      <GameIcon id="board.heal" size={22} /><span>Potion</span><small>{s.bag[0].dice}</small><i className="act-badge">×{s.bag.length}</i>
    </Act>) })
  acts.push({ key: 'dash', rare: true, node: (
    <Act key="dash" info={`Dash: +${me.speed} ft of movement this turn · ${canBonusMove ? 'bonus action' : 'action'}`} onInfo={tell} aria-disabled={moveBtnOff} onTap={() => myTurn && act({ t: 'dash', bonus: canBonusMove && cur.bonus })}>
      <GameIcon id="board.dash" size={22} /><span>Dash</span><small>+{me.speed} ft</small>{canBonusMove && <i className="act-badge">bonus</i>}
    </Act>) })
  acts.push({ key: 'disengage', rare: true, node: (
    <Act key="disengage" info={`Disengage: walk away with no opportunity attacks · ${canBonusMove ? 'bonus action' : 'action'}`} onInfo={tell} aria-disabled={moveBtnOff || cur.disengaged} onTap={() => myTurn && act({ t: 'disengage', bonus: canBonusMove && cur.bonus })}>
      <GameIcon id="board.disengage" size={22} /><span>Disengage</span><small>safe exit</small>{canBonusMove && <i className="act-badge">bonus</i>}
    </Act>) })
  // class features (shown) and the basic actions (behind More): costs on the button, what it does on a long press
  const meU = myTurn ? cur : s.units[me.id]
  for (const x of turnActions(s, meU)) {
    const on = mode === `cls:${x.id}` || !!x.on
    acts.push({ key: `cls:${x.id}`, rare: x.group === 'basic', on, node: (
      <Act key={`cls-${x.id}`} className={`cls${on ? ' on' : ''}`} aria-pressed={on} aria-disabled={!myTurn || !x.ok} onInfo={tell}
        info={`${x.name}: ${x.note} · ${costText(x.cost)}${x.ok ? '' : ` · ${x.why}`}`} onTap={() => pickCls(x)}>
        <GameIcon id={x.icon} size={22} /><span>{({ 'Flurry of Blows': 'Flurry', 'Patient Defense': 'Patient', 'Step of the Wind': 'Wind Step', 'Stunning Strike': 'Stun', 'Bardic Inspiration': 'Inspire', 'Innate Sorcery': 'Innate', 'Font of Magic': 'Font', 'Reckless Attack': 'Reckless', 'Back to yourself': 'Unshape' })[x.name] || x.name}</span><small>{x.ok ? costText(x.cost) : x.why}</small>
      </Act>) })
  }
  const mainActs = acts.filter((a) => !a.rare), rareActs = acts.filter((a) => a.rare)
  const fit = cols * 2 - 2 // two rows, End turn takes at least two cells
  const hasMore = rareActs.length > 0 || mainActs.length > fit
  const shownActs = hasMore ? mainActs.slice(0, fit - 1) : mainActs
  const moreActs = [...mainActs.slice(shownActs.length), ...rareActs]
  const used = shownActs.length + (hasMore ? 1 : 0), col = used % cols
  const endSpan = col && cols - col >= 2 ? cols - col : cols
  // one short line under the board: what a held button does, else what to tap now
  const hint = explain ? { text: explain } : dmOn ? null
    : !myTurn ? null
    : cur.paralyzed ? { text: 'Paralyzed: no move, no action. End the turn.' }
    : cur.restrained ? { text: 'Webbed: no moving. Tear the web (action).' }
    : preview && previewPath ? (oaRisk.length ? { text: `⚔ ${oaRisk.map((r2) => s.units[r2.id].name).join(', ')}: opportunity attack · Disengage first, or tap again (${pathCost(s.board, previewPath, cur.pos)} ft)` } : { text: `Tap again to walk · ${pathCost(s.board, previewPath, cur.pos)} ft`, ok: true })
    : cls ? { text: cls.aim === 'square' ? (jumpCells.length ? `${cls.name}: tap a blue square` : `${cls.name}: nowhere to land`) : clsTargets.length ? `${cls.name}: tap a ring${(cls.shots || 1) > 1 ? ` (${picks.length + 1}/${cls.shots})` : ''}` : `${cls.name}: nobody in reach` }
    : attack ? { text: targets.length ? `${attack.name}: tap a red ring` : attack.ammo === 0 && !Object.values(s.units).some((t) => t.side !== cur.side && alive(t) && canAttack(s, cur, attack, t).ok) ? `No ${attack.name.toLowerCase()}s left` : Object.values(s.units).some((t) => t.side !== cur.side && alive(t) && canAttack(s, cur, attack, t).why === 'No line of sight') ? `${attack.name}: no line of sight` : `${attack.name}: nobody in reach, move closer` }
    : mode === 'potion' ? { text: 'Potion: tap a green ring' }
    : spell?.kind === 'summon' ? { text: aimAt ? `${spellName(spell.id)}: tap again to summon here` : `${spellName(spell.id)}: tap a free square you see (up to ${spell.range} ft)` }
    : spell?.kind === 'teleport' ? { text: aimAt ? `${spellName(spell.id)}: tap again to go there` : `${spellName(spell.id)}: tap where to go (up to ${spell.range} ft)` }
    : spell?.kind === 'zone' ? { text: aimAt ? `${spellName(spell.id)}: ${spell.shape === 'wall' ? `a ${spell.size}-ft wall across your line` : `${spell.size}-ft radius`}${(() => { const who = caughtIn(s, cur, { ...spell, shape: 'sphere' }, areaCells(s, cur, spell, aimAt)).filter((x) => !(spell.friendly && x.side === cur.side)); return spell.dice && spell.trigger?.includes('cast') && who.length ? ` · hits ${who.map((x) => x.name).join(', ')}` : '' })()} · tap again to cast` : `${spellName(spell.id)}: tap a square (${spell.shape === 'wall' ? `a ${spell.size}-ft wall` : `${spell.size}-ft radius`}, ${spell.range} ft)` }
    : spell?.kind === 'area' ? { text: aimAt ? (() => { const who = caughtIn(s, cur, spell, areaCells(s, cur, spell, aimAt)); const mine = who.filter((x) => x.side === cur.side); return `Hits: ${who.length ? who.map((x) => x.name).join(', ') : 'nobody'}${mine.length ? ' (friends too!)' : ''} · tap again to cast` })() : `${spellName(spell.id)}: tap a square (${spell.shape === 'sphere' ? `${spell.size}-ft radius, ${spell.range} ft` : `${spell.size}-ft ${spell.shape}`})` }
    : spell && spell.kind !== 'dm' && !(shotsOf(spell) > 1 && targets.length > 0) ? { text: targets.length ? `${spellName(spell.id)}: tap a ${spell.aim === 'foe' ? 'red' : 'green'} ring` : `${spellName(spell.id)}: nobody in range (${spell.range} ft)` }
    : null


  return (
    <main className={`board-screen${busy ? ' busy' : ''}${tip && !s.over ? ' has-tip' : ''}${fast ? ' fast' : ''}${dmOn && !dmMove ? ' dm-pick' : ''}`}>
      <header className="board-top">
        <button className="icon-btn" onClick={() => onExit(null)} aria-label={run ? 'Back to the map (this fight waits)' : 'Leave the quest'}>‹</button>
        <div className="board-title"><h1>{c.title}</h1><small className="muted">Round {V.round} · {s.over ? 'over' : !isAI(cur) ? (rolling ? 'rolling…' : players(s).length > 1 ? `${cur.name}'s turn` : 'your turn') : `${cur.name}'s turn`}</small></div>
        {dm && <button className={`icon-btn motion-btn${dmOn ? ' on' : ''}`} onClick={() => { setDmOn(!dmOn); setDmMove(null) }} aria-pressed={dmOn} aria-label={dmOn ? 'DM tools on. Tap to turn off' : 'DM tools'}>🛠</button>}
        <button className="icon-btn motion-btn" onClick={() => { const v2 = !sound; setSound(v2); setSounds(v2) }} aria-pressed={sound} aria-label={sound ? 'Sounds on. Tap to mute' : 'Sounds off. Tap to turn on'}>{sound ? '🔊' : '🔇'}</button>
        <button className="icon-btn motion-btn" onClick={() => { const v = !fast; setFast(v); setSetting('motion', v ? 'fast' : 'full') }} aria-pressed={fast} aria-label={fast ? 'Animations: fast. Tap for full' : 'Animations: full. Tap for fast'}>{fast ? '⏩' : '▶'}</button>
        <button className="icon-btn" onClick={() => setHelpOpen(true)} aria-label="How to play">?</button>
        {(() => { const b = Object.values(V.units).find((u) => u.boss && !u.gone); if (!b) return null; const pct = Math.max(0, Math.min(100, (100 * b.hp) / b.maxHp)); return (
          <div className={`boss-bar${b.boss.final ? ' final' : ''}${b.boss.phase2?.done ? ' bloodied' : ''}`} role="group" aria-label={`${b.boss.title || b.name}: ${b.hp} of ${b.maxHp} HP${b.boss.phase2?.done ? ', bloodied' : ''}${b.boss.legendary ? `, ${b.boss.legendary.left} legendary actions left` : ''}`}>
            <span className="boss-name">{b.name}</span>
            <span className="boss-hp" aria-hidden><i style={{ width: `${pct}%` }} /><b className="boss-half" /></span>
            {b.boss.legendary && <span className="boss-leg" aria-hidden>{Array.from({ length: b.boss.legendary.max }, (_, i) => <i key={i} className={i < b.boss.legendary.left ? 'on' : ''} />)}</span>}
          </div>
        ) })()}
      </header>

      {live && <p className={`live-bar${live.status === 'open' ? '' : ' off'}`} role="status" aria-label="Who is connected"><span className="live-dot" aria-hidden />{live.status === 'open' ? 'Live' : live.status === 'ended' ? 'Ended' : 'Reconnecting…'}{!s.over && !ended && (() => { const sec = Math.floor((Date.now() - turnAt) / 1000); return <span className={`turn-clock${sec >= 90 ? ' slow' : ''}`} aria-label={`This turn: ${sec} seconds`}> ⏱ {Math.floor(sec / 60)}:{String(sec % 60).padStart(2, '0')}</span> })()} · {[...players(s).filter((u) => u.charId && live.online.has(u.charId)).map((u) => u.name), ...(live.info?.role === 'dm' ? ['you (DM)'] : [])].join(', ') || 'just you'}
        {!s.over && !ended && !myTurn && <span className="live-who"> · {isAI(cur) && !cur.dm ? 'the monsters move' : cur.charId && live.online.has(cur.charId) ? `${cur.name}'s player is playing` : cur.side === 'hero' || cur.dm ? `the DM plays ${cur.name}` : ''}</span>}
        {myTurn && (cur.dm || (live.info?.mode === 'quest' && !(cur.charId && live.info?.chars?.includes(cur.charId)))) && <button className="btn ghost small skip-btn" onClick={() => live.send({ t: 'auto' })}>🤖 Computer plays this turn</button>}
        {(live.info?.role === 'dm' || live.info?.mode === 'quest') && !s.over && !ended && !myTurn && !(isAI(cur) && !cur.dm) && <button className="btn ghost small skip-btn" onClick={() => { if (confirm(`End ${cur.name}'s turn?`)) live.send({ t: 'skip' }) }}>Skip {cur.name}'s turn</button>}</p>}
      <ol className="fight-order" aria-label="Fight order" tabIndex={0}>
        {order.map((u) => (
          <li key={u.id} className={`${u.side}${u.ai ? ' helper' : ''}${u.id === curV.id && !V.over ? ' now' : ''}${alive(u) ? '' : ' down'}`}>
            <GameIcon id={u.icon || 'class.fighter'} size={18} /><span>{u.name.replace(/^Goblin Warrior/, 'Goblin').replace(/^Goblin Minion/, 'Minion')}</span>
          </li>
        ))}
      </ol>

      {s.goal && <p className={`goal-line${s.goal.done ? ' done' : ''}`} role="status"><span aria-hidden="true">{s.goal.done ? '✓' : '⚑'}</span> {s.goal.text}{s.goal.kind === 'hold' && !s.goal.done ? ` · ${s.goal.held}/${s.goal.rounds}` : ''}</p>}
      <div className="board-wrap">
        <BoardCam v={v} board={s.board} big={big} label={`Board, ${s.board.w} by ${s.board.h} ${v.hex ? 'hexes' : 'squares'}. Tap a ${v.hex ? 'hex' : 'square'} to see what it is.`} focus={curV && alive(curV) ? { key: curV.id, ...midOf(curV) } : null} me={me && alive(me) ? midOf(me) : null} mini={big ? miniMap : null}>
          <ellipse cx={v.W / 2} cy={v.floor.y + 2} rx={v.W * 0.47} ry={v.S * 0.32} fill="rgba(0,0,0,.45)" />
          {ground}
          {preview && (() => { const m = v.mid(preview), k = v.scale(preview); return <g className="prop" transform={`translate(${m.x} ${m.y}) scale(${k})`}><path className="goal-flag" d="M0 0 V-22 L11 -18 L0 -13" fill="#f2c94c" stroke={INK} strokeWidth="1.8" strokeLinejoin="round" /></g> })()}
          {jumpCells.map((c2) => <polygon key={`jump-${key(c2)}`} className="aim-cell jump-cell" points={pts(v.tile(c2))} />)}
          {/* spells on the ground: under the creatures (a creature in the dark is drawn dim) */}
          {(V.zones || []).flatMap((z) => zoneCells(V, z).map((c) => <polygon key={`zone-${z.id}-${key(c)}`} className={zoneClass(z)} points={pts(v.tile(c))} />))}
          {s.goal && !s.goal.done && s.goal.cells.map((k2) => <polygon key={`goal-${k2}`} className={`goal-cell ${s.goal.kind}`} points={pts(v.tile(parseKey(k2)))} />)}
          {tokens}
          {oaRisk.map((r2) => { const f2 = s.units[r2.id], m = midOf(f2), k = scaleOf(f2), cell = previewPath[r2.at], mc = v.mid(cell); return (
            <g key={`oa-${r2.id}`} className="oa-mark" aria-hidden="true">
              <line x1={m.x} y1={m.y - 30 * k} x2={mc.x} y2={mc.y - 8} />
              <g transform={`translate(${m.x} ${m.y - 66 * k})`}><circle r="9" /><path d="M-4 -4 L4 4 M4 -4 L-4 4" /></g>
            </g>) })}
          <g className="xray">{xrayCells.map((cell) => <g key={key(cell)}>{lvl(cell) > 0 && drawCell(cell, true)}{drawProps(cell, 'x')}</g>)}</g>
          {targets.map((id) => {
            const tg = s.units[id], m = midOf(tg), k = scaleOf(tg)
            const o = attack ? weaponOdds(s, cur, attack, tg) : spell && spell.kind !== 'dm' ? spellOdds(s, cur, spell, tg) : null
            if (!o) return null
            const label = o.noDamage ? `${o.word || ''}` : `${o.heal ? '+' : ''}${o.lo}–${o.hi}${o.word ? ` · ${o.word}` : ''}`
            return <text key={`odds-${id}`} x={m.x} y={m.y - 60 * k} className={`target-odds ${(o.word || 'heal').toLowerCase()}`} textAnchor="middle" aria-hidden="true">{label}</text>
          })}
          {aimsSquare(spell) && aimAt && myTurn && (spell.kind === 'teleport' || spell.kind === 'summon' ? [aimAt] : areaCells(s, cur, spell, aimAt)).map((c) => <polygon key={`aim-${key(c)}`} className="aim-cell" points={pts(v.tile(c))} />)}
          {fx.map((f) => <Fx key={f.k} fx={f} />)}
          {pops.map((p) => { const u = V.units[p.id]; if (!u) return null; const m = midOf(u), k = scaleOf(u); return <text key={p.k} x={m.x} y={m.y - 54 * k - p.lane * 15} className={`pop ${p.kind}`} textAnchor="middle">{p.text}</text> })}
        </BoardCam>
        {/* tips and what a tapped square is float over the board, so the board keeps its size */}
        {tip && !s.over && (
          <div className="tip-inline" role="status">
            <span className="tip-mark" aria-hidden="true">💡</span>
            <p>{tip}</p>
            <button className="icon-btn tip-x" onClick={() => setTips((q) => q.slice(1))} aria-label={tips.length > 1 ? `Next tip (${tips.length - 1} more)` : 'Dismiss the tip'}>{tips.length > 1 ? '›' : '✕'}</button>
          </div>
        )}
        <p className="terrain-probe" aria-live="polite" onClick={() => setTerrainAt(null)} hidden={!probe}>{probe}</p>
      </div>

      <ol className="board-log" aria-label="What happened">
        {log[0] && <li><button className="log-last" onClick={() => setLogOpen(true)} aria-haspopup="dialog" title="The whole fight log">{log[0]}<span className="log-more" aria-hidden="true"> ›</span></button></li>}
      </ol>
      {msg && <p className="board-msg" role="alert">{msg}</p>}
      {dmOn && <p className="board-msg dm-bar">{dmMove ? 'DM: tap a square.' : 'DM: tap a creature.'} <button className="btn ghost" onClick={() => setDmAdd(true)}>+ Add a creature</button>{live && (() => { const mineAll = Object.values(s.units).some((u) => isAI(u) && alive(u) && u.dm); return <button className="btn ghost" onClick={() => live.send({ t: 'takeAll', on: !mineAll })}>{mineAll ? '🤖 Computer plays the creatures' : '🎮 I play the creatures'}</button> })()}</p>}
      {hint && <p className={`board-msg${hint.ok ? ' ok' : ''}`}>{hint.text}</p>}
      {spell?.kind === 'dm' && myTurn && (
        <p className="board-msg pick-bar">{spellName(spell.id)}{castAt?.id === spell.id ? ` (L${castAt.level})` : ''}: tap who it's on{targets.length ? '' : ' (nobody in range)'}, or
          <button className="btn ghost" onClick={() => { act({ t: 'cast', spell: spell.id }); setMode('move') }}>Cast it (no target)</button>
          <button className="btn ghost" onClick={() => { setMode('move'); setCastAt(null) }}>Cancel</button>
        </p>
      )}
      {shotsOf(spell) > 1 && myTurn && targets.length > 0 && (
        <p className="board-msg pick-bar">{spellName(spell.id)}: {spell.darts ? 'dart' : 'beam'} {picks.length + 1}/{shotsOf(spell)}, tap a target{picks.length ? ` (${Object.entries(picks.reduce((m, id) => ({ ...m, [id]: (m[id] || 0) + 1 }), {})).map(([id, n]) => `${s.units[id].name} ×${n}`).join(', ')})` : ''}
          {picks.length > 0 && <button className="btn ghost" onClick={() => { act({ t: 'cast', spell: spell.id, target: picks[0], targets: picks }); setPicks([]); setMode('move') }}>Rest on {s.units[picks[picks.length - 1]].name}</button>}
        </p>
      )}

      {/* the turn row: who you play and what is left this turn (room here for more resource chips) */}
      <div className="board-hud" aria-live="polite">
        <span className="hud-hero"><strong>{meV.name}</strong> {meV.hp}/{meV.maxHp} HP · AC {meV.ac}{me.spells?.length ? ` · ${me.slots} slot${me.slots === 1 ? '' : 's'}` : ''}{meV.conc ? ` · ${spellName(meV.conc)}` : ''}</span>
        <ResourceRow s={s} u={myTurn ? cur : s.units[me.id]} myTurn={myTurn} onOpen={() => setResOpen(true)} />
      </div>

      {myTurn && cur.sorcery && (me.spells || []).length > 0 && <MetaBar u={cur} picked={meta} onToggle={(m) => setMeta(meta.includes(m) ? meta.filter((x) => x !== m) : [...meta, m])} />}
      {ask && <ReactionAsk ask={ask.ask} s={s} onAnswer={(yes) => { const res = ask.res; setAsk(null); res(yes) }} />}
      {resOpen && <ResourceSheet s={s} u={myTurn ? cur : s.units[me.id]} onClose={() => setResOpen(false)} onPrefs={() => { setResOpen(false); setPrefsOpen(true) }} />}
      {prefsOpen && <ReactionPrefs u={s.units[me.id]} onClose={() => setPrefsOpen(false)} />}
      {spellsOpen && <SpellSheet u={myTurn ? cur : s.units[me.id]} myTurn={myTurn} dm={!!dm} onClose={() => setSpellsOpen(false)} onCast={(sp, level, form) => {
        setSpellsOpen(false); setCastAt(level && level !== sp.level ? { id: sp.id, level } : null); setCastForm(form ? { id: sp.id, form } : null)
        if (sp.aim === 'self' || (sp.readyOnly && (myTurn ? cur : s.units[me.id]).conc !== sp.id)) { act({ t: 'cast', spell: sp.id, slot: level || undefined }); setMode('move'); return }
        setMode(`spell:${sp.id}`); setPreview(null)
      }} />}
      {optFor && <OptionSheet x={optFor} onClose={() => setOptFor(null)} onPick={(o) => { const x = optFor; setOptFor(null); pickCls(x, o.patch) }} />}
      <nav className="action-bar" aria-label="Your turn" style={{ '--cols': cols }}>
        {shownActs.map((a) => a.node)}
        {hasMore && (
          <button className={`act more${moreOpen ? ' open' : ''}${moreActs.some((a) => a.on) ? ' on' : ''}`} aria-expanded={moreOpen} aria-controls="more-acts" onClick={() => setMoreOpen(!moreOpen)}>
            <span className="more-dots" aria-hidden="true">•••</span><span>More</span><small>{moreActs.length} more</small>
          </button>
        )}
        <button className={`act end${turnSpent ? ' ready' : ''}`} style={{ gridColumn: `span ${endSpan}` }} aria-disabled={!myTurn} onClick={() => { if (myTurn) { act({ t: 'end' }); setMode('move'); setMoreOpen(false) } }}><span>{turnSpent ? 'End turn ›' : 'End turn'}</span></button>
        {hasMore && moreOpen && (
          <div className="act-more" id="more-acts" role="group" aria-label="More actions" onClick={(e) => { if (!e.defaultPrevented && e.target.closest('.act')) setMoreOpen(false) }}>
            {moreActs.map((a) => a.node)}
          </div>
        )}
      </nav>

      {logOpen && (
        <Sheet title="Fight log" onClose={() => setLogOpen(false)}>
          <ol className="log-full">{log.map((l, i) => <li key={i} className={i ? 'muted' : ''}>{l}</li>)}</ol>
        </Sheet>
      )}
      {helpOpen && (
        <Sheet title="How to play" onClose={() => setHelpOpen(false)}>
          <ul className="help-list">
            <li><b>Walk</b> tap a lit square, tap again</li>
            <li><b>Attack</b> tap a button, then a ringed target</li>
            <li><b>What is it?</b> hold a button; tap a creature or a square</li>
            <li><b>Log</b> tap the line under the board</li>
          </ul>
          {c.tips?.length > 0 && <><h3 className="help-h">This fight</h3><ul className="help-tips">{c.tips.map((t, i) => <li key={i}>{t.text}</li>)}</ul></>}
        </Sheet>
      )}

      {dmCard && s.units[dmCard] && <DmCard u={s.units[dmCard]} onEdit={doDm} onMove={() => { setDmMove(dmCard); setDmCard(null) }} onClose={() => setDmCard(null)}
        onTake={live && isAI(s.units[dmCard]) ? (on) => { live.send({ t: 'take', id: dmCard, on }); setDmCard(null) } : null} />}
      {dmAdd && <DmAdd onAdd={(id) => { doDm({ op: 'add', monster: id }); setDmAdd(false) }} onClose={() => setDmAdd(false)} />}
      {info && s.units[info] && (() => { const u = s.units[info]; return (
        <div className="tip-bubble unit-card" role="dialog" aria-label={u.name}>
          <h3>{u.name}</h3>
          <p>{u.hp}/{u.maxHp} HP · AC {u.ac} · Speed {u.speed} ft{u.traits?.includes('pack-tactics') ? ' · Pack Tactics' : ''}{u.traits?.includes('nimble-escape') ? ' · Nimble Escape' : ''}{u.blessed ? ' · Blessed (+1d4)' : ''}{u.marked ? ' · Lit up (next attack has advantage)' : ''}{u.prone ? ' · Prone' : ''}{u.paralyzed ? ' · Paralyzed' : ''}{u.restrained ? ' · Restrained (web)' : ''}</p>
          {(u.multi || u.breath || u.web || u.traits?.length > 0 || (u.size || 1) > 1) && <p className="muted small">{[(u.size || 1) > 1 && `${['', '', 'Large', 'Huge', 'Gargantuan'][u.size]} (${u.size}×${u.size} squares)`, u.multi && `Multiattack: ${u.multi.count || u.multi.seq.length} attacks`, u.breath && `${u.breath.name} (${u.breath.dice}, ${u.breath.cone}-ft cone, ${u.breath.save} DC ${u.breath.dc})${u.breath.ready ? '' : ': recharging'}`, u.web && `Web (DEX DC ${u.web.dc})${u.web.ready ? '' : ': recharging'}`, ...(u.traits || []).map((x) => ({ 'pack-tactics': 'Pack Tactics', 'nimble-escape': 'Nimble Escape', cunning: 'Cunning Action', 'bloodied-fury': 'Bloodied Fury', fortitude: 'Undead Fortitude', parry: 'Parry', rampage: 'Rampage' }[x]))].filter(Boolean).join(' · ')}</p>}
          {u.spells?.length > 0 && u.side !== 'hero' && <p className="muted small">Spells (DC {u.spellDC}): {u.spells.map((x) => `${spellName(x.id)}${x.atWill ? '' : x.share ? '' : ` ${x.uses}/fight`}`).join(', ')}{u.pools?.aid != null ? ` · Divine Aid ${u.pools.aid} left` : ''}{u.protect ? ` · Protective Magic${u.protect.left < 50 ? ` ${u.protect.left} left` : ''} (Counterspell or Shield)` : ''}</p>}
          <ul className="muted small">{u.attacks.map((a) => <li key={a.id}>{a.name}: +{a.toHit} to hit, {a.damage} {a.type}{a.range ? ` (${a.range.normal}/${a.range.long} ft)` : ''}</li>)}</ul>
          <button className="btn ghost" onClick={() => setInfo(null)}>Close</button>
        </div>
      ) })()}
      {live && ((s.over && showOver) || ended) && <LiveEnd s={s} live={live} ended={ended} chars={chars} onSaveChar={onSaveChar} onDmPatch={onDmPatch} onExit={onExit} />}
      {!live && s.over && showOver && (
        <div className="board-over" role="dialog" aria-label={s.over === 'win' ? 'Victory' : 'Defeated'}>
          <h2>{s.over === 'win' ? 'Victory!' : 'Defeated'}</h2>
          {!run && <p className="quest-stars big" aria-label={`${stars} of 3 stars`}>{[1, 2, 3].map((n) => <span key={n} className={n <= stars ? 'on' : ''} style={{ animationDelay: `${n * 0.25}s` }}>★</span>)}</p>}
          {!run && <ul className="star-rules" aria-label="Stars">{c.starRules.map((r, i) => <li key={r} className={i < stars ? 'on' : ''}>★ {r}</li>)}</ul>}
          {s.over === 'lose' && LOSE_TIP[c.id] && <p className="muted small over-tip">💡 {LOSE_TIP[c.id]}</p>}
          {run ? <button className="btn primary wide" onClick={() => onExit(s)}>{s.over === 'win' ? 'Collect XP' : 'Back to the start'}</button> : (
            <>
              {s.over === 'win' && onNext && <button className="btn primary wide" onClick={onNext}>Next quest</button>}
              {onRetry && <button className={`btn ${s.over === 'win' && onNext ? 'ghost' : 'primary'} wide`} onClick={onRetry}>{s.over === 'win' ? 'Play again' : 'Try again'}</button>}
              <button className="btn ghost wide" onClick={onExit}>Back to the map</button>
            </>
          )}
        </div>
      )}
    </main>
  )
}
