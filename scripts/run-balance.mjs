// Bots play whole Training Runs (both sides by monster-ai, always the first road, events skipped):
// node scripts/run-balance.mjs [runs=20] [party=ready|bryn|wren|mira]. Prints where each run ended and the levels.
// party=wizard: Bryn, a level-1 wizard with area spells, Mira.
import { newRun, choices, goTo, rest, takeTreasure, chooseEvent, startRunFight, afterFight, unitOf, fightXp, giveLoot, eventAt } from '../src/run-core.js'
import { derive } from '../src/engine/engine.js'
const maxHp = (m) => derive(m.ch).hp.value
import { READY_HEROES } from '../src/challenges.js'
import { newCharacter } from '../src/engine/engine.js'
import { apply, useBestiary } from '../src/rules-core.js'
import { playMonsterTurn } from '../src/monster-ai.js'
import { monsterById } from '../src/content/monsters.js'
useBestiary(monsterById)
const N = Number(process.argv[2] || 20), who = process.argv[3] || 'ready'
const wizard = () => ({ ...newCharacter(), id: 'wiz', name: 'Ilsa', classId: 'wizard', level: 1, speciesId: 'human', scoreMethod: 'standard', scores: { STR: 8, DEX: 14, CON: 14, INT: 16, WIS: 12, CHA: 10 }, spells: { cantrips: ['fire-bolt', 'ray-of-frost'], prepared: ['burning-hands', 'thunderwave', 'shatter', 'fireball', 'magic-missile'] }, equipment: { weapons: ['dagger'] } })
const heroes = () => (who === 'wizard' ? [{ ...READY_HEROES.bryn(), level: 1 }, wizard(), { ...READY_HEROES.mira(), level: 1 }] : (who === 'ready' ? ['bryn', 'wren', 'mira'] : [who]).map((k) => ({ ...READY_HEROES[k](), level: 1 })))
const bossLog = [], ends = [], fights = { won: 0, lost: 0 }
for (let seed = 1; seed <= N; seed++) {
  let run = newRun({ seed: seed * 101, heroes: heroes() }), end = null
  for (let guard = 0; guard < 60 && !run.over; guard++) {
    let k = 0
    while (run.loot?.length) run = giveLoot(run, 0, k++ % run.party.length) // bots take everything, in turn
    const id = choices(run)[0]
    run = goTo(run, id)
    const node = run.map.nodes[id]
    if (node.kind === 'rest') { run = rest(run); continue }
    if (node.kind === 'treasure') { run = takeTreasure(run).run; continue }
    if (node.kind === 'event') { const ev = eventAt(run, id); const o = ev.options.find((x) => !x.needs && !(ev.needs && x.id !== 'leave')) || ev.options[1]; const r = chooseEvent(run, o.id, maxHp); if (r.fight) { let { state: s } = startRunFight(r.run, node, { kind: 'fight' }); for (let t = 0; t < 400 && !s.over; t++) s = playMonsterTurn(s, apply).at(-1).state; if (s.over !== 'win') { fights.lost++; end = `fell at ${node.stage} (event)`; break } run = afterFight(r.run, s, { unitOf, xp: fightXp(s) }) } else run = r.run; continue }
    let { state: s } = startRunFight(run, node)
    if (node.kind === 'boss') bossLog.push(`act ${node.stage / 6} L${run.party.map((m) => m.ch.level).join('/')}`)
    for (let t = 0; t < 400 && !s.over; t++) s = playMonsterTurn(s, apply).at(-1).state
    if (node.kind === 'boss') bossLog[bossLog.length - 1] += s.over === 'win' ? ' won' : ' LOST'
    if (s.over !== 'win') { fights.lost++; end = `fell at ${node.stage} (${node.kind}), level ${run.party.map((m) => m.ch.level).join('/')}`; break }
    fights.won++
    run = afterFight(run, s, { unitOf, xp: fightXp(s) })
  }
  ends.push(end || (run.over ? `WON, level ${run.party.map((m) => m.ch.level).join('/')}` : `stopped at ${run.stage}`))
}
console.log(ends.join('\n'))
const stages = ends.map((e) => Number((e.match(/fell at (\d+)/) || [0, 30])[1]))
console.log(bossLog.sort().join('\n'))
console.log(`runs ${N} · won ${ends.filter((e) => e.startsWith('WON')).length} · average end stage ${(stages.reduce((a, b) => a + b, 0) / N).toFixed(1)} · fights won ${fights.won}, lost ${fights.lost}`)
