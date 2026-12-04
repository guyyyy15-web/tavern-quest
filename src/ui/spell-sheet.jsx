// Every spell the hero can use in a fight (2026-12-02, Guy): by level, with the slots left, what each costs, why one
// can't be cast now, and the slot to cast it with (higher slots: more dice, darts or targets). Spells the board
// doesn't play yet are cast as "DM decides": they take the action and the slot, and the DM resolves them.
import React, { useState } from 'react'
import { Sheet, GameIcon } from './common.jsx'
import { hasSlot } from '../rules-core.js'
import { spellById } from '../content/spells.js'

const title = (id) => spellById(id)?.name || id.replace(/(^|-)(\w)/g, (m, d, c) => (d ? ' ' : '') + c.toUpperCase())
const timeWord = { action: 'Action', bonus: 'Bonus', reaction: 'Reaction' }

/** Why this spell can't be cast now (null = it can). `dm`: a DM is at the table (DM fights). */
export function spellBlock(u, sp, { myTurn, dm }) {
  if (sp.kind === 'dm' && !dm) return 'Needs a DM: plays in DM and group fights'
  if (sp.time === 'reaction') return sp.kind === 'react' ? 'A reaction: the board offers it when it happens' : 'A reaction: when it happens, tell the DM'
  if (!myTurn) return 'Not your turn'
  if (u.shape) return 'No spells in Wild Shape'
  const again = sp.again && u.conc === sp.id // cast again while concentrating: no slot
  const time = again ? sp.again : sp.time
  if (!(time === 'bonus' ? u.bonus : u.action)) return time === 'bonus' ? 'Bonus action used' : 'Action used'
  if (sp.level > 0 && !(sp.uses > 0) && !again) {
    if (u.slotUsed) return 'One spell slot a turn'
    if (!hasSlot(u, sp.level)) return 'No slots left'
  }
  return null
}

/** The slot levels this spell can be cast with now (lowest first). */
export const slotChoices = (u, sp) => (sp.level > 0 ? Object.entries(u.slotsBy || {}).filter(([L, n]) => Number(L) >= sp.level && n > 0).map(([L]) => Number(L)).sort((a, b) => a - b) : [])

export function SpellSheet({ u, myTurn, dm, onCast, onClose }) {
  const [pick, setPick] = useState({}) // spell id → chosen slot level
  const [forms, setForms] = useState({}) // spell id → a summon's form
  const list = u.spells || []
  const levels = [...new Set(list.map((x) => x.level))].sort((a, b) => a - b)
  const slots = Object.entries(u.slotsBy || {}).filter(([, n]) => n > 0)
  return (
    <Sheet title={`${u.name}: spells`} onClose={onClose}>
      <p className="spell-slots" aria-label="Spell slots left">
        {slots.length ? slots.map(([L, n]) => <span key={L} className="res-pip slot on">L{L} ×{n}</span>) : <span className="muted small">No spell slots left</span>}
        {u.slotUsed && <small className="muted"> · slot used this turn</small>}
      </p>
      {levels.map((L) => (
        <section key={L} className="spell-group">
          <h3 className="res-h">{L === 0 ? 'Cantrips' : `Level ${L}`}</h3>
          <ul className="spell-list">
            {list.filter((x) => x.level === L).map((sp) => {
              const why = spellBlock(u, sp, { myTurn, dm })
              const again = sp.again && u.conc === sp.id // cast again while concentrating: no slot
              const choices = again ? [] : slotChoices(u, sp)
              const at = pick[sp.id] || choices[0] || sp.level
              const info = spellById(sp.id)
              return (
                <li key={sp.id} className={`spell-row${why ? ' spent' : ''}`}>
                  <div className="spell-top">
                    <b>{title(sp.id)}</b>
                    <small className="spell-cost">{again ? `${timeWord[sp.again]} · again, no slot` : timeWord[sp.time] || 'Action'}{again ? '' : sp.level ? (sp.uses > 0 ? ` · free (${sp.uses})` : ` · L${sp.level} slot`) : ' · cantrip'}{sp.range ? ` · ${sp.range >= 999 ? 'sight' : `${sp.range} ft`}` : ' · self'}{sp.conc ? ' · conc.' : ''}</small>
                  </div>
                  {info?.summary && <p className="spell-sum">{info.summary}</p>}
                  {sp.note && <p className="spell-note"><b>On the board:</b> {sp.note}</p>}
                  <div className="spell-go">
                    {sp.kind === 'dm' ? <span className="tag dm-tag"><GameIcon id="board.dmspell" size={14} /> DM decides</span> : <span className="tag">Plays on the board</span>}
                    {sp.feat && <span className="tag">{sp.feat}</span>}
                    {!why && choices.length > 1 && (sp.up || info?.higher || info?.damage?.higher || info?.heal?.higher) && (
                      <span className="seg slot-seg" role="radiogroup" aria-label={`Slot for ${title(sp.id)}`}>
                        {choices.map((c) => <button key={c} role="radio" aria-checked={c === at} aria-pressed={c === at} onClick={() => setPick({ ...pick, [sp.id]: c })}>L{c}</button>)}
                      </span>
                    )}
                    {!why && sp.forms && (
                      <span className="seg form-seg" role="radiogroup" aria-label={`Form for ${title(sp.id)}`}>
                        {sp.forms.map((fm) => <button key={fm} role="radio" aria-checked={(forms[sp.id] || sp.forms[0]) === fm} aria-pressed={(forms[sp.id] || sp.forms[0]) === fm} onClick={() => setForms({ ...forms, [sp.id]: fm })}>{fm[0].toUpperCase() + fm.slice(1)}</button>)}
                      </span>
                    )}
                    {why ? <small className="muted">{why}</small>
                      : <button className="btn primary small" onClick={() => onCast(sp, sp.level > 0 && !(sp.uses > 0) && !again ? at : null, sp.forms ? forms[sp.id] || sp.forms[0] : null)}>{again ? 'Again' : 'Cast'}{!again && sp.level > 0 && at > sp.level ? ` at L${at}` : ''}</button>}
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
      <p className="muted small">One spell slot a turn (2024 rules). A higher slot adds dice, darts or targets. Light, Mending and other spells for outside fights stay on your sheet.</p>
    </Sheet>
  )
}
