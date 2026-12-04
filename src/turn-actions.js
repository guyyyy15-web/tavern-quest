// What a hero can do this turn beyond weapons and spells: class features and the basic actions, each with its cost in
// the turn's parts (action, bonus, reaction, an attack of the Attack action, movement) and in class resources. Pure: the
// board draws buttons from it and the turn panel shows what's left; tests/actions.test.mjs checks it.
import { gap, foes, friends, META_COST, canHide, doorsToClose } from './rules-core.js'

const C = (k, n = 1) => ({ k, n })
/** Short words for a cost list: "bonus · 1 Focus". */
export function costText(cost = []) {
  const word = { action: 'action', bonus: 'bonus', reaction: 'reaction', attack: '1 attack', free: 'free', focus: 'Focus', sorcery: 'SP', channel: 'Channel', inspiration: 'Inspiration', wild: 'Wild Shape', lay: 'HP from the pool', move: 'ft' }
  return cost.map((c) => (['action', 'bonus', 'reaction', 'attack', 'free'].includes(c.k) ? word[c.k] : c.k === 'move' ? `${c.n} ft` : c.k === 'lay' ? 'pool HP' : `${c.n} ${word[c.k] || c.k}`)).join(' · ')
}
const can = (u, k) => (k === 'action' ? !!u.action : k === 'bonus' ? !!u.bonus : k === 'attack' ? !!(u.action || u.attacksLeft > 0) : k === 'reaction' ? !!u.reaction : true)

/**
 * The actions for unit u in state s: [{ id, name, icon, cost, note, aim, intent, options?, ok, why, on?, group }].
 * aim: 'none' (do it now) | 'foe' | 'adjacent-foe' | 'friend' | 'friend-touch' | 'any' | 'square'. `options` (a small
 * choice before aiming): [{ id, label, patch, cost }]. `on`: a readied toggle (Stunning Strike).
 */
export function turnActions(s, u) {
  if (u?.dm || u?.summon) return creatureActions(u) // a creature the DM plays (live fights) or a summon: its breath, web, spew
  if (!u || u.side !== 'hero') return []
  const out = []
  const add = (x) => {
    const lack = (x.cost || []).find((c) => !can(u, c.k))
    const why = x.why || (lack ? `${lack.k === 'attack' ? 'Action' : lack.k[0].toUpperCase() + lack.k.slice(1)} already used` : '')
    out.push({ group: 'class', aim: 'none', ...x, ok: !why, why })
  }
  const nextToFoe = foes(s, u).some((f) => gap(s, u, f) === 1)
  const focus = u.focus?.left ?? 0

  // ---- class features
  if (u.recklessOk) add({ id: 'reckless', name: 'Reckless Attack', icon: 'board.rage', cost: [C('free')], note: 'adv on melee · foes adv on you', intent: { t: 'reckless' }, why: u.reckless ? 'Already reckless' : !u.action ? 'Before your first attack' : '' })
  if (u.steadyAim) add({ id: 'aim', name: 'Steady Aim', icon: 'board.aim', cost: [C('bonus')], note: 'adv on next attack · no moving', intent: { t: 'aim' }, why: (u.walked || 0) > 0 ? "You've moved" : u.aimed ? 'Aimed' : '' })
  if (u.focus) {
    if (u.flurry) add({ id: 'flurry', name: 'Flurry of Blows', icon: 'board.flurry', cost: [C('bonus'), C('focus')], note: `${u.flurry} unarmed strikes`, aim: 'foe', shots: u.flurry, intent: { t: 'flurry' },
      options: u.openHand ? [{ id: 'topple', label: 'Topple (DEX save → Prone)' }, { id: 'push', label: 'Push 15 ft (STR save)' }, { id: 'addle', label: 'Addle (no reactions)' }].map((o) => ({ ...o, patch: { technique: o.id } })) : null,
      why: !u.tookAttack ? 'Take the Attack action first' : focus < 1 ? 'No Focus Points' : '' })
    add({ id: 'patient', name: 'Patient Defense', icon: 'board.dodge', cost: [C('bonus')], note: 'Disengage · +1 Focus: and Dodge', intent: { t: 'patient' },
      options: [{ id: 'free', label: 'Disengage', patch: { focus: false }, cost: [C('bonus')] }, { id: 'focus', label: 'Disengage + Dodge', patch: { focus: true }, cost: [C('bonus'), C('focus')], off: focus < 1 }] })
    add({ id: 'step', name: 'Step of the Wind', icon: 'board.dash', cost: [C('bonus')], note: 'Dash · +1 Focus: Disengage too, jump ×2', intent: { t: 'step' },
      options: [{ id: 'free', label: 'Dash', patch: { focus: false }, cost: [C('bonus')] }, { id: 'focus', label: 'Dash + Disengage, jump ×2', patch: { focus: true }, cost: [C('bonus'), C('focus')], off: focus < 1 }] })
    if (u.stunning) add({ id: 'stun', name: 'Stunning Strike', icon: 'board.stun', cost: [C('focus')], note: u.stunArmed ? 'on your next hit' : `CON DC ${u.focus.dc} or Stunned`, intent: { t: 'stun' }, on: !!u.stunArmed, why: u.stunUsed ? 'Once a turn' : !u.stunArmed && focus < 1 ? 'No Focus Points' : '' })
  }
  if (u.inspiration) add({ id: 'inspire', name: 'Bardic Inspiration', icon: 'board.inspire', cost: [C('bonus'), C('inspiration')], note: `d${u.inspiration.die} to a friend`, aim: 'friend-far', intent: { t: 'inspire' }, why: u.inspiration.uses < 1 ? 'None left' : !friends(s, u).length ? 'No friend to inspire' : '' })
  if (u.channel?.spark) add({ id: 'spark', name: 'Divine Spark', icon: 'board.spark', cost: [C('action'), C('channel')], note: `${u.channel.dice}d8+${u.channel.wis} heal or harm · 30 ft`, aim: 'any', intent: { t: 'spark' }, why: u.channel.uses < 1 ? 'None left' : '' })
  if (u.channel?.turn) add({ id: 'turn', name: 'Turn Undead', icon: 'board.turn', cost: [C('action'), C('channel')], note: `undead in 30 ft: WIS save${u.channel.sear ? ' + Sear' : ''}`, intent: { t: 'turn' }, why: u.channel.uses < 1 ? 'None left' : !foes(s, u).some((f) => f.type === 'undead' && gap(s, u, f) <= 6) ? 'No undead within 30 ft' : '' })
  if (u.layHands != null) add({ id: 'layhands', name: 'Lay on Hands', icon: 'board.heal', cost: [C('bonus'), C('lay')], note: `${u.layHands} HP in the pool`, aim: 'friend-touch', intent: { t: 'layhands' }, why: u.layHands < 1 ? 'The pool is empty' : '' })
  if (u.wild) add({ id: 'wildshape', name: u.shape ? 'Back to yourself' : 'Wild Shape', icon: 'board.wild', cost: [C('bonus'), ...(u.shape ? [] : [C('wild')])], note: u.shape ? `now: ${u.shape.form.replace(/-/g, ' ')}` : `+${u.wild.temp} temp HP`, intent: { t: 'wildshape' },
    options: u.shape ? [{ id: 'back', label: 'Back to yourself', patch: { form: null } }] : u.wild.forms.map((f) => ({ id: f, label: f.replace(/-/g, ' ').replace(/^\w/, (c) => c.toUpperCase()), patch: { form: f } })), why: !u.shape && u.wild.uses < 1 ? 'None left' : '' })
  if (u.innate != null) add({ id: 'innate', name: 'Innate Sorcery', icon: 'board.spark', cost: [C('bonus')], note: 'DC +1, adv on spell attacks', intent: { t: 'innate' }, why: u.innateOn ? 'On' : u.innate < 1 ? 'None left' : '' })
  if (u.sorcery) add({ id: 'font', name: 'Font of Magic', icon: 'board.spark', cost: [C('bonus')], note: 'Sorcery Points → a slot', intent: { t: 'font' },
    options: [[1, 2], [2, 3], [3, 5]].map(([L, n]) => ({ id: `L${L}`, label: `Level ${L} slot`, patch: { level: L }, cost: [C('bonus'), C('sorcery', n)], off: u.sorcery.left < n })), why: u.sorcery.left < 2 ? 'Not enough points' : '' })

  // ---- basic actions (2024)
  const basic = (x) => add({ group: 'basic', ...x })
  // the extra Light-weapon attack (with Nick: free once a turn) after attacking with a Light weapon
  const off = u.lightAttack && !u.offhandUsed && u.attacks.find((w) => w.light && w.id !== u.lightAttack)
  if (off) {
    const nick = !u.nickUsed && (off.mastery === 'nick' || u.attacks.find((w) => w.id === u.lightAttack)?.mastery === 'nick')
    add({ id: 'offhand', name: `Off-hand ${off.name}`, icon: `w.${off.id}`, cost: [C(nick ? 'free' : 'bonus')], note: `${off.damage.replace(/\+\d+$/, '')}${nick ? ' · Nick' : ''}`, aim: 'foe', intent: { t: 'attack', attack: off.id, offhand: true } })
  }
  // a dying friend next to you: Stabilize (Medicine DC 10)
  const dying = Object.values(s.units).find((x) => x.side === u.side && x.dying && !x.dying.stable && gap(s, u, x) === 1)
  if (dying) add({ id: 'stabilize', name: 'Stabilize', icon: 'board.heal', cost: [C('action')], note: `${dying.name}: Medicine DC 10`, aim: 'friend-touch', intent: { t: 'stabilize' } })
  basic({ id: 'shove', name: 'Shove', icon: 'board.shove', cost: [C('attack')], note: `DC ${8 + (u.strMod ?? 0) + (u.prof ?? 2)} · push 5 ft or Prone`, aim: 'adjacent-foe', intent: { t: 'shove' },
    options: [{ id: 'push', label: 'Push 5 ft away', patch: { how: 'push' } }, { id: 'prone', label: 'Knock Prone', patch: { how: 'prone' } }], why: !nextToFoe ? 'Stand next to a foe' : '' })
  if (!u.grappling) basic({ id: 'grapple', name: 'Grapple', icon: 'board.grapple', cost: [C('attack')], note: `DC ${8 + (u.strMod ?? 0) + (u.prof ?? 2)} · speed 0, drag it`, aim: 'adjacent-foe', intent: { t: 'grapple' }, why: !nextToFoe ? 'Stand next to a foe' : '' })
  else basic({ id: 'release', name: 'Let go', icon: 'board.grapple', cost: [C('free')], note: `holding ${s.units[u.grappling]?.name || ''}`, intent: { t: 'release' } })
  if (u.grappled) basic({ id: 'escape', name: 'Break free', icon: 'board.grapple', cost: [C('action')], note: `DC ${u.grappled.dc}`, intent: { t: 'escape' } })
  const jump = Math.floor(((u.walked || 0) >= 10 ? (u.strScore || 10) : Math.floor((u.strScore || 10) / 2)) * (u.jumpX2 ? 2 : 1) / 5) * 5
  basic({ id: 'jump', name: 'Jump', icon: 'board.jump', cost: [C('move', jump)], note: `up to ${jump} ft${(u.walked || 0) < 10 ? ' (15+ after 10 ft run)'.replace('15+', `${Math.floor((u.strScore || 10) / 5) * 5}`) : ''}`, aim: 'square', range: jump, intent: { t: 'jump' }, why: jump < 5 ? 'Too short' : u.ft < 5 ? 'No movement left' : u.grappled || u.restrained ? "Can't jump now" : '' })
  const hideOk = canHide(s, u)
  basic({ id: 'hide', name: 'Hide', icon: 'board.hide', group: u.cunning ? 'class' : 'basic', cost: [C(u.cunning && u.bonus ? 'bonus' : 'action')], note: `Stealth +${u.stealth ?? 0} vs DC 15 · unseen: adv`, intent: { t: 'hide', bonus: !!(u.cunning && u.bonus) }, why: u.hidden ? 'Hidden' : !hideOk ? 'A foe sees you: get behind cover' : '' })
  if (s.board.doorCells?.length) basic({ id: 'door', name: 'Close door', icon: 'board.lock', cost: [C('free')], note: 'blocks sight · once a turn', intent: { t: 'door' }, why: u.doorUsed ? 'One door a turn' : !doorsToClose(s, u).length ? 'Stand next to an open door' : '' })
  basic({ id: 'dodge', name: 'Dodge', icon: 'board.dodge', cost: [C('action')], note: 'foes have disadv · adv DEX saves', intent: { t: 'dodge' }, why: u.dodging ? 'Dodging' : '' })
  return out
}

/** The sorcerer's Metamagic for the next spell: [{ id, name, cost, ok }]. */
export function metaOptions(u) {
  if (!u?.sorcery) return []
  const NAME = { quickened: 'Quickened', empowered: 'Empowered', heightened: 'Heightened', careful: 'Careful', distant: 'Distant', seeking: 'Seeking' }
  return u.sorcery.meta.filter((m) => META_COST[m] != null).map((m) => ({ id: m, name: NAME[m], cost: META_COST[m], ok: u.sorcery.left >= META_COST[m] && (m !== 'quickened' || (u.bonus && !u.castLeveled)) }))
}

/** A creature's special moves for the DM who plays it: a breath weapon and a web (Recharge 5–6). */
function creatureActions(u) {
  const out = []
  const br = u.breath
  if (br?.every) out.push({ id: 'breath', name: br.name, icon: 'board.spark', group: 'class', cost: [], aim: 'foe-range', range: br.cone, note: `${br.dice} ${br.type}, ${br.cone}-ft cone, every turn with its attacks`, intent: { t: 'breath' }, ok: !!(br.ready && (u.action || (u.multiUsed || []).length)), why: !br.ready ? 'Already breathed this turn' : 'Action already used' })
  else if (u.breath) out.push({ id: 'breath', name: u.breath.name || 'Breath', icon: 'board.spark', group: 'class', cost: [{ k: 'action', n: 1 }], aim: 'foe-range', range: u.breath.cone || 15, note: `${u.breath.dice} ${u.breath.type}, ${u.breath.cone || 15}-ft cone`, intent: { t: 'breath' }, ok: !!(u.breath.ready && u.action), why: !u.breath.ready ? 'Not recharged (5–6)' : !u.action ? 'Action already used' : '' })
  if (u.web) out.push({ id: 'web', name: 'Web', icon: 'board.grapple', group: 'class', cost: [{ k: 'action', n: 1 }], aim: 'foe-range', range: u.web.range || 30, note: `DEX ${u.web.dc} or Restrained`, intent: { t: 'web' }, ok: !!(u.web.ready && u.action), why: !u.web.ready ? 'Not recharged (5–6)' : !u.action ? 'Action already used' : '' })
  if (u.spew) out.push({ id: 'spew', name: 'Venomous Spew', icon: 'board.spark', group: 'class', cost: [{ k: 'bonus', n: 1 }], aim: 'foe-range', range: u.spew.range, note: `CON ${u.spew.dc} or Poisoned`, intent: { t: 'spew' }, ok: !!u.bonus, why: u.bonus ? '' : 'Bonus action already used' })
  return out
}
