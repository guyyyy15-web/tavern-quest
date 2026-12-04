// The game board: pure functions (no DOM), tested in tests/board.test.mjs. Same code on the phone and the server.
// A board is { kind: 'square' | 'hex', w, h, walls, difficult, water, cover } (lists of 'x,y'). A cell is { x, y }.
// walls (trees, rock): block moving and sight · water: blocks moving, not sight · cover (low walls, crates):
// blocks moving, not sight, and gives +2 AC (half cover) to a target behind it · difficult: costs double.
// Square: 5 ft cells, a diagonal step costs 5 ft like a straight one (the 5e default).
// Hex: "odd-r" offset rows (odd rows shifted right), converted to axial / cube coordinates for the math
// (Red Blob Games, https://www.redblobgames.com/grids/hexagons/).

export const FT = 5
export const key = (c) => `${c.x},${c.y}`
export const parse = (k) => { const [x, y] = k.split(',').map(Number); return { x, y } }
export const same = (a, b) => !!a && !!b && a.x === b.x && a.y === b.y

export function makeBoard({ kind = 'square', w, h, walls = [], difficult = [], water = [], cover = [], bridge = [], height = {}, stairs = [], built = false, theme = null, doorCells = [], doors = [], names = {}, barrels = [] }) {
  if (!(w > 0 && h > 0 && w <= 60 && h <= 60)) throw new Error('board size')
  const k = (c) => (typeof c === 'string' ? c : key(c))
  const hs = {}
  for (const [c, n] of Object.entries(height)) if (n > 0) hs[c] = Math.min(3, Math.round(n))
  // bridge: looks only. height: 'x,y' → level 1–3 (each level 5 ft up), stairs: squares that climb for free
  return { kind, w, h, walls: walls.map(k), difficult: difficult.map(k), water: water.map(k), cover: cover.map(k), bridge: bridge.map(k), height: hs, stairs: stairs.map(k), built: !!built, theme: theme || undefined, ...(doorCells.length ? { doorCells: doorCells.map(k), doors: doors.map(k) } : {}), ...(Object.keys(names).length ? { names: { ...names } } : {}), ...(barrels.length ? { barrels: barrels.map(k) } : {}) } // built: raised squares are a building (looks only)
}

const sets = new WeakMap()
// zt: what spells lay on the ground (2026-12-04), rebuilt by rules-core's syncTerrain into a new board object:
//   d difficult, rough ×4 cost (Plant Growth), dark blocks sight (Darkness, Fog Cloud, clouds), wall solid and opaque
//   (Wall of Stone/Ice, Prismatic Wall), glass solid but see-through (Wall of Force), wind blocks arrows (Wind Wall)
const ZT = ['d', 'rough', 'dark', 'wall', 'glass', 'wind']
const setsOf = (b) => { let s = sets.get(b); if (!s) { s = { walls: new Set(b.walls), difficult: new Set(b.difficult), water: new Set(b.water || []), cover: new Set(b.cover || []), stairs: new Set(b.stairs || []), doors: new Set(b.doors || []), doorCells: new Set(b.doorCells || []), z: Object.fromEntries(ZT.map((k) => [k, new Set(b.zt?.[k] || [])])) }; sets.set(b, s) } return s }
const zt = (b, k, c) => !!b.zt && setsOf(b).z[k].has(key(c))
/** A spell's wall stands here (stone, ice, force…): nobody walks through. */
export const isZoneWall = (b, c) => zt(b, 'wall', c) || zt(b, 'glass', c)
/** Magical darkness, fog or a cloud: nobody sees into or through it. */
export const isDark = (b, c) => zt(b, 'dark', c) || zt(b, 'wall', c)

export const inBounds = (b, c) => c.x >= 0 && c.y >= 0 && c.x < b.w && c.y < b.h
export const isWall = (b, c) => setsOf(b).walls.has(key(c))
export const isDifficult = (b, c) => setsOf(b).difficult.has(key(c)) || zt(b, 'd', c) || zt(b, 'rough', c)
export const isWater = (b, c) => setsOf(b).water.has(key(c))
export const isCover = (b, c) => setsOf(b).cover.has(key(c))
/** Nobody can stand here: walls, water, cover. */
export const isBlocked = (b, c) => isWall(b, c) || isWater(b, c) || isCover(b, c) || isZoneWall(b, c)
/** The ground's level of a cell (0 = the lowest; each level is 5 ft higher). */
export const level = (b, c) => (b.height && b.height[key(c)]) || 0
export const isStairs = (b, c) => setsOf(b).stairs.has(key(c))
/** Doors (step 8): a closed one blocks sight; walking through opens it, and anyone next to an open one may close it. */
export const isDoor = (b, c) => setsOf(b).doorCells.has(key(c))
export const isClosedDoor = (b, c) => setsOf(b).doors.has(key(c))
/** A landmark's name on the map (the terrain probe shows it). */
export const placeName = (b, c) => b.names?.[key(c)] || null
/**
 * Feet it costs to step INTO cell c (from `from`, when known): difficult ground doubles; climbing up a ledge costs
 * 1 extra foot per foot climbed (SRD climbing), 5 ft a level, unless either square is stairs or a ramp. Down is free.
 */
export const stepCost = (b, c, from) => {
  const base = zt(b, 'rough', c) ? 4 * FT : isDifficult(b, c) ? 2 * FT : FT
  if (!from) return base
  const up = level(b, c) - level(b, from)
  return up > 0 && !isStairs(b, c) && !isStairs(b, from) ? base + up * FT : base
}

// --- hex coordinates (odd-r offset ↔ axial ↔ cube) ---
export const toAxial = ({ x, y }) => ({ q: x - (y - (y & 1)) / 2, r: y })
export const fromAxial = ({ q, r }) => ({ x: q + (r - (r & 1)) / 2, y: r })
const HEX_DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]]
const SQ_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]

/** Cells next to c on the board (walls included: callers decide). */
export function neighbors(b, c) {
  const out = b.kind === 'hex'
    ? HEX_DIRS.map(([dq, dr]) => { const a = toAxial(c); return fromAxial({ q: a.q + dq, r: a.r + dr }) })
    : SQ_DIRS.map(([dx, dy]) => ({ x: c.x + dx, y: c.y + dy }))
  return out.filter((n) => inBounds(b, n))
}

/**
 * The cells a creature of this size covers (SRD: Tiny/Small/Medium 1 square, Large 2×2, Huge 3×3, Gargantuan 4×4),
 * `at` its top-left square. On hexes: Large covers 3 hexes (at, east, south-east), Huge and up 7 (at in the middle).
 */
export function footprint(b, at, size = 1) {
  if (size <= 1) return [at]
  if (b.kind === 'hex') {
    if (size === 2) return [at, { x: at.x + 1, y: at.y }, { x: at.x + (at.y & 1), y: at.y + 1 }]
    return [at, ...HEX_DIRS.map(([dq, dr]) => { const a = toAxial(at); return fromAxial({ q: a.q + dq, r: a.r + dr }) })]
  }
  const out = []
  for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) out.push({ x: at.x + dx, y: at.y + dy })
  return out
}
/** A creature of this size can stand with its corner at `at`: every cell on the board, open, and not in `blocked`. */
export const fits = (b, at, size = 1, blocked = new Set()) => footprint(b, at, size).every((c) => inBounds(b, c) && !isBlocked(b, c) && !blocked.has(key(c)))
/** The shortest distance in cells between two groups of cells (two creatures' footprints). */
export function cellDistance(b, A, B) { let m = Infinity; for (const p of A) for (const q of B) { const d = distance(b, p, q); if (d < m) m = d } return m }

/** Distance in cells (multiply by FT for feet). */
export function distance(b, p, q) {
  if (b.kind === 'hex') {
    const a = toAxial(p), c = toAxial(q)
    return (Math.abs(a.q - c.q) + Math.abs(a.q + a.r - c.q - c.r) + Math.abs(a.r - c.r)) / 2
  }
  return Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y))
}
export const feet = (b, p, q) => distance(b, p, q) * FT
export const adjacent = (b, p, q) => distance(b, p, q) === 1

/**
 * Every cell reachable from `from` with `budget` feet: Map key → feet spent. `blocked` (Set of keys) are cells
 * you cannot enter (enemies); `noStop` (Set of keys) can be crossed but not ended in (allies).
 */
export function reachable(b, from, budget, { blocked = new Set(), noStop = new Set(), size = 1 } = {}) {
  const best = new Map([[key(from), 0]])
  const queue = [[0, from]]
  while (queue.length) {
    queue.sort((m, n) => m[0] - n[0])
    const [spent, c] = queue.shift()
    if (spent > best.get(key(c))) continue
    for (const n of neighbors(b, c)) {
      const k = key(n)
      if (size > 1 ? !fits(b, n, size, blocked) : isBlocked(b, n) || blocked.has(k)) continue
      const cost = spent + sizedCost(b, n, c, size)
      if (cost > budget || (best.has(k) && best.get(k) <= cost)) continue
      best.set(k, cost)
      queue.push([cost, n])
    }
  }
  if (size > 1) { for (const k of [...best.keys()]) if (k !== key(from) && footprint(b, parse(k), size).some((c) => noStop.has(key(c)))) best.delete(k) }
  else for (const k of noStop) if (k !== key(from)) best.delete(k)
  return best
}

/** Cheapest path from → to (A*), as a list of cells without `from`, or null. Same `blocked` rule as reachable(). */
export function path(b, from, to, { blocked = new Set(), maxCost = Infinity, size = 1 } = {}) {
  if (size > 1 ? !fits(b, to, size, blocked) : !inBounds(b, to) || isBlocked(b, to) || blocked.has(key(to))) return null
  const g = new Map([[key(from), 0]]), prev = new Map()
  const open = [[distance(b, from, to) * FT, from]]
  while (open.length) {
    open.sort((m, n) => m[0] - n[0])
    const [, c] = open.shift()
    if (same(c, to)) {
      const out = []
      for (let k = key(to); k !== key(from); k = prev.get(k)) out.unshift(parse(k))
      return out
    }
    for (const n of neighbors(b, c)) {
      const k = key(n)
      if (size > 1 ? !fits(b, n, size, blocked) : isBlocked(b, n) || blocked.has(k)) continue
      const cost = g.get(key(c)) + sizedCost(b, n, c, size)
      if (cost > maxCost || (g.has(k) && g.get(k) <= cost)) continue
      g.set(k, cost); prev.set(k, key(c))
      open.push([cost + distance(b, n, to) * FT, n])
    }
  }
  return null
}

/** A big creature's step: difficult if any square it moves into is difficult; climbing by its corner square. */
const sizedCost = (b, n, from, size) => (size > 1 && footprint(b, n, size).some((c) => isDifficult(b, c)) ? Math.max(stepCost(b, n, from), 2 * FT + Math.max(0, stepCost(b, n, from) - (isDifficult(b, n) ? 2 * FT : FT))) : stepCost(b, n, from))
/** Feet a path costs (the cells in it, as path() returns them; give `from` to count climbing, `size` for big creatures). */
export const pathCost = (b, cells, from, size = 1) => cells.reduce((t, c, i) => t + sizedCost(b, c, i ? cells[i - 1] : from, size), 0)

/** The cells a straight line from p to q passes through (both ends included). */
export function line(b, p, q) {
  const n = distance(b, p, q)
  if (n === 0) return [p]
  const out = []
  if (b.kind === 'hex') {
    const a = toAxial(p), c = toAxial(q)
    for (let i = 0; i <= n; i++) {
      const t = i / n
      // nudge so a line along a hex edge picks one side consistently
      out.push(fromAxial(cubeRound(a.q + (c.q - a.q) * t + 1e-6, a.r + (c.r - a.r) * t + 1e-6)))
    }
  } else {
    // sample the line between cell centres; a little to each side, so a line that grazes a wall corner is not blocked
    for (let i = 0; i <= n * 2; i++) {
      const t = i / (n * 2)
      out.push({ x: Math.round(p.x + (q.x - p.x) * t), y: Math.round(p.y + (q.y - p.y) * t) })
    }
  }
  const seen = new Set()
  return out.filter((c) => (seen.has(key(c)) ? false : seen.add(key(c))))
}
function cubeRound(fq, fr) {
  const fs = -fq - fr
  let q = Math.round(fq), r = Math.round(fr)
  const s = Math.round(fs)
  const dq = Math.abs(q - fq), dr = Math.abs(r - fr), ds = Math.abs(s - fs)
  if (dq > dr && dq > ds) q = -r - s
  else if (dr > ds) r = -q - s
  return { q, r }
}

/**
 * True when nothing in between blocks sight. Creatures don't block. A tree blocks unless one end stands higher than
 * the tree's ground (you see over it from above); ground higher than both ends (a hill between) blocks too.
 */
export const lineOfSight = (b, p, q) => {
  const hi = Math.max(level(b, p), level(b, q))
  // darkness (2026-12-04): no sight through it, nor into or out of it beyond arm's reach (next to each other still works)
  if (b.zt && distance(b, p, q) > 1 && (isDark(b, p) || isDark(b, q))) return false
  return line(b, p, q).slice(1, -1).every((c) => !(isWall(b, c) && level(b, c) >= hi) && level(b, c) <= hi && !isDark(b, c) && !isClosedDoor(b, c))
}
/** Aiming at a spot (an area spell, Misty Step): walls stop it, darkness doesn't (you pick a point, not a creature). */
export const seePoint = (b, A, q) => A.some((p) => { const hi = Math.max(level(b, p), level(b, q)); return line(b, p, q).slice(1, -1).every((c) => !(isWall(b, c) && level(b, c) >= hi) && level(b, c) <= hi && !zt(b, 'wall', c) && !isClosedDoor(b, c)) })
/**
 * A clear shot between creatures: a line they see along that no Wall of Force stops (nor a Wind Wall, for arrows and
 * other ranged weapon attacks: `arrows`).
 */
export const clearShot = (b, A, B, arrows = false) => A.some((p) => B.some((q) => lineOfSight(b, p, q) && (!b.zt || !line(b, p, q).slice(1, -1).some((c) => zt(b, 'glass', c) || (arrows && zt(b, 'wind', c))))))
/**
 * Half cover (+2 AC): a cover square on the line between, unless it is right next to the attacker (you lean over it)
 * or the attacker stands higher than it (shooting down over it); or a ledge: the target stands higher than the
 * attacker, who isn't next to it (the edge hides its legs).
 */
export const hasCover = (b, from, to) =>
  line(b, from, to).slice(1, -1).some((c) => isCover(b, c) && distance(b, c, from) > 1 && level(b, from) <= level(b, c))
  || (level(b, to) > level(b, from) && distance(b, from, to) > 1)
/** Sight between two creatures' cells: any pair can see. */
export const sightBetween = (b, A, B) => A.some((p) => B.some((q) => lineOfSight(b, p, q)))
/** Cover between creatures: only if every pair that can see has cover (the attacker picks the clear line). */
export const coverBetween = (b, A, B) => { const seen = A.flatMap((p) => B.filter((q) => lineOfSight(b, p, q)).map((q) => [p, q])); return seen.length > 0 && seen.every(([p, q]) => hasCover(b, p, q)) }
/** Shooting down: the attacker stands on higher ground than the target (Guy's table rule: advantage on ranged attacks). */
export const highGround = (b, from, to) => level(b, from) > level(b, to)

/** Pixel centre of a cell for drawing, with cell size s (square: s wide; hex: pointy-top, s = radius). */
export function center(b, c, s) {
  if (b.kind === 'hex') return { x: s * Math.sqrt(3) * (c.x + 0.5 * (c.y & 1)) + s * Math.sqrt(3) / 2, y: s * 1.5 * c.y + s }
  return { x: c.x * s + s / 2, y: c.y * s + s / 2 }
}

/**
 * The cells of a cone (SRD: as wide as it is long at every point, so about 27° each side) from the closest of
 * `from` cells towards `toward`, `ft` long. The cells of `from` (the one breathing) are left out.
 */
export function cone(b, from, toward, ft) {
  const n = Math.round(ft / FT)
  const o = from.reduce((m, c) => (distance(b, c, toward) < distance(b, m, toward) ? c : m))
  const P = (c) => center(b, c, 1), O = P(o), T = P(toward)
  const dx = T.x - O.x, dy = T.y - O.y, len = Math.hypot(dx, dy) || 1
  const mine = new Set(from.map(key))
  const out = []
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
    const c = { x, y }
    if (mine.has(key(c))) continue
    const d = distance(b, o, c)
    if (d < 1 || d > n) continue
    const v = P(c), vx = v.x - O.x, vy = v.y - O.y
    const cos = (vx * dx + vy * dy) / ((Math.hypot(vx, vy) || 1) * len)
    if (cos >= Math.cos((30 * Math.PI) / 180)) out.push(c)
  }
  return out
}

/** A sphere (radius in ft) around a cell: every cell within that many squares of it. */
export function sphere(b, at, ft) {
  const n = Math.round(ft / FT), out = []
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (distance(b, at, { x, y }) <= n) out.push({ x, y })
  return out
}
/**
 * A cube (side in ft) that starts at a creature's edge and goes towards `toward` (Thunderwave): on squares, the
 * n × n block touching its cells on that side (or corner); on hexes, a wide cone of that length.
 */
export function cube(b, from, toward, ft) {
  const n = Math.round(ft / FT)
  if (b.kind === 'hex') return coneWide(b, from, toward, ft)
  const xs = from.map((c) => c.x), ys = from.map((c) => c.y)
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
  const dx = Math.sign(Math.round(toward.x - cx)), dy = Math.sign(Math.round(toward.y - cy))
  const span = (lo, hi, d) => (d > 0 ? [hi + 1, hi + n] : d < 0 ? [lo - n, lo - 1] : [Math.round((lo + hi) / 2) - Math.floor(n / 2), Math.round((lo + hi) / 2) - Math.floor(n / 2) + n - 1])
  const [ax, bx] = span(x0, x1, dx || (dy ? 0 : 1)), [ay, by] = span(y0, y1, dy)
  const out = []
  for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) if (inBounds(b, { x, y })) out.push({ x, y })
  return out
}
function coneWide(b, from, toward, ft) {
  const keep = cone(b, from, toward, ft), seen = new Set(keep.map(key))
  const o = from.reduce((m, c) => (distance(b, c, toward) < distance(b, m, toward) ? c : m))
  for (const c of neighbors(b, o)) if (!seen.has(key(c)) && distance(b, c, toward) <= distance(b, o, toward)) { keep.push(c); seen.add(key(c)) }
  return keep
}
