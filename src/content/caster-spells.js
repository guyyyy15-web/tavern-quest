// The spells of the SRD 5.2 casters (step 6 of docs/plan-solo-spells-2026-12-03.md, 2026-12-04): which board spells
// each creature casts and how often, from the SRD stat blocks (Open5e "srd-2024"), numbers only. dc: its spell save DC;
// attack / mod: its spell attack and ability modifier (from its spellcasting ability and proficiency when the block
// gives only the DC). spells: id → 'will' (at will) or n (n a day: once per fight here); bonus: cast as a bonus action
// (Misty Step, Divine Aid). share: a pool several spells draw on (Divine Aid: n a day for any of them).
// protect: Protective Magic, n a day: Counterspell or Shield as a reaction. Spells for outside a fight are left out
// (Detect Magic, Light, Mage Hand, Scrying…), and so are those the board can't use for a creature (Mage Armor is in its AC).
export const CASTERS = {
  mage: { dc: 14, attack: 6, mod: 3, spells: { fireball: 2, invisibility: 2, 'cone-of-cold': 1, fly: 1, 'misty-step': 3 }, protect: 3 },
  archmage: { dc: 17, attack: 9, mod: 5, spells: { invisibility: 'will', 'lightning-bolt': 2, fly: 2, 'cone-of-cold': 1, 'misty-step': 3 }, protect: 3 },
  lich: { dc: 20, attack: 12, mod: 5, spells: { 'dispel-magic': 'will', fireball: 'will', invisibility: 'will', 'lightning-bolt': 'will', 'dimension-door': 2, 'plane-shift': 2, 'chain-lightning': 1, 'finger-of-death': 1, 'power-word-kill': 1 }, protect: 99 },
  priest: { dc: 13, attack: 5, mod: 3, spells: { 'spirit-guardians': 1 }, share: { aid: 3 }, aid: ['bless', 'dispel-magic', 'healing-word', 'lesser-restoration'] },
  'priest-acolyte': { dc: 12, attack: 4, mod: 2, share: { aid: 1 }, aid: ['bless', 'healing-word', 'sanctuary'] },
  druid: { dc: 13, attack: 5, mod: 3, spells: { entangle: 2, thunderwave: 2, moonbeam: 1 } },
  'cultist-fanatic': { dc: 12, attack: 4, mod: 2, spells: { 'hold-person': 1, command: 2, 'spiritual-weapon': 2 } },
}
export const BONUS_CASTS = new Set(['misty-step', 'spiritual-weapon'])
