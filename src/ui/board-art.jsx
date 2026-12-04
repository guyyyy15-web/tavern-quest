// The board's look: a 2.5D view (the ground tilted away, rows far away smaller), terrain drawn in code (grass,
// brambles, water with banks, a plank bridge, trees, logs), units as standing paper miniatures, and the effects of
// weapons and spells (slashes, bites, arrows, javelins, fire, radiant light, healing sparkles).
// Our own drawings (thick dark outlines, flat colors). Game-icons.net pictures sit on the miniatures.
// Square boards only for now (hex boards come with the spider cave).
import React, { useLayoutEffect, useRef } from 'react'
import { ICONS } from '../content/icons-data.js'

export const INK = '#1b1410' // the outline color of every drawing

const HR = 1 / Math.sqrt(3) // a hex's radius when it is 1 wide (pointy top)
const BASE = -1.3 // the slab's bottom, in levels: board edges drop down to it

/**
 * The projection: board cells → screen points. Rows far away (top) are smaller and flatter; each level lifts the
 * ground 5 ft. Squares are 1 × 1 units; hexes (pointy top, odd rows shifted right) are 1 wide.
 * A square board wider than tall is shown turned a quarter (portrait, for phones): its west edge, where the heroes
 * start, comes nearest the viewer. Every function takes and returns board cells; the turn stays inside.
 */
export function makeView(board, S = 40) {
  const hex = board.kind === 'hex'
  const turn = !hex && board.w > board.h
  const w = turn ? board.h : board.w, h = turn ? board.w : board.h // shown columns and rows
  const toD = (c) => (turn ? { x: c.y, y: board.w - 1 - c.x } : c) // board cell → shown cell
  const toB = (d) => (turn ? { x: board.w - 1 - d.y, y: d.x } : d) // shown cell → board cell
  const inside = (d) => d.x >= 0 && d.y >= 0 && d.x < w && d.y < h
  const lv = (d) => { if (!inside(d)) return BASE; const c = toB(d); return (board.height && board.height[`${c.x},${c.y}`]) || 0 }
  const LIFT = S * 0.36 // one level on screen, at the near edge
  const maxLv = Math.max(0, ...Object.values(board.height || {}))
  const BW = hex ? w + 0.5 : w, BH = hex ? 1.5 * HR * (h - 1) + 2 * HR : h
  const B = 0.18 // how much smaller the far row is (1 / (1 + B))
  const SQ = 0.88 // tilt: a near unit is S wide and ≈ S × SQ × (1 + B) tall
  const PADX = S * 0.3, TOP = S * 1.5 + maxLv * LIFT * 0.8
  const Hb = BH * S * SQ
  const sc = (t) => 1 / (1 + B * (1 - t)) // 1 at the near (bottom) edge
  const g = (t) => t / (1 + B * (1 - t)) // depth: far rows squeezed
  const W = BW * S + PADX * 2, cx = W / 2
  const pt = (u, v, z = 0) => { const t = v / BH; return { x: cx + (u - BW / 2) * S * sc(t), y: TOP + Hb * g(t) - z * LIFT * sc(t) } }
  const H = pt(0, BH, BASE).y + S * 0.3
  // a shown cell's centre and corners in board units
  const centre = (d) => (hex ? { u: d.x + 0.5 + 0.5 * (d.y & 1), v: HR + 1.5 * HR * d.y } : { u: d.x + 0.5, v: d.y + 0.5 })
  const corners = (d) => {
    if (!hex) return [[d.x, d.y], [d.x + 1, d.y], [d.x + 1, d.y + 1], [d.x, d.y + 1]]
    const m = centre(d)
    return [0, 1, 2, 3, 4, 5].map((k) => { const a = (-90 + 60 * k) * Math.PI / 180; return [m.u + HR * Math.cos(a), m.v + HR * Math.sin(a)] })
  }
  // the edges that can show a cliff face (towards the viewer or the sides), with the neighbor across each
  const odd = (d) => d.y & 1
  const faceEdges = (d) => (hex
    ? [[1, { x: d.x + 1, y: d.y }], [2, { x: d.x + odd(d), y: d.y + 1 }], [3, { x: d.x - 1 + odd(d), y: d.y + 1 }], [4, { x: d.x - 1, y: d.y }]]
    : [[3, { x: d.x - 1, y: d.y }], [1, { x: d.x + 1, y: d.y }], [2, { x: d.x, y: d.y + 1 }]])
  const quadD = (d, z) => {
    if (!hex) return corners(d).map(([u, v]) => pt(u, v, z))
    const m = centre(d), a = 0.36, b = HR * 0.62
    return [pt(m.u - a, m.v - b, z), pt(m.u + a, m.v - b, z), pt(m.u + a, m.v + b, z), pt(m.u - a, m.v + b, z)]
  }
  return {
    S, W, H, pt, hex, turn,
    /** Where a board cell is shown (x across, y away → near). */
    shown: toD,
    level: (c) => lv(toD(c)),
    /** The board cell next to c on screen (dx across, dy towards the viewer). */
    nb: (c, dx, dy) => { const d = toD(c); return toB({ x: d.x + dx, y: d.y + dy }) },
    tile: (c) => { const d = toD(c), z = lv(d); return corners(d).map(([u, v]) => pt(u, v, z)) },
    /** A box inside the cell (corners: far-left, far-right, near-right, near-left) for drawing things on it. */
    quad: (c) => { const d = toD(c); return quadD(d, lv(d)) },
    mid: (c) => { const d = toD(c), m = centre(d); return pt(m.u, m.v, lv(d)) },
    /** Cliff faces from a cell's edges down to lower neighbors (or the slab under the board); drawn before its top. */
    faces: (c) => {
      const d = toD(c), z = lv(d), cs = corners(d), out = []
      for (const [e, n] of faceEdges(d)) {
        const nz = lv(n)
        if (nz >= z) continue
        const [p1, p2] = hex ? [cs[e], cs[(e + 1) % 6]] : e === 3 ? [cs[3], cs[0]] : e === 1 ? [cs[1], cs[2]] : [cs[3], cs[2]]
        out.push({ front: hex ? e === 2 || e === 3 : e === 2, edge: !inside(n), p: [pt(p1[0], p1[1], z), pt(p2[0], p2[1], z), pt(p2[0], p2[1], nz), pt(p1[0], p1[1], nz)] })
      }
      return out
    },
    scale: (c) => sc(centre(toD(c)).v / BH),
    floor: { y: pt(0, BH, BASE).y },
  }
}

export const pts = (ps) => ps.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
/** A stable random number in [0, 1) for a square (the same look on every phone). */
export const hash = (x, y, salt = 0) => { let n = (x * 374761393 + y * 668265263 + salt * 2246822519) >>> 0; n = Math.imul(n ^ (n >>> 13), 1274126177) >>> 0; return ((n ^ (n >>> 16)) >>> 0) / 4294967296 }
const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })

function Icon({ id, x, y, size, color, flip }) {
  const body = ICONS[id]
  if (!body) return null
  return (
    <g transform={flip ? `translate(${2 * x + size} 0) scale(-1 1)` : undefined}>
      <svg x={x} y={y} width={size} height={size} viewBox="0 0 512 512" style={{ color }} aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: body }} />
    </g>
  )
}

// ---- terrain ----
const GRASS = ['#6a8a3f', '#62823b', '#719246', '#5d7d38']
export const TERRAIN = {
  grass: { name: 'Grass', what: 'open ground, 5 ft a square' },
  tree: { name: 'Tree', what: 'blocks walking and sight' },
  brambles: { name: 'Brambles', what: 'difficult ground: 10 ft a square' },
  water: { name: 'River', what: 'no walking in; arrows and spells fly over' },
  lava: { name: 'Lava', what: 'no walking in; arrows and spells fly over' },
  log: { name: 'Log', what: 'half cover: +2 AC against attacks that cross it' },
  bridge: { name: 'Bridge', what: 'the way over the river' },
  stairs: { name: 'Stairs', what: 'climb up or down a level for free' },
  rock: { name: 'Rock', what: 'blocks walking and sight' },
  webs: { name: 'Webs', what: 'sticky, difficult ground: 10 ft a hex' },
  stone: { name: 'Cave floor', what: 'open ground, 5 ft a step' },
  roof: { name: 'Roof', what: 'part of the building; shoot down from here with advantage' },
  crate: { name: 'Crates', what: 'half cover: +2 AC against attacks that cross them' },
  barrel: { name: 'Barrel of oil', what: 'half cover; fire makes it burst (3d6 fire next to it)' },
  door: { name: 'Door', what: 'closed: blocks sight; walking through opens it' },
  'door-open': { name: 'Open door', what: 'stand next to it to close it (once a turn, no action)' },
}

/** The color of a square's ground. */
export function groundFill(kind, c, theme) {
  if (theme === 'lair' && kind === 'water') return hash(c.x, c.y, 3) > 0.5 ? '#d2521c' : '#c2441a' // lava
  if (theme === 'crypt') { const r = hash(c.x, c.y, 1); return kind === 'water' ? '#26404a' : kind === 'brambles' ? '#3e4450' : r > 0.66 ? '#4e5560' : r > 0.33 ? '#48505a' : '#535a64' }
  if (theme === 'lair') { const r = hash(c.x, c.y, 1); return kind === 'brambles' ? '#4a2c26' : r > 0.66 ? '#3e3430' : r > 0.33 ? '#38302c' : '#443a34' }
  if (theme === 'cave') { const r = hash(c.x, c.y, 1); return kind === 'brambles' ? (r > 0.5 ? '#4f4a52' : '#4a454d') : r > 0.66 ? '#5e5a60' : r > 0.33 ? '#57535a' : '#625e64' }
  if (kind === 'water') return hash(c.x, c.y, 3) > 0.5 ? '#2e6c8c' : '#2a6584'
  if (kind === 'brambles') return hash(c.x, c.y, 4) > 0.5 ? '#6e5b37' : '#665433'
  if (kind === 'bridge') return '#8d5f35'
  if (kind === 'stairs') return '#a59b84'
  if (kind === 'tree') return '#55723a'
  return GRASS[Math.floor(hash(c.x, c.y, 1) * GRASS.length)]
}

/** What lies on the ground of a square, under everything standing: grass tufts, pebbles, ripples, planks, a bank. */
export function GroundMarks({ v, c, kind, north, across }) {
  const T = v.quad(c), k = v.scale(c)
  if (kind === 'water') {
    const out = []
    if (north && north !== 'water') {
      // the bank: earth dropping into the river from the square to the north
      const drop = 6 * k
      out.push(<polygon key="bank" points={pts([T[0], T[1], { x: T[1].x, y: T[1].y + drop }, { x: T[0].x, y: T[0].y + drop }])} fill="#5b3f26" stroke={INK} strokeWidth="1" />)
    }
    for (let i = 0; i < 2; i++) {
      const a = lerp(lerp(T[0], T[3], 0.38 + i * 0.3), lerp(T[1], T[2], 0.38 + i * 0.3), 0.18 + hash(c.x, c.y, 9 + i) * 0.3)
      out.push(<path key={i} className="ripple" style={{ animationDelay: `${-hash(c.x, c.y, i) * 3}s` }} d={`M${a.x} ${a.y}q${5 * k} ${-3 * k} ${10 * k} 0t${10 * k} 0`} />)
    }
    return out
  }
  if (kind === 'stairs') {
    // steps: lines across, each a little darker towards the near edge
    return [0.2, 0.4, 0.6, 0.8].map((t) => { const a = lerp(T[0], T[3], t), b = lerp(T[1], T[2], t); return <line key={t} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#5e5647" strokeWidth={1.6 * k} /> })
  }
  if (kind === 'bridge') {
    // planks lie across the way over: a bridge going east-west (water north and south) has north-south planks
    return [0.25, 0.5, 0.75].map((t) => { const a = across ? lerp(T[0], T[1], t) : lerp(T[0], T[3], t), b = across ? lerp(T[3], T[2], t) : lerp(T[1], T[2], t); return <line key={t} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#4a3018" strokeWidth={1.2 * k} /> })
  }
  if (kind === 'stone') {
    const r = hash(c.x, c.y, 2)
    if (r > 0.6) return null
    const p = lerp(lerp(T[0], T[3], 0.4 + r * 0.3), lerp(T[1], T[2], 0.4 + r * 0.3), 0.3 + hash(c.x, c.y, 7) * 0.4)
    return <path d={`M${p.x - 4 * k} ${p.y} l${3 * k} ${-1.5 * k} l${4 * k} ${1 * k}`} fill="none" stroke="#3f3b42" strokeWidth={1.2 * k} strokeLinecap="round" />
  }
  if (kind === 'grass' || kind === 'tree') {
    const out = []
    const r = hash(c.x, c.y, 2)
    if (r < 0.45) {
      const p = lerp(lerp(T[0], T[3], 0.3 + hash(c.x, c.y, 5) * 0.4), lerp(T[1], T[2], 0.3 + hash(c.x, c.y, 5) * 0.4), 0.2 + hash(c.x, c.y, 6) * 0.6)
      out.push(<path key="tuft" d={`M${p.x - 4 * k} ${p.y}l${2 * k} ${-5 * k}l${1.5 * k} ${4 * k}l${1.5 * k} ${-6 * k}l${1.2 * k} ${6 * k}l${2 * k} ${-4 * k}l${0.8 * k} ${5 * k}`} fill="none" stroke="#3f5a24" strokeWidth={1.3 * k} strokeLinejoin="round" />)
    } else if (r < 0.55) {
      const p = lerp(lerp(T[0], T[3], 0.6), lerp(T[1], T[2], 0.6), 0.3 + hash(c.x, c.y, 7) * 0.4)
      out.push(<ellipse key="stone" cx={p.x} cy={p.y} rx={3.2 * k} ry={2 * k} fill="#9a9483" stroke={INK} strokeWidth={0.9 * k} />)
    } else if (r < 0.62) {
      const p = lerp(lerp(T[0], T[3], 0.45), lerp(T[1], T[2], 0.45), 0.3 + hash(c.x, c.y, 8) * 0.4)
      out.push(<g key="flower"><circle cx={p.x} cy={p.y} r={1.8 * k} fill="#f1e3a0" stroke={INK} strokeWidth={0.6 * k} /><circle cx={p.x + 4 * k} cy={p.y + 2 * k} r={1.5 * k} fill="#e9a3b8" stroke={INK} strokeWidth={0.6 * k} /></g>)
    }
    return out
  }
  return null
}

/** Something standing on a square: a tree, a log, a bramble bush, bridge rails. Drawn around its foot at (0, 0). */
export function Prop({ kind, c, rails }) {
  const r = hash(c.x, c.y, 11)
  if (kind === 'tree') {
    const s = 0.9 + r * 0.25, pine = hash(c.x, c.y, 12) > 0.62
    const leaf = hash(c.x, c.y, 13) > 0.5 ? '#3f7a3a' : '#4d8a3c', dark = '#2e5a2a', light = '#7bb85a'
    return (
      <g transform={`scale(${s})`}>
        <ellipse cx="2" cy="1" rx="17" ry="6.5" fill="rgba(0,0,0,.32)" />
        <path d="M-4 0 L-3.5 -16 L3.5 -16 L4 0 Q0 2 -4 0Z" fill="#6d4a2a" stroke={INK} strokeWidth="2" />
        {pine ? (
          <g stroke={INK} strokeWidth="2" strokeLinejoin="round">
            <path d="M-17 -12 L0 -36 L17 -12 Q0 -8 -17 -12Z" fill={dark} />
            <path d="M-14 -24 L0 -48 L14 -24 Q0 -20 -14 -24Z" fill={leaf} />
            <path d="M-10 -36 L0 -58 L10 -36 Q0 -33 -10 -36Z" fill={leaf} />
            <path d="M-3 -50 L0 -56 L3 -50" fill="none" stroke={light} strokeWidth="1.6" />
          </g>
        ) : (
          <g stroke={INK} strokeWidth="2">
            <circle cx="-9" cy="-24" r="11" fill={dark} />
            <circle cx="9" cy="-25" r="11.5" fill={dark} />
            <circle cx="0" cy="-36" r="14" fill={leaf} />
            <circle cx="-8" cy="-27" r="8" fill={leaf} stroke="none" />
            <circle cx="8" cy="-28" r="8" fill={leaf} stroke="none" />
            <path d="M-6 -44 q5 -5 11 -1" fill="none" stroke={light} strokeWidth="2.2" strokeLinecap="round" />
          </g>
        )}
      </g>
    )
  }
  if (kind === 'log') {
    return (
      <g>
        <ellipse cx="0" cy="1" rx="18" ry="5" fill="rgba(0,0,0,.3)" />
        <path d="M-15 -11 H12 A5 6 0 0 1 12 1 H-15 A5 6 0 0 1 -15 -11Z" fill="#7a5230" stroke={INK} strokeWidth="2" />
        <path d="M-9 -8 h10 M-6 -3 h12 M-12 -4 h3" stroke="#4f331c" strokeWidth="1.3" strokeLinecap="round" />
        <ellipse cx="12" cy="-5" rx="4.5" ry="6" fill="#d1a56c" stroke={INK} strokeWidth="2" />
        <ellipse cx="12" cy="-5" rx="2" ry="3" fill="none" stroke="#9a6d3e" strokeWidth="1" />
        <path d="M-2 -11 q2 -5 6 -4" fill="none" stroke="#5a8a3a" strokeWidth="2" strokeLinecap="round" />
      </g>
    )
  }
  if (kind === 'rock') {
    const s = 0.9 + r * 0.3
    return (
      <g transform={`scale(${s})`} stroke={INK} strokeWidth="2" strokeLinejoin="round">
        <ellipse cx="2" cy="1" rx="16" ry="5.5" fill="rgba(0,0,0,.35)" stroke="none" />
        <path d="M-14 0 L-12 -20 L-4 -34 L6 -30 L13 -14 L14 0 Q0 4 -14 0Z" fill="#6f6a72" />
        <path d="M-4 -34 L-2 -16 L13 -14 M-12 -20 L-2 -16 L0 1" fill="none" stroke="#4a454d" strokeWidth="1.3" />
        <path d="M-9 -22 L-5 -30" stroke="#9a959e" strokeWidth="1.6" strokeLinecap="round" />
      </g>
    )
  }
  if (kind === 'webfloor') {
    return (
      <g fill="none" stroke="#e8e4ea" strokeWidth="1" opacity=".75">
        <ellipse cx="0" cy="-2" rx="15" ry="6" />
        <ellipse cx="0" cy="-2" rx="8" ry="3.2" />
        <path d="M-15 -2 H15 M0 -8 V4 M-11 -6 L11 2 M11 -6 L-11 2" />
      </g>
    )
  }
  if (kind === 'door' || kind === 'door-open') {
    // a doorway: two stone posts and a lintel; a closed door is a plank slab in it
    return (
      <g stroke={INK} strokeWidth="1.8" strokeLinejoin="round">
        <ellipse cx="0" cy="1" rx="16" ry="4.5" fill="rgba(0,0,0,.3)" stroke="none" />
        <path d="M-15 0 V-30 H-10 V0Z M10 0 V-30 H15 V0Z" fill="#8a8178" />
        <path d="M-16 -30 H16 V-35 H-16Z" fill="#a39a90" />
        {kind === 'door' ? <><path d="M-10 0 V-30 H10 V0Z" fill="#8a5a30" /><path d="M-3.5 -30 V0 M3.5 -30 V0" fill="none" strokeWidth="1.1" /><circle cx="6" cy="-14" r="1.4" fill="#d8b14a" /></>
          : <path d="M10 0 V-30 L18 -27 V2Z" fill="#7a4e28" />}
      </g>
    )
  }
  if (kind === 'barrel') {
    // a barrel of lamp oil: half cover, bursts in fire
    return (
      <g stroke={INK} strokeWidth="1.8" strokeLinejoin="round">
        <ellipse cx="1" cy="1" rx="11" ry="3.8" fill="rgba(0,0,0,.3)" stroke="none" />
        <path d="M-9 -1 Q-11 -10 -9 -19 H9 Q11 -10 9 -1Z" fill="#9a6a3a" />
        <ellipse cx="0" cy="-19" rx="9" ry="3" fill="#b8844c" />
        <path d="M-10 -6 H10 M-10.5 -14 H10.5" fill="none" stroke="#3a3f48" strokeWidth="2.2" />
        <path d="M-3 -10 l3 -4 l3 4 l-3 3Z" fill="#e0533f" strokeWidth="1" />
      </g>
    )
  }
  if (kind === 'crate') {
    return (
      <g stroke={INK} strokeWidth="1.8" strokeLinejoin="round">
        <ellipse cx="1" cy="1" rx="15" ry="4.5" fill="rgba(0,0,0,.3)" stroke="none" />
        <path d="M-12 -2 V-16 H8 V-2Z" fill="#a87a46" />
        <path d="M8 -2 V-16 L13 -20 V-6Z" fill="#7d5733" />
        <path d="M-12 -16 L-7 -20 H13 L8 -16Z" fill="#c49560" />
        <path d="M-12 -2 L8 -16 M-12 -16 L8 -2" fill="none" strokeWidth="1.3" />
      </g>
    )
  }
  if (kind === 'brambles') {
    const f = r > 0.5 ? 1 : -1
    return (
      <g transform={`scale(${f} 1)`}>
        <ellipse cx="0" cy="0" rx="14" ry="4" fill="rgba(0,0,0,.25)" />
        <path d="M-12 0 q-2 -10 6 -12 q8 -2 7 6 M-2 0 q0 -12 9 -11 q6 1 4 8 M4 0 q4 -6 10 -3" fill="none" stroke={INK} strokeWidth="3.6" strokeLinecap="round" />
        <path d="M-12 0 q-2 -10 6 -12 q8 -2 7 6 M-2 0 q0 -12 9 -11 q6 1 4 8 M4 0 q4 -6 10 -3" fill="none" stroke="#5b6b2c" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M-9 -9 l-3 -2 M-1 -12 l1 -3 M6 -11 l2 -3 M11 -6 l3 -1" stroke={INK} strokeWidth="1.3" strokeLinecap="round" />
        <circle cx="-4" cy="-7" r="1.8" fill="#8a3a6a" stroke={INK} strokeWidth=".8" />
        <circle cx="8" cy="-5" r="1.6" fill="#8a3a6a" stroke={INK} strokeWidth=".8" />
      </g>
    )
  }
  if (kind === 'rail') {
    // posts and a rope along one side of a bridge square (rails: 'l', 'r' or both)
    return (
      <g>
        {rails.map(({ a, b }, i) => (
          <g key={i}>
            <line x1={a.x} y1={a.y - 9} x2={b.x} y2={b.y - 9} stroke={INK} strokeWidth="3" />
            <line x1={a.x} y1={a.y - 9} x2={b.x} y2={b.y - 9} stroke="#c9a06a" strokeWidth="1.4" />
            <rect x={a.x - 2} y={a.y - 11} width="4" height="12" fill="#6d4a2a" stroke={INK} strokeWidth="1.4" />
          </g>
        ))}
      </g>
    )
  }
  return null
}

/** The legend under the board: what each kind of square on this board means. */
export function TerrainKey({ kinds }) {
  return (
    <ul className="terrain-key" aria-label="What the squares are">
      {kinds.map((k) => (
        <li key={k}>
          <svg viewBox="-20 -40 40 46" width="30" height="34" aria-hidden="true" focusable="false">
            <polygon points="-18,-2 18,-2 15,6 -15,6" fill={groundFill(k === 'log' || k === 'tree' ? 'grass' : k, { x: 1, y: 1 })} stroke={INK} strokeWidth="1" />
            {k === 'water' && <path className="ripple" d="M-9 2 q4 -3 8 0 t8 0" />}
            {k === 'bridge' && <path d="M-15 0 H15 M-14 3 H14" stroke="#4a3018" strokeWidth="1" />}
            {(k === 'tree' || k === 'log' || k === 'brambles') && <g transform={`translate(0 1) scale(${k === 'tree' ? 0.62 : 0.9})`}><Prop kind={k} c={{ x: 2, y: 1 }} /></g>}
            {k === 'grass' && <path d="M-4 0l2 -5l1.5 4l1.5 -6l1.2 6l2 -4l.8 5" fill="none" stroke="#3f5a24" strokeWidth="1.3" />}
          </svg>
          <span><strong>{TERRAIN[k].name}</strong> {TERRAIN[k].what}</span>
        </li>
      ))}
    </ul>
  )
}

// ---- units: paper miniatures ----
const SIDES = {
  hero: { card: '#2e5638', rim: '#9be08f', base: '#3f7a4a', icon: '#e9f7df' },
  helper: { card: '#5a4720', rim: '#f0cf6e', base: '#8a6d2a', icon: '#fff3cf' },
  enemy: { card: '#6a2722', rim: '#ff9a82', base: '#8a3329', icon: '#ffe4dc' },
}
export const sideOf = (u) => (u.side === 'hero' ? (u.ai ? 'helper' : 'hero') : 'enemy')
const hpColor = (u) => (u.hp <= u.maxHp / 4 ? '#e0533f' : u.hp <= u.maxHp / 2 ? '#e8b64a' : '#7fd36b')
const CARD = 'M-12 -5 V-30 A12 12 0 0 1 12 -30 V-5 Z'

/** A miniature standing at (0, 0): a base, a rounded card with the creature's picture, its HP bar above. */
export function Mini({ u, facing = 1, active, down }) {
  const c = SIDES[sideOf(u)]
  const frac = Math.max(0, u.hp) / u.maxHp
  return (
    <g className="mini">
      <ellipse cx="1" cy="1" rx="15" ry="5.5" fill="rgba(0,0,0,.38)" />
      <g className="mini-body">
        <ellipse cx="0" cy="-1" rx="14" ry="5" fill={c.base} stroke={INK} strokeWidth="2" />
        <path d={CARD} fill={INK} transform="scale(1.12) translate(0 .4)" />
        <path d={CARD} fill={c.card} stroke={c.rim} strokeWidth="1.6" />
        <Icon id={u.icon || 'g.wolf-head'} x={-10} y={-36} size={20} color={c.icon} flip={facing < 0} />
        <path d="M-8 -36 a10 10 0 0 1 6 -4" fill="none" stroke="rgba(255,255,255,.35)" strokeWidth="1.6" strokeLinecap="round" />
        <path d={CARD} className="mini-flash" fill="#fff" />
        {u.blessed && <path d={CARD} className="mini-bless" fill="none" stroke="#f6d77a" strokeWidth="2.2" transform="scale(1.3) translate(0 2)" />}
      </g>
      {!down && (
        <g className="mini-hp" transform="translate(0 -46)">
          <rect x="-13" y="-1" width="26" height="5" rx="1.5" fill={INK} />
          <rect x="-12" y="0" width={24 * frac} height="3" rx="1" fill={hpColor(u)} />
        </g>
      )}
      {u.marked && <g className="mini-mark" transform="translate(13 -38)"><path d="M0 -5 L1.6 -1.6 L5 0 L1.6 1.6 L0 5 L-1.6 1.6 L-5 0 L-1.6 -1.6Z" fill="#fff4b0" stroke={INK} strokeWidth="1" /></g>}
      {u.conc && <g transform="translate(-14 -38)"><path d="M0 -4.5 L4 0 L0 4.5 L-4 0Z" fill="#c3a6f7" stroke={INK} strokeWidth="1.2" /></g>}
      {active && <path className="mini-arrow" d="M-5 -60 h10 l-5 7z" fill="#f2c94c" stroke={INK} strokeWidth="1.5" strokeLinejoin="round" />}
    </g>
  )
}

// ---- effects: weapons and spells ----
/** Which effect an attack shows, from its name and how far it flies. */
export function weaponFx(name, ranged) {
  const n = (name || '').toLowerCase()
  if (/fire bolt/.test(n)) return 'fire'
  if (/guiding bolt|chromatic orb/.test(n)) return 'radiant'
  if (/eldritch blast/.test(n)) return 'eldritch'
  if (/ray of frost/.test(n)) return 'frost'
  if (/produce flame/.test(n)) return 'fire'
  if (/shocking grasp/.test(n)) return 'smash'
  if (/bow|crossbow/.test(n)) return 'arrow'
  if (/sling/.test(n)) return 'stone'
  if (ranged) return /dagger|knife/.test(n) ? 'dagger' : 'javelin'
  if (/bite|jaws/.test(n)) return 'bite'
  if (/claw|talon/.test(n)) return 'claw'
  if (/mace|club|hammer|maul|flail|morningstar|staff|quarterstaff|fist|slam/.test(n)) return 'smash'
  return 'slash'
}

const PROJ = {
  arrow: <g><path d="M-12 0 H8" stroke={INK} strokeWidth="3.4" strokeLinecap="round" /><path d="M-12 0 H8" stroke="#d8b27a" strokeWidth="1.6" /><path d="M8 -3.5 L14 0 L8 3.5Z" fill="#c9ced6" stroke={INK} strokeWidth="1.2" /><path d="M-13 -3.5 L-9 0 L-13 3.5" fill="#e65f4f" stroke={INK} strokeWidth="1" /></g>,
  javelin: <g><path d="M-16 0 H10" stroke={INK} strokeWidth="3.8" strokeLinecap="round" /><path d="M-16 0 H10" stroke="#a7773f" strokeWidth="2" /><path d="M10 -3 L18 0 L10 3Z" fill="#d6dbe2" stroke={INK} strokeWidth="1.3" /></g>,
  dagger: <g><path d="M-6 0 H1" stroke={INK} strokeWidth="3.6" /><path d="M1 -2.5 L11 0 L1 2.5Z" fill="#dfe4ea" stroke={INK} strokeWidth="1.2" /></g>,
  stone: <circle r="3.5" fill="#9a9483" stroke={INK} strokeWidth="1.5" />,
  fire: <g><circle r="9" fill="rgba(255,140,50,.35)" /><path d="M-14 0 Q-6 -6 4 -5 Q9 0 4 5 Q-6 6 -14 0Z" fill="#ff8a2a" stroke={INK} strokeWidth="1.5" /><circle cx="3" r="3.5" fill="#ffe27a" /></g>,
  eldritch: <g><circle r="9" fill="rgba(160,90,220,.35)" /><path d="M-16 0 Q-6 -5 6 0 Q-6 5 -16 0Z" fill="#b07ae0" stroke={INK} strokeWidth="1.3" /><circle cx="4" r="3.5" fill="#ecd6ff" /></g>,
  frost: <g><path d="M-18 0 H6" stroke="#bfe8ff" strokeWidth="4" strokeLinecap="round" opacity=".6" /><path d="M0 -6 L2 -2 L6 0 L2 2 L0 6 L-2 2 L-6 0 L-2 -2Z" fill="#e6f7ff" stroke="#5aa8d8" strokeWidth="1.2" /></g>,
  web: <g><circle r="7" fill="none" stroke="#f4f1e8" strokeWidth="1.6" /><path d="M-7 0 H7 M0 -7 V7 M-5 -5 L5 5 M5 -5 L-5 5" stroke="#f4f1e8" strokeWidth="1.2" /></g>,
  gas: <g><circle r="10" fill="rgba(143,208,107,.45)" /><circle cx="-8" r="6" fill="rgba(143,208,107,.35)" /><circle cx="6" cy="-3" r="5" fill="rgba(190,230,120,.5)" /></g>,
  missile: <g><circle r="6" fill="rgba(195,166,247,.4)" /><path d="M-8 0 L4 -3 L8 0 L4 3Z" fill="#d7c2ff" stroke="#6a4aa8" strokeWidth="1" /></g>,
  radiant: <g><circle r="10" fill="rgba(255,240,170,.4)" /><path d="M0 -8 L2.5 -2.5 L8 0 L2.5 2.5 L0 8 L-2.5 2.5 L-8 0 L-2.5 -2.5Z" fill="#fff6c8" stroke="#c9a23a" strokeWidth="1.2" /><path d="M-18 0 H-8" stroke="#fff1a8" strokeWidth="3" strokeLinecap="round" opacity=".7" /></g>,
}

/** A thing flying from → to along a low arc (SVG animateMotion), rotated along its way. */
function Projectile({ kind, from, to, dur }) {
  const ref = useRef(null)
  useLayoutEffect(() => { try { ref.current?.beginElement() } catch {} }, [])
  const lift = ['fire', 'radiant'].includes(kind) ? 0.08 : kind === 'stone' ? 0.25 : 0.18
  const mx = (from.x + to.x) / 2, my = (from.y + to.y) / 2 - Math.hypot(to.x - from.x, to.y - from.y) * lift
  return (
    <g className={`fx-proj fx-${kind}`}>
      <g style={{ animation: `fx-fade ${dur}ms linear forwards` }}>
        {PROJ[kind] || PROJ.arrow}
      </g>
      <animateMotion ref={ref} begin="indefinite" dur={`${dur}ms`} fill="freeze" rotate={kind === 'stone' ? undefined : 'auto'}
        path={`M${from.x} ${from.y} Q${mx} ${my} ${to.x} ${to.y}`} />
    </g>
  )
}

/** One effect on the board. `fx` = { kind, at | from+to, dur, color, k (scale) }. */
export function Fx({ fx }) {
  const { kind, at, dur = 400, k = 1, dir = 1 } = fx
  if (fx.from) return <Projectile kind={kind} from={fx.from} to={fx.to} dur={dur} />
  if (kind === 'area') return <g className="fx"><g className="fx-area" style={{ animationDuration: `${dur}ms` }}>{fx.cells.map((T, i) => <polygon key={i} points={pts(T)} fill={fx.color} stroke={fx.color} strokeWidth="1.5" />)}</g></g>
  const style = { animationDuration: `${dur}ms` }
  const T = `translate(${at.x} ${at.y}) scale(${k * dir} ${k})`
  if (kind === 'slash') return <g transform={T} className="fx"><g className="fx-slash" style={style}><path d="M-14 -12 Q6 -10 12 10 Q0 -2 -14 -12Z" fill="#fff" stroke={INK} strokeWidth="1.4" /><path d="M-10 -14 Q8 -6 10 14" fill="none" stroke="#f3e7b8" strokeWidth="1.5" opacity=".8" /></g></g>
  if (kind === 'smash') return <g transform={T} className="fx"><g className="fx-pow" style={style}><path d="M0 -14 L4 -5 L14 -6 L7 1 L12 11 L2 5 L-6 13 L-5 3 L-14 -2 L-4 -5Z" fill="#ffd36a" stroke={INK} strokeWidth="1.6" strokeLinejoin="round" /></g></g>
  if (kind === 'bite' || kind === 'claw') {
    return (
      <g transform={T} className="fx">
        {kind === 'bite' ? (
          <g className="fx-bite" style={style}>
            <g className="jaw-top"><path d="M-13 -4 Q0 -16 13 -4 L9 -4 L7 1 L4 -4 L1 2 L-2 -4 L-5 1 L-8 -4Z" fill="#fff" stroke={INK} strokeWidth="1.5" strokeLinejoin="round" /></g>
            <g className="jaw-bot"><path d="M-13 4 Q0 16 13 4 L9 4 L7 -1 L4 4 L1 -2 L-2 4 L-5 -1 L-8 4Z" fill="#fff" stroke={INK} strokeWidth="1.5" strokeLinejoin="round" /></g>
          </g>
        ) : (
          <g className="fx-slash" style={style}>{[-6, 0, 6].map((d) => <path key={d} d={`M${-10 + d} -12 Q${d} 0 ${8 + d} 12`} fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />)}</g>
        )}
      </g>
    )
  }
  if (kind === 'impact') return <g transform={T} className="fx"><g className="fx-burst" style={style}><path d="M0 -11 L3 -4 L11 -5 L5 1 L9 9 L1 5 L-5 11 L-4 3 L-11 0 L-3 -4Z" fill={fx.color || '#ff7a5c'} stroke={INK} strokeWidth="1.3" strokeLinejoin="round" /></g></g>
  if (kind === 'whiff') return <g transform={T} className="fx"><g className="fx-whiff" style={style}><path d="M-12 -2 q6 -6 12 0 t12 0" fill="none" stroke="#e8dcc6" strokeWidth="2" strokeLinecap="round" /><path d="M-8 5 q5 -4 10 0" fill="none" stroke="#e8dcc6" strokeWidth="1.6" strokeLinecap="round" opacity=".7" /></g></g>
  if (kind === 'flame') {
    return (
      <g transform={T} className="fx">
        <g className="fx-flame" style={style}>
          <ellipse cx="0" cy="0" rx="14" ry="5" fill="rgba(255,230,140,.5)" />
          <path d="M-9 0 Q-12 -18 -3 -30 Q-4 -20 2 -18 Q0 -30 6 -42 Q12 -24 9 -12 Q13 -14 12 -20 Q16 -8 9 0Z" fill="#fff1a8" stroke="#c99a2e" strokeWidth="1.5" />
          <path d="M-4 0 Q-6 -10 0 -18 Q2 -10 5 -8 Q7 -4 4 0Z" fill="#fff" />
        </g>
      </g>
    )
  }
  if (kind === 'sparkle' || kind === 'bless') {
    const col = kind === 'bless' ? '#f6d77a' : '#8fe38a'
    return (
      <g transform={T} className="fx">
        {[[-10, -6, 0], [8, -14, 90], [-2, -24, 180], [11, -30, 260], [-12, -34, 330]].map(([x, y, d], i) => (
          <g key={i} transform={`translate(${x} ${y})`}><g className="fx-rise" style={{ ...style, animationDelay: `${d}ms` }}>
            {kind === 'bless' ? <path d="M0 -4 L1.2 -1.2 L4 0 L1.2 1.2 L0 4 L-1.2 1.2 L-4 0 L-1.2 -1.2Z" fill={col} stroke={INK} strokeWidth=".7" /> : <path d="M-1.4 -4 h2.8 v2.6 h2.6 v2.8 h-2.6 v2.6 h-2.8 v-2.6 h-2.6 v-2.8 h2.6z" fill={col} stroke={INK} strokeWidth=".8" />}
          </g></g>
        ))}
        <ellipse className="fx-ring" style={style} cx="0" cy="0" rx="16" ry="6" fill="none" stroke={col} strokeWidth="2" />
      </g>
    )
  }
  if (kind === 'glow') return <g transform={T} className="fx"><ellipse className="fx-ring" style={style} cx="0" cy="-2" rx="16" ry="6" fill="none" stroke={fx.color || '#c3a6f7'} strokeWidth="2.4" /><circle className="fx-orb" style={style} cx="0" cy="-30" r="5" fill={fx.color || '#c3a6f7'} opacity=".8" /></g>
  if (kind === 'mock') return <g transform={T} className="fx"><g className="fx-pow" style={style}><path d="M-12 -30 q4 -10 12 -6 q8 -6 12 4 q8 2 4 10 h-26 q-8 -2 -2 -8z" fill="#f3e7ff" stroke={INK} strokeWidth="1.4" /><text x="2" y="-22" textAnchor="middle" fontSize="10" fontWeight="700" fill="#6a2a8a">!#@</text></g></g>
  if (kind === 'dust') return <g transform={T} className="fx"><g className="fx-dust" style={style}>{[-10, 0, 10].map((x) => <circle key={x} cx={x} cy={-2 - Math.abs(x) / 4} r="5" fill="#b8a98a" stroke={INK} strokeWidth="1" />)}</g></g>
  if (kind === 'alert') return <g transform={T} className="fx"><g className="fx-pow" style={style}><circle cx="0" cy="0" r="8" fill="#ffd36a" stroke={INK} strokeWidth="1.5" /><path d="M0 -5 V1.5 M0 4 V4.5" stroke={INK} strokeWidth="2.4" strokeLinecap="round" /></g></g>
  // reactions and class features (2026-12-02)
  if (kind === 'shield') return <g transform={T} className="fx"><g className="fx-pow" style={style}><path d="M0 -50 L16 -42 L16 -24 Q16 -8 0 0 Q-16 -8 -16 -24 L-16 -42Z" fill="#9fd0ea" fillOpacity=".45" stroke="#d8f0ff" strokeWidth="2" /><path d="M0 -44 L10 -39 L10 -25 Q10 -14 0 -8" fill="none" stroke="#fff" strokeWidth="1.2" opacity=".8" /></g></g>
  if (kind === 'deflect') return <g transform={T} className="fx"><g className="fx-burst" style={style}><circle r="12" cy="-22" fill="none" stroke="#f2c94c" strokeWidth="2" /><path d="M-14 -34 L-4 -24 M14 -34 L4 -24 M0 -40 V-30" stroke="#fff4c2" strokeWidth="2" strokeLinecap="round" /></g></g>
  if (kind === 'notes') return <g transform={T} className="fx"><g className="fx-rise" style={style}>{[[-10, 0], [2, -8], [12, -2]].map(([x, y], i) => <g key={i} transform={`translate(${x} ${y - 30})`}><ellipse cx="0" cy="4" rx="3.2" ry="2.4" fill="#f6d77a" stroke={INK} strokeWidth=".8" /><path d="M3 4 V-6 q4 1 5 5" fill="none" stroke={INK} strokeWidth="1.2" /></g>)}</g></g>
  if (kind === 'stars') return <g transform={T} className="fx"><g className="fx-spin" style={style}>{[0, 1, 2, 3].map((i) => <path key={i} transform={`rotate(${i * 90}) translate(12 0)`} d="M0 -3.5 L1 -1 L3.5 0 L1 1 L0 3.5 L-1 1 L-3.5 0 L-1 -1Z" fill="#ffd36a" stroke={INK} strokeWidth=".7" />)}</g></g>
  if (kind === 'sunburst') return <g transform={T} className="fx"><g className="fx-ring-out" style={style}><ellipse rx="40" ry="18" fill="none" stroke="#fff1a8" strokeWidth="3" /><ellipse rx="28" ry="12" fill="#fff1a8" fillOpacity=".25" stroke="none" /></g></g>
  if (kind === 'puff') return <g transform={T} className="fx"><g className="fx-dust" style={style}>{[[-12, -10], [0, -22], [12, -10], [-6, -30], [8, -32]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="8" fill="#cfe9c0" stroke={INK} strokeWidth="1" />)}</g></g>
  if (kind === 'grab') return <g transform={T} className="fx"><g className="fx-pow" style={style}><path d="M-10 -26 q-6 -10 2 -14 q4 -2 6 3 q1 -7 6 -6 q5 1 3 8 q6 -3 7 3 q1 6 -8 12 q-8 4 -16 -6z" fill="#e8c9a0" stroke={INK} strokeWidth="1.3" /></g></g>
  if (kind === 'fist') return <g transform={T} className="fx"><g className="fx-pow" style={style}><rect x="-8" y="-30" width="16" height="13" rx="4" fill="#e8c9a0" stroke={INK} strokeWidth="1.3" /><path d="M-4 -30 v5 M0 -30 v5 M4 -30 v5" stroke={INK} strokeWidth="1" /><path d="M-16 -24 h-6 M16 -24 h6 M0 -36 v-5" stroke="#fff" strokeWidth="2" strokeLinecap="round" /></g></g>
  if (kind === 'afterimage') return <g transform={T} className="fx"><g className="fx-whiff" style={style}><ellipse cx="-8" cy="-22" rx="10" ry="20" fill="#e8dcc6" opacity=".35" /><ellipse cx="8" cy="-22" rx="10" ry="20" fill="#e8dcc6" opacity=".25" /></g></g>
  if (kind === 'speed') return <g transform={T} className="fx"><g className="fx-whiff" style={style}>{[-6, 0, 6].map((y) => <path key={y} d={`M${-16 - Math.abs(y)} ${y - 14} h12`} stroke="#e8dcc6" strokeWidth="2" strokeLinecap="round" />)}</g></g>
  return null
}
