// Simple minds for everything the board plays by itself (pure; tests in tests/rules.test.mjs). One intent at a time:
// call nextIntent(state) and apply() it until it returns { t: 'end' }. Tests also use it to play the heroes.
// Brawlers: go for the nearest foe (the hurt one on a tie), attack when in reach. Archers: slip away when a foe is
// next to them (Nimble Escape), find a square they can shoot from (normal range, behind cover if there is one), shoot.
// A hurt animal (≤ 25% HP) runs for the edge. Heroes' bot: heal a friend who is down or low, Bless once, then attack.

import { FT, key, parse, distance, adjacent, path, pathCost, hasCover, cone, sightBetween } from './board-core.js'
import { current, foes, friends, moves, canAttack, blockers, spellTargets, gap, sizeOf, swingAllowed, cellsOf, alive, hasSlot, areaCells, caughtIn, silenced, canCastNow, antimagicked } from './rules-core.js'
import { inBounds, fits, seePoint, cellDistance } from './board-core.js'

const best = (list, score) => list.reduce((b, x) => { const v = score(x); return v > b.v ? { x, v } : b }, { x: null, v: -Infinity }).x

/** The best attack this unit can make right now: { t: 'attack', … } or null. */
function attackNow(s, u) {
  const opts = []
  for (const h of foes(s, u)) for (const a of u.attacks) {
    if (!swingAllowed(u, a)) continue
    const c = canAttack(s, u, a, h)
    if (!c.ok) continue
    const avg = Number(String(a.damage).match(/[+-]\d+$/)?.[0] || 0) + 3.5
    // a paralyzing claw first (a ghoul), then the Multiattack on a helpless target
    const lock = a.save && u.action && !h.paralyzed && h.type !== 'undead' ? 8 : 0
    opts.push({ h, a, v: (c.mode === 'adv' ? 5 : c.mode === 'dis' ? -5 : 0) - c.cover * 2 + (a.toHit) + avg / 2 + (h.maxHp - h.hp) / 3 + (h.hp <= avg ? 6 : 0) + lock })
  }
  const o = best(opts, (x) => x.v)
  return o ? { t: 'attack', id: u.id, target: o.h.id, attack: o.a.id } : null
}

/** A spell for a caster (a hero's bot or a creature with spells, step 6): heal, Bless, again, areas, control, damage. */
function heroSpells(s, u) {
  if (!u.spells?.length || u.nomagic || (s.zones?.length && (silenced(s, u) || antimagicked(s, u)))) return null
  const ok = (sp) => canCastNow(u, sp) && (sp.time === 'bonus' ? u.bonus : u.action)
  // a creature next to a hero slips away (Misty Step) to keep casting
  const misty = u.side !== 'hero' && u.spells.find((x) => x.kind === 'teleport' && x.time === 'bonus' && ok(x))
  if (misty && foes(s, u).some((h) => gap(s, u, h) === 1)) {
    const n = misty.range / FT, others = new Set(Object.values(s.units).filter((x) => x.id !== u.id && alive(x)).flatMap((x) => cellsOf(s, x).map(key)))
    let pick = null, pv = 1
    for (let y = u.pos.y - n; y <= u.pos.y + n; y++) for (let x = u.pos.x - n; x <= u.pos.x + n; x++) {
      const c = { x, y }
      if (!inBounds(s.board, c) || !fits(s.board, c, sizeOf(u), others) || !seePoint(s.board, cellsOf(s, u), c) || cellDistance(s.board, cellsOf(s, u), [c]) * FT > misty.range) continue
      const v = Math.min(...foes(s, u).map((h) => gap(s, u, h, c)))
      if (v > pv) { pv = v; pick = c }
    }
    if (pick) return { t: 'cast', id: u.id, spell: misty.id, at: pick }
  }
  // Healing Word / Cure Wounds: a friend who is down, or under a third
  for (const sp of u.spells.filter((x) => x.kind === 'heal')) {
    if (!ok(sp)) continue
    const who = spellTargets(s, u, sp).map((id) => s.units[id]).filter((t) => t.hp === 0 || t.hp <= t.maxHp / 3)
    if (who.length) return { t: 'cast', id: u.id, spell: sp.id, target: who.sort((a, b) => a.hp - b.hp)[0].id }
  }
  // Bless once, early, when friends are close
  const bless = u.spells.find((x) => x.kind === 'bless')
  if (bless && !u.conc && ok(bless) && (u.side !== 'hero' || u.slots > 1) && s.round <= 2 && friends(s, u).some((f) => (u.side !== 'hero' || !f.ai) && gap(s, u, f) * FT <= 30)) return { t: 'cast', id: u.id, spell: 'bless' }
  // a spell you concentrate on that you may cast again each turn (Spiritual Weapon, Call Lightning, Moonbeam, Flaming Sphere)
  const again = u.conc && u.spells.find((x) => x.id === u.conc && x.again)
  if (again && (again.again === 'bonus' ? u.bonus : u.action)) {
    if (again.kind === 'attack') { const t = spellTargets(s, u, again).sort((a, b) => s.units[a].hp - s.units[b].hp)[0]; if (t) return { t: 'cast', id: u.id, spell: again.id, target: t } }
    else {
      const z = (s.zones || []).find((x) => x.by === u.id && x.spell === again.id), reach = z ? (again.again === 'bonus' ? 30 : 60) : again.range
      const h = foes(s, u).filter((x) => distance(s.board, z ? z.at : u.pos, x.pos) * FT <= reach).sort((a, b) => a.hp - b.hp)[0]
      if (h) return { t: 'cast', id: u.id, spell: again.id, at: h.pos }
    }
  }
  // a summon (Giant Insect, Animate Objects, Summon Dragon) when not concentrating: on a free spot toward the nearest foe
  const sum = !u.conc && u.action && u.spells.filter((x) => x.kind === 'summon' && ok(x)).sort((a, b) => b.level - a.level)[0]
  if (sum && foes(s, u).length) {
    const h = foes(s, u).sort((a, b) => gap(s, u, a) - gap(s, u, b))[0], others = new Set(Object.values(s.units).filter((x) => alive(x)).flatMap((x) => cellsOf(s, x).map(key)))
    const n = sum.range / FT
    let pick = null, pv = Infinity
    for (let y = u.pos.y - n; y <= u.pos.y + n; y++) for (let x = u.pos.x - n; x <= u.pos.x + n; x++) {
      const c = { x, y }
      if (!inBounds(s.board, c) || !fits(s.board, c, 2, others) || !seePoint(s.board, cellsOf(s, u), c) || cellDistance(s.board, cellsOf(s, u), [c]) * FT > sum.range) continue
      const v = cellDistance(s.board, [c], cellsOf(s, h))
      if (v < pv) { pv = v; pick = c }
    }
    if (pick) return { t: 'cast', id: u.id, spell: sum.id, at: pick, form: sum.forms?.[0] }
  }
  // Spiritual Weapon early: a bonus action
  const sw = u.spells.find((x) => x.id === 'spiritual-weapon')
  if (sw && !u.conc && ok(sw)) { const t = spellTargets(s, u, sw)[0]; if (t) return { t: 'cast', id: u.id, spell: sw.id, target: t } }
  // an area spell that catches two or more foes and no friend; Spirit Guardians when foes are close
  if (u.action) {
    for (const sp of u.spells.filter((x) => x.kind === 'area' && !x.readyOnly && ok(x) && x.time !== 'bonus').sort((a, b) => b.level - a.level)) {
      let pick = null, pv = 0
      for (const h of foes(s, u)) {
        if ((sp.shape === 'sphere' || sp.shape === 'square') && gap(s, u, h) * FT > sp.range) continue
        const who = caughtIn(s, u, sp, areaCells(s, u, sp, h.pos))
        const foesIn = who.filter((x) => x.side !== u.side).length, friendsIn = who.filter((x) => x.side === u.side).length
        if (foesIn >= 2 && friendsIn === 0 && foesIn > pv) { pv = foesIn; pick = h.pos }
      }
      if (pick) return { t: 'cast', id: u.id, spell: sp.id, at: pick }
    }
    // a creature's strong single-target spells: a killing word on a weak hero, a big save spell, control on the strongest
    if (u.side !== 'hero') {
      for (const sp of u.spells.filter((x) => x.aim === 'foe' && ['save', 'pw'].includes(x.kind) && ok(x) && x.time !== 'bonus').sort((a, b) => b.level - a.level)) {
        const ts = spellTargets(s, u, sp).map((id) => s.units[id]).filter((h) => !(h.conds || []).some((c) => c.src === sp.id))
        if (!ts.length) continue
        if (sp.pw === 'kill') { const h = ts.filter((x) => x.hp <= 100).sort((a, b) => b.hp - a.hp)[0]; if (h) return { t: 'cast', id: u.id, spell: sp.id, target: h.id }; continue }
        if (sp.conc && u.conc) continue
        const h = sp.dice ? ts.sort((a, b) => a.hp - b.hp)[0] : ts.sort((a, b) => b.maxHp - a.maxHp)[0]
        const list = sp.multi && (sp.targets || 1) > 1 ? ts.slice(0, sp.targets).map((x) => x.id) : null
        return { t: 'cast', id: u.id, spell: sp.id, target: h.id, ...(list ? { targets: list } : {}) }
      }
    }
    const sg = u.spells.find((x) => x.kind === 'aura')
    if (sg && !u.conc && ok(sg) && foes(s, u).filter((h) => gap(s, u, h) <= 3).length >= 1) return { t: 'cast', id: u.id, spell: sg.id }
  }
  // Hunter's Mark / Hex early, on the nearest foe in range
  const mark = u.spells.find((x) => x.kind === 'mark')
  if (mark && !u.conc && ok(mark)) { const t = spellTargets(s, u, mark); if (t.length) return { t: 'cast', id: u.id, spell: mark.id, target: t.sort((a, b) => gap(s, u, s.units[a]) - gap(s, u, s.units[b]))[0] } }
  // a damage cantrip or Guiding Bolt when no weapon reaches
  if (u.action && !attackNow(s, u)) {
    for (const sp of u.spells.filter((x) => x.aim === 'foe' && x.kind !== 'mark' && x.time !== 'bonus').sort((a, b) => a.level - b.level)) {
      if (!ok(sp) || sp.readyOnly) continue
      const t = spellTargets(s, u, sp)
      if (t.length) {
        const order = t.sort((a, b) => s.units[a].hp - s.units[b].hp)
        const shots = sp.darts || (sp.beams > 1 ? sp.beams : 0)
        if (!shots) return { t: 'cast', id: u.id, spell: sp.id, target: order[0] }
        // each shot to the weakest creature not yet expected to drop (a dart ≈ 3.5, a beam ≈ 5.5 × 60%)
        const per = sp.darts ? 3.5 : 3.3, left = Object.fromEntries(order.map((id) => [id, s.units[id].hp])), targets = []
        for (let i = 0; i < shots; i++) { const id = order.find((x) => left[x] > 0) || order[0]; targets.push(id); left[id] -= per }
        return { t: 'cast', id: u.id, spell: sp.id, target: targets[0], targets }
      }
    }
  }
  return null
}

export function nextIntent(s) {
  const u = current(s)
  const end = { t: 'end', id: u.id }
  const them = foes(s, u)
  if (!them.length) return end
  const nimble = u.traits?.includes('nimble-escape') || u.cunning
  const nextToFoe = them.some((h) => gap(s, u, h) === 1)

  // Stunned or Paralyzed: nothing to do. Turned (Turn Undead): only moving away from the cleric
  if (u.stunned || u.paralyzed) return end
  if (u.turned) {
    const from = s.units[u.turned.by] || them[0]
    if (u.ft <= 0) return end
    const c = best([...moves(s, u.id).keys()].map(parse), (c) => gap(s, u, from, c))
    return c && key(c) !== key(u.pos) && gap(s, u, from, c) > gap(s, u, from) ? { t: 'move', id: u.id, to: c } : end
  }
  // grappled with no one to hit: try to break free
  if (u.grappled && u.action && !them.some((h) => u.attacks.some((a) => canAttack(s, u, a, h).ok))) return { t: 'escape', id: u.id }
  if (u.fleeing) {
    if (u.ft <= 0) return end
    // the reachable square farthest from every foe, closest to an edge on a tie
    const edge = (c) => Math.min(c.x, c.y, s.board.w - 1 - c.x, s.board.h - 1 - c.y)
    const c = best([...moves(s, u.id).keys()].map(parse), (c) => Math.min(...them.map((h) => gap(s, u, h, c))) * 10 - edge(c))
    return c && key(c) !== key(u.pos) ? { t: 'move', id: u.id, to: c } : end
  }

  // tangled in a web: tear it (or a friend's next to you, when no foe is close)
  if (u.restrained && u.action) return { t: 'break', id: u.id }
  const caught = friends(s, u).find((f) => f.restrained && gap(s, u, f) <= 1)
  if (caught && u.action && !nextToFoe) return { t: 'break', id: u.id, target: caught.id }
  // a giant centipede's Venomous Spew (bonus action): a foe within 10 ft that isn't Poisoned yet
  if (u.spew && u.bonus) { const h = foes(s, u).find((x) => gap(s, u, x) * FT <= u.spew.range && !x.poisoned && sightBetween(s.board, cellsOf(s, u), cellsOf(s, x))); if (h) return { t: 'spew', id: u.id, target: h.id } }
  // a breath weapon: the direction that catches the most foes (and fewest friends)
  if (u.breath?.ready && u.action) {
    let pick = null, pv = 0
    for (const h of them) {
      const inCone = new Set(cone(s.board, cellsOf(s, u), h.pos, u.breath.cone).map(key))
      const hits = (list) => list.filter((x) => alive(x) && cellsOf(s, x).some((c) => inCone.has(key(c)))).length
      const v = hits(them) * 2 - hits(friends(s, u)) * 3
      if (v > pv) { pv = v; pick = h }
    }
    if (pick) return { t: 'breath', id: u.id, target: pick.id }
  }
  // a web from afar on someone not yet caught
  if (u.web?.ready && u.action && !nextToFoe) {
    const h = them.filter((x) => !x.restrained && gap(s, u, x) * FT <= u.web.range && sightBetween(s.board, cellsOf(s, u), cellsOf(s, x))).sort((a, b) => gap(s, u, a) - gap(s, u, b))[0]
    if (h) return { t: 'web', id: u.id, target: h.id }
  }
  // heroes' bot: Rage when a fight is near, a smite ready, Action Surge once the action is spent
  if (u.rage?.uses > 0 && !u.raging && u.bonus && them.some((h) => gap(s, u, h) <= 6)) return { t: 'rage', id: u.id }
  if (u.smite && !u.smiteArmed && u.bonus && u.slots > 1 && them.some((h) => gap(s, u, h) <= 1 + u.ft / FT)) return { t: 'smite', id: u.id }
  if (u.surge > 0 && !u.surged && !u.action && !(u.attacksLeft > 0) && them.some((h) => gap(s, u, h) <= 1)) return { t: 'surge', id: u.id }
  // a potion from the bag when low (a bonus action), or for a fallen friend next to you
  if (u.side === 'hero' && s.bag?.length && u.bonus) {
    if (u.hp <= u.maxHp / 3) return { t: 'potion', id: u.id, target: u.id }
    const down = friends(s, u).find((f) => !f.gone && f.hp === 0 && gap(s, u, f) <= 1)
    if (down) return { t: 'potion', id: u.id, target: down.id }
  }
  // heroes' bot: Second Wind when hurt, spells
  const heal = (u.heals || []).find((h) => h.uses > 0 && (h.kind === 'bonus' ? u.bonus : u.action))
  if (heal && u.hp <= u.maxHp / 2) return { t: 'heal', id: u.id, heal: heal.id }
  const spell = heroSpells(s, u)
  if (spell) return spell

  // archers: get out of reach first (Nimble Escape / Cunning Action: Disengage as a bonus action)
  if (u.archer && nextToFoe && u.action && nimble && u.bonus && !u.disengaged) return { t: 'disengage', id: u.id, bonus: true }
  if (u.archer && u.action && u.ft >= FT && (u.disengaged || !nextToFoe)) {
    const here = attackNow(s, u)
    const herePlan = here && canAttack(s, u, u.attacks.find((a) => a.id === here.attack), s.units[here.target])
    if (!here || herePlan.mode === 'dis' || them.some((h) => gap(s, u, h) <= 2)) {
      // a square to shoot from: someone in normal range and sight, far from foes, with cover
      const reach = moves(s, u.id)
      const bow = u.attacks.find((a) => a.range && !a.melee) || u.attacks.find((a) => a.range)
      let pick = null, pv = -Infinity
      for (const [k, cost] of reach) {
        const c = parse(k)
        const near = Math.min(...them.map((h) => gap(s, u, h, c)))
        if (near <= 1) continue
        const shots = them.map((h) => canAttack(s, u, bow, h, c)).filter((x) => x.ok && x.mode !== 'dis')
        if (!shots.length) continue
        const covered = them.filter((h) => hasCover(s.board, h.pos, c)).length
        const v = Math.min(near, 3) * 2 + covered * 6 + (shots.some((x) => x.high) ? 5 : 0) - cost / FT * 0.6 // high ground: advantage; a step or three back, not a run across the map
        if (v > pv) { pv = v; pick = c }
      }
      if (pick && key(pick) !== key(u.pos)) return { t: 'move', id: u.id, to: pick }
    }
    if (here) return here
  }

  if (u.action || u.attacksLeft > 0) {
    const a = attackNow(s, u)
    // heroes walk closer first rather than throw at disadvantage (they attack anyway once their feet are spent)
    const plan = a && canAttack(s, u, u.attacks.find((x) => x.id === a.attack), s.units[a.target])
    const melee = u.attacks.find((x) => x.melee && !x.range)
    const canClose = melee && !u.archer && [...moves(s, u.id).keys()].map(parse).some((c) => them.some((h) => gap(s, u, h, c) === 1))
    const weak = a && u.side === 'hero' && !u.ai && u.ft >= FT && (plan.mode === 'dis' || (plan.ranged && canClose && !u.sneak))
    if (a && !weak && (!u.archer || !nextToFoe || !nimble)) return a
  }

  if (u.ft >= FT && (u.action || u.attacksLeft > 0)) {
    // the target: shortest walk, then the most hurt
    const b = blockers(s, u)
    const reach = moves(s, u.id)
    let plan = null
    for (const h of them) {
      const spots = [...reach.keys()].map(parse).filter((c) => gap(s, u, h, c) === 1)
      if (spots.length) {
        spots.sort((p, q) => reach.get(key(p)) - reach.get(key(q)))
        const cand = { to: spots[0], walk: reach.get(key(spots[0])), hp: h.hp }
        if (!plan || cand.walk < plan.walk || (cand.walk === plan.walk && cand.hp < plan.hp)) plan = cand
        continue
      }
      // a big creature too far this turn: the reachable square that gets it closest
      if (sizeOf(u) > 1) {
        const c = best([...reach.keys()].map(parse), (c) => -gap(s, u, h, c) * 100 - reach.get(key(c)) / FT)
        if (c) { const cand = { to: c, walk: 1000 + gap(s, u, h, c) * 10, hp: h.hp }; if (!plan || cand.walk < plan.walk) plan = cand }
        continue
      }
      // too far this turn: walk along the path towards it as far as the feet allow
      const p = path(s.board, u.pos, h.pos, { blocked: new Set([...b.blocked].filter((k) => k !== key(h.pos))) })
      if (!p) continue
      const full = pathCost(s.board, p, u.pos) + 1000 // later than any square in reach
      let to = null
      for (let i = p.length - 2; i >= 0; i--) if (reach.has(key(p[i]))) { to = p[i]; break }
      if (to && (!plan || full < plan.walk || (full === plan.walk && h.hp < plan.hp))) plan = { to, walk: full, hp: h.hp }
    }
    // never walk away from a foe next to you (that invites an opportunity attack) unless disengaged
    if (plan && key(plan.to) !== key(u.pos) && (!nextToFoe || u.disengaged || !them.some((h) => gap(s, u, h) === 1 && gap(s, u, h, plan.to) !== 1))) return { t: 'move', id: u.id, to: plan.to }
    // can't get closer this turn: Dash towards them
    if (!plan && !nextToFoe && !u.dashed && u.action && u.ft < 2 * u.speed) return { t: 'dash', id: u.id }
  }
  // a monk: an Unarmed Strike with the bonus action
  if (u.martial && u.bonus) {
    const fist = u.attacks.find((a) => a.unarmed)
    const h = fist && them.find((x) => canAttack(s, u, fist, x).ok)
    if (h) return { t: 'attack', id: u.id, target: h.id, attack: fist.id, bonus: true }
  }
  return end
}

/** Plays the current turn to its end with nextIntent: [{ state, events }] one per step. Stops after 12 steps. */
export function playMonsterTurn(s, apply) {
  const steps = []
  for (let i = 0; i < 12 && !s.over; i++) {
    const intent = nextIntent(s)
    let r
    try { r = apply(s, intent) } catch { r = apply(s, { t: 'end', id: current(s).id }) }
    // a hero's reaction set to Ask during the monsters' turn with no one to ask (tests, bots): take it
    for (let k = 0; r.ask && k < 8; k++) { const react = { ...(r.react || {}), [r.ask.key]: true }; r = { ...apply(s, { ...intent, react }), react } }
    steps.push(r)
    s = r.state
    if (intent.t === 'end' || s.over) break
  }
  return steps
}
