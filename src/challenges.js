// The solo quests (our own maps and words). Pure data + a builder; tests in tests/rules.test.mjs.
// Map legend for parseMap rows (one string per row, one letter per square):
//   .  grass   T tree (blocks moving and sight)   ~ water (blocks moving, not sight)
//   #  cover: logs, crates, a low wall (blocks moving, not sight; +2 AC behind it)   , brambles (double cost)
//   =  bridge planks (plain ground)
import { newCharacter, derive } from './engine/engine.js'
import { monsterById } from './content/monsters.js'
import { makeBoard } from './board-core.js'
import { heroUnit, monsterUnit, newFight } from './rules-core.js'

const base = (o) => Object.assign(newCharacter(), { speciesId: 'human', scoreMethod: 'standard' }, o)

// The ready-made heroes the quests hand you (real characters: derive() makes every number)
export const READY_HEROES = {
  bryn: () => base({
    id: 'ready-bryn', name: 'Bryn', classId: 'fighter', level: 1, backgroundId: 'soldier',
    scores: { STR: 16, DEX: 14, CON: 14, INT: 8, WIS: 12, CHA: 10 },
    choices: { 'fighting-style.style': ['defense'] },
    equipment: { armor: 'chain-mail', shield: true, weapons: ['longsword', 'javelin'] },
  }),
  bryn2: () => Object.assign(READY_HEROES.bryn(), { id: 'ready-bryn-2', level: 2 }),
  wren: () => base({
    id: 'ready-wren', name: 'Wren', classId: 'rogue', level: 2, backgroundId: 'criminal',
    scores: { STR: 10, DEX: 16, CON: 14, INT: 12, WIS: 12, CHA: 10 },
    equipment: { armor: 'leather', weapons: ['shortsword', 'shortbow'] },
  }),
  mira: () => base({
    id: 'ready-mira', name: 'Mira', classId: 'cleric', level: 2, backgroundId: 'acolyte',
    scores: { STR: 14, DEX: 10, CON: 14, INT: 8, WIS: 16, CHA: 12 },
    choices: { 'divine-order.order': ['protector'] },
    equipment: { armor: 'chain-mail', shield: true, weapons: ['mace'] },
    spells: { cantrips: ['sacred-flame', 'guidance', 'thaumaturgy'], prepared: ['bless', 'healing-word', 'guiding-bolt', 'cure-wounds'] },
  }),
}

/** rows → { w, h, walls, water, cover, difficult } */
export function parseMap(rows) {
  const out = { w: rows[0].length, h: rows.length, walls: [], water: [], cover: [], difficult: [], bridge: [] }
  rows.forEach((r, y) => [...r].forEach((ch, x) => {
    const k = `${x},${y}`
    if (ch === 'T') out.walls.push(k)
    else if (ch === '~') out.water.push(k)
    else if (ch === '#') out.cover.push(k)
    else if (ch === ',') out.difficult.push(k)
    else if (ch === '=') out.bridge.push(k)
  }))
  return out
}

const players = (s) => Object.values(s.units).filter((u) => u.side === 'hero' && !u.ai)

export const CHALLENGES = [
  {
    id: 'wolves',
    n: 1,
    title: 'Two wolves in the woods',
    blurb: 'Learn to move, attack and take a hit.',
    teaches: ['Move', 'Attack', 'AC', 'Pack Tactics'],
    heroes: [{ ready: 'bryn', at: { x: 2, y: 7 } }],
    heroesFirst: true, // a lesson: you always get to move before the wolves
    board: {
      kind: 'square', w: 10, h: 10,
      // trees block, brambles cost double
      walls: ['3,2', '6,6', '1,4', '7,8', '6,4', '0,8', '1,8'],
      difficult: ['5,3', '5,4', '2,6', '3,6'],
    },
    enemies: [{ monster: 'wolf', at: { x: 7, y: 1 } }, { monster: 'wolf', at: { x: 8, y: 2 } }],
    // the tutorial bubbles, in order; each waits for its moment
    tips: [
      { when: 'start', text: 'Your hero is the green token. Tap a lit square to walk there: 30 ft = 6 squares.' },
      { when: 'moved', text: 'Brambles cost double; trees block. The nook in the bottom-left corner fits one wolf at a time. Tap Javelin, then a wolf, to throw from afar.' },
      { when: 'attacked', text: 'You hit if d20 + your bonus reaches the target\'s AC (Armor Class). Then End turn.' },
      { when: 'enemy', text: 'Wolves hunt in packs: next to another wolf they get advantage (roll twice, keep the higher).' },
    ],
    starRules: ['Win', 'Half your HP left', '4 rounds or fewer'],
    stars: (s) => {
      const hero = players(s)[0]
      return s.over !== 'win' ? 0 : 1 + (hero.hp >= hero.maxHp / 2 ? 1 : 0) + (s.round <= 4 ? 1 : 0)
    },
  },
  {
    id: 'goblins',
    n: 2,
    title: 'Goblin ambush',
    blurb: 'Cover, range and Sneak Attack, with a loyal hound.',
    teaches: ['Cover', 'Range', 'Sneak Attack', 'Opportunity attacks', 'Cunning Action'],
    heroes: [{ ready: 'wren', at: { x: 1, y: 10 } }],
    helpers: [{ monster: 'mastiff', name: 'Biscuit', at: { x: 2, y: 10 } }],
    heroesFirst: true,
    board: {
      kind: 'square',
      ...parseMap([
        'TT....T.#..T',
        'T....,,.#...',
        '..T..,,..T..',
        '.......#....',
        '...T........',
        '..#.....T...',
        '..#..T......',
        'T.....,,..#.',
        '......,,..#.',
        '...T........',
        '.......T...T',
        'T...T.......',
      ]),
    },
    enemies: [
      { monster: 'goblin-warrior', at: { x: 9, y: 0 } },
      { monster: 'goblin-minion', at: { x: 6, y: 5 } },
      { monster: 'goblin-minion', at: { x: 8, y: 6 } },
    ],
    tips: [
      { when: 'start', text: 'Goblins! The ones with bows hide behind logs: a log between you gives them half cover, +2 AC.' },
      { when: 'start', text: 'Biscuit the hound fights by himself. Sneak Attack: once a turn, +1d6 damage when Biscuit (or any friend) stands next to your target, or when you have advantage.' },
      { when: 'moved', text: 'Walking out of a foe\'s reach gives it a free swing (an opportunity attack). Your Cunning Action: Disengage as a bonus action, then walk away safely.' },
      { when: 'enemy', text: 'Goblins are slippery too: Nimble Escape lets them Disengage as a bonus action and step back to shoot.' },
    ],
    starRules: ['Win', 'Biscuit is still standing', '5 rounds or fewer'],
    stars: (s) => {
      const dog = Object.values(s.units).find((u) => u.ai && u.side === 'hero')
      return s.over !== 'win' ? 0 : 1 + (dog && dog.hp > 0 ? 1 : 0) + (s.round <= 5 ? 1 : 0)
    },
  },
  {
    id: 'bridge',
    n: 3,
    title: 'The bandits\' bridge',
    blurb: 'Two heroes, a cleric\'s spells and a river to cross.',
    teaches: ['Two heroes', 'Bless', 'Healing Word', 'Concentration', 'Guiding Bolt'],
    heroes: [{ ready: 'bryn2', at: { x: 1, y: 4 } }, { ready: 'mira', at: { x: 1, y: 6 } }],
    heroesFirst: true,
    board: {
      kind: 'square',
      ...parseMap([
        '.T....~~...T..',
        '......~~......',
        '..T...~~..#...',
        '......~~......',
        '......==...#..',
        '......==......',
        '.T....~~..#...',
        '......~~....T.',
        '..,,..~~......',
        'T.,,..~~..T...',
      ]),
    },
    enemies: [
      { monster: 'tough', name: 'Tough', at: { x: 9, y: 4 } },
      { monster: 'bandit', at: { x: 11, y: 3 } },
      { monster: 'bandit', at: { x: 11, y: 6 } },
    ],
    tips: [
      { when: 'start', text: 'Two heroes this time: Bryn (fighter) and Mira (cleric). Each takes a turn in the fight order; the one glowing gold is yours to play.' },
      { when: 'start', text: 'Mira\'s Bless: +1d4 on attack rolls for her and two friends within 30 ft. It needs her concentration: if she is hurt she rolls a CON save to keep it.' },
      { when: 'attacked', text: 'Healing Word is a bonus action from 60 ft away, and it brings a fallen friend back up. Guiding Bolt lights a bandit up: the next attack against it has advantage.' },
      { when: 'enemy', text: 'The bandits shoot across the river. Water stops walking, not arrows: cross at the bridge, or shoot back.' },
    ],
    starRules: ['Win', 'Nobody fell', '8 rounds or fewer'],
    stars: (s) => (s.over !== 'win' ? 0 : 1 + (players(s).every((u) => !u.fell) ? 1 : 0) + (s.round <= 8 ? 1 : 0)),
  },
]
export const challengeById = (id) => CHALLENGES.find((c) => c.id === id) || null

/** A fresh fight for a quest. `ch` = a character of yours instead of the first ready hero (optional). */
export function startChallenge(c, { seed = (Date.now() >>> 0) || 1, ch = null } = {}) {
  const units = []
  c.heroes.forEach((h, i) => {
    const hero = i === 0 && ch ? ch : READY_HEROES[h.ready]()
    const d = derive(hero)
    units.push(heroUnit({ id: i === 0 ? 'hero' : `hero-${i + 1}`, name: hero.name, d, pos: h.at, charId: hero.id, ch: hero, icon: `class.${hero.classId}` }))
  })
  for (const h of c.helpers || []) units.push(monsterUnit(monsterById(h.monster), { id: `helper-${h.name.toLowerCase()}`, name: h.name, pos: h.at, side: 'hero' }))
  const count = {}
  c.enemies.forEach((e) => {
    const m = monsterById(e.monster)
    count[m.id] = (count[m.id] || 0) + 1
    const many = c.enemies.filter((x) => x.monster === e.monster).length > 1
    units.push(monsterUnit(m, { id: `${m.id}-${count[m.id]}`, name: `${e.name || m.name}${many ? ` ${count[m.id]}` : ''}`, pos: e.at }))
  })
  return newFight({ board: makeBoard(c.board), units, seed, intro: c.id, heroesFirst: !!c.heroesFirst })
}
