// Spells the board plays from their data (2026-12-02, step 3 of docs/plan-coop-and-spells.md). Numbers from spells.js
// (SRD 5.2, audited 2026-11-23 and 2026-12-01). Same shape as BOARD_SPELLS in rules-core.js, plus:
//   half: true      a save that halves the damage (areas halve unless half: false)
//   cond: {...}     what a failed save (or a hit: onHit) leaves: id = blinded | poisoned | paralyzed | restrained |
//                   incap | unconscious | charmed | frightened | outlined; until = 'conc' | 'caster-next' (end of the
//                   caster's next turn) | 'damage' | 'fight'; repeat = the ability saved again at the end of each of its
//                   turns; escape = the ability checked when it uses its action to break free (Restrained); then =
//                   the condition a failed repeat save turns into (Sleep)
//   also: [...]     more conditions at once; prone: true knocks Prone; noReaction: its reaction is spent
//   buff: {...}     on a friend (or self): ac, acMin, maxHp, temp (dice), resist [types], weapon (+1), favor (dice on
//                   weapon hits), images, invisible ('normal' | 'greater'), blur, deathWard, heroism, expedite
//   targets/multi   several creatures (multi: you pick them; heals and buffs pick the most hurt / nearest)
//   only: 'humanoid', choose: true (an area that leaves out your friends), lifesteal, cures [conditions]
//   up              what a higher slot adds when the `higher` text can't say it ({ dice }, { beams }, { targets })
// Shapes: sphere (radius, at a point), square (side, at a point), cone, line (from you), cube (from you).

const A = 'action', B = 'bonus'
export const SPELL_PLAY = {
  // cantrips
  'acid-splash': { kind: 'area', shape: 'sphere', size: 5, time: A, level: 0, range: 60, save: 'DEX', dice: '1d6', type: 'acid', aim: 'area', half: false },
  'chill-touch': { kind: 'attack', time: A, level: 0, range: 5, dice: '1d10', type: 'necrotic', aim: 'foe' },
  'poison-spray': { kind: 'attack', time: A, level: 0, range: 30, dice: '1d12', type: 'poison', aim: 'foe' },
  'starry-wisp': { kind: 'attack', time: A, level: 0, range: 60, dice: '1d8', type: 'radiant', aim: 'foe' },
  // level 1
  'color-spray': { kind: 'area', shape: 'cone', size: 15, time: A, level: 1, range: 15, save: 'CON', aim: 'area', cond: { id: 'blinded', until: 'caster-next' } },
  'dissonant-whispers': { kind: 'save', time: A, level: 1, range: 60, save: 'WIS', dice: '3d6', type: 'psychic', aim: 'foe', half: true, noReaction: true },
  entangle: { kind: 'area', shape: 'square', size: 20, time: A, level: 1, range: 90, save: 'STR', aim: 'area', conc: true, cond: { id: 'restrained', until: 'conc', escape: 'STR' }, leave: { terrain: { d: true } } },
  'faerie-fire': { kind: 'area', shape: 'square', size: 20, time: A, level: 1, range: 60, save: 'DEX', aim: 'area', conc: true, cond: { id: 'outlined', until: 'conc' } },
  grease: { kind: 'area', shape: 'square', size: 10, time: A, level: 1, range: 60, save: 'DEX', aim: 'area', prone: true, leave: { terrain: { d: true }, trigger: ['enter', 'end'] } },
  'inflict-wounds': { kind: 'save', time: A, level: 1, range: 5, save: 'CON', dice: '2d10', type: 'necrotic', aim: 'foe', half: true },
  'ray-of-sickness': { kind: 'attack', time: A, level: 1, range: 60, dice: '2d8', type: 'poison', aim: 'foe', onHit: { id: 'poisoned', until: 'caster-next' } },
  sleep: { kind: 'area', shape: 'sphere', size: 5, time: A, level: 1, range: 60, save: 'WIS', aim: 'area', conc: true, choose: true, cond: { id: 'incap', until: 'conc', repeat: 'WIS', then: { id: 'unconscious', until: 'damage' } } },
  'hideous-laughter': { kind: 'save', time: A, level: 1, range: 30, save: 'WIS', aim: 'foe', conc: true, prone: true, cond: { id: 'incap', until: 'conc', repeat: 'WIS' } },
  'shield-of-faith': { kind: 'buff', time: B, level: 1, range: 60, aim: 'friend', conc: true, buff: { ac: 2 } },
  heroism: { kind: 'buff', time: A, level: 1, range: 5, aim: 'friend', conc: true, buff: { heroism: true } },
  'false-life': { kind: 'buff', time: A, level: 1, range: 0, aim: 'self', buff: { temp: '2d4+4' } },
  'divine-favor': { kind: 'buff', time: B, level: 1, range: 0, aim: 'self', buff: { favor: '1d4' } },
  'expeditious-retreat': { kind: 'buff', time: B, level: 1, range: 0, aim: 'self', conc: true, buff: { expedite: true } },
  // level 2
  aid: { kind: 'buff', time: A, level: 2, range: 30, aim: 'self', targets: 3, buff: { maxHp: 5 } },
  barkskin: { kind: 'buff', time: B, level: 2, range: 5, aim: 'friend', buff: { acMin: 17 } },
  'blindness-deafness': { kind: 'save', time: A, level: 2, range: 120, save: 'CON', aim: 'foe', cond: { id: 'blinded', until: 'fight', repeat: 'CON' } },
  blur: { kind: 'buff', time: A, level: 2, range: 0, aim: 'self', conc: true, buff: { blur: true } },
  'hold-person': { kind: 'save', time: A, level: 2, range: 60, save: 'WIS', aim: 'foe', conc: true, only: 'humanoid', multi: true, targets: 1, cond: { id: 'paralyzed', until: 'conc', repeat: 'WIS' } },
  invisibility: { kind: 'buff', time: A, level: 2, range: 5, aim: 'friend', conc: true, buff: { invisible: 'normal' } },
  'lesser-restoration': { kind: 'cure', time: B, level: 2, range: 5, aim: 'friend', cures: ['blinded', 'deafened', 'paralyzed', 'poisoned'] },
  'magic-weapon': { kind: 'buff', time: B, level: 2, range: 5, aim: 'friend', buff: { weapon: 1 } },
  'mind-spike': { kind: 'save', time: A, level: 2, range: 120, save: 'WIS', dice: '3d8', type: 'psychic', aim: 'foe', half: true, conc: true },
  'mirror-image': { kind: 'buff', time: A, level: 2, range: 0, aim: 'self', buff: { images: 3 } },
  'misty-step': { kind: 'teleport', time: B, level: 2, range: 30, aim: 'square', sight: true },
  'scorching-ray': { kind: 'attack', time: A, level: 2, range: 120, dice: '2d6', type: 'fire', aim: 'foe', beams: 3, up: { beams: 1 } },
  web: { kind: 'area', shape: 'square', size: 20, time: A, level: 2, range: 60, save: 'DEX', aim: 'area', conc: true, cond: { id: 'restrained', until: 'conc', escape: 'STR' }, leave: { terrain: { d: true }, trigger: ['start', 'enter'] } },
  // level 3
  fear: { kind: 'area', shape: 'cone', size: 30, time: A, level: 3, range: 30, save: 'WIS', aim: 'area', conc: true, cond: { id: 'frightened', until: 'conc' } },
  'hypnotic-pattern': { kind: 'area', shape: 'square', size: 30, time: A, level: 3, range: 120, save: 'WIS', aim: 'area', conc: true, cond: { id: 'charmed', until: 'damage' }, also: [{ id: 'incap', until: 'damage', speed0: true }] },
  'lightning-bolt': { kind: 'area', shape: 'line', size: 100, time: A, level: 3, range: 100, save: 'DEX', dice: '8d6', type: 'lightning', aim: 'area' },
  'mass-healing-word': { kind: 'heal', time: B, level: 3, range: 60, dice: '2d4', addMod: true, aim: 'self', targets: 6 },
  'sleet-storm': { kind: 'area', shape: 'sphere', size: 20, time: A, level: 3, range: 150, save: 'DEX', aim: 'area', conc: true, prone: true, breaksConc: true, leave: { terrain: { d: true, dark: true }, trigger: ['start', 'enter'] } },
  'vampiric-touch': { kind: 'attack', time: A, level: 3, range: 5, dice: '3d6', type: 'necrotic', aim: 'foe', conc: true, lifesteal: 0.5, again: 'action' },
  // level 4
  'black-tentacles': { kind: 'area', shape: 'square', size: 20, time: A, level: 4, range: 90, save: 'STR', dice: '3d6', type: 'bludgeoning', aim: 'area', half: false, conc: true, cond: { id: 'restrained', until: 'conc', escape: 'STR' }, leave: { terrain: { d: true }, trigger: ['start', 'enter'] } },
  blight: { kind: 'save', time: A, level: 4, range: 30, save: 'CON', dice: '8d8', type: 'necrotic', aim: 'foe', half: true },
  'ice-storm': { kind: 'area', shape: 'sphere', size: 20, time: A, level: 4, range: 300, save: 'DEX', dice: '2d10+4d6', type: 'bludgeoning', aim: 'area' },
  stoneskin: { kind: 'buff', time: A, level: 4, range: 5, aim: 'friend', conc: true, buff: { resist: ['bludgeoning', 'piercing', 'slashing'] } },
  'greater-invisibility': { kind: 'buff', time: A, level: 4, range: 5, aim: 'friend', conc: true, buff: { invisible: 'greater' } },
  'death-ward': { kind: 'buff', time: A, level: 4, range: 5, aim: 'friend', buff: { deathWard: true } },
  'dimension-door': { kind: 'teleport', time: A, level: 4, range: 500, aim: 'square' },
  // level 5
  'cone-of-cold': { kind: 'area', shape: 'cone', size: 60, time: A, level: 5, range: 60, save: 'CON', dice: '8d8', type: 'cold', aim: 'area' },
  contagion: { kind: 'save', time: A, level: 5, range: 5, save: 'CON', dice: '11d8', type: 'necrotic', aim: 'foe', cond: { id: 'poisoned', until: 'fight' } },
  'flame-strike': { kind: 'area', shape: 'sphere', size: 10, time: A, level: 5, range: 60, save: 'DEX', dice: '10d6', type: 'fire', aim: 'area', up: { dice: '2d6' } },
  'hold-monster': { kind: 'save', time: A, level: 5, range: 90, save: 'WIS', aim: 'foe', conc: true, multi: true, targets: 1, cond: { id: 'paralyzed', until: 'conc', repeat: 'WIS' } },
  'mass-cure-wounds': { kind: 'heal', time: A, level: 5, range: 60, dice: '5d8', addMod: true, aim: 'self', targets: 6 },
  // level 6 and up
  'circle-of-death': { kind: 'area', shape: 'sphere', size: 60, time: A, level: 6, range: 150, save: 'CON', dice: '8d8', type: 'necrotic', aim: 'area' },
  disintegrate: { kind: 'save', time: A, level: 6, range: 60, save: 'DEX', dice: '10d6+40', type: 'force', aim: 'foe' },
  'freezing-sphere': { kind: 'area', shape: 'sphere', size: 60, time: A, level: 6, range: 300, save: 'CON', dice: '10d6', type: 'cold', aim: 'area' },
  harm: { kind: 'save', time: A, level: 6, range: 60, save: 'CON', dice: '14d6', type: 'necrotic', aim: 'foe', half: true },
  heal: { kind: 'heal', time: A, level: 6, range: 60, dice: '70', aim: 'friend', cures: ['blinded', 'deafened', 'poisoned'] },
  sunbeam: { kind: 'area', shape: 'line', size: 60, time: A, level: 6, range: 60, save: 'CON', dice: '6d8', type: 'radiant', aim: 'area', conc: true, again: 'action', cond: { id: 'blinded', until: 'caster-next' } },
  'finger-of-death': { kind: 'save', time: A, level: 7, range: 60, save: 'CON', dice: '7d8+30', type: 'necrotic', aim: 'foe', half: true },
  sunburst: { kind: 'area', shape: 'sphere', size: 60, time: A, level: 8, range: 150, save: 'CON', dice: '12d6', type: 'radiant', aim: 'area', cond: { id: 'blinded', until: 'fight', repeat: 'CON' } },
}

// Step 4 (2026-12-02): spells with their own rules.
//   again: 'action' | 'bonus'   while you concentrate on it, cast it again with that part of your turn and no slot
//   kind 'zone'   stays on the board while you concentrate (Moonbeam, Flaming Sphere, Spike Growth, Conjure Animals):
//                 trigger = when it hurts ('cast': where it appears, 'end': a creature ending its turn in it, 'move':
//                 where it is moved to); perMove = damage for every 5 ft walked in it, no save
//   kind 'smite'  readies your next melee weapon hit (Searing, Ensnaring, Shining Smite)
//   burst         Ice Knife: after the attack, hit or miss, the target and those within 5 ft save
//   poly          Polymorph: a failed save turns the creature into this beast (temporary HP = its HP)
Object.assign(SPELL_PLAY, {
  'spiritual-weapon': { kind: 'attack', time: B, level: 2, range: 60, dice: '1d8', addMod: true, type: 'force', aim: 'foe', conc: true, again: 'bonus', fromAfar: true },
  'call-lightning': { kind: 'area', shape: 'sphere', size: 5, time: A, level: 3, range: 120, save: 'DEX', dice: '3d10', type: 'lightning', aim: 'area', conc: true, again: 'action' },
  moonbeam: { kind: 'zone', shape: 'sphere', size: 5, time: A, level: 2, range: 120, save: 'CON', dice: '2d10', type: 'radiant', half: true, aim: 'area', conc: true, again: 'action', trigger: ['cast', 'end', 'move'] },
  'flaming-sphere': { kind: 'zone', shape: 'sphere', size: 5, time: A, level: 2, range: 60, save: 'DEX', dice: '2d6', type: 'fire', half: true, aim: 'area', conc: true, again: 'bonus', trigger: ['end', 'move'] },
  'spike-growth': { kind: 'zone', shape: 'sphere', size: 20, time: A, level: 2, range: 150, dice: '2d4', type: 'piercing', aim: 'area', conc: true, perMove: true, trigger: [] },
  'conjure-animals': { kind: 'zone', shape: 'sphere', size: 10, time: A, level: 3, range: 60, save: 'DEX', dice: '3d10', type: 'slashing', half: false, aim: 'area', conc: true, again: 'bonus', trigger: ['cast', 'end', 'move'], friendly: true },
  haste: { kind: 'buff', time: A, level: 3, range: 30, aim: 'friend', conc: true, buff: { haste: true, ac: 2 } },
  slow: { kind: 'area', shape: 'square', size: 40, time: A, level: 3, range: 120, save: 'WIS', aim: 'area', conc: true, choose: true, cond: { id: 'slow', until: 'conc', repeat: 'WIS' } },
  bane: { kind: 'save', time: A, level: 1, range: 30, save: 'CHA', aim: 'foe', conc: true, multi: true, targets: 3, cond: { id: 'baned', until: 'conc' } },
  banishment: { kind: 'save', time: A, level: 4, range: 30, save: 'CHA', aim: 'foe', conc: true, multi: true, targets: 1, cond: { id: 'banished', until: 'conc' } },
  polymorph: { kind: 'save', time: A, level: 4, range: 60, save: 'WIS', aim: 'foe', conc: true, cond: { id: 'polymorphed', until: 'conc', form: 'frog' } },
  'dispel-magic': { kind: 'dispel', time: A, level: 3, range: 120, aim: 'any' },
  revivify: { kind: 'revive', time: A, level: 3, range: 5, aim: 'friend' },
  'searing-smite': { kind: 'smite', time: B, level: 1, range: 0, aim: 'self', smite: { dice: '1d6', type: 'fire' }, up: { smite: '1d6' } },
  'ensnaring-strike': { kind: 'smite', time: B, level: 1, range: 0, aim: 'self', conc: true, smite: { save: 'STR', cond: { id: 'restrained', until: 'conc', escape: 'STR' } } },
  'shining-smite': { kind: 'smite', time: B, level: 2, range: 0, aim: 'self', conc: true, smite: { dice: '2d6', type: 'radiant', cond: { id: 'outlined', until: 'conc' } }, up: { smite: '1d6' } },
  'ice-knife': { kind: 'attack', time: A, level: 1, range: 60, dice: '1d10', type: 'piercing', aim: 'foe', burst: { save: 'DEX', dice: '2d6', type: 'cold' }, up: { burst: '1d6' } },
  shillelagh: { kind: 'buff', time: B, level: 0, range: 0, aim: 'self', buff: { shillelagh: true } },
  'true-strike': { kind: 'truestrike', time: A, level: 0, range: 5, aim: 'foe' },
  'spare-the-dying': { kind: 'stabilize', time: A, level: 0, range: 15, aim: 'friend' },
})

// Step 4 of docs/plan-solo-spells-2026-12-03.md (2026-12-04): spells that change the map. Numbers from spells.js.
//   leave: {...}      an area spell's ground stays (while you concentrate, or the whole fight): terrain and triggers
//   terrain           what the zone lays on the board: d (difficult), rough (×4 cost), dark (no sight into or through),
//                     wall (solid, opaque), glass (solid, see-through: Wall of Force), wind (stops arrows: Wind Wall)
//   shape: 'wall'     a straight row of squares through the spot you pick, across the line from you (size = its length)
//   trigger           also 'start' (a creature starting its turn in it), 'enter' (moving in, once a turn), 'owner-start'
//                     (at the caster's turn: Faithful Hound bites a foe next to it)
//   near              the end-of-turn harm also reaches creatures this many feet from it (Wall of Fire)
//   drift             the cloud moves this far away from you at the start of each of your turns (Cloudkill)
//   nauseate          a failed save at the start of its turn: no action, no bonus action (Stinking Cloud)
//   silence           no spells with a spoken part in it, no thunder damage
//   pool              it vanishes after dealing this much damage (Guardian of Faith)
//   keepOut           an aura round you that your foes can't step into (Antilife Shell; Undead and Constructs can)
//   cond 'sealed'     out of the fight while you concentrate: no turns, no harm, seen in its bubble (Resilient Sphere)
Object.assign(SPELL_PLAY, {
  'fog-cloud': { kind: 'zone', shape: 'sphere', size: 20, time: A, level: 1, range: 120, aim: 'area', conc: true, trigger: [], terrain: { dark: true } },
  darkness: { kind: 'zone', shape: 'sphere', size: 15, time: A, level: 2, range: 60, aim: 'area', conc: true, trigger: [], terrain: { dark: true } },
  silence: { kind: 'zone', shape: 'sphere', size: 20, time: A, level: 2, range: 120, aim: 'area', conc: true, trigger: [], silence: true },
  'gust-of-wind': { kind: 'area', shape: 'line', size: 60, time: A, level: 2, range: 60, save: 'STR', aim: 'area', conc: true, again: 'bonus', push: 15 },
  'plant-growth': { kind: 'zone', shape: 'sphere', size: 20, time: A, level: 3, range: 150, aim: 'area', trigger: [], terrain: { rough: true } }, // you leave the rest of its 100-ft circle untouched, as the spell lets you
  'stinking-cloud': { kind: 'zone', shape: 'sphere', size: 20, time: A, level: 3, range: 90, save: 'CON', aim: 'area', conc: true, trigger: ['start'], terrain: { dark: true }, nauseate: true },
  'wind-wall': { kind: 'zone', shape: 'wall', size: 50, time: A, level: 3, range: 120, save: 'STR', dice: '4d8', type: 'bludgeoning', half: true, aim: 'area', conc: true, trigger: ['cast'], terrain: { wind: true } },
  'wall-of-fire': { kind: 'zone', shape: 'wall', size: 60, time: A, level: 4, range: 120, save: 'DEX', dice: '5d8', type: 'fire', half: true, aim: 'area', conc: true, trigger: ['cast', 'enter', 'end'], near: 10, terrain: { dark: true }, up: { dice: '1d8' } },
  'resilient-sphere': { kind: 'save', time: A, level: 4, range: 30, save: 'DEX', aim: 'foe', conc: true, cond: { id: 'sealed', until: 'conc' } },
  'guardian-of-faith': { kind: 'zone', shape: 'sphere', size: 10, time: A, level: 4, range: 30, save: 'DEX', dice: '20', type: 'radiant', half: true, aim: 'area', friendly: true, trigger: ['enter', 'start'], pool: 60 },
  'faithful-hound': { kind: 'zone', shape: 'sphere', size: 5, time: A, level: 4, range: 30, save: 'DEX', dice: '4d8', type: 'force', half: false, aim: 'area', friendly: true, trigger: ['owner-start'] },
  cloudkill: { kind: 'zone', shape: 'sphere', size: 20, time: A, level: 5, range: 120, save: 'CON', dice: '5d8', type: 'poison', half: true, aim: 'area', conc: true, trigger: ['cast', 'start', 'enter'], terrain: { dark: true }, drift: 10, up: { dice: '1d8' } },
  'insect-plague': { kind: 'zone', shape: 'sphere', size: 20, time: A, level: 5, range: 300, save: 'CON', dice: '4d10', type: 'piercing', half: true, aim: 'area', conc: true, trigger: ['cast', 'enter', 'end'], terrain: { d: true }, up: { dice: '1d10' } },
  'wall-of-stone': { kind: 'zone', shape: 'wall', size: 50, time: A, level: 5, range: 120, aim: 'area', conc: true, trigger: [], terrain: { wall: true } },
  'wall-of-force': { kind: 'zone', shape: 'wall', size: 50, time: A, level: 5, range: 120, aim: 'area', conc: true, trigger: [], terrain: { glass: true } },
  'antilife-shell': { kind: 'zone', shape: 'sphere', size: 10, time: A, level: 5, range: 0, aim: 'self', conc: true, trigger: [], keepOut: true },
  'wall-of-ice': { kind: 'zone', shape: 'wall', size: 50, time: A, level: 6, range: 120, save: 'DEX', dice: '10d6', type: 'cold', half: true, aim: 'area', conc: true, trigger: ['cast'], terrain: { wall: true }, up: { dice: '2d6' } },
  'wall-of-thorns': { kind: 'zone', shape: 'wall', size: 60, time: A, level: 6, range: 120, save: 'DEX', dice: '7d8', type: 'piercing', half: true, aim: 'area', conc: true, trigger: ['cast', 'enter'], terrain: { d: true, dark: true }, up: { dice: '1d8' } },
  'blade-barrier': { kind: 'zone', shape: 'wall', size: 100, time: A, level: 6, range: 90, save: 'DEX', dice: '6d10', type: 'force', half: true, aim: 'area', conc: true, trigger: ['cast', 'enter', 'start'], terrain: { d: true } },
  forcecage: { kind: 'area', shape: 'square', size: 10, time: A, level: 7, range: 100, aim: 'area', conc: true, choose: true, cond: { id: 'sealed', until: 'conc' } },
  earthquake: { kind: 'zone', shape: 'sphere', size: 100, time: A, level: 8, range: 500, save: 'DEX', aim: 'area', conc: true, trigger: ['cast', 'start'], terrain: { d: true }, prone: true, breaksConc: true },
  'incendiary-cloud': { kind: 'zone', shape: 'sphere', size: 20, time: A, level: 8, range: 150, save: 'DEX', dice: '10d8', type: 'fire', half: true, aim: 'area', conc: true, trigger: ['cast', 'enter', 'end'], terrain: { dark: true }, drift: 10 },
  'prismatic-wall': { kind: 'zone', shape: 'wall', size: 60, time: A, level: 9, range: 60, aim: 'area', trigger: [], terrain: { wall: true } },
})

// Step 5 of docs/plan-solo-spells-2026-12-03.md (2026-12-04): every other spell. Numbers from spells.js, our own words.
//   note            what the spell does on the board when that's less (or other) than the whole spell (the spell sheet shows it)
//   cond            new ones: pacified (won't fight; ends when hurt or with `wake`), commanded (loses its next turn), confused
//                   (a d10 each turn), dominated (fights for the caster; hurtSave: a save each time it's hurt), hampered,
//                   enfeebled, reduced, haunted (disadvantage on attacks), dancing, levitated (no moving, out of melee
//                   reach), petrified / shifted (out of the fight), nomagic, phantasm, acid (later: damage at the end of its
//                   next turn), cursed, compelled, rooted, stunned; hurt: damage on each failed repeat save (true = the
//                   spell's dice); after: `then` only after that many failed repeat saves; dc: its own DC (Maze)
//   readyOnly       the first casting only readies it (Flame Blade, Dragon's Breath); `again` uses it on later turns
//   kind 'pw'       Power Words (pw: kill | stun | heal); 'divine' Divine Word; 'wish'; 'timestop'; 'shape' Shapechange;
//                   'prism' Prismatic Spray; 'none' no effect in a fight (Enthrall)
//   buff            new flags: ward, pfe, sanctuary, bond, saveBonus, hope, holy, lifeAura, fireShield, freeMove, glide,
//                   speedMin, blink, ethereal, globe, elemental, enhance, acBase, resistPick
//   vsFoe           a buff that is a save on a foe (Enlarge/Reduce); saveAdv: the target saves with advantage (charms in a
//                   fight); sure: the damage lands either way (Heat Metal); noSave; missHalf (Acid Arrow); plus: a second
//                   damage type (Meteor Swarm); curse (Bestow Curse); pool (Mass Heal); healFriends (Conjure Celestial)
const ALL = ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder']
const charm = (level, only) => ({ kind: 'save', time: A, level, range: 30, save: 'WIS', saveAdv: true, aim: 'foe', ...(only ? { only } : {}), multi: true, targets: 1, up: { targets: 1 }, cond: { id: 'pacified', until: 'damage' }, note: "It saves with advantage (you're fighting it); on a failure it won't fight until it's hurt." })
const dominate = (level, only) => ({ kind: 'save', time: A, level, range: 60, save: 'WIS', saveAdv: true, aim: 'foe', ...(only ? { only } : {}), conc: true, cond: { id: 'dominated', until: 'conc', hurtSave: 'WIS' }, note: 'It saves with advantage; on a failure it fights for you, saving again each time it is hurt.' })
Object.assign(SPELL_PLAY, {
  // cantrips
  resistance: { kind: 'buff', time: A, level: 0, range: 5, aim: 'friend', conc: true, buff: { ward: '1d4' }, note: 'The first damage it takes each turn is 1d4 less (any type).' },
  'sorcerous-burst': { kind: 'attack', time: A, level: 0, range: 120, dice: '1d8', type: 'fire', aim: 'foe', note: 'Fire here; the extra dice on 8s are left out.' },
  // level 1
  'animal-friendship': { kind: 'save', time: A, level: 1, range: 30, save: 'WIS', aim: 'foe', only: 'beast', multi: true, targets: 1, up: { targets: 1 }, cond: { id: 'pacified', until: 'damage' }, note: "A Beast that fails won't fight until it's hurt." },
  'charm-person': charm(1, 'humanoid'),
  command: { kind: 'save', time: A, level: 1, range: 60, save: 'WIS', aim: 'foe', multi: true, targets: 1, up: { targets: 1 }, cond: { id: 'commanded', until: 'fight' }, note: '"Halt!": on a failure it loses its next turn.' },
  jump: { kind: 'buff', time: B, level: 1, range: 5, aim: 'friend', buff: { glide: true }, note: 'It leaps over rough ground: difficult terrain costs nothing extra.' },
  'mage-armor': { kind: 'buff', time: A, level: 1, range: 5, aim: 'friend', buff: { acBase: 13 }, note: 'AC 13 + DEX, when that is better than its AC now.' },
  'protection-from-evil-and-good': { kind: 'buff', time: A, level: 1, range: 5, aim: 'friend', conc: true, buff: { pfe: true }, note: "Aberrations, Celestials, Elementals, Fey, Fiends and Undead have disadvantage to hit it and can't charm or frighten it." },
  sanctuary: { kind: 'buff', time: B, level: 1, range: 30, aim: 'friend', buff: { sanctuary: true }, note: 'A foe must pass a WIS save to attack it or hit it with a spell; it ends if the ward attacks or casts at a foe.' },
  // level 2
  'acid-arrow': { kind: 'attack', time: A, level: 2, range: 90, dice: '4d4', type: 'acid', aim: 'foe', missHalf: true, onHit: { id: 'acid', until: 'fight', later: '2d4', type: 'acid' }, up: { dice: '1d4' } },
  'calm-emotions': { kind: 'area', shape: 'sphere', size: 20, time: A, level: 2, range: 60, save: 'CHA', aim: 'area', conc: true, choose: true, only: 'humanoid', cond: { id: 'pacified', until: 'conc', wake: true }, note: "Humanoid foes that fail stop fighting until it ends or they're hurt." },
  'dragons-breath': { kind: 'area', shape: 'cone', size: 15, time: B, level: 2, range: 15, save: 'DEX', dice: '3d6', type: 'fire', aim: 'area', conc: true, readyOnly: true, again: 'action', up: { dice: '1d6' }, note: 'You take the breath yourself (fire). Casting it readies it; breathe with your action, this turn or later.' },
  'enhance-ability': { kind: 'buff', time: A, level: 2, range: 5, aim: 'friend', conc: true, buff: { enhance: true }, up: { targets: 1 }, note: 'Advantage on its STR and DEX checks: grapples, shoves, breaking free.' },
  'enlarge-reduce': { kind: 'buff', time: A, level: 2, range: 30, aim: 'any', conc: true, buff: { favor: '1d4' }, vsFoe: { save: 'CON', name: 'Reduce', cond: { id: 'reduced', until: 'conc' } }, note: 'On a friend: Enlarge, +1d4 weapon damage. On a foe: Reduce (CON save), disadvantage on its attacks.' },
  enthrall: { kind: 'none', time: A, level: 2, range: 60, aim: 'self', conc: true, none: 'Foes fighting you shrug it off', note: 'Does nothing in a fight: those fighting you succeed on the save.' },
  'flame-blade': { kind: 'attack', time: B, level: 2, range: 5, dice: '3d6', addMod: true, type: 'fire', aim: 'foe', conc: true, readyOnly: true, again: 'action', up: { dice: '1d6' }, note: 'Casting it (a bonus action) puts the blade in your hand; strike with it as your action.' },
  'heat-metal': { kind: 'save', time: A, level: 2, range: 60, save: 'CON', dice: '2d8', type: 'fire', aim: 'foe', conc: true, sure: true, again: 'bonus', cond: { id: 'hampered', until: 'caster-next' }, up: { dice: '1d8' }, note: '2d8 fire either way; a failed CON save and it has disadvantage on attacks until your next turn ends. Again each turn as a bonus action.' },
  levitate: { kind: 'save', time: A, level: 2, range: 60, save: 'CON', aim: 'foe', conc: true, cond: { id: 'levitated', until: 'conc', speed0: true }, note: "A foe that fails floats up: it can't move, and melee can't reach it (nor can it swing down)." },
  'phantasmal-force': { kind: 'save', time: A, level: 2, range: 60, save: 'INT', dice: '2d8', type: 'psychic', aim: 'foe', conc: true, cond: { id: 'phantasm', until: 'conc', repeat: 'INT', hurt: true }, note: '2d8 psychic on a failure, and again each time it fails its INT save at the end of its turn.' },
  'protection-from-poison': { kind: 'buff', time: A, level: 2, range: 5, aim: 'friend', buff: { resist: ['poison'] }, cures: ['poisoned'] },
  'ray-of-enfeeblement': { kind: 'save', time: A, level: 2, range: 60, save: 'CON', aim: 'foe', conc: true, cond: { id: 'enfeebled', until: 'conc', repeat: 'CON' }, note: 'Disadvantage on its attacks until it saves (at the end of each of its turns).' },
  suggestion: { kind: 'save', time: A, level: 2, range: 30, save: 'WIS', aim: 'foe', conc: true, cond: { id: 'pacified', until: 'conc', wake: true }, note: "\"Leave us be\": on a failure it stops fighting until the spell ends or it's hurt." },
  'warding-bond': { kind: 'buff', time: A, level: 2, range: 5, aim: 'friend', buff: { ac: 1, saveBonus: 1, resist: ALL, bond: true }, note: '+1 AC and saves, resistance to all damage; you take the same damage it does.' },
  // level 3
  'beacon-of-hope': { kind: 'buff', time: A, level: 3, range: 30, aim: 'self', targets: 12, conc: true, buff: { hope: true }, note: 'You and friends within 30 ft: advantage on WIS and death saves, and healing heals the most it can.' },
  'bestow-curse': { kind: 'save', time: A, level: 3, range: 5, save: 'WIS', aim: 'foe', conc: true, curse: '1d8', cond: { id: 'cursed', until: 'conc' }, note: 'The curse you pick here: your hits on it deal 1d8 more.' },
  blink: { kind: 'buff', time: A, level: 3, range: 0, aim: 'self', buff: { blink: true }, note: 'At the end of each of your turns, a d6: on 4–6 you are out of reach until your next turn.' },
  fly: { kind: 'buff', time: A, level: 3, range: 5, aim: 'friend', conc: true, buff: { glide: true, speedMin: 60 }, up: { targets: 1 }, note: 'Speed 60 ft over any ground (difficult terrain costs nothing extra).' },
  'protection-from-energy': { kind: 'buff', time: A, level: 3, range: 5, aim: 'friend', conc: true, buff: { resistPick: ['acid', 'cold', 'fire', 'lightning', 'thunder'] }, note: 'Resistance to the energy your foes use (fire if none).' },
  // level 4
  'aura-of-life': { kind: 'buff', time: A, level: 4, range: 30, aim: 'self', targets: 12, conc: true, buff: { resist: ['necrotic'], lifeAura: true }, note: 'You and friends within 30 ft when you cast it: resist necrotic, and a friend at 0 HP gets 1 HP back at the start of its turn.' },
  'charm-monster': charm(4),
  compulsion: { kind: 'area', shape: 'sphere', size: 30, time: A, level: 4, range: 0, save: 'WIS', aim: 'self', conc: true, choose: true, cond: { id: 'compelled', until: 'conc', repeat: 'WIS', speed0: true }, note: "Foes within 30 ft that fail can't move on their own until they save." },
  confusion: { kind: 'area', shape: 'sphere', size: 10, time: A, level: 4, range: 90, save: 'WIS', aim: 'area', conc: true, cond: { id: 'confused', until: 'conc', repeat: 'WIS' }, up: { size: 5 }, note: 'No reactions or bonus actions; each turn a d10, and on 1–6 it loses the turn.' },
  'conjure-minor-elementals': { kind: 'buff', time: A, level: 4, range: 0, aim: 'self', conc: true, buff: { elemental: '2d8' }, note: 'Your hits on creatures within 15 ft deal 2d8 more.' },
  'conjure-woodland-beings': { kind: 'aura', size: 10, time: A, level: 4, range: 0, save: 'WIS', dice: '5d8', type: 'force', aim: 'self', conc: true, up: { dice: '1d8' } },
  'dominate-beast': dominate(4, 'beast'),
  'fire-shield': { kind: 'buff', time: A, level: 4, range: 0, aim: 'self', buff: { fireShield: '2d8' }, note: 'The warm shield: resist cold, and a melee hit from within 5 ft burns the attacker for 2d8 fire.' },
  'freedom-of-movement': { kind: 'buff', time: A, level: 4, range: 5, aim: 'friend', buff: { freeMove: true }, cures: ['restrained', 'paralyzed'], up: { targets: 1 }, note: "Difficult terrain costs nothing extra; magic can't Paralyze or Restrain it; it slips free of grapples." },
  'phantasmal-killer': { kind: 'save', time: A, level: 4, range: 120, save: 'WIS', dice: '4d10', type: 'psychic', aim: 'foe', conc: true, cond: { id: 'haunted', until: 'conc', repeat: 'WIS', hurt: true }, up: { dice: '1d10' } },
  'vitriolic-sphere': { kind: 'area', shape: 'sphere', size: 20, time: A, level: 4, range: 150, save: 'DEX', dice: '10d4', type: 'acid', aim: 'area', cond: { id: 'acid', until: 'fight', later: '5d4', type: 'acid' }, up: { dice: '2d4' } },
  // level 5
  'arcane-hand': { kind: 'attack', time: A, level: 5, range: 120, dice: '5d8', type: 'force', aim: 'foe', conc: true, again: 'bonus', fromAfar: true, up: { dice: '2d8' }, note: 'The hand punches (5d8 force) when you cast it and as a bonus action on later turns.' },
  'conjure-elemental': { kind: 'zone', shape: 'sphere', size: 5, time: A, level: 5, range: 60, save: 'DEX', dice: '8d8', type: 'lightning', half: true, aim: 'area', conc: true, friendly: true, trigger: ['cast', 'start', 'enter'], cond: { id: 'restrained', until: 'caster-next' }, up: { dice: '1d8' }, note: 'An air spirit: foes in its square or next to it save (DEX) or take 8d8 lightning and are Restrained.' },
  'dispel-evil-and-good': { kind: 'buff', time: A, level: 5, range: 0, aim: 'self', conc: true, buff: { pfe: true }, note: "Otherworldly creatures have disadvantage to hit you and can't charm or frighten you." },
  'dominate-person': dominate(5, 'humanoid'),
  'greater-restoration': { kind: 'cure', time: A, level: 5, range: 5, aim: 'friend', cures: ['charmed', 'pacified', 'dominated', 'cursed', 'enfeebled', 'reduced', 'haunted', 'nomagic'] },
  mislead: { kind: 'buff', time: A, level: 5, range: 0, aim: 'self', conc: true, buff: { invisible: 'normal' }, note: 'You turn Invisible until you attack or cast; the double is left out.' },
  telekinesis: { kind: 'save', time: A, level: 5, range: 60, save: 'STR', aim: 'foe', conc: true, again: 'action', cond: { id: 'restrained', until: 'caster-next' }, note: 'Held in the air: Restrained until your next turn ends; again each turn with your action.' },
  // level 6
  'chain-lightning': { kind: 'save', time: A, level: 6, range: 150, save: 'DEX', dice: '10d8', type: 'lightning', aim: 'foe', half: true, multi: true, targets: 4, up: { targets: 1 }, note: 'One bolt and three leaps: pick up to four foes.' },
  'conjure-fey': { kind: 'attack', time: A, level: 6, range: 60, dice: '3d12', addMod: true, type: 'psychic', aim: 'foe', conc: true, again: 'bonus', fromAfar: true, onHit: { id: 'frightened', until: 'caster-next' }, up: { dice: '1d12' }, note: 'A fey spirit strikes (3d12 psychic, Frightened) when you cast it and as a bonus action on later turns.' },
  eyebite: { kind: 'save', time: A, level: 6, range: 60, save: 'WIS', aim: 'foe', conc: true, again: 'action', cond: { id: 'unconscious', until: 'damage' }, note: 'Asleep on a failure (until hurt); again each turn with your action.' },
  'flesh-to-stone': { kind: 'save', time: A, level: 6, range: 60, save: 'CON', aim: 'foe', conc: true, cond: { id: 'restrained', until: 'conc', repeat: 'CON', after: 2, then: { id: 'petrified', until: 'fight' } }, note: 'Restrained; three failed saves in all and it turns to stone.' },
  'globe-of-invulnerability': { kind: 'buff', time: A, level: 6, range: 0, aim: 'self', conc: true, buff: { globe: 5 }, up: {}, note: "Foes' spells of level 5 or lower can't reach you." },
  'irresistible-dance': { kind: 'save', time: A, level: 6, range: 30, save: 'WIS', aim: 'foe', conc: true, cond: { id: 'dancing', until: 'conc', repeat: 'WIS', speed0: true } },
  'mass-suggestion': { kind: 'save', time: A, level: 6, range: 60, save: 'WIS', aim: 'foe', multi: true, targets: 12, cond: { id: 'pacified', until: 'damage' }, note: "Up to twelve foes: those that fail stop fighting until they're hurt." },
  // level 7
  'arcane-sword': { kind: 'attack', time: A, level: 7, range: 90, dice: '4d12', addMod: true, type: 'force', aim: 'foe', conc: true, again: 'bonus', fromAfar: true, note: 'The sword strikes when you cast it and as a bonus action on later turns.' },
  'conjure-celestial': { kind: 'zone', shape: 'sphere', size: 10, time: A, level: 7, range: 90, save: 'DEX', dice: '6d12', type: 'radiant', half: true, aim: 'area', conc: true, again: 'bonus', trigger: ['cast', 'enter', 'move'], healFriends: '4d12', up: { dice: '1d12' }, note: 'A pillar of light: friends in it heal 4d12, foes save (DEX) or take 6d12 radiant. Move it as a bonus action.' },
  'delayed-blast-fireball': { kind: 'area', shape: 'sphere', size: 20, time: A, level: 7, range: 150, save: 'DEX', dice: '12d6', type: 'fire', aim: 'area', up: { dice: '1d6' }, note: 'Here the bead bursts at once.' },
  'divine-word': { kind: 'divine', time: B, level: 7, range: 30, aim: 'self', note: 'Foes within 30 ft save (CHA). On a failure: 20 HP or less dies; 30 or less Stunned, Blinded and Deafened; 40 Blinded and Deafened; 50 Deafened.' },
  etherealness: { kind: 'buff', time: A, level: 7, range: 0, aim: 'self', buff: { ethereal: 'long' }, note: 'You step half out of the world: nothing can reach you; it ends when you attack or cast at a foe.' },
  'fire-storm': { kind: 'area', shape: 'square', size: 30, time: A, level: 7, range: 150, save: 'DEX', dice: '7d10', type: 'fire', aim: 'area', choose: true, note: 'The cubes go round your friends.' },
  'plane-shift': { kind: 'save', time: A, level: 7, range: 5, save: 'CHA', aim: 'foe', cond: { id: 'shifted', until: 'fight' }, note: 'On a foe you touch: a CHA save or it is sent to another plane for the rest of the fight.' },
  'prismatic-spray': { kind: 'prism', shape: 'cone', size: 60, time: A, level: 7, range: 60, save: 'DEX', dice: '12d6', aim: 'area', note: 'A d8 for each creature picks its ray: fire, acid, lightning, poison or cold (12d6), indigo (Restrained, then stone), violet (Blinded), or two rays.' },
  'reverse-gravity': { kind: 'area', shape: 'sphere', size: 50, time: A, level: 7, range: 100, save: 'DEX', aim: 'area', conc: true, cond: { id: 'levitated', until: 'conc', speed0: true }, note: "Those who fail fall upward and hang there: no moving, and melee can't reach them." },
  // level 8
  'antimagic-field': { kind: 'zone', shape: 'sphere', size: 10, time: A, level: 8, range: 0, aim: 'self', conc: true, trigger: [], antimagic: true, note: 'No spells in the field (yours either), and none reach in.' },
  befuddlement: { kind: 'save', time: A, level: 8, range: 150, save: 'INT', dice: '10d12', type: 'psychic', aim: 'foe', half: true, cond: { id: 'nomagic', until: 'fight' }, note: "On a failure it can't cast spells for the rest of the fight." },
  'dominate-monster': dominate(8),
  'holy-aura': { kind: 'buff', time: A, level: 8, range: 30, aim: 'self', targets: 12, conc: true, buff: { holy: true }, note: 'You and friends within 30 ft: advantage on saves, and attacks against you have disadvantage.' },
  maze: { kind: 'save', time: A, level: 8, range: 60, save: 'INT', noSave: true, aim: 'foe', conc: true, cond: { id: 'banished', until: 'conc' }, note: 'No save: it is lost in the maze until your concentration ends.' },
  'power-word-stun': { kind: 'pw', pw: 'stun', time: A, level: 8, range: 60, aim: 'foe', note: '150 HP or less: Stunned (a CON save at the end of each of its turns). More: speed 0 until your next turn ends.' },
  // level 9
  'mass-heal': { kind: 'heal', time: A, level: 9, range: 60, dice: '0', pool: 700, aim: 'self', targets: 12, cures: ['blinded', 'deafened', 'poisoned'], note: '700 HP of healing shared out, the most hurt first.' },
  'meteor-swarm': { kind: 'area', shape: 'sphere', size: 40, time: A, level: 9, range: 999, save: 'DEX', dice: '20d6', type: 'fire', plus: { dice: '20d6', type: 'bludgeoning' }, aim: 'area', note: 'One 40-ft blast here (the spell drops four).' },
  'power-word-heal': { kind: 'pw', pw: 'heal', time: A, level: 9, range: 60, aim: 'friend' },
  'power-word-kill': { kind: 'pw', pw: 'kill', time: A, level: 9, range: 60, dice: '12d12', aim: 'foe', note: '100 HP or less: it dies. More: 12d12 psychic.' },
  shapechange: { kind: 'shape', time: A, level: 9, range: 0, aim: 'self', conc: true, note: 'You take the strongest form your level allows (an adult red dragon at 17).' },
  'storm-of-vengeance': { kind: 'zone', shape: 'sphere', size: 300, time: A, level: 9, range: 999, save: 'CON', dice: '2d6', type: 'thunder', half: false, aim: 'area', conc: true, friendly: true, trigger: ['cast', 'start'], note: 'Here: the storm spares your friends, and each turn it hits foes under it (CON save or 2d6 thunder).' },
  'time-stop': { kind: 'timestop', time: A, level: 9, range: 0, aim: 'self', note: '1d4 + 1 more turns in a row; it ends if you hurt anyone.' },
  'true-polymorph': { kind: 'save', time: A, level: 9, range: 30, save: 'WIS', aim: 'foe', conc: true, cond: { id: 'polymorphed', until: 'conc', form: 'frog' }, note: 'A foe that fails becomes a frog.' },
  weird: { kind: 'area', shape: 'sphere', size: 30, time: A, level: 9, range: 120, save: 'WIS', dice: '10d10', type: 'psychic', aim: 'area', conc: true, choose: true, cond: { id: 'frightened', until: 'conc', repeat: 'WIS', hurt: '5d10', type: 'psychic' } },
  wish: { kind: 'wish', time: A, level: 9, range: 0, aim: 'self', note: 'On the board: up to ten friends regain all their HP and shake off what foes did to them.' },
})

// Step 6 (2026-12-04): the reaction spells play on the board as reactions (rules-core: counterspeller, hurt, fall),
// with the same Ask / Always / Never prefs as Shield. Listed in the spell sheet; never cast on your own turn.
Object.assign(SPELL_PLAY, {
  counterspell: { kind: 'react', time: 'reaction', level: 3, range: 60, aim: 'self', note: "When a foe within 60 ft casts a spell: it makes a CON save or the spell fails (it keeps the slot). Uses your reaction and a level 3 slot." },
  'hellish-rebuke': { kind: 'react', time: 'reaction', level: 1, range: 60, aim: 'self', note: 'When a foe you see hurts you: it makes a DEX save, 2d10 fire or half. Uses your reaction and a level 1 slot.' },
  'feather-fall': { kind: 'react', time: 'reaction', level: 1, range: 60, aim: 'self', note: 'When you or a friend within 60 ft falls: no falling damage. Uses your reaction and a level 1 slot.' },
})

// Step 7 (2026-12-04): summons with their own stat blocks (rules-core `summonBodies`, SRD 5.2.1): units on your side that
// act right after you, scaled by the slot, gone at 0 HP or when your concentration ends. `forms`: picked in the spell sheet.
Object.assign(SPELL_PLAY, {
  'giant-insect': { kind: 'summon', summon: 'insect', forms: ['spider', 'centipede', 'wasp'], time: 'action', level: 4, range: 60, aim: 'square', conc: true, note: 'A Large insect fights for you, right after your turn (you play it). Spider: Web Bolt (Speed 0). Centipede: Venomous Spew (Poisoned). Wasp: flies. More AC, HP and attacks with a higher slot. The jab\'s 1d4 poison is counted with its piercing.' },
  'animate-objects': { kind: 'summon', summon: 'object', forms: ['medium', 'large', 'huge'], time: 'action', level: 5, range: 120, aim: 'square', conc: true, note: 'Objects fight for you, right after your turn (you play them): as many Medium ones as your spellcasting modifier (Large count 2, Huge 3). Commanding them needs no bonus action here.' },
  'summon-dragon': { kind: 'summon', summon: 'dragon', forms: ['fire', 'cold', 'lightning', 'acid', 'poison'], time: 'action', level: 5, range: 60, aim: 'square', conc: true, note: 'A Large draconic spirit flies in and fights right after your turn (you play it): Rend attacks and a 30-ft breath every turn of the type you pick. You resist that type too while it stays.' },
})
