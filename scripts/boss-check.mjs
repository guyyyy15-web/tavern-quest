// Bots fight each act's boss at a given party level: node scripts/boss-check.mjs [level per act: 3,5,7,8,10] [fights=12]
import { newRun, startRunFight, levelUp, ACTS, ACT_LEN } from '../src/run-core.js'
import { READY_HEROES } from '../src/challenges.js'
import { apply, useBestiary } from '../src/rules-core.js'
import { monsterById } from '../src/content/monsters.js'
import { playMonsterTurn } from '../src/monster-ai.js'
useBestiary(monsterById)
const levels = (process.argv[2] || '3,5,7,8,10').split(',').map(Number), N = Number(process.argv[3] || 12)
const at = (ch, L) => { let c = { ...ch, level: 1 }; while (c.level < L) c = levelUp(c); return c }
for (const act of ACTS) {
  const L = levels[act.n - 1]
  const party = ['bryn', 'wren', 'mira'].map((k) => at(READY_HEROES[k](), L))
  let won = 0, rounds = 0, ev = {}
  for (let i = 1; i <= N; i++) {
    const run = newRun({ seed: i * 77, heroes: party })
    const id = run.map.stages[act.n * ACT_LEN][0], node = run.map.nodes[id]
    let { state: s, encounter } = startRunFight(run, node, { seed: i * 13 })
    if (i === 1) { const b = Object.values(s.units).find((u) => u.boss); console.log(`act ${act.n} L${L}: ${encounter.creatures.map((c) => c.monster + (c.scale ? `×${c.scale}` : '')).join(', ')} · boss HP ${b.maxHp}, ${b.attacks.map((a) => `${a.name} +${a.toHit} ${a.damage}`).join('; ')}${b.breath ? ` · breath ${b.breath.dice} DC ${b.breath.dc}` : ''}`) }
    for (let t = 0; t < 600 && !s.over; t++) s = playMonsterTurn(s, apply).at(-1).state
    if (s.over === 'win') won++
    rounds += s.round
    for (const e of s.log) if (['phase', 'legendary', 'lair'].includes(e.t)) ev[e.t] = (ev[e.t] || 0) + 1
  }
  console.log(`  won ${won}/${N} · avg rounds ${(rounds / N).toFixed(1)} · ${JSON.stringify(ev)}`)
}
