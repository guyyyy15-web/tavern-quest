// The solo challenges (our own maps and words). Pure data + a builder; tests in tests/rules.test.mjs.
import { newCharacter, derive } from './engine/engine.js'
import { monsterById } from './content/monsters.js'
import { makeBoard } from './board-core.js'
import { heroUnit, monsterUnit, newFight } from './rules-core.js'

// The ready-made heroes a challenge hands you (real characters: derive() makes every number)
export const READY_HEROES = {
  bryn: () => Object.assign(newCharacter(), {
    id: 'ready-bryn', name: 'Bryn', classId: 'fighter', level: 1, speciesId: 'human', backgroundId: 'soldier',
    scores: { STR: 16, DEX: 14, CON: 14, INT: 8, WIS: 12, CHA: 10 }, scoreMethod: 'standard',
    choices: { 'fighting-style.style': ['defense'] },
    equipment: { armor: 'chain-mail', shield: true, weapons: ['longsword', 'javelin'] },
  }),
}

export const CHALLENGES = [
  {
    id: 'wolves',
    n: 1,
    title: 'Two wolves in the woods',
    blurb: 'Learn to move, attack and take a hit.',
    hero: 'bryn',
    heroesFirst: true, // a lesson: you always get to move before the wolves
    board: {
      kind: 'square', w: 10, h: 10,
      // trees block, brambles cost double
      walls: ['3,2', '6,6', '1,4', '7,8', '6,4', '0,8', '1,8'],
      difficult: ['5,3', '5,4', '2,6', '3,6'],
    },
    heroAt: { x: 2, y: 7 },
    enemies: [{ monster: 'wolf', at: { x: 7, y: 1 } }, { monster: 'wolf', at: { x: 8, y: 2 } }],
    // the tutorial bubbles, in order; each waits for its step
    tips: [
      { when: 'start', text: 'Your hero is the green token. Tap a lit square to walk there: 30 ft = 6 squares.' },
      { when: 'moved', text: 'Brambles cost double; trees block. The nook in the bottom-left corner fits one wolf at a time. Tap Javelin, then a wolf, to throw from afar.' },
      { when: 'attacked', text: 'You hit if d20 + your bonus reaches the target\'s AC (Armor Class). Then End turn.' },
      { when: 'enemy', text: 'Wolves hunt in packs: next to another wolf they get advantage (roll twice, keep the higher).' },
    ],
    stars: (s) => {
      const hero = Object.values(s.units).find((u) => u.side === 'hero')
      return s.over !== 'win' ? 0 : 1 + (hero.hp >= hero.maxHp / 2 ? 1 : 0) + (s.round <= 4 ? 1 : 0)
    },
  },
]
export const challengeById = (id) => CHALLENGES.find((c) => c.id === id) || null

/** A fresh fight for a challenge. `ch` = a character of yours instead of the ready hero (optional). */
export function startChallenge(c, { seed = (Date.now() >>> 0) || 1, ch = null } = {}) {
  const hero = ch || READY_HEROES[c.hero]()
  const d = derive(hero)
  const units = [heroUnit({ id: 'hero', name: hero.name, d, pos: c.heroAt, charId: hero.id })]
  const count = {}
  c.enemies.forEach((e) => {
    const m = monsterById(e.monster)
    count[m.id] = (count[m.id] || 0) + 1
    units.push(monsterUnit(m, { id: `${m.id}-${count[m.id]}`, name: `${m.name} ${count[m.id]}`, pos: e.at }))
  })
  return newFight({ board: makeBoard(c.board), units, seed, intro: c.id, heroesFirst: !!c.heroesFirst })
}
