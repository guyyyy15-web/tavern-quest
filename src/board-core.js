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

export function makeBoard({ kind = 'square', w, h, walls = [], difficult = [], water = [], cover = [], bridge = [], height = {}, stairs = [], built = false }) {
  if (!(w > 0 && h > 0 && w <= 60 && h <= 60)) throw new Error('board size')
  const k = (c) => (typeof c === 'string' ? c : key(c))
  const hs = {}
  for (const [c, n] of Object.entries(height)) if (n > 0) hs[c] = Math.min(3, Math.round(n))
  // bridge: looks only. height: 'x,y' → level 1–3 (each level 5 ft up), stairs: squares that climb for free
  return { kind, w, h, walls: walls.map(k), difficult: difficult.map(k), water: water.map(k), cover: cover.map(k), bridge: bridge.map(k), height: hs, stairs: stairs.map(k), built: !!built } // built: raised squares are a building (looks only)
}

const sets = new WeakMap()
const setsOf = (b) => { let s = sets.get(b); if (!s) { s = { walls: new Set(b.walls), difficult: new Set(b.difficult), water: new Set(b.water || []), cover: new Set(b.cover || []), stairs: new Set(b.stairs || []) }; sets.set(b, s) } return s }

export const inBounds = (b, c) => c.x >= 0 && c.y >= 0 && c.x < b.w && c.y < b.h
export const isWall = (b, c) => setsOf(b).walls.has(key(c))
export const isDifficult = (b, c) => setsOf(b).difficult.has(key(c))
export const isWater = (b, c) => setsOf(b).water.has(key(c))
export const isCover = (b, c) => setsOf(b).cover.has(key(c))
/** Nobody can stand here: walls, water, cover. */
export const isBlocked = (b, c) => isWall(b, c) || isWater(b, c) || isCover(b, c)
/** The ground's level of a cell (0 = the lowest; each level is 5 ft higher). */
export const level = (b, c) => (b.height && b.height[key(c)]) || 0
export const isStairs = (b, c) => setsOf(b).stairs.has(key(c))
/**
 * Feet it costs to step INTO cell c (from `from`, when known): difficult ground doubles; climbing up a ledge costs
 * 1 extra foot per foot climbed (SRD climbing), 5 ft a level, unless either square is stairs or a ramp. Down is free.
 */
export const stepCost = (b, c, from) => {
  const base = isDifficult(b, c) ? 2 * FT : FT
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
export function reachable(b, from, budget, { blocked = new Set(), noStop = new Set() } = {}) {
  const best = new Map([[key(from), 0]])
  const queue = [[0, from]]
  while (queue.length) {
    queue.sort((m, n) => m[0] - n[0])
    const [spent, c] = queue.shift()
    if (spent > best.get(key(c))) continue
    for (const n of neighbors(b, c)) {
      const k = key(n)
      if (isBlocked(b, n) || blocked.has(k)) continue
      const cost = spent + stepCost(b, n, c)
      if (cost > budget || (best.has(k) && best.get(k) <= cost)) continue
      best.set(k, cost)
      queue.push([cost, n])
    }
  }
  for (const k of noStop) if (k !== key(from)) best.delete(k)
  return best
}

/** Cheapest path from → to (A*), as a list of cells without `from`, or null. Same `blocked` rule as reachable(). */
export function path(b, from, to, { blocked = new Set(), maxCost = Infinity } = {}) {
  if (!inBounds(b, to) || isBlocked(b, to) || blocked.has(key(to))) return null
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
      if (isBlocked(b, n) || blocked.has(k)) continue
      const cost = g.get(key(c)) + stepCost(b, n, c)
      if (cost > maxCost || (g.has(k) && g.get(k) <= cost)) continue
      g.set(k, cost); prev.set(k, key(c))
      open.push([cost + distance(b, n, to) * FT, n])
    }
  }
  return null
}

/** Feet a path costs (the cells in it, as path() returns them; give `from` to count climbing). */
export const pathCost = (b, cells, from) => cells.reduce((t, c, i) => t + stepCost(b, c, i ? cells[i - 1] : from), 0)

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
  return line(b, p, q).slice(1, -1).every((c) => !(isWall(b, c) && level(b, c) >= hi) && level(b, c) <= hi)
}
/**
 * Half cover (+2 AC): a cover square on the line between, unless it is right next to the attacker (you lean over it)
 * or the attacker stands higher than it (shooting down over it); or a ledge: the target stands higher than the
 * attacker, who isn't next to it (the edge hides its legs).
 */
export const hasCover = (b, from, to) =>
  line(b, from, to).slice(1, -1).some((c) => isCover(b, c) && distance(b, c, from) > 1 && level(b, from) <= level(b, c))
  || (level(b, to) > level(b, from) && distance(b, from, to) > 1)
/** Shooting down: the attacker stands on higher ground than the target (Guy's table rule: advantage on ranged attacks). */
export const highGround = (b, from, to) => level(b, from) > level(b, to)

/** Pixel centre of a cell for drawing, with cell size s (square: s wide; hex: pointy-top, s = radius). */
export function center(b, c, s) {
  if (b.kind === 'hex') return { x: s * Math.sqrt(3) * (c.x + 0.5 * (c.y & 1)) + s * Math.sqrt(3) / 2, y: s * 1.5 * c.y + s }
  return { x: c.x * s + s / 2, y: c.y * s + s / 2 }
}
