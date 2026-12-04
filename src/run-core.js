// Training Run: a solo roguelike campaign of 30 stages in 5 acts (2026-12-03, Guy: four themed bosses and a fifth, the
// last and hardest) on a branching map. Pure (no DOM), seeded, tested in
// tests/run.test.mjs. Guy's rules (2026-12-01): the run plays on COPIES of the heroes (the real sheets never change);
// if the whole party falls, the run starts over from stage 1 at the level the heroes came in with, on a new map.
// The map: stages 1–20 bottom to top, 2–3 stops a stage, roads to the next stage's near stops; stop kinds fight,
// elite, event, rest, treasure, and the boss at 20. Fights are built for the party: a budget of monster XP from the
// heroes' levels, grown by stage and stop kind, spent on one theme's creatures (SRD 5.2) on a generated battle map.
import { makeBoard, path, key, isBlocked, footprint, fits } from './board-core.js'
import { storyMap } from './map-gen.js'
import { CASTERS } from './content/caster-spells.js'
import { monsterById } from './content/monsters.js'
import { derive } from './engine/engine.js'
import { heroUnit, monsterUnit, newFight, SIZES, spendSlot } from './rules-core.js'
import { avatarLook } from './engine/avatar.js'
import { recommend, recommendAsi } from './engine/advice.js'
import { weaponById, armorById } from './content/basics.js'
import { cleanItem, itemLine } from './content/items.js'

export const STAGES = 30
export const LANES = 4
/** Stages in an act: the act's boss stands on its last stage (6, 12, 18, 24; the final boss on 30). */
export const ACT_LEN = 6

/**
 * The five acts (our own places and names; the creatures are SRD 5.2). Each has the theme its fights come from, the
 * look of its maps, and a boss with its guards and a second phase at half HP (help arrives, it hits harder). The last
 * boss also has legendary actions (one after each hero's turn, back on its own turn) and lair actions (each new round).
 */
export const ACTS = [
  {
    n: 1, id: 'wildwood', name: 'The Wildwood', theme: 'woods', look: null, blurb: 'Old trees, hungry beasts, and something big nesting in the dark.',
    boss: { monster: 'owlbear', name: 'Rotclaw', title: 'Rotclaw, the old owlbear', guards: ['wolf', 'giant-wolf-spider'], intro: 'The nest is a ring of broken trees. Rotclaw rises from it, feathers bristling.',
      phase2: { summon: ['wolf'], dmg: 1, say: 'Rotclaw shrieks: wolves answer from the trees!' } },
  },
  {
    n: 2, id: 'warrens', name: 'The Goblin Warrens', theme: 'goblins', look: 'cave', blurb: 'Tunnels full of goblins, worgs and traps, ruled by a hobgoblin.',
    boss: { monster: 'hobgoblin-captain', name: 'Grask', title: 'Captain Grask', guards: ['goblin-boss', 'goblin-warrior', 'hobgoblin-warrior'], intro: 'A cave hall of stolen banners. Captain Grask draws a greatsword and barks orders.',
      phase2: { summon: ['goblin-warrior', 'goblin-warrior'], hit: 2, say: 'Grask blows a war horn: the warren pours in!' } },
  },
  {
    n: 3, id: 'fort', name: 'The Bandit Fort', theme: 'bandits', look: null, built: true, blurb: 'A timber fort on the hill: bandits, sellswords, and a hired mage.',
    boss: { monster: 'bandit-captain', name: 'Red Maren', title: 'Red Maren, the bandit queen', guards: ['mage', 'bandit', 'scout'], intro: "The fort's yard. Red Maren cocks her pistol; her mage's hands already glow.",
      phase2: { summon: ['bandit', 'bandit'], dmg: 2, say: 'Red Maren whistles: more blades on the walls!' } },
  },
  {
    n: 4, id: 'crypt', name: 'The Sunken Crypt', theme: 'dead', look: 'crypt', blurb: 'Below the ruins the dead walk, and a vampire spawn keeps court.',
    boss: { monster: 'vampire-spawn', name: 'Lady Vesna', title: 'Lady Vesna, the pale', guards: ['mummy', 'ghast', 'skeleton'], intro: 'Cold stone and candles. Lady Vesna smiles from her throne of coffins.',
      phase2: { summon: ['skeleton', 'skeleton'], temp: 0.25, say: 'Vesna drinks deep: her bones rise from the floor!' } },
  },
  {
    n: 5, id: 'lair', name: 'The Ember Lair', theme: 'lair', look: 'lair', blurb: 'A mountain of fire, its kobolds and cultists, and the red dragon they worship.',
    boss: { monster: 'young-red-dragon', name: 'Cindermaw', title: 'Cindermaw, the red dragon', final: true, guards: ['kobold-warrior', 'cultist-fanatic'], intro: 'Heat shimmers over the lava. Cindermaw uncoils from a hoard of molten gold.',
      phase2: { dmg: 2, recharge: true, say: 'Cindermaw roars and the mountain shakes: its fire is back!' },
      legendary: { max: 2, sweep: { name: 'Tail Sweep', save: 'DEX', dc: 16, dice: '2d8+6', type: 'bludgeoning', prone: true, reach: 15 }, glare: { name: 'Cinder Spit', save: 'DEX', dc: 16, dice: '4d6', type: 'fire', range: 60 } },
      lair: { name: 'Magma Burst', save: 'DEX', dc: 15, dice: '3d6', type: 'fire', count: 2 } },
  },
]
/** The act of a stage (1–5). */
export const actOf = (stage) => ACTS[Math.min(ACTS.length, Math.max(1, Math.ceil((stage || 1) / ACT_LEN))) - 1]
/** Is this stage an act's boss? */
export const isBossStage = (stage) => stage % ACT_LEN === 0

/** A seeded random number generator (mulberry32): the same seed, the same run on every phone. */
export function seeded(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const pickOne = (r, list) => list[Math.floor(r() * list.length)]
const clone = (o) => JSON.parse(JSON.stringify(o))

// ---- the map ----
/** The kind of a stop, by stage: the first two are fights, a boss closes each act, a camp sure before each boss. */
function kindFor(r, stage) {
  if (isBossStage(stage)) return 'boss'
  if (stage <= 2) return 'fight'
  const roll = r()
  if (stage >= 4 && roll < 0.14) return 'elite'
  if (roll < 0.3) return 'event'
  if (roll < 0.37) return 'rest'
  if (roll < 0.48) return 'treasure'
  return 'fight'
}

/** A new map: { nodes: { id: { id, stage, lane, kind, next: [ids] } }, stages: [[ids] per stage] }. */
export function makeMap(seed) {
  const r = seeded(seed ^ 0x9e3779b9)
  const nodes = {}, stages = [[]]
  for (let st = 1; st <= STAGES; st++) {
    const n = isBossStage(st) ? 1 : st === 1 ? 2 : 2 + (r() < 0.55 ? 1 : 0)
    const lanes = isBossStage(st) ? [1.5] : [0, 1, 2, 3].sort(() => r() - 0.5).slice(0, n).sort((a, b) => a - b)
    stages.push(lanes.map((lane, i) => {
      const id = `${st}-${i}`
      nodes[id] = { id, stage: st, lane, kind: kindFor(r, st), next: [] }
      return id
    }))
  }
  // a camp before each boss
  for (let st = ACT_LEN - 1; st < STAGES; st += ACT_LEN) { const id = pickOne(r, stages[st]); nodes[id].kind = 'rest' }
  // roads: each stop goes to the next stage's stops within one lane (at least the nearest); each stop has a road in
  for (let st = 1; st < STAGES; st++) {
    const here = stages[st].map((id) => nodes[id]), there = stages[st + 1].map((id) => nodes[id])
    for (const a of here) {
      const near = there.filter((b) => Math.abs(b.lane - a.lane) <= 1)
      const to = near.length ? near : [there.reduce((m, b) => (Math.abs(b.lane - a.lane) < Math.abs(m.lane - a.lane) ? b : m))]
      a.next = to.map((b) => b.id)
    }
    for (const b of there) {
      if (here.some((a) => a.next.includes(b.id))) continue
      const a = here.reduce((m, x) => (Math.abs(x.lane - b.lane) < Math.abs(m.lane - b.lane) ? x : m))
      a.next.push(b.id)
    }
  }
  return { nodes, stages }
}

// ---- a run ----
/** A new run for these heroes (characters; they are copied). `from`: 'ready' | 'hero' | 'party'. */
export function newRun({ seed = (Date.now() >>> 0) || 1, heroes, from = 'ready', attempt = 1, best = 0 }) {
  return {
    v: 2, seed, from, attempt, best,
    map: makeMap(seed),
    at: null, // the stop the party stands on (null: before stage 1)
    stage: 0,
    party: heroes.map((ch) => ({ ch: clone(ch), startLevel: ch.level, hp: null, used: {}, xp: XP_AT[ch.level] || 0 })),
    bag: [], // consumables found: { id: 'potion-healing', name, dice }
    loot: [], // found and not yet taken: [{ kind: 'potion', potion } | { kind: 'item', item, line }]
    done: [], // stops cleared, in order
    over: null, // 'won' when the boss falls
  }
}

/** A run saved before the five acts (20 stages): the same party, bag and loot on a new 30-stage road from stage 1. */
export function upgradeRun(run) {
  if (!run || run.v >= 2) return run
  return { ...clone(run), v: 2, map: makeMap(run.seed), at: null, stage: 0, done: [], over: null, best: 0, upgraded: true }
}

/** The stops the party may go to now. */
export const choices = (run) => (run.at ? run.map.nodes[run.at].next : run.map.stages[1])

/** Walk to a stop (must be one of choices()). */
export function goTo(run, id) {
  if (run.over) throw new Error('The run is over')
  if (!choices(run).includes(id)) throw new Error('Not a road from here')
  const n = clone(run)
  n.at = id
  n.stage = n.map.nodes[id].stage
  return n
}

/** The whole party fell: start over from stage 1 at the levels they came in with, on a new map. */
export function partyFell(run, seed = (run.seed * 16807) % 2147483647 || 1) {
  const heroes = run.party.map((m) => ({ ...clone(m.ch), level: m.startLevel }))
  return { ...newRun({ seed, heroes, from: run.from, attempt: run.attempt + 1, best: Math.max(run.best, run.stage) }), fellAt: run.stage }
}

/** A long rest: everyone back to full HP, spell slots and uses. */
export function rest(run) {
  const n = clone(run)
  for (const m of n.party) { m.hp = null; m.used = {} }
  n.done.push(n.at)
  return n
}

// ---- events (a stop marked ?) ----
export const EVENTS = [
  { id: 'shrine', title: 'A mossy shrine', text: 'Candles still burn at a small shrine by the road. Its prayers are old and half-forgotten.', options: [{ id: 'pray', label: 'Say the old prayer', check: { skill: 'religion', dc: 12 }, win: 'heal everyone half their HP', lose: 'nothing happens' }, { id: 'leave', label: 'Walk on' }] },
  { id: 'camp', title: 'An empty camp', text: 'A cold fire and a torn pack. Someone left in a hurry, and may come back.', options: [{ id: 'search', label: 'Search it quickly', check: { skill: 'investigation', dc: 13 }, win: 'a potion', lose: 'its owners come back: a fight' }, { id: 'leave', label: 'Walk on' }] },
  { id: 'peddler', title: 'A peddler', text: 'A cheerful peddler with a cart of bottles. "Nothing is free, friend… unless you charm me."', options: [{ id: 'trade', label: 'Haggle for a potion', check: { skill: 'persuasion', dc: 12 }, win: 'a potion for a song', lose: 'the peddler just laughs' }, { id: 'leave', label: 'Walk on' }] },
  { id: 'ford', title: 'A cold ford', text: 'The road crosses a fast, icy stream.', options: [{ id: 'wade', label: 'Find a safe way across', check: { skill: 'survival', dc: 12 }, win: 'everyone crosses dry', lose: 'everyone slips: 1d6 cold each' }, { id: 'detour', label: 'Go round (everyone loses 2 HP)' }] },
  { id: 'traveler', title: 'A wounded traveler', text: 'A traveler sits against a tree, hurt and pale. "Please…"', options: [{ id: 'tend', label: 'Tend their wounds', check: { skill: 'medicine', dc: 13 }, win: 'they repay you with a gift', lose: 'you can\'t help them' }, { id: 'help', label: 'Give them a potion (they will repay you)', needs: 'potion' }, { id: 'leave', label: 'Walk on' }] },
  { id: 'spar', title: 'An old training ground', text: 'Straw dummies and a rack of blunt weapons. A good place to practise.', options: [{ id: 'train', label: 'Run the obstacle course', check: { skill: 'athletics', dc: 13 }, win: 'XP for everyone', lose: 'half the XP, and bruises (a quarter of your HP)' }, { id: 'leave', label: 'Rest your feet instead' }] },
  { id: 'fountain', title: 'A strange fountain', text: 'Silver water bubbles in a cracked stone basin, humming with old magic.', options: [{ id: 'study', label: 'Study the runes first', check: { skill: 'arcana', dc: 13 }, win: 'you drink safely: full HP for everyone', lose: 'you can\'t tell; you drink anyway (a gamble)' }, { id: 'leave', label: 'Walk on' }] },
  { id: 'toll', title: 'A goblin toll', text: 'Goblins block the path: "Pay the toll! A shiny potion will do."', options: [{ id: 'scare', label: 'Scare them off', check: { skill: 'intimidation', dc: 14 }, win: 'they run', lose: 'they laugh, and attack' }, { id: 'pay', label: 'Pay a potion', needs: 'potion' }, { id: 'fight', label: 'Fight your way through' }] },
  { id: 'grave', title: 'A fallen knight\'s grave', text: 'A rusted sword marks a grave. The earth looks loose, and something feels wrong.', options: [{ id: 'dig', label: 'Dig carefully', check: { skill: 'perception', dc: 13 }, win: 'you find what the knight carried', lose: 'you wake its guardians: a fight' }, { id: 'honor', label: 'Pay your respects (heal a little)' }] },
  { id: 'hunter', title: 'A hunter\'s lodge', text: 'An old hunter shares tracks and tricks over a meal.', options: [{ id: 'learn', label: 'Follow the hunter\'s tracking lesson', check: { skill: 'survival', dc: 11 }, win: 'XP for everyone', lose: 'half the XP' }, { id: 'eat', label: 'Eat well (heal a quarter of your HP)' }] },
]
export const eventAt = (run, id) => EVENTS[Math.floor(seeded(run.seed + hashId(id))() * EVENTS.length)]
const hashId = (id) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
export const POTION = { id: 'potion-healing', name: 'Potion of Healing', dice: '2d4+2' }

/** Change a hero's HP between fights (never below `floor`, never above the maximum; full = null). */
function hpBy(m, d, maxHpOf, floor = 1) { const max = maxHpOf(m); m.hp = Math.max(floor, Math.min(max, (m.hp ?? max) + d)); if (m.hp >= max) m.hp = null }
const avgLevel = (run) => Math.round(run.party.reduce((s, m) => s + m.ch.level, 0) / run.party.length)
/** XP for the party (shared, times xpMultFor each hero's level), and level ups. n.gained: what the first hero got. */
export function gainXp(n, xp) {
  n.gained = 0
  n.party.forEach((m, i) => { const g = Math.floor((xp * xpMultFor(m.ch.level)) / n.party.length); m.xp += g; if (!i) n.gained = g })
  n.leveled = n.leveled || []
  for (const m of n.party) while (m.ch.level < 20 && m.xp >= XP_AT[m.ch.level + 1]) { m.ch = levelUp(m.ch); m.hp = null; n.leveled.push({ name: m.ch.name, level: m.ch.level }) }
}

/** A hero's bonus in a skill (derive: proficiency, expertise and ability). */
export const skillBonus = (ch, skill) => (derive(ch).skills || []).find((s) => s.id === skill)?.value ?? 0
/** The chance to make a check: d20 + bonus ≥ DC (no automatic success or failure on ability checks). */
export const checkChance = (bonus, dc) => Math.max(0, Math.min(20, 21 - (dc - bonus))) / 20

/** Choose in an event. Returns { run, text, fight } (fight: true when the camp's owners come back). */
export function chooseEvent(run, option, maxHpOf, { hero = 0, d20 = null } = {}) {
  const n = clone(run)
  const ev = eventAt(run, run.at)
  const r = seeded(run.seed + hashId(run.at) + 1)
  let text = 'You walk on.', fight = false
  const opt = ev.options.find((o) => o.id === option)
  let check = null, ok = true
  if (opt?.check) {
    const m = n.party[hero] || n.party[0]
    const bonus = skillBonus(m.ch, opt.check.skill), roll = d20 ?? Math.floor(r() * 20) + 1
    ok = roll + bonus >= opt.check.dc
    check = { who: m.ch.name, skill: opt.check.skill, roll, bonus, total: roll + bonus, dc: opt.check.dc, ok }
  }
  if (ev.id === 'shrine' && option === 'pray') {
    if (ok) { for (const m of n.party) hpBy(m, Math.ceil(maxHpOf(m) / 2), maxHpOf); text = 'The words come back to you. A warm light: everyone heals.' } else text = 'The words are wrong, or nobody is listening. Nothing happens.'
  } else if (ev.id === 'camp' && option === 'search') {
    if (ok) { n.bag.push({ ...POTION }); text = 'Quick hands: under the pack, a Potion of Healing.' } else { fight = true; text = 'Too slow! The camp\'s owners are back, and angry!' }
  } else if (ev.id === 'peddler' && option === 'trade') {
    if (ok) { n.bag.push({ ...POTION }); text = 'The peddler laughs and hands you a Potion of Healing.' } else text = '"Nice try, friend." The peddler laughs and rolls on.'
  } else if (ev.id === 'ford' && option === 'wade') {
    if (ok) text = 'You find the stepping stones: everyone crosses dry.'
    else { const hurt = []; for (const m of n.party) { const d = 1 + Math.floor(r() * 6); hpBy(m, -d, maxHpOf); hurt.push(`${m.ch.name} −${d}`) } text = `Slippery stones and icy water: ${hurt.join(', ')}.` }
  } else if (ev.id === 'ford' && option === 'detour') {
    for (const m of n.party) hpBy(m, -2, maxHpOf)
    text = 'A long walk round: everyone loses 2 HP.'
  } else if (ev.id === 'traveler' && option === 'tend') {
    if (ok) { n.loot = [...(n.loot || []), ...rollLoot(n, { ...n.map.nodes[n.at], kind: 'elite' }, r)]; text = 'Clean bandages and a steady hand. The traveler presses something into your hand: "For your kindness."' } else text = 'You do what you can, but it isn\'t enough. The traveler waves you on.'
  } else if (ev.id === 'traveler' && option === 'help') {
    if (!n.bag.length) text = 'You have no potion to give.'
    else { n.bag.shift(); n.loot = [...(n.loot || []), ...rollLoot(n, { ...n.map.nodes[n.at], kind: 'elite' }, r)]; text = 'The traveler smiles, and presses something into your hand: "For your kindness."' }
  } else if (ev.id === 'spar' && option === 'train') {
    if (ok) { gainXp(n, 60 * n.party.length * Math.max(1, avgLevel(n))); text = 'A clean run through the course: XP for everyone.' } else { for (const m of n.party) hpBy(m, -Math.ceil(maxHpOf(m) / 4), maxHpOf, 1); gainXp(n, 30 * n.party.length * Math.max(1, avgLevel(n))); text = 'Bruised and battered, but you learned something: half the XP.' }
  } else if (ev.id === 'fountain' && option === 'study') {
    if (ok || r() < 0.5) { for (const m of n.party) m.hp = null; text = 'Cool and bright: everyone is back to full HP!' }
    else { for (const m of n.party) hpBy(m, -(1 + Math.floor(r() * 6)), maxHpOf, 1); text = 'You couldn\'t read the runes. Bitter! Everyone feels sick and loses a few HP.' }
  } else if (ev.id === 'toll' && option === 'scare') {
    if (ok) text = 'A roar, a glare: the goblins scatter into the bushes.'; else { fight = true; text = 'The goblins laugh, and draw their blades!' }
  } else if (ev.id === 'toll' && option === 'pay') {
    if (n.bag.length) { n.bag.shift(); text = 'The goblins grab the potion and wave you through.' } else { fight = true; text = 'No potion? Then it\'s a fight!' }
  } else if (ev.id === 'toll' && option === 'fight') {
    fight = true; text = 'Steel, then!'
  } else if (ev.id === 'grave' && option === 'dig') {
    if (ok) { n.loot = [...(n.loot || []), ...rollLoot(n, { ...n.map.nodes[n.at], kind: 'elite' }, r)]; text = 'You spot the warding marks in time and dig around them: something the knight carried.' } else { fight = true; text = 'You miss the warding marks. Something stirs below: the grave has guardians!' }
  } else if (ev.id === 'grave' && option === 'honor') {
    for (const m of n.party) hpBy(m, Math.ceil(maxHpOf(m) / 5), maxHpOf)
    text = 'A quiet moment. Everyone feels a little stronger.'
  } else if (ev.id === 'hunter' && option === 'learn') {
    if (ok) { gainXp(n, 40 * n.party.length * Math.max(1, avgLevel(n))); text = 'You read the tracks like the hunter does: XP for everyone.' } else { gainXp(n, 20 * n.party.length * Math.max(1, avgLevel(n))); text = 'The tracks fool you more than once: half the XP.' }
  } else if (ev.id === 'hunter' && option === 'eat') {
    for (const m of n.party) hpBy(m, Math.ceil(maxHpOf(m) / 4), maxHpOf)
    text = 'A warm meal: everyone heals.'
  }
  if (!fight) n.done.push(n.at)
  return { run: n, text, fight, check }
}

/** A treasure stop: a potion (more loot comes with the loot step). */
export function takeTreasure(run) {
  const n = clone(run)
  const node = n.map.nodes[n.at]
  n.loot = rollLoot(n, node)
  n.done.push(n.at)
  return { run: n, text: 'A small chest!' }
}

// ---- loot (SRD 5.2 magic items, in our words; the numbers go through the items system and derive()) ----
const POTIONS_BY = [
  { id: 'potion-healing', name: 'Potion of Healing', dice: '2d4+2', rarity: 0 },
  { id: 'potion-greater', name: 'Potion of Greater Healing', dice: '4d4+4', rarity: 1 },
  { id: 'potion-superior', name: 'Potion of Superior Healing', dice: '8d4+8', rarity: 2 },
]
/** What can drop: potions, a +1 weapon one of the heroes carries, +1 armor one of them wears, a +1 shield, a Cloak or Ring of Protection. */
function lootTable(run) {
  const weapons = [...new Set(run.party.flatMap((m) => m.ch.equipment?.weapons || []))].filter(weaponById)
  const armors = [...new Set(run.party.map((m) => m.ch.equipment?.armor).filter(Boolean))].filter(armorById)
  return [
    ...POTIONS_BY.map((p) => ({ potion: true, rarity: p.rarity, weight: p.rarity ? 2 : 4, make: () => ({ kind: 'potion', potion: { id: p.id, name: p.name, dice: p.dice } }) })),
    ...weapons.map((w) => ({ rarity: 1, weight: 3 / weapons.length, make: () => ({ kind: 'item', item: { kind: 'weapon', base: w, bonus: 1, name: `+1 ${weaponById(w).name}` } }) })),
    { rarity: 1, weight: 1, make: () => ({ kind: 'item', item: { kind: 'shield', bonus: 1, name: '+1 Shield' } }) },
    { rarity: 1, weight: 1.5, make: () => ({ kind: 'item', item: { kind: 'wondrous', ac: 1, save: 1, attune: true, name: 'Cloak of Protection' } }) },
    ...armors.map((a) => ({ rarity: 2, weight: 1.5 / armors.length, make: () => ({ kind: 'item', item: { kind: 'armor', base: a, bonus: 1, name: `+1 ${armorById(a).name}` } }) })),
    { rarity: 2, weight: 1.2, make: () => ({ kind: 'item', item: { kind: 'wondrous', ac: 1, save: 1, attune: true, name: 'Ring of Protection' } }) },
  ]
}
/** The loot of a stop: [{ kind: 'potion', potion } | { kind: 'item', item, line }]. Fights drop sometimes, tough fights and treasure always; rarer things later. */
export function rollLoot(run, node, r = seeded(run.seed + hashId(node.id) + 9)) {
  const chance = node.kind === 'fight' ? 0.45 : 1
  if (r() >= chance) return []
  const maxR = Math.min(2, (node.stage < 4 ? 0 : node.stage < 12 ? 1 : 2) + (node.kind === 'elite' || node.kind === 'boss' ? 1 : 0))
  const minR = node.kind === 'boss' ? maxR : node.kind === 'elite' ? Math.min(1, maxR) : 0
  const table = lootTable(run).filter((e) => e.rarity <= maxR && e.rarity >= minR && !(node.kind === 'boss' && e.potion)) // a boss: an item (its potion comes apart)
  const total = table.reduce((s, e) => s + e.weight, 0)
  let x = r() * total, pick = table[0]
  for (const e of table) { if ((x -= e.weight) <= 0) { pick = e; break } }
  const l = pick.make()
  return [l.kind === 'item' ? { ...l, line: itemLine(cleanItem(l.item)) } : l]
}
/** Take one piece of loot: a potion goes to the bag; an item to the chosen hero (worn and attuned at once). */
export function giveLoot(run, index, heroIndex) {
  const n = clone(run)
  const [l] = n.loot.splice(index, 1)
  if (!l) return n
  if (l.kind === 'potion') { n.bag.push(l.potion); return n }
  const m = n.party[heroIndex]
  if (!m) return n
  const ch = m.ch
  ch.items = ch.items || []
  const it = cleanItem({ ...l.item, equipped: true, attuned: !!l.item.attune, from: 'custom', desc: 'Found on a training run' })
  // the magic one replaces the plain one: a +1 weapon its base, +1 armor or a shield the old one
  if (it.kind === 'weapon') ch.equipment = { ...ch.equipment, weapons: (ch.equipment?.weapons || []).filter((w) => w !== it.base) }
  if (it.kind === 'weapon' || it.kind === 'armor' || it.kind === 'shield') for (const o of ch.items) if (o.kind === it.kind && (it.kind !== 'weapon' || o.base === it.base)) o.equipped = false
  if (it.kind === 'shield') ch.equipment = { ...ch.equipment, shield: false }
  if (it.attune && ch.items.filter((o) => o.attuned).length >= 3) it.attuned = false
  ch.items.push(it)
  return n
}
/** Leave a piece of loot behind. */
export const leaveLoot = (run, index) => { const n = clone(run); n.loot.splice(index, 1); return n }

// ---- fights ----
// Creatures by theme (SRD 5.2). Each fight picks one theme; the boss has its own.
export const THEMES = {
  woods: ['wolf', 'boar', 'giant-wolf-spider', 'black-bear', 'worg', 'dire-wolf', 'brown-bear', 'giant-spider', 'giant-boar', 'owlbear'],
  goblins: ['goblin-minion', 'goblin-warrior', 'hobgoblin-warrior', 'worg', 'goblin-boss'],
  bandits: ['bandit', 'guard', 'tough', 'scout', 'spy', 'bandit-captain'],
  dead: ['zombie', 'skeleton', 'shadow', 'ghoul', 'specter', 'minotaur-skeleton', 'ogre-zombie', 'wight'],
  kobolds: ['kobold-warrior', 'cultist', 'priest-acolyte', 'gnoll-warrior', 'harpy'],
  // the acts' own (2026-12-03)
  lair: ['kobold-warrior', 'cultist', 'magmin', 'cultist-fanatic', 'hell-hound', 'red-dragon-wyrmling', 'salamander'],
}
// each act's fights: mostly its own theme, sometimes a neighbor
const ACT_THEMES = { wildwood: ['woods', 'woods', 'woods', 'goblins'], warrens: ['goblins', 'goblins', 'goblins', 'kobolds'], fort: ['bandits', 'bandits', 'bandits', 'kobolds'], crypt: ['dead', 'dead', 'dead', 'kobolds'], lair: ['lair', 'lair', 'lair', 'kobolds'] }
THEMES.goblins.push('bugbear-warrior')
THEMES.bandits.push('berserker', 'warrior-veteran', 'priest')
THEMES.dead.push('ghast', 'mummy')
/** A boss fight's budget against a normal fight's (tuned with bots), and the boss's part of it. */
export const BOSS_MULT = { 1: 1.15, 2: 1.05, 3: 1.55, 4: 2.5, 5: 1.65 }
const BOSS_SHARE = 0.62
/** Monster XP a fight may spend per hero, by level (our own curve, tuned with bots; not a book table). */
export const budgetFor = (level) => Math.round(50 * Math.pow(level, 1.3))
const CR = (cr) => (typeof cr === 'string' && cr.includes('/') ? Number(cr.split('/')[0]) / Number(cr.split('/')[1]) : Number(cr))

/** The creatures for a fight at a stop: [{ monster, at? }] (no places yet) and the theme. */
export function encounterFor(run, node, r = seeded(run.seed + hashId(node.id) + 2)) {
  const levels = run.party.map((m) => m.ch.level)
  const avg = levels.reduce((a, b) => a + b, 0) / levels.length
  const grow = 0.5 + 0.5 * (node.stage / STAGES) // later stages, harder fights
  const act = actOf(node.stage)
  const kindMult = node.kind === 'elite' ? 1.5 : node.kind === 'boss' ? BOSS_MULT[act.n] : 1
  let budget = levels.reduce((t, l) => t + budgetFor(l), 0) * grow * kindMult
  const maxCount = Math.min(6, run.party.length + 1 + (node.kind === 'fight' ? 0 : 1)) // not too many: every extra creature is an extra turn
  const out = []
  let theme
  if (node.kind === 'boss') {
    // the act's boss takes most of the budget (scaled to it: HP, to hit, damage), its guards the rest, each at least once
    const b = act.boss, boss = monsterById(b.monster)
    const share = budget * BOSS_SHARE
    out.push({ monster: boss.id, boss: true, act: act.n, scale: Math.round((share / boss.xp) * 1000) / 1000 })
    let left = budget - share
    for (const id of b.guards) {
      const g = monsterById(id)
      if (out.length >= maxCount) break
      // a guard too strong for the budget comes scaled down to it (the bandit queen's mage at stage 18)
      const sc = g.xp > left ? Math.max(0.25, Math.round((Math.max(left, budget * 0.12) / g.xp) * 1000) / 1000) : 1
      out.push({ monster: id, ...(sc < 1 ? { scale: sc } : {}) }); left -= g.xp * sc
    }
    while (left > 0 && out.length < maxCount) {
      const g = monsterById(pickOne(r, b.guards.slice(1)))
      if (!g || g.xp > left) break
      out.push({ monster: g.id }); left -= g.xp
    }
    return { theme: act.theme, creatures: out, boss: b, act: act.n }
  }
  theme = pickOne(r, ACT_THEMES[act.id] || Object.keys(THEMES))
  const capCR = Math.max(0.25, avg * 0.5 + (node.kind === 'elite' ? 0.75 : 0.25)) // no one-shot giants for low levels
  const pool = THEMES[theme].map(monsterById).filter((m) => m && CR(m.cr) <= capCR).sort((a, b) => b.xp - a.xp)
  // an elite fight starts with its strongest creature that fits; then random picks that still fit
  if (node.kind === 'elite' && pool.length) { out.push({ monster: pool[0].id, elite: true }); budget -= pool[0].xp }
  for (let guard = 0; guard < 40 && budget > 0 && out.length < maxCount; guard++) {
    const fits = pool.filter((m) => m.xp <= budget)
    if (!fits.length) break
    const m = pickOne(r, fits)
    out.push({ monster: m.id }); budget -= m.xp
  }
  if (!out.length) out.push({ monster: pool[pool.length - 1]?.id || 'wolf' })
  return { theme, creatures: out }
}

/**
 * A battle map for a stop (portrait, for phones): 8 × 11 squares in built themes, 8 × 11 hexes in the wild ones;
 * trees, brambles, logs and (sometimes) a rise; heroes along the near edge, foes along the far one; always a way
 * through. Returns { board (makeBoard input), heroAt: [cells], foeAt: [cells] }.
 */
export function battleMap(run, node, theme, count, heroes, sizes = [], roles = null) {
  const act = node.stage ? actOf(node.stage) : null
  // the run's fights (step 8): a bigger story map for the act, foes placed by role
  if (act && roles) for (let tries = 0; tries < 40; tries++) {
    const m = storyMap(act, node.kind === 'boss', seeded(run.seed + hashId(node.id) * 7 + tries), heroes, sizes.map((size, i) => ({ size, role: roles[i] || 'melee' })))
    if (m) return m
  }
  for (let tries = 0; tries < 30; tries++) {
    const r = seeded(run.seed + hashId(node.id) * 7 + tries)
    const hex = ['woods', 'goblins', 'kobolds'].includes(theme) && !act?.built && r() < 0.6
    const w = 8, h = 11
    const walls = [], difficult = [], cover = [], height = {}, stairs = []
    const busy = new Set()
    const free = (x, y) => !busy.has(`${x},${y}`)
    const near = (y) => y >= h - 2, far = (y) => y <= 2
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (near(y) || far(y)) continue
      const roll = r()
      if (roll < (theme === 'dead' ? 0.07 : 0.12)) { walls.push(`${x},${y}`); busy.add(`${x},${y}`) }
      else if (roll < 0.17) difficult.push(`${x},${y}`)
      else if (roll < 0.21) { cover.push(`${x},${y}`); busy.add(`${x},${y}`) }
    }
    // a rise in the far half sometimes: two levels, with a ramp
    if (r() < 0.45) {
      const cx = 1 + Math.floor(r() * (w - 3)), cy = 1 + Math.floor(r() * 2)
      for (let y = cy; y < cy + 3; y++) for (let x = cx; x < cx + 3; x++) if (free(x, y)) height[`${x},${y}`] = y === cy + 2 ? 1 : 2
      if (free(cx + 1, cy + 3)) { stairs.push(`${cx + 1},${cy + 2}`) }
    }
    // the lair: two pools of lava in the middle rows (water to the rules: no walking in, sight goes over)
    const water = []
    if (act?.look === 'lair') for (let p = 0; p < 2; p++) {
      const cx = 1 + Math.floor(r() * (w - 3)), cy = 4 + Math.floor(r() * 3)
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const x = cx + dx, y = cy + dy; if (free(x, y) && !height[`${x},${y}`] && r() < 0.85) { water.push(`${x},${y}`); busy.add(`${x},${y}`) } }
    }
    const spots = (rows) => { const out = []; for (const y of rows) for (let x = 0; x < w; x++) if (free(x, y)) out.push({ x, y }); return out.sort(() => r() - 0.5) }
    const heroAt = spots([h - 1, h - 2]).slice(0, heroes)
    const board = { kind: hex ? 'hex' : 'square', w, h, walls, difficult, cover, height, stairs, water, ...(act?.look ? { theme: act.look } : {}), ...(act?.built ? { built: true } : {}) }
    const b = makeBoard(board)
    // foes: the big ones first, each where its whole body fits (Large 2×2, Huge 3×3…), in the far rows
    const taken = new Set(heroAt.map(key))
    const foeAt = new Array(count)
    const order = [...Array(count).keys()].sort((i, j) => (sizes[j] || 1) - (sizes[i] || 1))
    for (const i of order) {
      const sz = sizes[i] || 1
      const spot = spots([0, 1, 2, 3]).find((c) => fits(b, c, sz, taken) && footprint(b, c, sz).every((x) => x.y <= 4))
      if (!spot) break
      foeAt[i] = spot
      for (const x of footprint(b, spot, sz)) taken.add(key(x))
    }
    if (heroAt.length < heroes || foeAt.filter(Boolean).length < count) continue
    if (!foeAt.every((f) => !isBlocked(b, f) && path(b, heroAt[0], f))) continue // (a hero can reach every foe's corner)
    return { board, heroAt, foeAt }
  }
  // a plain field if nothing else worked
  const heroAt = Array.from({ length: heroes }, (_, i) => ({ x: 1 + i * 2, y: 10 }))
  const foeAt = Array.from({ length: count }, (_, i) => ({ x: i % 8, y: Math.floor(i / 8) }))
  return { board: { kind: 'square', w: 8, h: 11 }, heroAt, foeAt }
}

/** n dice for every NdM in an expression, times mul (at least one die each). */
const scaleDice = (expr, mul) => String(expr).replace(/(\d+)d(\d+)/g, (m, n, d) => `${Math.max(1, Math.round(+n * mul))}d${d}`)
/**
 * A creature scaled to f (its share of the fight's budget / its XP): HP × f^0.75 (0.4–3), damage dice × f^0.5
 * (0.45–1.6), to hit and save DCs ± log2 f (−4…+3). Our rule for run bosses; never applied outside runs.
 */
export function scaleFoe(u, f) {
  if (!f || Math.abs(f - 1) < 0.05) return u
  const hpMul = Math.min(3, Math.max(0.4, Math.pow(f, 0.75))), dMul = Math.min(1.6, Math.max(0.45, Math.pow(f, 0.5)))
  const step = Math.max(-4, Math.min(3, Math.round(Math.log2(f) * 1.2)))
  u.hp = u.maxHp = Math.max(1, Math.round(u.maxHp * hpMul))
  u.attacks = u.attacks.map((a) => ({ ...a, toHit: a.toHit + step, damage: scaleDice(a.damage, dMul) }))
  for (const k of ['breath', 'web']) if (u[k]) u[k] = { ...u[k], dc: (u[k].dc || 10) + step, ...(u[k].dice ? { dice: scaleDice(u[k].dice, dMul) } : {}) }
  // a caster's spells follow (step 6): DC and spell attack, damage dice, and no spells above its scaled strength
  if (u.spells?.length) {
    const top = f < 0.5 ? 2 : f < 0.75 ? 3 : 9
    u.spellDC += step; u.spellAttack += step
    u.spells = u.spells.filter((x) => x.level <= top).map((x) => (x.dice && /d/.test(x.dice) ? { ...x, dice: scaleDice(x.dice, dMul) } : x))
  }
  if (u.boss) {
    const L = u.boss.legendary
    if (L) for (const k of ['sweep', 'glare']) L[k] = { ...L[k], dc: L[k].dc + step, dice: scaleDice(L[k].dice, dMul) }
    if (u.boss.lair) u.boss.lair = { ...u.boss.lair, dc: u.boss.lair.dc + step, dice: scaleDice(u.boss.lair.dice, dMul) }
  }
  u.scaled = Math.round(f * 100) / 100
  return u
}

/** After a fight: HP and spent uses carry over; XP shared; fallen heroes stand with 1 HP. Returns the new run. */
export function afterFight(run, final, { unitOf, xp }) {
  const n = clone(run)
  n.party.forEach((m, i) => {
    const u = unitOf(final, i)
    if (!u) return
    // a short rest after a win (spending Hit Dice): back half of max HP (a fallen hero stands up with that)
    m.hp = Math.min(u.maxHp, Math.max(0, u.hp) + Math.ceil(u.maxHp / 2))
    if (m.hp >= u.maxHp) m.hp = null
    m.used = { slots: (u.maxSlots ?? u.slots) - u.slots, heals: Object.fromEntries((u.heals || []).map((h) => [h.id, (h.max ?? h.uses) - h.uses])) }
  })
  // XP and level ups (SRD advancement): a hero comes back to full HP at a new level, choices filled by the app's advice
  n.leveled = []
  gainXp(n, xp)
  if (Array.isArray(final.bag)) n.bag = clone(final.bag)
  n.done.push(n.at)
  const node = n.map.nodes[n.at]
  if (node.kind === 'boss') {
    const act = actOf(node.stage)
    n.acts = [...new Set([...(n.acts || []), act.n])]
    if (act.boss.final) n.over = 'won'
    else {
      for (const m of n.party) { m.hp = null; m.used = {} } // the act is done: a long rest
      n.loot = [...(n.loot || []), ...rollLoot(n, node), { kind: 'potion', potion: { id: 'potion-greater', name: 'Potion of Greater Healing', dice: '4d4+4' } }]
      n.actDone = act.n
    }
  } else n.loot = [...(n.loot || []), ...rollLoot(n, node)]
  return n
}

/** Monster XP of the foes beaten in a fight (5e: shared by the party). */
export const fightXp = (final) => Object.values(final.units).filter((u) => u.side === 'enemy' && (u.hp <= 0 || u.gone)).reduce((t, u) => t + (u.xp || 0), 0)
export { key }

// ---- starting a fight (heroes from the run's copies, with their HP and spent uses) ----

/** The fight at a stop: { state (rules-core), encounter, map }. `kind` overrides the stop's (an event's ambush). */
export function startRunFight(run, node, { seed = run.seed + hashId(node.id) + 3, kind } = {}) {
  const at = kind ? { ...node, kind } : node
  const enc = encounterFor(run, at)
  const roleOf = (mon) => (CASTERS[mon.id] ? 'caster' : (mon.attacks || []).some((a) => a.range && !a.reach) && !(mon.attacks || []).some((a) => a.reach && a.toHit > Math.max(...(mon.attacks || []).filter((x) => x.range).map((x) => x.toHit))) ? 'archer' : 'melee')
  const mons = enc.creatures.map((c) => monsterById(c.monster))
  const m = battleMap(run, at, enc.theme, enc.creatures.length, run.party.length, mons.map((mon) => SIZES[mon.size] || 1), mons.map(roleOf))
  const units = run.party.map((mem, i) => {
    const d = derive(mem.ch)
    const u = heroUnit({ id: i ? `hero-${i + 1}` : 'hero', name: mem.ch.name || 'Hero', d, pos: m.heroAt[i], charId: mem.ch.id, ch: mem.ch, icon: `class.${mem.ch.classId}` })
    const l = avatarLook(mem.ch)
    u.look = { cls: mem.ch.classId, skin: `#${l.skin}`, hair: `#${l.hairColor}`, long: l.hair.startsWith('long') }
    u.maxSlots = u.slots
    for (let i = 0; i < (mem.used?.slots || 0); i++) { try { spendSlot(u, 1) } catch { break } } // spent slots stay spent until a camp
    u.heals = (u.heals || []).map((h) => ({ ...h, max: h.uses, uses: Math.max(0, h.uses - (mem.used?.heals?.[h.id] || 0)) }))
    if (mem.hp != null) u.hp = Math.max(1, Math.min(u.maxHp, mem.hp))
    return u
  })
  const count = {}
  const label = (c) => (c.boss ? enc.boss?.name || `${monsterById(c.monster).name} (boss)` : monsterById(c.monster).name)
  enc.creatures.forEach((c, i) => {
    const mon = monsterById(c.monster)
    const name = label(c)
    count[name] = (count[name] || 0) + 1
    const many = enc.creatures.filter((x) => label(x) === name).length > 1
    const u = monsterUnit(mon, { id: `${mon.id}-${i + 1}`, name: `${name}${many ? ` ${count[name]}` : ''}`, pos: m.foeAt[i] })
    if (c.boss && enc.boss) u.boss = clone({ title: enc.boss.title, final: !!enc.boss.final, phase2: enc.boss.phase2, legendary: enc.boss.legendary ? { ...enc.boss.legendary, left: enc.boss.legendary.max } : undefined, lair: enc.boss.lair })
    if (c.scale) scaleFoe(u, c.scale)
    if (u.boss?.phase2?.temp) u.boss.phase2.temp = Math.round(u.maxHp * u.boss.phase2.temp)
    units.push({ ...u, look: { kind: mon.id }, xp: mon.xp })
  })
  const state = newFight({ board: makeBoard(m.board), units, seed })
  if (m.story) state.story = m.story
  if (m.goal) state.goal = clone(m.goal)
  if (enc.boss) state.boss = { act: enc.act, name: enc.boss.name, title: enc.boss.title, final: !!enc.boss.final }
  state.bag = clone(run.bag || []) // potions: a bonus action to drink (or give to a friend next to you)
  return { state, encounter: enc, map: m }
}
/** The run's heroes in a fight state, in party order. */
export const unitOf = (state, i) => state.units[i ? `hero-${i + 1}` : 'hero']

// ---- levels ----
/** Training runs give triple XP (our rule for the mode: a level every 2–3 fights). */
export const XP_MULT = 3
/**
 * The 30-stage run (2026-12-03): a hero gains about a level every two fights, so the party meets the act bosses near
 * levels 3, 5, 7, 9 and 11. The multiplier grows with the level as the SRD steps get longer (never below XP_MULT).
 */
export const xpMultFor = (level) => Math.min(16, Math.max(XP_MULT, ((XP_AT[level + 1] || 1e9) - XP_AT[level]) / (1.4 * budgetFor(level))))
/** Total XP to reach each level (SRD 5.2 character advancement). */
export const XP_AT = [0, 0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000]

/** One level up for a run's copy of a hero; every open choice gets the app's recommended pick (or the first one). */
export function levelUp(ch) {
  const n = clone(ch)
  n.level = Math.min(20, n.level + 1)
  n.choices = n.choices || {}
  for (let pass = 0; pass < 4; pass++) {
    const d = derive(n)
    const open = (d.choices || []).filter((c) => !c.done && c.kind !== 'bg-abilities')
    if (!open.length) break
    for (const c of open) {
      if (c.kind === 'asi' || c.kind === 'epic') {
        const scores = Object.fromEntries(Object.entries(d.scores).map(([a, s]) => [a, s.total]))
        const r = recommendAsi(n, d, { epic: c.kind === 'epic', scores })
        if (r) n.choices[c.key] = r.value
        continue
      }
      const ok = (c.options || []).filter((o) => !o.disabled).map((o) => o.id)
      const want = [...Object.keys(recommend(n, d, c)), ...ok].filter((id, i, all) => ok.includes(id) && all.indexOf(id) === i)
      const have = (n.choices[c.key] || []).filter((id) => ok.includes(id))
      n.choices[c.key] = [...have, ...want.filter((id) => !have.includes(id))].slice(0, c.count || 1)
    }
  }
  return n
}
