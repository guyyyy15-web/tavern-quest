// Bots play whole Training Runs (both sides by monster-ai, always the first road, events skipped):
// node scripts/run-balance.mjs [runs=20] [party=ready|bryn|wren|mira]. Prints where each run ended and the levels.
import { newRun, choices, goTo, rest, takeTreasure, chooseEvent, startRunFight, afterFight, unitOf, fightXp, giveLoot } from '../src/run-core.js'
import { READY_HEROES } from '../src/challenges.js'
import { apply } from '../src/rules-core.js'
import { playMonsterTurn } from '../src/monster-ai.js'
const N = Number(process.argv[2] || 20), who = process.argv[3] || 'ready'
const heroes = () => (who === 'ready' ? ['bryn', 'wren', 'mira'] : [who]).map((k) => ({ ...READY_HEROES[k](), level: 1 }))
const ends = [], fights = { won: 0, lost: 0 }
for (let seed = 1; seed <= N; seed++) {
  let run = newRun({ seed: seed * 101, heroes: heroes() }), end = null
  for (let guard = 0; guard < 40 && !run.over; guard++) {
    let k = 0
    while (run.loot?.length) run = giveLoot(run, 0, k++ % run.party.length) // bots take everything, in turn
    const id = choices(run)[0]
    run = goTo(run, id)
    const node = run.map.nodes[id]
    if (node.kind === 'rest') { run = rest(run); continue }
    if (node.kind === 'treasure') { run = takeTreasure(run).run; continue }
    if (node.kind === 'event') { run = chooseEvent(run, 'leave', () => 10).run; continue }
    let { state: s } = startRunFight(run, node)
    for (let t = 0; t < 400 && !s.over; t++) s = playMonsterTurn(s, apply).at(-1).state
    if (s.over !== 'win') { fights.lost++; end = `fell at ${node.stage} (${node.kind}), level ${run.party.map((m) => m.ch.level).join('/')}`; break }
    fights.won++
    run = afterFight(run, s, { unitOf, xp: fightXp(s) })
  }
  ends.push(end || (run.over ? `WON, level ${run.party.map((m) => m.ch.level).join('/')}` : `stopped at ${run.stage}`))
}
console.log(ends.join('\n'))
const stages = ends.map((e) => Number((e.match(/fell at (\d+)/) || [0, 20])[1]))
console.log(`runs ${N} · won ${ends.filter((e) => e.startsWith('WON')).length} · average end stage ${(stages.reduce((a, b) => a + b, 0) / N).toFixed(1)} · fights won ${fights.won}, lost ${fights.lost}`)
