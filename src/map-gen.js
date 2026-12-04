// Story maps for the training run (step 8 of docs/plan-solo-spells-2026-12-03.md, 2026-12-04): bigger boards (fights
// 16×20, boss arenas 20×24) built from set pieces per act (the Wildwood's watchtower and owlbear den, the warrens'
// tunnels and goblin market, the fort's palisade and gate, the crypt's halls and coffins, the lair's lava and hoard),
// landmarks with names (the terrain probe shows them), a line that says where you are, doors, and enemies placed by
// role (archers up high or far, casters behind, the rest in front). Every map is checked: each hero can walk to each
// foe, and nobody starts within reach of a first-turn ambush. Pure; tests/map-gen.test.mjs.
import { makeBoard, key, path, footprint, fits, isBlocked, inBounds, distance } from './board-core.js'

export const FIGHT_SIZE = { w: 16, h: 20 }
export const BOSS_SIZE = { w: 20, h: 24 }
const MIN_GAP = 8 // squares between a hero and a foe at the start (no first-turn ambush)
const MAX_GAP = 13 // …and not so far that archers shoot for rounds before anyone gets there

/** A blank map to paint on. */
function canvas(w, h) {
  const m = { w, h, t: new Map(), height: {}, stairs: new Set(), doors: new Set(), names: {}, keep: new Set(), barrels: new Set(), goal: null }
  m.at = (x, y) => m.t.get(`${x},${y}`) || 'floor'
  m.set = (x, y, v) => { if (x >= 0 && y >= 0 && x < w && y < h && !m.keep.has(`${x},${y}`)) { if (v === 'floor') m.t.delete(`${x},${y}`); else m.t.set(`${x},${y}`, v) } }
  m.rect = (x0, y0, rw, rh, v) => { for (let y = y0; y < y0 + rh; y++) for (let x = x0; x < x0 + rw; x++) m.set(x, y, v) }
  m.name = (x0, y0, rw, rh, n) => { for (let y = y0; y < y0 + rh; y++) for (let x = x0; x < x0 + rw; x++) if (x >= 0 && y >= 0 && x < w && y < h) m.names[`${x},${y}`] = n }
  m.lift = (x0, y0, rw, rh, n) => { for (let y = y0; y < y0 + rh; y++) for (let x = x0; x < x0 + rw; x++) if (x >= 0 && y >= 0 && x < w && y < h) { m.height[`${x},${y}`] = n; m.set(x, y, 'floor') } }
  return m
}
/** A map goal (some fights): hold (stand there, no foe, N rounds: win), grab (a potion), escape (all out at the top: win). */
const goal = (m, kind, cells, name, text, rounds) => { m.goal = { kind, cells: cells.map((c) => `${c.x},${c.y}`), name, text, ...(kind === 'hold' ? { rounds, held: 0 } : {}) } }
const block = (x0, y0, rw, rh) => { const out = []; for (let y = y0; y < y0 + rh; y++) for (let x = x0; x < x0 + rw; x++) out.push({ x, y }); return out }
/** A few barrels (half cover that bursts in fire) on open floor in a box. */
function barrels(m, r, x0, y0, rw, rh, n) { for (let i = 0; i < n * 4 && n > 0; i++) { const x = int(r, x0, x0 + rw - 1), y = int(r, y0, y0 + rh - 1); if (m.at(x, y) === 'floor' && !m.height[`${x},${y}`] && !m.doors.has(`${x},${y}`)) { m.set(x, y, 'cover'); m.barrels.add(`${x},${y}`); n-- } } }
const int = (r, a, b) => a + Math.floor(r() * (b - a + 1))
const pick = (r, list) => list[Math.floor(r() * list.length)]

/** Scatter: each open floor square becomes v with chance p (not in the heroes' rows, not on raised ground). */
function scatter(m, r, v, p, { rows = [2, m.h - 5] } = {}) {
  for (let y = rows[0]; y <= rows[1]; y++) for (let x = 0; x < m.w; x++) if (m.at(x, y) === 'floor' && !m.height[`${x},${y}`] && !m.doors.has(`${x},${y}`) && r() < p) m.set(x, y, v)
}
/** Carve a room (floor) inside solid ground. */
const room = (m, x, y, rw, rh) => m.rect(x, y, rw, rh, 'floor')
/** An L-shaped corridor two squares wide (so Large creatures pass) between two points. */
function corridor(m, a, b, r) {
  const across = r() < 0.5
  const [mx, my] = across ? [b.x, a.y] : [a.x, b.y]
  const seg = (p, q) => { for (let x = Math.min(p.x, q.x); x <= Math.max(p.x, q.x); x++) for (let y = Math.min(p.y, q.y); y <= Math.max(p.y, q.y); y++) { m.set(x, y, 'floor'); m.set(x + 1, y, 'floor'); m.set(x, y + 1, 'floor'); m.set(x + 1, y + 1, 'floor') } }
  seg(a, { x: mx, y: my }); seg({ x: mx, y: my }, b)
}
const centreOf = (rm) => ({ x: rm.x + Math.floor(rm.w / 2) - 1, y: rm.y + Math.floor(rm.h / 2) - 1 })
/** Doors where a corridor enters a room: a 2-wide doorway in the room's wall line, if the squares beside it are solid. */
function doorsFor(m, rm, r, p = 0.6) {
  const out = []
  const edges = [[rm.y - 1, 'h'], [rm.y + rm.h, 'h'], [rm.x - 1, 'v'], [rm.x + rm.w, 'v']]
  for (const [at, dir] of edges) {
    const len = dir === 'h' ? rm.w : rm.h
    for (let i = 0; i < len - 1; i++) {
      const c1 = dir === 'h' ? { x: rm.x + i, y: at } : { x: at, y: rm.y + i }, c2 = dir === 'h' ? { x: c1.x + 1, y: at } : { x: at, y: c1.y + 1 }
      const before = dir === 'h' ? { x: c1.x - 1, y: at } : { x: at, y: c1.y - 1 }, after = dir === 'h' ? { x: c2.x + 1, y: at } : { x: at, y: c2.y + 1 }
      if (!inside(m, c1) || !inside(m, c2)) continue
      if (m.at(c1.x, c1.y) === 'floor' && m.at(c2.x, c2.y) === 'floor' && m.at(before.x, before.y) === 'wall' && m.at(after.x, after.y) === 'wall' && r() < p) { out.push(c1, c2); i++ }
    }
  }
  for (const c of out) m.doors.add(key(c))
}
const inside = (m, c) => c.x >= 0 && c.y >= 0 && c.x < m.w && c.y < m.h

// ---- the acts' set pieces ----
const WOODS = {
  fight(m, r) {
    scatter(m, r, 'wall', 0.09); scatter(m, r, 'diff', 0.05); scatter(m, r, 'cover', 0.025)
    const pieces = []
    // the old road: a cleared lane from the heroes' side to the far edge
    const rx = int(r, 3, m.w - 5)
    for (let y = 0; y < m.h; y++) { const x = rx + Math.round(Math.sin(y / 3) * 1.2); m.set(x, y, 'floor'); m.set(x + 1, y, 'floor'); m.name(x, y, 2, 1, 'The old road') }
    if (r() < 0.6) { // a stream with a ford
      const sy = int(r, 7, 10), fx = int(r, 2, m.w - 4)
      for (let x = 0; x < m.w; x++) { const y = sy + (x % 5 === 0 ? 1 : 0); if (x >= fx && x < fx + 3) { m.set(x, y, 'diff'); m.name(x, y, 1, 1, 'The ford') } else { m.set(x, y, 'water'); m.name(x, y, 1, 1, 'Cold stream') } }
      for (let x = rx; x < rx + 2; x++) { m.set(x, sy, 'bridge'); m.set(x, sy + 1, 'bridge'); m.name(x, sy, 1, 2, 'Plank bridge') }
      pieces.push('stream')
    }
    if (r() < 0.7) { // a ruined watchtower: a raised floor with stairs, broken stones around
      const tx = pick(r, [1, m.w - 5]), ty = int(r, 2, 5)
      m.lift(tx, ty, 3, 3, 2); m.stairs.add(`${tx + 1},${ty + 3}`); m.lift(tx + 1, ty + 3, 1, 1, 1); m.stairs.add(`${tx + 1},${ty + 3}`)
      for (const [dx, dy] of [[-1, 0], [3, 1], [-1, 2], [3, -1]]) if (r() < 0.7) m.set(tx + dx, ty + dy, 'cover')
      m.name(tx - 1, ty - 1, 5, 5, 'Ruined watchtower')
      if (r() < 0.5) goal(m, 'hold', block(tx, ty, 3, 3), 'Hold the watchtower', 'Hold the top of the watchtower for 3 rounds (no foe on it) to win.', 3)
      pieces.push('tower')
    } else { // an owlbear den: a ring of broken trees with a gap toward the heroes
      const cx = int(r, 4, m.w - 5), cy = int(r, 3, 5)
      for (let a = 0; a < 16; a++) { const x = cx + Math.round(Math.cos(a * Math.PI / 8) * 3), y = cy + Math.round(Math.sin(a * Math.PI / 8) * 3); if (!(y > cy + 1 && Math.abs(x - cx) <= 1)) m.set(x, y, 'wall') }
      m.rect(cx - 2, cy - 2, 5, 5, 'diff'); m.name(cx - 3, cy - 3, 7, 7, 'Owlbear den')
      if (r() < 0.5) { m.set(cx, cy, 'floor'); m.names[`${cx},${cy}`] = "A hunter's cache"; goal(m, 'grab', [{ x: cx, y: cy }], "The hunter's cache", "Optional: step on the hunter's cache in the den for a greater healing potion.") }
      pieces.push('den')
    }
    return pieces.includes('tower') ? pick(r, ['A watchtower leans over the trail, its stairs still whole. Whatever lives in the woods uses it as a lookout.', 'Moss on old stones: the watchtower fell a hundred years ago. Its top still sees the whole road.'])
      : pieces.includes('den') ? pick(r, ['Bones and feathers ring a hollow of broken trees: a den. Keep out of the brambles inside.', 'The trail runs past a hollow of snapped trunks. Something big sleeps there.'])
      : 'The old road runs north through the trees. A cold stream crosses it.'
  },
  boss(m, r) {
    scatter(m, r, 'wall', 0.08); scatter(m, r, 'diff', 0.04)
    const cx = Math.floor(m.w / 2), cy = 8
    for (let a = 0; a < 28; a++) { const x = cx + Math.round(Math.cos(a * Math.PI / 14) * 6), y = cy + Math.round(Math.sin(a * Math.PI / 14) * 5); if (!(y > cy + 2 && Math.abs(x - cx) <= 2)) m.set(x, y, 'wall') }
    m.rect(cx - 4, cy - 3, 9, 7, 'floor'); m.rect(cx - 1, cy - 1, 3, 2, 'diff'); m.name(cx - 5, cy - 4, 11, 9, 'Rotclaw\'s nest')
    for (const x of [cx - 3, cx + 3]) m.set(x, cy + 2, 'cover')
    return 'The nest is a ring of broken trees, one gap in it. Feathers everywhere.'
  },
}
const WARRENS = {
  layout(m, r, rooms) {
    m.rect(0, 0, m.w, m.h, 'wall')
    for (const rm of rooms) room(m, rm.x, rm.y, rm.w, rm.h)
    for (let i = 1; i < rooms.length; i++) corridor(m, centreOf(rooms[i - 1]), centreOf(rooms[i]), r)
    for (const rm of rooms.slice(1)) doorsFor(m, rm, r, 0.5)
  },
  fight(m, r) {
    const start = { x: int(r, 2, m.w - 8), y: m.h - 5, w: 6, h: 4 }
    const mid = { x: int(r, 1, m.w - 8), y: int(r, 8, 10), w: 7, h: 5 }
    const far = { x: int(r, 1, m.w - 9), y: int(r, 1, 3), w: 8, h: 5 }
    const side = { x: far.x > m.w / 2 ? 1 : m.w - 6, y: int(r, 5, 7), w: 5, h: 4 }
    WARRENS.layout(m, r, [start, mid, far, side])
    const market = r() < 0.5
    if (market) { for (let x = mid.x + 1; x < mid.x + mid.w - 1; x += 2) m.set(x, mid.y + 1, 'cover'); m.name(mid.x, mid.y, mid.w, mid.h, 'Goblin market') }
    else { m.rect(mid.x + 2, mid.y + 1, 3, 2, 'water'); m.name(mid.x, mid.y, mid.w, mid.h, 'The sump') }
    m.name(far.x, far.y, far.w, far.h, 'Sleeping hall'); m.name(side.x, side.y, side.w, side.h, 'Guard post')
    if (market) barrels(m, r, mid.x, mid.y, mid.w, mid.h, 2)
    if (r() < 0.45) { const ex = far.x + 3; m.rect(ex, 0, 2, far.y, 'floor'); m.name(ex, 0, 2, far.y, 'Tunnel out'); goal(m, 'escape', block(ex, 0, 2, 1), 'The tunnel out', 'Or get away: every hero out through the tunnel at the top wins the fight (less XP).') }
    scatter(m, r, 'diff', 0.06, { rows: [1, m.h - 6] })
    return market ? 'Tunnels open on a goblin market: stalls of stolen junk, and doors that bang shut.' : 'The tunnel drops into a stinking sump. Goblin voices echo from the halls beyond.'
  },
  boss(m, r) {
    // one big hall the heroes walk straight into (a wide mouth), kennels and an armory off its sides
    const hall = { x: 3, y: 2, w: m.w - 6, h: m.h - 8 }
    const start = { x: Math.floor(m.w / 2) - 4, y: m.h - 6, w: 8, h: 5 }
    const left = { x: 0, y: 8, w: 3, h: 5 }, right = { x: m.w - 3, y: 8, w: 3, h: 5 }
    m.rect(0, 0, m.w, m.h, 'wall')
    for (const rm of [hall, start, left, right]) room(m, rm.x, rm.y, rm.w, rm.h)
    for (let x = hall.x + 3; x < hall.x + hall.w - 3; x += 4) { m.set(x, hall.y + 5, 'wall'); m.set(x, hall.y + 11, 'wall') }
    m.lift(Math.floor(m.w / 2) - 2, hall.y, 4, 2, 1); m.name(hall.x, hall.y, hall.w, hall.h, "Grask's hall")
    m.name(left.x, left.y, left.w, left.h, 'Kennels'); m.name(right.x, right.y, right.w, right.h, 'Armory')
    m.name(start.x, start.y, start.w, start.h, 'The way in')
    scatter(m, r, 'diff', 0.04, { rows: [hall.y + 2, hall.y + hall.h - 1] })
    return 'A cave hall of stolen banners and pillars. Doors to the kennels and the armory.'
  },
}
const FORT = {
  palisade(m, r, y, gateX) {
    m.lift(0, y, m.w, 1, 2)
    for (const x of [gateX, gateX + 1]) { m.height[`${x},${y}`] = 0; delete m.height[`${x},${y}`]; m.doors.add(`${x},${y}`); m.name(x, y, 1, 1, 'Fort gate') }
    for (const x of [gateX - 2, gateX + 3]) if (x >= 0 && x < m.w) { m.stairs.add(`${x},${y + 1}`); m.height[`${x},${y + 1}`] = 1 }
    for (let x = 0; x < m.w; x++) if (!m.names[`${x},${y}`]) m.names[`${x},${y}`] = 'Palisade walk'
  },
  tower(m, x, y, n) { m.lift(x, y, 2, 2, 3); m.stairs.add(`${x},${y + 2}`); m.height[`${x},${y + 2}`] = 2; m.name(x, y, 2, 3, n) },
  fight(m, r) {
    const py = int(r, 8, 10), gx = int(r, 4, m.w - 6)
    FORT.palisade(m, r, py, gx)
    FORT.tower(m, 0, py - 3, 'West tower'); FORT.tower(m, m.w - 2, py - 3, 'East tower')
    const bx = int(r, 3, m.w - 8); m.lift(bx, 1, 5, 3, 1); m.name(0, 0, m.w, py, 'The yard'); m.name(bx, 1, 5, 3, 'Storehouse roof')
    barrels(m, r, 2, 4, m.w - 4, py - 5, 3)
    if (r() < 0.5) { m.names[`${bx + 2},${2}`] = 'The strongbox'; goal(m, 'grab', [{ x: bx + 2, y: 2 }], 'The strongbox', 'Optional: reach the strongbox on the storehouse roof for a greater healing potion.') }
    scatter(m, r, 'cover', 0.05, { rows: [1, py - 1] }); scatter(m, r, 'wall', 0.05, { rows: [py + 2, m.h - 5] }); scatter(m, r, 'cover', 0.03, { rows: [py + 2, m.h - 5] })
    return pick(r, ['The fort\'s gate is shut, archers on the palisade. Open it, or climb.', 'A timber palisade, a gate, two towers. Close the gate behind you and their archers lose sight.'])
  },
  boss(m, r) {
    const py = 15, gx = Math.floor(m.w / 2) - 1
    FORT.palisade(m, r, py, gx)
    FORT.tower(m, 0, py - 3, 'West tower'); FORT.tower(m, m.w - 2, py - 3, 'East tower')
    m.lift(3, 2, 6, 4, 1); m.name(3, 2, 6, 4, 'Mess hall'); m.lift(m.w - 9, 2, 6, 4, 1); m.name(m.w - 9, 2, 6, 4, 'Maren\'s house')
    scatter(m, r, 'cover', 0.05, { rows: [7, py - 1] }); scatter(m, r, 'wall', 0.04, { rows: [py + 2, m.h - 5] })
    m.name(0, 6, m.w, py - 6, 'The yard')
    return 'Inside the palisade: the yard, the mess hall, the queen\'s house. Her mage watches from the walk.'
  },
}
const CRYPT = {
  fight(m, r) {
    const start = { x: int(r, 2, m.w - 8), y: m.h - 5, w: 6, h: 4 }
    const hall = { x: 1, y: int(r, 7, 9), w: m.w - 2, h: 5 }
    const far = { x: int(r, 2, m.w - 10), y: 1, w: 8, h: 5 }
    WARRENS.layout(m, r, [start, hall, far])
    for (let x = hall.x + 1; x < hall.x + hall.w - 1; x += 3) { m.set(x, hall.y, 'wall'); m.set(x, hall.y + hall.h - 1, 'wall') }
    for (let x = hall.x + 3; x < hall.x + hall.w - 3; x += 3) if (r() < 0.7) m.set(x, hall.y + 2, 'cover')
    m.name(hall.x, hall.y, hall.w, hall.h, 'Hall of coffins')
    const flooded = r() < 0.5
    if (r() < 0.5) { m.set(far.x + 5, far.y + 3, 'floor'); m.set(far.x + 6, far.y + 3, 'floor'); m.name(far.x + 5, far.y + 3, 2, 1, 'The altar'); goal(m, 'hold', block(far.x + 5, far.y + 3, 2, 1), 'Hold the altar', 'Hold the altar for 3 rounds (no foe on it) and the dead lie down: you win.', 3) }
    if (flooded) { m.rect(far.x + 2, far.y + 1, 3, 2, 'water'); m.name(far.x, far.y, far.w, far.h, 'Flooded chapel') } else { scatter(m, r, 'diff', 0.25, { rows: [far.y, far.y + far.h - 1] }); m.name(far.x, far.y, far.w, far.h, 'Ossuary') }
    return flooded ? 'Black water fills the chapel. Coffins line the hall before it, some of them open.' : 'Bones underfoot: an ossuary past a hall of coffins. The air is cold.'
  },
  boss(m, r) {
    const start = { x: Math.floor(m.w / 2) - 3, y: m.h - 5, w: 6, h: 4 }
    const court = { x: 2, y: 2, w: m.w - 4, h: 12 }
    const nave = { x: Math.floor(m.w / 2) - 3, y: 15, w: 6, h: 7 }
    WARRENS.layout(m, r, [start, nave, court])
    for (let y = court.y + 2; y < court.y + court.h - 1; y += 3) { m.set(court.x + 2, y, 'wall'); m.set(court.x + court.w - 3, y, 'wall') }
    m.lift(Math.floor(m.w / 2) - 2, court.y, 4, 2, 1); m.name(court.x, court.y, court.w, court.h, 'Vesna\'s court')
    for (let x = court.x + 4; x < court.x + court.w - 4; x += 3) m.set(x, court.y + 6, 'cover')
    m.rect(court.x + 1, court.y + 9, 2, 2, 'water'); m.rect(court.x + court.w - 3, court.y + 9, 2, 2, 'water')
    m.name(nave.x, nave.y, nave.w, nave.h, 'The nave')
    return 'Candles and coffins. The pale lady holds court at the end of the nave.'
  },
}
const LAIR = {
  river(m, r, y0) {
    const gap = int(r, 3, m.w - 5)
    for (let x = 0; x < m.w; x++) { const y = y0 + Math.round(Math.sin(x / 2.5) * 1.3); if (x >= gap && x < gap + 2) { m.name(x, y, 1, 2, 'Rock bridge'); continue } m.set(x, y, 'water'); m.set(x, y + 1, 'water'); m.name(x, y, 1, 2, 'Lava river') }
  },
  fight(m, r) {
    for (let y = 0; y < m.h; y++) { m.set(0, y, r() < 0.7 ? 'wall' : 'floor'); m.set(m.w - 1, y, r() < 0.7 ? 'wall' : 'floor') }
    LAIR.river(m, r, int(r, 8, 10))
    scatter(m, r, 'wall', 0.06); scatter(m, r, 'cover', 0.03)
    const sx = int(r, 2, m.w - 6); m.lift(sx, 2, 4, 3, 1); m.name(sx, 2, 4, 3, 'Kobold shrine')
    barrels(m, r, 2, 11, m.w - 4, 4, 2)
    if (r() < 0.5) { m.names[`${sx + 1},${3}`] = 'Shrine offerings'; goal(m, 'grab', [{ x: sx + 1, y: 3 }], 'The offerings', 'Optional: snatch the offerings from the shrine for a greater healing potion.') }
    return 'A river of lava cuts the cavern in two. One rock bridge crosses it, near a kobold shrine.'
  },
  boss(m, r) {
    for (let y = 0; y < m.h; y++) { m.set(0, y, 'wall'); m.set(m.w - 1, y, 'wall') }
    LAIR.river(m, r, 15)
    m.lift(5, 3, m.w - 10, 6, 1); m.lift(8, 4, m.w - 16, 3, 2); m.name(5, 3, m.w - 10, 6, 'The hoard')
    for (let x = 6; x < m.w - 6; x += 3) m.set(x, 9, 'cover')
    scatter(m, r, 'wall', 0.04, { rows: [10, m.h - 5] })
    return 'Heat shimmers over the lava. The hoard rises beyond the bridge, gold running like water.'
  },
}
const ACT_MAPS = { wildwood: WOODS, warrens: WARRENS, fort: FORT, crypt: CRYPT, lair: LAIR }

/**
 * A story map for a run fight. act: the act (run-core ACTS), boss: a boss stage, heroes: how many, foes: [{ size, role }]
 * (role: archer | caster | melee). → { board, heroAt, foeAt, story } or null (then try another seed).
 */
export function storyMap(act, boss, rnd, heroes, foes) {
  const { w, h } = boss ? BOSS_SIZE : FIGHT_SIZE
  const m = canvas(w, h)
  const kit = ACT_MAPS[act.id] || WOODS
  const story = (boss ? kit.boss : kit.fight)(m, rnd)
  // the heroes' start: the bottom rows, open
  const start = []
  for (let y = h - 3; y < h; y++) for (let x = 0; x < w; x++) if (m.at(x, y) === 'floor' && !m.height[`${x},${y}`]) start.push({ x, y })
  if (start.length < heroes) return null
  const mid = Math.floor(w / 2)
  const rowRank = (y) => (y === h - 2 ? 0 : y === h - 1 ? 1 : 2) // side by side in the second row from the edge first
  start.sort((a, b) => rowRank(a.y) - rowRank(b.y) || Math.abs(a.x - mid) - Math.abs(b.x - mid))
  const heroAt = []
  for (const c of start) if (heroAt.length < heroes && !heroAt.some((x) => distance({ kind: 'square' }, x, c) < 1)) heroAt.push(c)
  const keep = (v) => (v === 'wall' ? 'walls' : v === 'water' ? 'water' : v === 'cover' ? 'cover' : v === 'diff' ? 'difficult' : null)
  const lists = { walls: [], water: [], cover: [], difficult: [], bridge: [] }
  for (const [k, v] of m.t) { if (v === 'bridge') lists.bridge.push(k); else if (keep(v)) lists[keep(v)].push(k) }
  const board = makeBoard({ kind: 'square', w, h, ...lists, height: m.height, stairs: [...m.stairs], doorCells: [...m.doors], doors: [...m.doors], names: m.names, barrels: [...m.barrels], ...(act.look ? { theme: act.look } : {}), ...(act.built ? { built: true } : {}) })
  // foes by role: archers on the highest ground they can find (else far), casters at the back, the rest in front
  const taken = new Set(heroAt.map(key))
  const far = (c) => Math.min(...heroAt.map((x) => distance(board, x, c)))
  const open = []
  for (let y = 0; y < h - 3; y++) for (let x = 0; x < w; x++) { const c = { x, y }; if (!isBlocked(board, c) && !m.doors.has(key(c)) && far(c) >= MIN_GAP && far(c) <= MAX_GAP) open.push(c) }
  const score = (c, role) => role === 'archer' ? (board.height[key(c)] || 0) * 10 + far(c) * 0.3 : role === 'caster' ? far(c) : -far(c) + (rnd() * 2)
  const order = foes.map((f, i) => i).sort((i, j) => (foes[j].size || 1) - (foes[i].size || 1))
  const foeAt = new Array(foes.length)
  for (const i of order) {
    const f = foes[i], sz = f.size || 1
    const spots = open.filter((c) => fits(board, c, sz, taken) && footprint(board, c, sz).every((x) => x.y < h - 3 && !m.doors.has(key(x)))).sort((a, b) => score(b, f.role) - score(a, f.role))
    // the front line stays together: from the best few, a random one
    const spot = spots[Math.floor(rnd() * Math.min(f.role === 'melee' ? 6 : 2, spots.length))]
    if (!spot) return null
    foeAt[i] = spot
    for (const x of footprint(board, spot, sz)) taken.add(key(x))
  }
  const b = makeBoard(board)
  if (!foeAt.every((f) => heroAt.every((hc) => path(b, hc, f)))) return null // everyone can reach everyone (doors open by walking)
  // a goal's cells must be reachable and free of foes at the start
  if (m.goal && !m.goal.cells.every((k) => { const [x, y] = k.split(',').map(Number); return !isBlocked(b, { x, y }) && path(b, heroAt[0], { x, y }) && !foeAt.some((f) => footprint(b, f, 2).some((c) => c.x === x && c.y === y)) })) m.goal = null
  return { board, heroAt, foeAt, story, goal: m.goal }
}
