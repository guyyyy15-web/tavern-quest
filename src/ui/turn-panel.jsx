// The turn's extra pieces on the board (2026-12-02, Guy and Tamir's notes): class features and basic actions with their
// costs, the resources panel (everything left this turn and what each option costs), the reaction question
// (Ask / Always / Never prefs), and Metamagic for the next spell. The rules are in rules-core.js and turn-actions.js.
import React, { useState } from 'react'
import { Sheet, GameIcon } from './common.jsx'
import { getSetting, setSetting } from './store.js'
import { resourcesOf, REACTIONS, useBestiary, hasSlot } from '../rules-core.js'
import { turnActions, costText, metaOptions } from '../turn-actions.js'
import { monsterById } from '../content/monsters.js'

useBestiary(monsterById) // Wild Shape reads the beasts' stat blocks

/** Reaction prefs, kept on this phone: opportunity attacks always, the rest ask (only when they would change the outcome). */
export const REACT_DEFAULT = { oa: 'always', shield: 'ask', uncanny: 'ask', deflect: 'ask' }
export const reactPrefs = () => ({ ...REACT_DEFAULT, ...getSetting('react', {}) })
/** The state with this phone's reaction prefs on every hero the player controls. */
export function withPrefs(s) {
  const p = reactPrefs()
  return { ...s, units: Object.fromEntries(Object.entries(s.units).map(([id, u]) => [id, u.side === 'hero' && !u.ai ? { ...u, react: p } : u])) }
}
/** Which reactions this hero has (for the prefs sheet). */
const reactionsOf = (u) => ['oa', ...(u.shieldSpell ? ['shield'] : []), ...(u.uncanny ? ['uncanny'] : []), ...(u.deflect ? ['deflect'] : []), ...(u.counterspell ? ['counter'] : []), ...(u.rebuke ? ['rebuke'] : []), ...(u.featherFall ? ['feather'] : [])]

/** The question when a reaction set to Ask comes up: what happens, Yes / No, and "always / never from now on". */
export function ReactionAsk({ ask, s, onAnswer }) {
  const n = (id) => s.units[id]?.name || id
  const me = s.units[ask.id]
  const line = ask.kind === 'shield' ? (ask.damage != null ? `${n(ask.attacker)}'s Magic Missile: ${ask.damage} damage. Cast Shield (a level 1 slot) to take none?` : `${n(ask.attacker)} rolled ${ask.total} against AC ${ask.ac}. Cast Shield (+5 AC, a level 1 slot) to make it miss?`)
    : ask.kind === 'uncanny' ? `${n(ask.attacker)} hits for ${ask.damage}. Uncanny Dodge to take ${Math.floor(ask.damage / 2)}?`
    : ask.kind === 'deflect' ? `${n(ask.attacker)} hits for ${ask.damage}. Deflect Attacks (−1d10 + ${me?.deflect?.split('+')[1] || ''})?`
    : ask.kind === 'counter' ? `${n(ask.caster)} casts ${ask.spell} (level ${ask.level}). Counterspell it (a level 3 slot)?`
    : ask.kind === 'rebuke' ? `${n(ask.attacker)} hurt you for ${ask.damage}. Hellish Rebuke (2d10 fire, a level 1 slot)?`
    : ask.kind === 'feather' ? `${n(ask.target)} is falling ${ask.ft} ft. Feather Fall (a level 1 slot) to take no damage?`
    : `${n(ask.target)} is leaving your reach. Take an opportunity attack?`
  const remember = (pref) => setSetting('react', { ...getSetting('react', {}), [ask.kind]: pref })
  return (
    <div className="react-ask" role="alertdialog" aria-label={`Reaction: ${ask.name}`}>
      <p><GameIcon id="board.reaction" size={20} /> <b>{n(ask.id)}: {ask.name}?</b> <small className="muted">(your reaction)</small></p>
      <p className="react-line">{line}</p>
      <div className="react-btns">
        <button className="btn primary" onClick={() => onAnswer(true)}>Yes</button>
        <button className="btn" onClick={() => onAnswer(false)}>No</button>
      </div>
      <p className="react-more">
        <button className="linkish" onClick={() => { remember('always'); onAnswer(true) }}>Always yes</button> ·{' '}
        <button className="linkish" onClick={() => { remember('never'); onAnswer(false) }}>Never ask</button>
      </p>
    </div>
  )
}

/** The turn's resources as a short row; a tap opens everything left and what each option costs. */
export function ResourceRow({ s, u, myTurn, onOpen }) {
  if (!u) return null
  const r = resourcesOf(u)
  const pip = (x) => <span key={x.id} className={`res-pip ${x.kind}${x.left > 0 ? ' on' : ''}`}>{x.id === 'move' ? `${x.left} ft` : x.kind === 'turn' ? x.name.replace(' action', '') : `${x.left}/${x.max} ${shortRes(x)}`}</span>
  return (
    <button className="res-row" onClick={onOpen} aria-label="Your resources and what things cost">
      {(myTurn ? r.filter((x) => x.kind === 'turn') : r.filter((x) => x.id === 'reaction')).map(pip)}
      {r.filter((x) => x.kind !== 'turn').slice(0, 3).map(pip)}
      <span className="res-more" aria-hidden>ⓘ</span>
    </button>
  )
}
const shortRes = (x) => ({ focus: 'Focus', sorcery: 'SP', channel: 'Channel', wild: 'Wild', lay: 'pool', rage: 'Rage', surge: 'Surge', innate: 'Innate', marks: 'Marks', temp: 'temp' }[x.id] || (x.kind === 'slot' ? `L${x.id.slice(5)}` : x.name.split(' ')[0]))

/** Everything this turn: what's left, and every option with its cost (and why it's not possible now). */
export function ResourceSheet({ s, u, onClose, onPrefs }) {
  const r = resourcesOf(u)
  const acts = turnActions(s, u)
  const attackCost = (u.perAction || 1) > 1 ? `action (${u.perAction} attacks)` : 'action'
  const spells = (u.spells || []).map((sp) => ({ id: sp.id, name: sp.id.replace(/(^|-)(\w)/g, (m, d, c) => (d ? ' ' : '') + c.toUpperCase()), cost: `${sp.time === 'bonus' ? 'bonus' : sp.time === 'reaction' ? 'reaction' : 'action'}${sp.level ? (sp.uses > 0 ? ` · free (${sp.uses})` : ` · level ${sp.level} slot`) : ' · cantrip'}${sp.kind === 'dm' ? ' · DM decides' : ''}`, ok: (sp.time === 'bonus' ? u.bonus : u.action) && (!sp.level || (hasSlot(u, sp.level) && !u.slotUsed)) }))
  return (
    <Sheet title={`${u.name}: this turn`} onClose={onClose}>
      <ul className="res-list">
        {r.map((x) => <li key={x.id} className={x.left > 0 ? '' : 'spent'}><span>{x.name}</span><b className="mono">{x.unit === 'ft' ? `${x.left} ft` : x.max > 1 || x.kind !== 'turn' ? `${x.left}/${x.max}` : x.left ? 'ready' : 'used'}</b>{x.extra && <small className="muted">{x.extra}</small>}</li>)}
      </ul>
      <h3 className="res-h">What things cost</h3>
      <ul className="cost-list">
        {u.attacks.map((a) => <li key={a.id} className={u.action || u.attacksLeft > 0 ? '' : 'spent'}><span>{a.name}</span><small>{attackCost}</small></li>)}
        {spells.map((x) => <li key={x.id} className={x.ok ? '' : 'spent'}><span>{x.name}</span><small>{x.cost}</small></li>)}
        {acts.map((x) => <li key={x.id} className={x.ok ? '' : 'spent'}><span>{x.name}</span><small>{costText(x.cost)}{x.ok ? '' : ` · ${x.why}`}</small></li>)}
        <li><span>Dash / Disengage</span><small>{u.cunning ? 'action or bonus (Cunning Action)' : 'action'}</small></li>
      </ul>
      <p className="muted small">One spell slot a turn (2024 rules). Reactions come back at the start of your turn.</p>
      <button className="btn wide" onClick={onPrefs}>Reactions: when to ask…</button>
    </Sheet>
  )
}

/** Ask / Always / Never for each reaction this hero has. */
export function ReactionPrefs({ u, onClose }) {
  const [p, setP] = useState(reactPrefs())
  const set = (k, v) => { const n = { ...p, [k]: v }; setP(n); setSetting('react', n) }
  const help = { oa: 'A foe leaves your reach', shield: 'Only when +5 AC turns a hit into a miss', uncanny: 'Halve the damage of a hit', deflect: 'Take 1d10 + DEX + level off a hit', counter: 'A foe within 60 ft casts a spell', rebuke: 'A foe you see hurts you', feather: 'You or a friend falls' }
  return (
    <Sheet title="Reactions" onClose={onClose}>
      <p className="muted small">Ask pops up only when the reaction would change what happens.</p>
      {reactionsOf(u).map((k) => (
        <div key={k} className="pref-row">
          <span><b>{REACTIONS[k]}</b><small className="muted">{help[k]}</small></span>
          <span className="seg" role="radiogroup" aria-label={REACTIONS[k]}>
            {['ask', 'always', 'never'].map((v) => <button key={v} role="radio" aria-checked={p[k] === v} aria-pressed={p[k] === v} onClick={() => set(k, v)}>{v[0].toUpperCase() + v.slice(1)}</button>)}
          </span>
        </div>
      ))}
    </Sheet>
  )
}

/** Class features and basic actions as action-bar buttons. `mode` is the board's mode ('cls:<id>' while aiming). */
export function ClassActions({ s, u, myTurn, mode, group, onPick }) {
  const list = turnActions(s, u).filter((x) => x.group === group)
  return list.map((x) => (
    <button key={x.id} className={`act cls${mode === `cls:${x.id}` || x.on ? ' on' : ''}`} aria-pressed={mode === `cls:${x.id}` || !!x.on} aria-disabled={!myTurn || !x.ok}
      onClick={() => onPick(x)} title={x.ok ? x.note : x.why}>
      <GameIcon id={x.icon} size={22} /><span>{x.name}</span><small className="odds-line">{x.ok ? x.note : x.why}</small><i className="act-badge">{costText(x.cost)}</i>
    </button>
  ))
}

/** A short choice before an action (Shove: push or prone; Wild Shape: which beast…). */
export function OptionSheet({ x, onPick, onClose }) {
  return (
    <Sheet title={x.name} onClose={onClose}>
      <div className="opt-list">
        {x.options.map((o) => <button key={o.id} className="btn wide" aria-disabled={!!o.off} onClick={() => !o.off && onPick(o)}>{o.label}{o.cost ? <small className="muted"> · {costText(o.cost)}</small> : null}</button>)}
      </div>
    </Sheet>
  )
}

/** Metamagic for the next spell (sorcerers): toggles with their point cost. */
export function MetaBar({ u, picked, onToggle }) {
  const list = metaOptions(u)
  if (!list.length) return null
  return (
    <div className="meta-bar" role="group" aria-label={`Metamagic, ${u.sorcery.left} Sorcery Points`}>
      <GameIcon id="board.meta" size={18} /><small>{u.sorcery.left} SP</small>
      {list.map((m) => <button key={m.id} className={`chip${picked.includes(m.id) ? ' on' : ''}`} aria-pressed={picked.includes(m.id)} aria-disabled={!m.ok && !picked.includes(m.id)} onClick={() => (m.ok || picked.includes(m.id)) && onToggle(m.id)}>{m.name} · {m.cost}</button>)}
    </div>
  )
}
