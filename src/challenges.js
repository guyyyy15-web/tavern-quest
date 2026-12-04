// The solo quests (our own maps and words). Pure data + a builder; tests in tests/rules.test.mjs.
// Map legend for parseMap rows (one string per row, one letter per square):
//   .  grass   T tree (blocks moving and sight)   ~ water (blocks moving, not sight)
//   #  cover: logs, crates, a low wall (blocks moving, not sight; +2 AC behind it)   , brambles (double cost)
//   =  bridge planks (plain ground)   S  stairs or a ramp (plain ground; climbing to or from it is free)
// Levels (optional, parseMap's second argument): one digit per square, 0–3, each level 5 ft higher.
import { newCharacter, derive } from './engine/engine.js'
import { monsterById } from './content/monsters.js'
import { makeBoard } from './board-core.js'
import { avatarLook } from './engine/avatar.js'
import { levelUp } from './run-core.js'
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
  ilsa: () => base({
    id: 'ready-ilsa', name: 'Ilsa', classId: 'wizard', level: 1, backgroundId: 'sage',
    scores: { STR: 8, DEX: 14, CON: 14, INT: 16, WIS: 12, CHA: 10 },
    equipment: { weapons: ['dagger'] },
    spells: { cantrips: ['fire-bolt', 'ray-of-frost', 'mage-hand'], prepared: ['burning-hands', 'thunderwave', 'magic-missile', 'shatter'] },
  }),
}
/** A ready hero at a level (the run's level-up: choices from the app's advice). */
function readyAt(id, level) { let ch = READY_HEROES[id](); while (ch.level < level) ch = levelUp(ch); return ch }

/** rows → { w, h, walls, water, cover, difficult } */
export function parseMap(rows, levels = null) {
  const out = { w: rows[0].length, h: rows.length, walls: [], water: [], cover: [], difficult: [], bridge: [], stairs: [], height: {} }
  if (levels) levels.forEach((r, y) => [...r].forEach((d, x) => { if (Number(d) > 0) out.height[`${x},${y}`] = Number(d) }))
  rows.forEach((r, y) => [...r].forEach((ch, x) => {
    const k = `${x},${y}`
    if (ch === 'T') out.walls.push(k)
    else if (ch === '~') out.water.push(k)
    else if (ch === '#') out.cover.push(k)
    else if (ch === ',') out.difficult.push(k)
    else if (ch === '=') out.bridge.push(k)
    else if (ch === 'S') out.stairs.push(k)
  }))
  return out
}

const players = (s) => Object.values(s.units).filter((u) => u.side === 'hero' && !u.ai && !u.summon)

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
    heroes: [{ ready: 'bryn2', at: { x: 1, y: 4 } }, { ready: 'mira', at: { x: 1, y: 7 } }],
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
  },  {
    id: 'hills',
    n: 4,
    title: 'Goblin hills',
    blurb: 'Wild ground on hexes, and goblins shooting down from a hill.',
    teaches: ['Hexes', 'High ground', 'Climbing', 'Stairs and ramps'],
    heroes: [{ ready: 'bryn2', at: { x: 3, y: 10 } }, { ready: 'wren', at: { x: 5, y: 11 } }],
    heroesFirst: true,
    board: {
      kind: 'hex',
      ...parseMap([
        '..T......',
        '.....T...',
        '..,,.....',
        '...,..S..',
        '.T.....T.',
        '.........',
        '....T....',
        '.,,......',
        '.,....T..',
        '.........',
        '..T......',
        '.........',
      ], [
        '000011100',
        '000122210',
        '000122221',
        '000001110',
        '000000000',
        '000000000',
        '000000000',
        '000000000',
        '000000000',
        '000000000',
        '000000000',
        '000000000',
      ]),
    },
    enemies: [
      { monster: 'goblin-warrior', name: 'Goblin Archer', at: { x: 5, y: 2 } },
      { monster: 'goblin-warrior', name: 'Goblin Archer', at: { x: 6, y: 1 } },
      { monster: 'goblin-minion', at: { x: 3, y: 5 } },
      { monster: 'goblin-minion', at: { x: 6, y: 5 } },
    ],
    tips: [
      { when: 'start', text: 'Hexes: six neighbors, every step 5 ft, no diagonals. Wild ground is usually drawn this way.' },
      { when: 'start', text: 'The hill: each level is 5 ft up. Climbing up costs 5 ft more a level, except on the ramp (the grey steps). Going down is free.' },
      { when: 'enemy', text: 'Our table rule: shooting down at someone lower has advantage. Up there the archer also sees over the trees, and the hill\'s edge gives it half cover from below.' },
      { when: 'attacked', text: 'Get up the hill and the archer loses its edge. Wren\'s Sneak Attack works when Bryn stands next to the same goblin.' },
    ],
    starRules: ['Win', 'Nobody fell', '6 rounds or fewer'],
    stars: (s) => (s.over !== 'win' ? 0 : 1 + (players(s).every((u) => !u.fell) ? 1 : 0) + (s.round <= 6 ? 1 : 0)),
  },
  {
    id: 'tower',
    n: 5,
    title: 'The bandit tower',
    blurb: 'A house with a roof and a watchtower: fight up the stairs, level by level.',
    teaches: ['Levels', 'Stairs', 'Shooting between floors', 'Cover on a roof'],
    heroes: [{ ready: 'bryn2', at: { x: 1, y: 9 } }, { ready: 'mira', at: { x: 2, y: 10 } }],
    heroesFirst: true,
    board: {
      kind: 'square',
      built: true,
      ...parseMap([
        'T.....T.....',
        '.....#......',
        '.........S..',
        '..T.........',
        '...SS.......',
        '.....#..#...',
        '............',
        '.T......,,..',
        '........,,..',
        '....T.......',
        '............',
      ], [
        '000000000000',
        '000002222233',
        '000002222333',
        '000002222200',
        '000122222200',
        '000002222200',
        '000000000000',
        '000000000000',
        '000000000000',
        '000000000000',
        '000000000000',
      ]),
    },
    enemies: [
      { monster: 'bandit', name: 'Lookout', at: { x: 10, y: 1 } },
      { monster: 'bandit', at: { x: 7, y: 4 } },
      { monster: 'tough', name: 'Tough', at: { x: 3, y: 6 } },
    ],
    tips: [
      { when: 'start', text: 'The house: its roof is level 2 (10 ft up), the watchtower level 3. The stairs (grey steps) climb for free; climbing a wall costs 5 ft more a level.' },
      { when: 'start', text: 'Tap any square to see what it is and how high. You see every level at once: walls in front of someone turn see-through.' },
      { when: 'enemy', text: 'The lookout shoots down with advantage (our table rule), and the crates on the roof give cover. Get under the roof\'s edge, or climb up to meet them.' },
      { when: 'attacked', text: 'From the roof you shoot down with advantage too. Mira\'s Guiding Bolt flies over the crates to the tower.' },
    ],
    starRules: ['Win', 'Nobody fell', '8 rounds or fewer'],
    stars: (s) => (s.over !== 'win' ? 0 : 1 + (players(s).every((u) => !u.fell) ? 1 : 0) + (s.round <= 8 ? 1 : 0)),
  },
  {
    id: 'cave',
    n: 6,
    title: 'The spider cave',
    blurb: 'Webs on the floor, spiders on the walls, and spells that fill an area.',
    teaches: ['Area spells', 'Friendly fire', 'Webs (Restrained)', 'Large creatures'],
    heroes: [{ ready: 'bryn', level: 3, at: { x: 3, y: 10 } }, { ready: 'ilsa', level: 3, at: { x: 5, y: 11 } }, { ready: 'mira', level: 3, at: { x: 2, y: 11 } }],
    heroesFirst: true,
    board: {
      kind: 'hex',
      theme: 'cave',
      ...parseMap([
        'TT..T..TT',
        'T.,,..,.T',
        '..,.T.,,.',
        '.....,...',
        'T..,....T',
        '..T...,..',
        '.,,......',
        '....T.,..',
        'T........',
        '..,...T..',
        '.........',
        'T.......T',
      ]),
    },
    enemies: [
      { monster: 'giant-spider', name: 'Giant Spider', at: { x: 5, y: 2 } },
      { monster: 'giant-wolf-spider', at: { x: 1, y: 3 } },
      { monster: 'giant-wolf-spider', at: { x: 6, y: 3 } },
      { monster: 'giant-wolf-spider', at: { x: 4, y: 4 } },
      { monster: 'giant-spider', name: 'Giant Spider', at: { x: 5, y: 0 } },
      { monster: 'giant-wolf-spider', at: { x: 8, y: 5 } },
      { monster: 'giant-wolf-spider', at: { x: 0, y: 5 } },
      { monster: 'giant-wolf-spider', at: { x: 7, y: 7 } },
    ],
    tips: [
      { when: 'start', text: 'Ilsa is a wizard: Burning Hands (a cone), Thunderwave (a cube that pushes), Shatter (a sphere far away). Tap the spell, tap a square to aim, tap it again to cast. Friends in the area get hit too!' },
      { when: 'start', text: 'Webs on the floor are difficult ground (10 ft a square). The giant spider shoots webs: a caught hero can\'t move until the web is torn (your action, or a friend\'s next to you).' },
      { when: 'enemy', text: 'Spiders bite with poison. The giant one is Large: it takes 3 hexes and needs room to move.' },
    ],
    starRules: ['Win', 'Nobody fell', '6 rounds or fewer'],
    stars: (s) => (s.over !== 'win' ? 0 : 1 + (players(s).every((u) => !u.fell) ? 1 : 0) + (s.round <= 6 ? 1 : 0)),
  },
  {
    id: 'ogre',
    n: 7,
    title: 'The ogre king',
    blurb: 'A boss on a throne, his goblins and his wolf. Four heroes, one plan.',
    teaches: ['A boss', 'Focus your attacks', 'Multiattack', 'Higher ground'],
    heroes: [{ ready: 'bryn', level: 4, at: { x: 2, y: 9 } }, { ready: 'wren', level: 4, at: { x: 5, y: 10 } }, { ready: 'mira', level: 4, at: { x: 3, y: 10 } }, { ready: 'ilsa', level: 4, at: { x: 6, y: 9 } }],
    heroesFirst: true,
    board: {
      kind: 'square',
      built: true,
      ...parseMap([
        '#..........#',
        '............',
        '..#......#..',
        '.....SS.....',
        '............',
        '.T........T.',
        '....,,......',
        '............',
        '..#......#..',
        '............',
        '............',
      ], [
        '000122221000',
        '000122221000',
        '000122221000',
        '000001100000',
        '000000000000',
        '000000000000',
        '000000000000',
        '000000000000',
        '000000000000',
        '000000000000',
        '000000000000',
      ]),
    },
    enemies: [
      { monster: 'ogre', name: 'Ogre King', at: { x: 5, y: 0 } },
      { monster: 'goblin-boss', at: { x: 3, y: 2 } },
      { monster: 'goblin-warrior', at: { x: 8, y: 1 } },
      { monster: 'goblin-warrior', at: { x: 2, y: 4 } },
      { monster: 'worg', at: { x: 8, y: 4 } },
      { monster: 'worg', at: { x: 0, y: 2 } },
      { monster: 'hobgoblin-warrior', at: { x: 4, y: 1 } },
      { monster: 'hobgoblin-warrior', at: { x: 7, y: 2 } },
    ],
    tips: [
      { when: 'start', text: 'The Ogre King sits on a raised throne (level 2), with stairs in front. He is Large and hits hard; his goblins shoot from the dais with advantage.' },
      { when: 'start', text: 'Four heroes: deal with the goblins and the worg first, or rush the king together. Damage on one target ends a fight sooner than damage spread around.' },
      { when: 'enemy', text: 'The goblin boss attacks twice (Multiattack). The worg\'s bite leaves you exposed: the next attack on you has advantage.' },
    ],
    starRules: ['Win', 'Nobody fell', '8 rounds or fewer'],
    stars: (s) => (s.over !== 'win' ? 0 : 1 + (players(s).every((u) => !u.fell) ? 1 : 0) + (s.round <= 8 ? 1 : 0)),
  },
]
export const challengeById = (id) => CHALLENGES.find((c) => c.id === id) || null

/** A fresh fight for a quest. `ch` = a character of yours instead of the first ready hero (optional). */
/**
 * A quest played together by a party stronger than it was made for (2026-12-03, Guy): the party's levels against the
 * quest's own heroes' levels → more of the quest's creatures (up to twice as many) and more HP, never less.
 * → { extra: number of creatures added, hpMul, factor }
 */
const QUEST_K = 0.6
export function questScale(c, chs) {
  const power = (L) => 50 * Math.pow(Math.max(1, L), 1.3) // the run's XP curve: a hero's weight in a fight
  const design = c.heroes.reduce((n, h) => n + power(h.level || READY_HEROES[h.ready]?.().level || 1), 0)
  const party = chs.reduce((n, x) => n + power(x.level || 1), 0)
  const raw = party / Math.max(1, design)
  // softened: the quest gets harder with the party, but a stronger party should still feel stronger (tuned with bots)
  const factor = Math.pow(raw, Number(globalThis.process?.env?.QUEST_K) || (c.enemies.length <= 4 ? 0.8 : QUEST_K)) // small quests scale harder
  const n = c.enemies.length
  if (factor <= 1.15) return { extra: 0, hpMul: 1, hit: 0, dmg: 0, factor }
  const extra = n > 4 ? 0 : Math.min(n, Math.round((factor - 1) * n * 0.4)) // crowded quests get tougher creatures, not more
  const rest = Math.pow(factor / (1 + extra / n), n > 4 ? 0.5 : 1) // what more creatures don't cover: tougher ones (gentler when the quest is already crowded)
  const hpMul = Math.round(Math.min(4, Math.max(1, Math.pow(rest, 0.6))) * 100) / 100
  const hit = Math.max(0, Math.min(5, Math.round(Math.log2(rest))))
  const dmg = Math.max(0, Math.min(8, Math.round(Math.log2(rest) * 2)))
  return { extra, hpMul, hit, dmg, factor }
}

/** Where n heroes start in a quest: its hero spots, then the nearest open squares around them. */
function questSpots(c, n) {
  const b = makeBoard(c.board), taken = new Set([...c.enemies, ...(c.helpers || [])].map((e) => `${e.at.x},${e.at.y}`))
  const out = c.heroes.map((h) => h.at).slice(0, n)
  const blocked = (p) => p.x < 0 || p.y < 0 || p.x >= b.w || p.y >= b.h || (b.walls || []).includes(`${p.x},${p.y}`) || (b.water || []).includes(`${p.x},${p.y}`) || taken.has(`${p.x},${p.y}`) || out.some((o) => o.x === p.x && o.y === p.y)
  for (let r = 1; out.length < n && r < 6; r++) for (const h of c.heroes) for (let dy = -r; dy <= r && out.length < n; dy++) for (let dx = -r; dx <= r && out.length < n; dx++) { const p = { x: h.at.x + dx, y: h.at.y + dy }; if (!blocked(p)) out.push(p) }
  return out
}
export function startChallenge(c, { seed = (Date.now() >>> 0) || 1, ch = null, chs = null, noScale = false } = {}) {
  const units = []
  // played together (live, 2026-12-02): the table's own heroes take the quest's hero spots; more heroes than spots
  // stand on free squares next to them
  const spots = chs ? questSpots(c, chs.length) : c.heroes.map((h) => h.at)
  ;(chs ? chs.map((x, i) => ({ own: x, at: spots[i] })) : c.heroes).forEach((h, i) => {
    const hero = h.own || (i === 0 && ch ? ch : h.level ? readyAt(h.ready, h.level) : READY_HEROES[h.ready]())
    const d = derive(hero)
    const u = heroUnit({ id: i === 0 ? 'hero' : `hero-${i + 1}`, name: hero.name, d, pos: h.at || spots[i], charId: hero.id, ch: hero, icon: `class.${hero.classId}` })
    const l = avatarLook(hero) // the board's pixel hero wears the avatar's skin and hair
    u.look = { cls: hero.classId, skin: `#${l.skin}`, hair: `#${l.hairColor}`, long: l.hair.startsWith('long') }
    units.push(u)
  })
  // a stronger party: more of the quest's creatures, next to the ones there, and more HP
  const scale = chs && !noScale ? questScale(c, chs) : { extra: 0, hpMul: 1 }
  let enemies = c.enemies
  if (scale.extra) {
    const b = makeBoard(c.board), taken = new Set([...units.map((u) => `${u.pos.x},${u.pos.y}`), ...c.enemies.map((e) => `${e.at.x},${e.at.y}`), ...(c.helpers || []).map((h) => `${h.at.x},${h.at.y}`)])
    const free = (p) => p.x >= 0 && p.y >= 0 && p.x < b.w && p.y < b.h && !(b.walls || []).includes(`${p.x},${p.y}`) && !(b.water || []).includes(`${p.x},${p.y}`) && !taken.has(`${p.x},${p.y}`)
    const more = []
    for (let i = 0; i < scale.extra; i++) {
      const src = c.enemies[i % c.enemies.length]
      if ((monsterById(src.monster)?.size || 'Medium') !== 'Medium' && (monsterById(src.monster)?.size || '') !== 'Small') continue // big ones don't get copies
      let at = null
      for (let r = 1; !at && r < 5; r++) for (let dy = -r; dy <= r && !at; dy++) for (let dx = -r; dx <= r && !at; dx++) { const p = { x: src.at.x + dx, y: src.at.y + dy }; if (free(p)) at = p }
      if (at) { taken.add(`${at.x},${at.y}`); more.push({ ...src, at }) }
    }
    enemies = [...c.enemies, ...more]
  }
  for (const h of c.helpers || []) units.push({ ...monsterUnit(monsterById(h.monster), { id: `helper-${h.name.toLowerCase()}`, name: h.name, pos: h.at, side: 'hero' }), look: { kind: h.monster } })
  const count = {}
  enemies.forEach((e) => {
    const m = monsterById(e.monster)
    const label = e.name || m.name
    count[label] = (count[label] || 0) + 1
    count[m.id] = (count[m.id] || 0) + 1
    const many = enemies.filter((x) => (x.name || monsterById(x.monster).name) === label).length > 1
    const mu = monsterUnit(m, { id: `${m.id}-${count[m.id]}`, name: `${label}${many ? ` ${count[label]}` : ''}`, pos: e.at })
    if (scale.hpMul > 1) { mu.hp = mu.maxHp = Math.round(mu.maxHp * scale.hpMul) }
    if (scale.hit || scale.dmg) mu.attacks = mu.attacks.map((a) => ({ ...a, toHit: (a.toHit || 0) + scale.hit, damage: scale.dmg && a.damage ? `${a.damage}+${scale.dmg}` : a.damage }))
    units.push({ ...mu, look: { kind: m.id } })
  })
  const s = newFight({ board: makeBoard(c.board), units, seed, intro: c.id, heroesFirst: !!c.heroesFirst })
  if (scale.extra || scale.hpMul > 1) { s.scaled = { extra: scale.extra, hpMul: scale.hpMul, hit: scale.hit, dmg: scale.dmg }; s.log.push({ t: 'scaled', extra: scale.extra, hpMul: scale.hpMul, hit: scale.hit, dmg: scale.dmg, n: ++s.seq }) }
  return s
}
