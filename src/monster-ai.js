// Simple monster minds for solo and co-op (pure; tests in tests/rules.test.mjs). One intent at a time:
// call nextIntent(state) and apply() it until it returns { t: 'end' }.
// Go for the nearest hero (the hurt one on a tie), attack when in reach; a hurt animal (≤ 25% HP) runs for the edge.

import { FT, key, parse, distance, adjacent, path, pathCost } from './board-core.js'
import { current, foes, moves, canAttack, blockers } from './rules-core.js'

export function nextIntent(s) {
  const u = current(s)
  const end = { t: 'end', id: u.id }
  const heroes = foes(s, u)
  if (!heroes.length) return end

  if (u.fleeing) {
    if (u.ft <= 0) return end
    // the reachable square farthest from every hero, closest to an edge on a tie
    const edge = (c) => Math.min(c.x, c.y, s.board.w - 1 - c.x, s.board.h - 1 - c.y)
    let best = null, score = -Infinity
    for (const k of moves(s, u.id).keys()) {
      const c = parse(k)
      const sc = Math.min(...heroes.map((h) => distance(s.board, c, h.pos))) * 10 - edge(c)
      if (sc > score) { score = sc; best = c }
    }
    return best && key(best) !== key(u.pos) ? { t: 'move', id: u.id, to: best } : end
  }

  // a hurt hero (the bot that plays heroes in tests) catches its breath first
  const heal = (u.heals || []).find((h) => h.uses > 0 && (h.kind === 'bonus' ? u.bonus : u.action))
  if (heal && u.hp <= u.maxHp / 2) return { t: 'heal', id: u.id, heal: heal.id }

  if (u.action) {
    const inReach = heroes
      .map((h) => ({ h, a: u.attacks.find((a) => canAttack(s, u, a, h).ok) }))
      .filter((x) => x.a)
      .sort((x, y) => x.h.hp - y.h.hp)
    if (inReach.length) return { t: 'attack', id: u.id, target: inReach[0].h.id, attack: inReach[0].a.id }
  }

  if (u.ft >= FT && u.action) {
    // the target: shortest walk, then the most hurt
    const b = blockers(s, u)
    const reach = moves(s, u.id)
    let plan = null
    for (const h of heroes) {
      // squares next to that hero, best first: one I can reach now, the one where a packmate isn't already
      const spots = [...reach.keys()].map(parse).filter((c) => adjacent(s.board, c, h.pos))
      if (spots.length) {
        spots.sort((p, q) => reach.get(key(p)) - reach.get(key(q)))
        const cand = { to: spots[0], walk: reach.get(key(spots[0])), hp: h.hp }
        if (!plan || cand.walk < plan.walk || (cand.walk === plan.walk && cand.hp < plan.hp)) plan = cand
        continue
      }
      // too far this turn: walk along the path towards the hero as far as the feet allow
      const p = path(s.board, u.pos, h.pos, { blocked: new Set([...b.blocked].filter((k) => k !== key(h.pos))) })
      if (!p) continue
      const full = pathCost(s.board, p) + 1000 // later than any square in reach
      let to = null
      for (let i = p.length - 2; i >= 0; i--) if (reach.has(key(p[i]))) { to = p[i]; break }
      if (to && (!plan || full < plan.walk || (full === plan.walk && h.hp < plan.hp))) plan = { to, walk: full, hp: h.hp }
    }
    if (plan && key(plan.to) !== key(u.pos)) return { t: 'move', id: u.id, to: plan.to }
  }
  return end
}

/** Plays the current (monster) turn to its end: [{ state, events }] one per step. Stops after 12 steps. */
export function playMonsterTurn(s, apply) {
  const steps = []
  for (let i = 0; i < 12 && !s.over; i++) {
    const intent = nextIntent(s)
    let r
    try { r = apply(s, intent) } catch { r = apply(s, { t: 'end', id: current(s).id }) }
    steps.push(r)
    s = r.state
    if (intent.t === 'end' || s.over) break
  }
  return steps
}
