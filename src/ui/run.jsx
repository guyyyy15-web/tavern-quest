// Training Run screens: pick a party, the parchment map of 30 stages in 5 acts (bottom to top, our own ink drawings),
// the stops (fight, elite, event, rest, treasure, an act's boss), a boss's intro, the fight on the board, the results
// (XP, level ups), an act done, a fall and a win.
// The rules of the run are in src/run-core.js. The run is kept on this phone (setting 'run').
import React, { useState, useEffect, useRef, useMemo } from 'react'
import { READY_HEROES } from '../challenges.js'
import { newRun, choices, goTo, partyFell, rest, eventAt, chooseEvent, takeTreasure, startRunFight, afterFight, unitOf, fightXp, XP_AT, XP_MULT, STAGES, ACTS, ACT_LEN, actOf, upgradeRun, seeded, giveLoot, leaveLoot, skillBonus, checkChance } from '../run-core.js'
import { load3d } from './dice.jsx'
import { feel } from './fx.js'
import { useBack } from './back.js'
import { derive } from '../engine/engine.js'
import { rollDice } from '../dice.js'
import { getSetting, setSetting } from './store.js'
import { Sheet } from './common.jsx'
import { Sprite } from './sprites.jsx'
import { Board, useMotionClass } from './quest.jsx'
import { avatarLook } from '../engine/avatar.js'

const INK = '#2b1d12'
const SKILL_NAME = (id) => id.replace(/(^|-)(\w)/g, (m, d, c) => (d ? ' ' : '') + c.toUpperCase())
const KIND = {
  fight: { name: 'Fight', what: 'Monsters · XP' },
  elite: { name: 'Tough fight', what: 'A strong leader · more XP · loot' },
  event: { name: 'Something odd', what: 'A choice: a gift or trouble' },
  rest: { name: 'Camp', what: 'Long rest: full HP, slots, uses' },
  treasure: { name: 'Treasure', what: 'Loot, no fight' },
  boss: { name: 'The boss', what: 'Ends the act' },
}
const readyParty = () => ['bryn', 'wren', 'mira'].map((k) => ({ ...READY_HEROES[k](), level: 1 }))
const maxHpOf = (m) => derive(m.ch).hp.value
const lookOf = (ch) => { const l = avatarLook(ch); return { cls: ch.classId, skin: `#${l.skin}`, hair: `#${l.hairColor}`, long: l.hair.startsWith('long') } }

// ---- ink icons for the stops (drawn around 0,0, about 28 across) ----
function StopIcon({ kind }) {
  const f = { fill: INK }
  if (kind === 'fight') return <g {...f}><path d="M-11 -11 L9 9 L11 7 L-9 -13Z M11 -11 L-9 9 L-11 7 L9 -13Z" /><path d="M5 7 l6 6 M-5 7 l-6 6" stroke={INK} strokeWidth="3.4" strokeLinecap="round" /></g>
  if (kind === 'elite') return <g {...f}><path d="M-9 -2 a9 9 0 0 1 18 0 v5 l-3 3 v4 h-12 v-4 l-3 -3z" /><path d="M-9 -6 L-14 -15 L-5 -9 M9 -6 L14 -15 L5 -9" /><circle cx="-4" cy="0" r="2.6" fill="#d9b98a" /><circle cx="4" cy="0" r="2.6" fill="#d9b98a" /></g>
  if (kind === 'event') return <g><rect x="-8" y="-12" width="16" height="22" rx="2.5" fill={INK} /><rect x="-4" y="-14" width="16" height="22" rx="2.5" fill="none" stroke={INK} strokeWidth="2" /><text x="0" y="5" textAnchor="middle" fill="#d9b98a" fontSize="15" fontWeight="700" fontFamily="Georgia, serif">?</text></g>
  if (kind === 'rest') return <g {...f}><path d="M0 -12 c4 5 7 8 3 13 c2 -4 -1 -6 -3 -8 c-1 4 -5 5 -3 9 c-5 -4 -3 -10 3 -14z" /><path d="M-11 9 L11 4 M-11 4 L11 9" stroke={INK} strokeWidth="3.2" strokeLinecap="round" /></g>
  if (kind === 'treasure') return <g {...f}><path d="M-11 -3 h22 v12 h-22z" /><path d="M-11 -4 a11 7 0 0 1 22 0z" /><rect x="-2" y="-3" width="4" height="5" fill="#d9b98a" /></g>
  if (kind === 'boss') return <g {...f}><path d="M-12 -1 a12 12 0 0 1 24 0 v6 l-4 4 v5 h-16 v-5 l-4 -4z" /><path d="M-10 -12 l4 5 l4 -8 l4 8 l4 -5 l2 7 h-20z" /><circle cx="-5" cy="1" r="3.2" fill="#d9b98a" /><circle cx="5" cy="1" r="3.2" fill="#d9b98a" /></g>
  return null
}
const ACT_TINT = { wildwood: '#3f6a2a', warrens: '#5a4a3a', fort: '#7a5230', crypt: '#3a4a5a', lair: '#a8322c' }
const Pine = ({ s = 1 }) => <g transform={`scale(${s})`} fill={INK}><path d="M0 -16 L5 -8 H2.5 L7 -1 H3 L8 6 H-8 L-3 -1 H-7 L-2.5 -8 H-5Z" /><rect x="-1" y="6" width="2" height="4" /></g>
const Peak = ({ s = 1 }) => <g transform={`scale(${s})`}><path d="M-26 8 L-8 -16 L0 -6 L8 -18 L28 8Z" fill="#d9b98a" stroke={INK} strokeWidth="1.6" strokeLinejoin="round" /><path d="M-8 -16 L-12 8 M8 -18 L4 8 M-4 -10 l-6 6 M10 -12 l-4 8 M14 -8 l-3 7" stroke={INK} strokeWidth="1" fill="none" /></g>

/** The parchment map: stages bottom (1) to top (boss), roads, doodles, the party's place, the stops you can go to. */
function RunMap({ run, onPick, picked }) {
  const W = 360, ROW = 66, TOP = 60, H = TOP + STAGES * ROW + 40
  const posOf = (n) => { const j = seeded(n.stage * 97 + Math.round(n.lane * 10))(); return { x: 60 + n.lane * 80 + (j - 0.5) * 18, y: TOP + (STAGES - n.stage) * ROW + 20 } }
  const nodes = Object.values(run.map.nodes)
  const can = new Set(choices(run))
  const done = new Set(run.done)
  const ref = useRef(null)
  useEffect(() => { // scroll to where the party is
    const box = ref.current, el = box?.querySelector('.run-stop.here, .run-stop.can')
    if (!box || !el) return
    const r = el.getBoundingClientRect(), b = box.getBoundingClientRect() // scroll the map only, not the page
    box.scrollTop += r.top - b.top - box.clientHeight / 2
  }, [run.at])
  const doodles = useMemo(() => {
    const r = seeded(run.seed + 5), out = []
    for (let i = 0; i < 150; i++) {
      const x = 12 + r() * (W - 24), y = 20 + r() * (H - 40)
      if (nodes.some((n) => { const p = posOf(n); return Math.hypot(p.x - x, p.y - y) < 30 })) continue
      const act = actOf(STAGES - Math.floor((y - TOP) / ROW))
      out.push({ x, y, peak: r() < (act.id === 'lair' ? 0.4 : act.id === 'warrens' ? 0.25 : 0.06), s: 0.7 + r() * 0.5 })
    }
    return out.sort((a, b) => a.y - b.y)
  }, [run.seed])
  return (
    <div className="run-map" ref={ref}>
      <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label="The road: stage 1 at the bottom, five acts, the red dragon at the top">
        <defs>
          <filter id="paper"><feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="2" seed="4" /><feColorMatrix values="0 0 0 0 .45  0 0 0 0 .32  0 0 0 0 .18  0 0 0 .18 0" /><feComposite in2="SourceGraphic" operator="in" /></filter>
          <radialGradient id="burn" cx=".5" cy=".5" r=".75"><stop offset=".65" stopColor="#d9b98a" stopOpacity="0" /><stop offset="1" stopColor="#7a4e26" stopOpacity=".55" /></radialGradient>
        </defs>
        <rect width={W} height={H} fill="#d9b98a" />
        <rect width={W} height={H} filter="url(#paper)" />
        <rect width={W} height={H} fill="url(#burn)" />
        <rect x="6" y="6" width={W - 12} height={H - 12} fill="none" stroke={INK} strokeWidth="2" opacity=".7" />
        <rect x="10" y="10" width={W - 20} height={H - 20} fill="none" stroke={INK} strokeWidth=".8" opacity=".5" />
        {ACTS.map((a) => {
          const y0 = TOP + (STAGES - a.n * ACT_LEN) * ROW - 6, h = ACT_LEN * ROW
          const here = actOf(run.stage || 1).n === a.n
          return (
            <g key={a.id} className={`run-act${here ? ' here' : ''}`}>
              <rect x="10" y={y0} width={W - 20} height={h} fill={ACT_TINT[a.id]} opacity=".16" />
              {a.n > 1 && <line x1="14" x2={W - 14} y1={y0 + h} y2={y0 + h} stroke={INK} strokeWidth="1.2" strokeDasharray="6 5" opacity=".55" />}
              <text x="18" y={y0 + h - 10} fill={INK} fontSize="12" fontFamily="Cinzel, Georgia, serif" fontWeight="700" opacity=".8">Act {a.n} · {a.name}</text>
            </g>
          )
        })}
        {doodles.map((d, i) => <g key={i} transform={`translate(${d.x.toFixed(1)} ${d.y.toFixed(1)})`} opacity=".85">{d.peak ? <Peak s={d.s} /> : <Pine s={d.s} />}</g>)}
        {nodes.flatMap((n) => n.next.map((id) => {
          const a = posOf(n), b = posOf(run.map.nodes[id])
          const walked = (done.has(n.id) || run.at === n.id) && (done.has(id) || run.at === id)
          return <line key={`${n.id}>${id}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={`run-road${walked ? ' walked' : ''}`} />
        }))}
        {nodes.map((n) => {
          const p = posOf(n), isDone = done.has(n.id), here = run.at === n.id, ok = can.has(n.id) && !run.over
          return (
            <g key={n.id} className={`run-stop ${n.kind}${isDone ? ' done' : ''}${here ? ' here' : ''}${ok ? ' can' : ''}${picked === n.id ? ' picked' : ''}`} transform={`translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`}
              {...(ok ? { role: 'button', tabIndex: 0, 'aria-pressed': picked === n.id, 'aria-label': `Stage ${n.stage}: ${n.kind === 'boss' ? `the boss, ${actOf(n.stage).boss.title}` : KIND[n.kind].name}${picked === n.id ? ', tap again to go' : ''}`, onClick: () => onPick(n), onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(n) } } } : {})}>
              {ok && <circle className="run-ring" r="21" />}
              <circle r="18" fill="#d9b98a" opacity=".9" />
              <g transform={n.kind === 'boss' ? 'scale(1.35)' : undefined}><StopIcon kind={n.kind} /></g>
              {n.kind === 'boss' && <text y="38" textAnchor="middle" fill={INK} fontSize="11" fontFamily="Cinzel, Georgia, serif" fontWeight="700">{actOf(n.stage).boss.name}</text>}
              {isDone && <path d="M-13 -13 L13 13 M13 -13 L-13 13" stroke="#8a2a1a" strokeWidth="3" strokeLinecap="round" opacity=".8" />}
              {here && <g className="run-pawn" transform="translate(14 -20)"><path d="M0 0 V-16 L12 -12 L0 -8" fill="#b8433a" stroke={INK} strokeWidth="1.6" strokeLinejoin="round" /><circle r="2.5" fill={INK} /></g>}
            </g>
          )
        })}
      </svg>
    </div>
  )
}

/** The party at the top of the run: picture, level, HP and XP of each hero; the potions. */
function PartyBar({ run, onPotion }) {
  return (
    <div className="run-party">
      {run.party.map((m, i) => {
        const max = maxHpOf(m), hp = m.hp ?? max, next = XP_AT[m.ch.level + 1], prev = XP_AT[m.ch.level]
        return (
          <div key={i} className="run-hero" aria-label={`${m.ch.name}, level ${m.ch.level}, ${hp} of ${max} HP, ${m.xp} XP`}>
            <svg viewBox="-20 -48 40 52" width="34" height="44" aria-hidden="true"><Sprite u={{ side: 'hero', hp, maxHp: max, look: lookOf(m.ch), attacks: [] }} /></svg>
            <div className="run-hero-text">
              <strong>{m.ch.name}</strong> <small className="muted">Lv {m.ch.level}{(m.ch.items || []).some((it) => it.desc === 'Found on a training run') ? ' ✦' : ''}</small>
              <span className="run-bar hp"><i style={{ width: `${(100 * hp) / max}%` }} /></span>
              <span className="run-bar xp"><i style={{ width: `${next ? Math.min(100, (100 * (m.xp - prev)) / (next - prev)) : 100}%` }} /></span>
            </div>
          </div>
        )
      })}
      {run.bag.length > 0 && <button className="btn ghost run-potions" onClick={onPotion} aria-label={`${run.bag.length} potions: use one`}>🧪 {run.bag.length}</button>}
    </div>
  )
}

export function RunView({ chars, throwOn, onBack }) {
  const [run, setRunState] = useState(() => upgradeRun(getSetting('run', null)))
  const [fight, setFight] = useState(null) // { c, start, node, kind }
  const [sheet, setSheet] = useState(null) // { kind, ... }
  const [picked, setPicked] = useState(null) // a stop tapped once: its line and Go show under the map
  const [toast, setToast] = useState(null) // { lines, long }: a short line on the map instead of a sheet that only confirms
  const setRun = (r) => { setRunState(r); setSetting('run', r) }
  const heroes = (chars || []).filter((c) => !c.draft && c.classId)
  const fastMotion = getSetting('motion', 'full') === 'fast'
  useBack(() => onBack?.(), !fight) // Back on the map: to the quests
  useBack(() => setFight(null), !!fight) // Back in a fight: to the map (the fight waits)
  useMotionClass(fastMotion)
  // every hook before the early returns below (the fight, no run yet)
  useEffect(() => { if (run?.loot?.length) feel('coins') }, [run?.loot?.length])
  useEffect(() => { if (run?.upgraded) { setRun({ ...run, upgraded: false }); setToast({ long: true, lines: ['The road is longer now: 5 acts, 5 bosses.', 'Your party keeps its levels and loot, from stage 1.'] }) } }, [])
  useEffect(() => { if (!toast) return; const k = setTimeout(() => setToast(null), toast.long ? 6500 : 4000); return () => clearTimeout(k) }, [toast])

  if (fight) {
    return <Board key={fight.key} c={fight.c} start={fight.start} throwOn={throwOn} run
      onExit={(final) => {
        setFight(null)
        if (!final || !final.over) return // left mid-fight: the stop waits (the same fight comes back)
        if (final.over === 'win') {
          const xp = fightXp(final)
          const next = afterFight(run, final, { unitOf, xp })
          setRun(next)
          if (next.over === 'won') setSheet({ kind: 'won' })
          else if (next.actDone && fight.node.kind === 'boss') { setSheet({ kind: 'act', n: next.actDone, xp: next.gained, up: next.leveled || [] }); feel('level') }
          else { const up = next.leveled || []; setToast({ long: up.length > 0, lines: [`Victory · +${next.gained ?? xp * XP_MULT} XP · half HP back`, ...up.map((l) => `⬆ ${l.name}: level ${l.level}!`)] }) }
        } else {
          const again = partyFell(run)
          setRun(again)
          setSheet({ kind: 'fell', at: run.stage })
        }
      }} />
  }

  const startFightAt = (r, node, kind) => {
    const { state, encounter } = startRunFight(r, node, { kind })
    const k = kind || node.kind
    setFight({
      key: `${r.attempt}:${node.id}:${Date.now()}`, start: state, node,
      c: {
        id: 'run', n: node.stage, title: k === 'boss' ? actOf(node.stage).boss.title : `Stage ${node.stage} · ${KIND[k].name}`, blurb: '', teaches: [], heroes: r.party.map(() => ({})),
        tips: r.done.length ? [] : [{ when: 'start', text: 'Win for XP. Damage stays: a win gives back half your HP, a camp all of it.' }],
        starRules: ['Win', 'Nobody fell', '5 rounds or fewer'],
        stars: (s) => (s.over !== 'win' ? 0 : 1 + (Object.values(s.units).filter((u) => u.side === 'hero' && !u.ai && !u.summon).every((u) => !u.fell) ? 1 : 0) + (s.round <= 5 ? 1 : 0)),
        theme: encounter.theme,
      },
    })
  }
  const pick = (node) => { if (picked?.id === node.id) go(node); else { setPicked(node); setToast(null) } }
  /** Resolve an event option (with a check's hero and d20 when it has one). */
  const settle = (sh, option, check) => {
    const r = chooseEvent(sh.run, option, maxHpOf, check)
    setRun(r.run)
    if (r.check) feel(r.check.ok ? 'heal' : 'hurt')
    const lv = r.run.leveled?.length ? ` ${r.run.leveled.map((l) => `${l.name} is now level ${l.level}!`).join(' ')}` : ''
    if (r.fight) { setSheet({ kind: 'note', title: sh.ev.title, text: r.text, check: r.check, then: () => startFightAt(r.run, r.run.map.nodes[r.run.at], 'fight') }) }
    else setSheet({ kind: 'note', title: sh.ev.title, text: r.text + lv, check: r.check })
  }
  /** The chosen hero rolls a d20 (thrown on screen when 3D dice are on). */
  const rollCheck = async (sh, i) => {
    let d20 = null
    if (throwOn) { try { const D = await load3d(); [d20] = await D.throwDice([20], { reducedMotion: getSetting('motion', 'full') === 'fast' }) } catch { d20 = null } }
    if (d20 == null) d20 = Math.floor(Math.random() * 20) + 1
    settle(sh, sh.opt.id, { hero: i, d20 })
  }
  const go = (node) => {
    const r = goTo(run, node.id)
    setRun(r)
    setSheet(null); setPicked(null)
    if (node.kind === 'boss') { feel('roar'); setSheet({ kind: 'boss', node, run: r }) }
    else if (['fight', 'elite'].includes(node.kind)) startFightAt(r, node)
    else if (node.kind === 'rest') { setRun(rest(r)); setToast({ lines: ['🔥 Camp: full HP, slots and uses'] }) }
    else if (node.kind === 'treasure') { feel('latch'); setRun(takeTreasure(r).run); setSheet(null) } // the loot sheet opens by itself
    else if (node.kind === 'event') { feel('page'); setSheet({ kind: 'event', ev: eventAt(r, node.id), run: r }) }
  }
  const drink = (i) => {
    const r = JSON.parse(JSON.stringify(run))
    const m = r.party[i], max = maxHpOf(m), p = r.bag.shift()
    const heal = rollDice(p.dice).total
    m.hp = Math.min(max, (m.hp ?? max) + heal); if (m.hp >= max) m.hp = null
    setRun(r)
    setSheet(null); setToast({ lines: [`🧪 ${m.ch.name} +${heal} HP`] })
  }

  // ---- no run yet: pick a party ----
  if (!run) return <RunStart heroes={heroes} onBack={onBack} onStart={(list, from) => setRun(newRun({ heroes: list, from }))} />

  return (
    <main className={`run-screen${fastMotion ? ' fast' : ''}`}>
      <header className="char-top quest-top">
        {onBack && <button className="icon-btn" onClick={onBack} aria-label="Back to the quests">‹</button>}
        <h1>Training run</h1>
        <span className="muted small">{run.over ? 'Done!' : `Act ${actOf(run.stage || 1).n} · stage ${run.stage}/${STAGES}`}{run.attempt > 1 ? ` · try ${run.attempt}` : ''}</span>
      </header>
      <PartyBar run={run} onPotion={() => setSheet({ kind: 'potion' })} />
      <div className="run-map-box">
        <RunMap run={run} onPick={pick} picked={picked?.id} />
        {toast && <button className="run-toast" role="status" onClick={() => setToast(null)} aria-label={`${toast.lines.join('. ')}. Tap to close`}>{toast.lines.map((l, i) => <span key={i}>{l}</span>)}</button>}
      </div>
      {picked && !run.over ? (
        <div className="run-go" role="group" aria-label={`Stage ${picked.stage}: ${KIND[picked.kind].name}`}>
          <svg viewBox="-16 -16 32 32" width="30" height="30" aria-hidden="true"><StopIcon kind={picked.kind} /></svg>
          <span className="run-go-text"><strong>{picked.kind === 'boss' ? actOf(picked.stage).boss.title : KIND[picked.kind].name}</strong><small>Stage {picked.stage} · {picked.kind === 'boss' ? (actOf(picked.stage).boss.final ? 'The last boss: win it to win the run' : `Ends act ${actOf(picked.stage).n}`) : KIND[picked.kind].what}</small></span>
          <button className="btn primary" onClick={() => go(picked)}>Go</button>
        </div>
      ) : !run.over && <p className="muted small run-hint">Tap a ringed stop</p>}
      <button className="btn ghost wide run-quit" onClick={() => setSheet({ kind: 'quit' })}>Give up this run</button>

      {sheet?.kind === 'event' && (
        <Sheet title={sheet.ev.title} onClose={() => {}}>
          <p>{sheet.ev.text}</p>
          {sheet.ev.options.map((o) => (
            <button key={o.id} className="btn wide event-opt" aria-disabled={o.needs === 'potion' && !sheet.run.bag.length} onClick={() => {
              if (o.needs === 'potion' && !sheet.run.bag.length) return
              if (o.check) { setSheet({ ...sheet, kind: 'check', opt: o }); return }
              settle(sheet, o.id)
            }}>
              <span>{o.label}</span>
              {o.check && <small>{SKILL_NAME(o.check.skill)} DC {o.check.dc} · ✓ {o.win} · ✗ {o.lose}</small>}
            </button>
          ))}
        </Sheet>
      )}
      {sheet?.kind === 'check' && (
        <Sheet title={`${SKILL_NAME(sheet.opt.check.skill)} DC ${sheet.opt.check.dc}: who rolls?`} onClose={() => setSheet({ ...sheet, kind: 'event' })}>
          <p className="muted small">✓ {sheet.opt.win} · ✗ {sheet.opt.lose}</p>
          {sheet.run.party.map((m, i) => {
            const b = skillBonus(m.ch, sheet.opt.check.skill), p = checkChance(b, sheet.opt.check.dc)
            return (
              <button key={i} className="btn wide check-hero" onClick={() => rollCheck(sheet, i)}>
                <span>{m.ch.name}</span><small>{b >= 0 ? '+' : ''}{b} · <b className={`odds ${p >= 0.65 ? 'high' : p >= 0.4 ? 'medium' : 'low'}`}>{Math.round(p * 100)}%</b></small>
              </button>
            )
          })}
        </Sheet>
      )}
      {sheet?.kind === 'note' && <Sheet title={sheet.title} onClose={() => setSheet(null)}>{sheet.check && <p className={`check-line ${sheet.check.ok ? 'ok' : 'bad'}`}>{sheet.check.ok ? '✓' : '✗'} {sheet.check.who} · {SKILL_NAME(sheet.check.skill)} {sheet.check.roll} {sheet.check.bonus >= 0 ? '+' : '−'} {Math.abs(sheet.check.bonus)} = {sheet.check.total} vs DC {sheet.check.dc}</p>}<p>{sheet.text}</p><button className="btn primary wide" onClick={() => { const go = sheet.then; setSheet(null); if (go) go() }}>{sheet.then ? 'To arms!' : 'On the road'}</button></Sheet>}
      {sheet?.kind === 'boss' && (() => { const a = actOf(sheet.node.stage), b = a.boss; return (
        <Sheet title={b.title} onClose={() => setSheet(null)}>
          <p className="muted small">{b.final ? 'The last boss' : `Act ${a.n} · ${a.name}`}</p>
          <p>{b.intro}</p>
          <ul className="boss-rules">
            <li>At half HP it is <b>bloodied</b>: {b.phase2.summon?.length ? 'help arrives and ' : ''}it fights harder.</li>
            {b.legendary && <li><b>Legendary actions</b>: after a hero's turn it can strike again ({b.legendary.max} a round).</li>}
            {b.lair && <li><b>The lair</b>: each new round, {b.lair.name.toLowerCase()} under {b.lair.count} heroes (DEX save).</li>}
            <li>{b.final ? 'Win and the run is won.' : 'Win: a long rest and its treasure.'}</li>
          </ul>
          <button className="btn primary wide" onClick={() => { const n = sheet.node, r2 = sheet.run; setSheet(null); startFightAt(r2, n) }}>Fight!</button>
          <button className="btn ghost wide" onClick={() => setSheet(null)}>Not yet</button>
        </Sheet>
      ) })()}
      {sheet?.kind === 'act' && (() => { const a = ACTS[sheet.n - 1], nx = ACTS[sheet.n]; return (
        <Sheet title={`Act ${a.n} done!`} onClose={() => setSheet(null)}>
          <p>{a.boss.name} falls{sheet.xp ? ` · +${sheet.xp} XP` : ''}. A long rest: full HP, slots and uses.</p>
          {sheet.up.length > 0 && <ul className="run-levels">{sheet.up.map((l, i) => <li key={i}>⬆ {l.name}: level {l.level}</li>)}</ul>}
          {nx && <><h2 className="act-next">Act {nx.n} · {nx.name}</h2><p className="muted">{nx.blurb}</p></>}
          <button className="btn primary wide" onClick={() => setSheet(null)}>On the road</button>
        </Sheet>
      ) })()}
      {sheet?.kind === 'fell' && (
        <Sheet title="The party fell" onClose={() => setSheet(null)}>
          <p>Reached stage {sheet.at} · best {run.best}</p>
          <p className="muted small">Back to stage 1 at your starting level, on a new road.</p>
          <button className="btn primary wide" onClick={() => setSheet(null)}>Start again</button>
        </Sheet>
      )}
      {sheet?.kind === 'won' && (
        <Sheet title="The run is won!" onClose={() => setSheet(null)}>
          <p>{ACTS[ACTS.length - 1].boss.name} is down · all five acts · {run.attempt > 1 ? `try ${run.attempt}` : 'first try!'}</p>
          <ul className="run-levels">{run.party.map((m, i) => <li key={i}>{m.ch.name}: level {m.ch.level}</li>)}</ul>
          <button className="btn primary wide" onClick={() => { setRun(null); setSheet(null) }}>A new run</button>
        </Sheet>
      )}
      {!sheet && !fight && run.loot?.length > 0 && (() => { const l = run.loot[0]; return (
        <Sheet title={l.kind === 'potion' ? 'Found: a potion' : `Found: ${l.item.name}`} onClose={() => setRun(leaveLoot(run, 0))}>
          {l.kind === 'potion' ? (
            <>
              <p>{l.potion.name} · heals {l.potion.dice}</p>
              <button className="btn primary wide" onClick={() => setRun(giveLoot(run, 0))}>Into the bag</button>
            </>
          ) : (
            <>
              <p>{l.line}</p>
              <p className="muted small">Who takes it? (this run only)</p>
              {run.party.map((m, i) => <button key={i} className="btn wide" onClick={() => setRun(giveLoot(run, 0, i))}>{m.ch.name} · {derive(m.ch).cls?.name || m.ch.classId}</button>)}
              <button className="btn ghost wide" onClick={() => setRun(leaveLoot(run, 0))}>Leave it</button>
            </>
          )}
          {run.loot.length > 1 && <p className="muted small">+{run.loot.length - 1} more</p>}
        </Sheet>
      ) })()}
      {sheet?.kind === 'potion' && (
        <Sheet title={`${run.bag[0]?.name || 'Potion'} (${run.bag[0]?.dice || '2d4+2'}): who drinks?`} onClose={() => setSheet(null)}>
          
          {run.party.map((m, i) => <button key={i} className="btn wide" onClick={() => drink(i)}>{m.ch.name} · {m.hp ?? maxHpOf(m)}/{maxHpOf(m)} HP</button>)}
        </Sheet>
      )}
      {sheet?.kind === 'quit' && (
        <Sheet title="Give up this run?" onClose={() => setSheet(null)}>
          <p className="muted small">Your real sheets never change.</p>
          <button className="btn danger wide" onClick={() => { setRun(null); setSheet(null) }}>Give up</button>
          <button className="btn ghost wide" onClick={() => setSheet(null)}>Keep going</button>
        </Sheet>
      )}
    </main>
  )
}

/** Pick who goes on the run: the ready party, one of your heroes, or a party of yours (up to 4). */
function RunStart({ heroes, onStart, onBack }) {
  const [mine, setMine] = useState([])
  const toggle = (id) => setMine((l) => (l.includes(id) ? l.filter((x) => x !== id) : l.length < 4 ? [...l, id] : l))
  return (
    <main className="run-screen">
      <header className="char-top quest-top">
        {onBack && <button className="icon-btn" onClick={onBack} aria-label="Back to the quests">‹</button>}
        <h1>Training run</h1>
      </header>
      <p className="muted">5 acts of 6 stages, harder as you go: {ACTS.map((a) => a.name.replace(/^The /, '')).join(', ')}. A boss ends each act; a red dragon waits at the end. Win XP, level up, find loot. All fall: back to stage 1.</p>
      <section className="run-pick">
        <h2>The ready party</h2>
        <p className="muted small">Bryn (fighter), Wren (rogue), Mira (cleric) · level 1</p>
        <button className="btn primary wide" onClick={() => onStart(readyParty(), 'ready')}>Start with them</button>
      </section>
      <section className="run-pick">
        <h2>Your heroes</h2>
        {heroes.length === 0 ? <p className="muted small">Make a hero in the Tavern to bring them here.</p> : (
          <>
            <p className="muted small">1 to 4, at their own level</p>
            <ul className="run-mine">
              {heroes.map((h) => (
                <li key={h.id}><label><input type="checkbox" checked={mine.includes(h.id)} onChange={() => toggle(h.id)} /> {h.name || 'Hero'} · level {h.level}</label></li>
              ))}
            </ul>
            <button className="btn wide" aria-disabled={!mine.length} onClick={() => mine.length && onStart(mine.map((id) => heroes.find((h) => h.id === id)), mine.length > 1 ? 'party' : 'hero')}>
              {mine.length > 1 ? `Start with these ${mine.length}` : 'Start with this hero'}
            </button>
          </>
        )}
      </section>
    </main>
  )
}
