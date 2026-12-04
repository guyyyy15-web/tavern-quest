// Which spells belong on the battle board (2026-12-02, Guy: "every spell they can use in a fight, not Light").
// Pure data + small helpers, no import of spells.js: callers pass the spell object (from derive()'s spellcasting).
// A spell is for fights when it is cast in an action, a bonus action or a reaction AND it does something in a fight:
// it has mechanics in spells.js (damage, save, attack, heal, buff) or it's in FIGHT_EXTRA. NOT_FIGHT takes out the
// ones with a save that are really for talking or exploring. Spells the board can't play yet are cast as "DM decides".

/** Fight spells without damage/save/attack/heal/buff fields in spells.js. */
export const FIGHT_EXTRA = new Set([
  'resistance', 'shillelagh', 'spare-the-dying', 'true-strike',
  'expeditious-retreat', 'false-life', 'feather-fall', 'fog-cloud', 'jump',
  'blur', 'darkness', 'enhance-ability', 'invisibility', 'lesser-restoration', 'magic-weapon', 'mirror-image', 'misty-step', 'protection-from-poison', 'silence', 'warding-bond',
  'beacon-of-hope', 'blink', 'dispel-magic', 'fly', 'plant-growth', 'protection-from-energy', 'revivify',
  'aura-of-life', 'death-ward', 'dimension-door', 'freedom-of-movement', 'giant-insect', 'greater-invisibility', 'stoneskin',
  'animate-objects', 'antilife-shell', 'greater-restoration', 'mislead', 'summon-dragon', 'wall-of-force',
  'globe-of-invulnerability', 'etherealness', 'plane-shift', 'antimagic-field', 'maze',
  'power-word-heal', 'prismatic-wall', 'shapechange', 'time-stop', 'wish',
])

/** Spells with a save or a buff that are for talking, travel or exploring, not fights. */
export const NOT_FIGHT = new Set(['animal-messenger', 'detect-thoughts', 'zone-of-truth', 'modify-memory', 'seeming', 'control-water', 'longstrider'])

/** Fight spells the board shows through a class feature instead (the paladin's Smite button). */
export const BY_FEATURE = new Set(['divine-smite', 'shield'])

const QUICK = /^(Action|Bonus Action|Reaction)/i
const mechanical = (s) => !!(s.damage || s.save || s.attack || s.heal || s.buff)

/** Is this spell (a spells.js object) one for the battle board? */
export function isFightSpell(s) {
  if (!s || !QUICK.test(s.time || '') || NOT_FIGHT.has(s.id)) return false
  return mechanical(s) || FIGHT_EXTRA.has(s.id)
}

/** 'action' | 'bonus' | 'reaction' from the spell's casting time. */
export const castTime = (s) => (/^bonus/i.test(s.time) ? 'bonus' : /^reaction/i.test(s.time) ? 'reaction' : 'action')

/** Range in feet: Touch = 5, Self = 0 (Self (15-foot cone) too), Sight = 999, miles counted. */
export function rangeFt(text = '') {
  const t = String(text).toLowerCase()
  if (t.startsWith('self')) return 0
  if (t.startsWith('touch')) return 5
  if (t.startsWith('sight') || t.startsWith('unlimited') || t.startsWith('special')) return 999
  const m = /(\d[\d,]*)\s*(feet|foot|ft|mile)/.exec(t)
  if (!m) return 60
  const n = Number(m[1].replace(/,/g, ''))
  return m[2] === 'mile' ? n * 5280 : n
}

/**
 * What a higher slot adds, from the spell's `higher` text (damage/heal first, then the spell's own):
 * { dice: '1d6' } more dice of a kind, { darts: 1 } Magic Missile, { targets: 1 } Bless and the like, or null.
 */
export function upcastOf(s) {
  const text = (s.damage || s.heal)?.higher || s.higher || ''
  let m = /^\+(\d+)d(\d+) per slot level above/.exec(text)
  if (m) return { dice: `${m[1]}d${m[2]}` }
  if (/^\+1 dart per slot level/.test(text)) return { darts: 1 }
  m = /^\+(\d+) (creature|target)s? per slot level/i.exec(text)
  if (m) return { targets: Number(m[1]) }
  return null
}

/**
 * A spell played as "DM decides": it takes its part of the turn and a slot (and concentration), lands in the log
 * with its target, and the DM resolves it with the DM tools. The board's own spells (BOARD_SPELLS) are played fully.
 */
export function dmSpell(s) {
  const range = rangeFt(s.range)
  return {
    id: s.id, kind: 'dm', time: castTime(s), level: s.level, range, conc: !!s.concentration || undefined,
    aim: range === 0 ? 'self' : 'any', up: upcastOf(s) || undefined,
  }
}
