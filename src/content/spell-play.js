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
