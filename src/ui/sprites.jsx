// Pixel-art creatures for the board, drawn in code (our own art, no image files). A sprite is a small grid of
// letters; each letter is a color from a palette. Heroes are built from one body: the class sets the outfit and the
// head (helmet, hood, hat…), the character's avatar sets the skin and hair colors, the weapon they use sits in the
// hand, and the face changes with HP (fine / hurt / badly hurt). Monsters have their own bodies (wolf, dog, goblin,
// bandit, tough). Every sprite gets a 1-pixel dark outline, like classic pixel art.
import React from 'react'

export const P = 1.85 // one pixel, in board units
const INK = '#1b1410'

// ---- the humanoid body (16 × 22, facing right; rows 0–1 are room for hats) ----
// h hair · s skin · S skin shade · a outfit · A outfit shade · b trim/belt · l legs · f boots
const HUMAN = [
  '................',
  '................',
  '................',
  '.....hhhhhh.....',
  '...hhhhhhhhhh...',
  '..hhhhhhhhhhhh..',
  '..hhhhsssssshh..',
  '..hhhssssssssh..',
  '..hhsssssssssS..',
  '..hhsssssssssS..',
  '...hSssssssssS..',
  '....SsssssssS...',
  '.....SSssssS....',
  '....aaaaaaaaa...',
  '...aaaaaabaaaa..',
  '..saAaaaabaaaas.',
  '..sAAaaaabaaaas.',
  '...AbbbbbbbbbA..',
  '...AAaaaaaaaaa..',
  '....ll....ll....',
  '....ll....ll....',
  '...fff...fff....',
]
const HAND = { r: 15, c: 14 } // the forward hand (weapons are held here)

// faces: [row, col, letter]; E eye, M mouth, O open mouth, d sweat, r scrape
const FACES = {
  ok: [[8, 7, 'E'], [9, 7, 'E'], [8, 11, 'E'], [9, 11, 'E'], [11, 9, 'M'], [11, 10, 'M'], [10, 11, 'M']],
  hurt: [[9, 7, 'E'], [9, 11, 'E'], [8, 6, 'h2'], [8, 12, 'h2'], [11, 8, 'M'], [11, 9, 'M'], [11, 10, 'M'], [7, 14, 'd'], [8, 14, 'd']],
  bad: [[9, 6, 'E'], [9, 7, 'E'], [9, 8, 'E'], [9, 10, 'E'], [9, 11, 'E'], [9, 12, 'E'], [11, 9, 'O'], [11, 10, 'O'], [12, 9, 'O'], [12, 10, 'O'], [6, 8, 'r'], [7, 8, 'r'], [7, 9, 'r']],
  down: [[8, 6, 'E'], [9, 7, 'E'], [8, 8, 'E'], [8, 10, 'E'], [9, 11, 'E'], [8, 12, 'E'], [11, 8, 'M'], [11, 9, 'M'], [11, 10, 'M']],
}

// class looks: outfit colors and the head piece
const CLASS = {
  fighter: { a: '#8e99a8', A: '#626c7a', b: '#7a5230', l: '#4a3a2c', f: '#3a2c20', head: 'helmet', m: '#b7c0cc', shield: true },
  paladin: { a: '#c9ced6', A: '#8e95a1', b: '#d8b14a', l: '#4a4f5c', f: '#3a2c20', head: 'helmet', m: '#e2c25e', shield: true },
  rogue: { a: '#3c4a3a', A: '#2a3429', b: '#6b4a2c', l: '#2c2a26', f: '#1f1c18', head: 'hood', c: '#2f3a2e' },
  ranger: { a: '#4f6b39', A: '#38502a', b: '#7a5230', l: '#4a3a2c', f: '#3a2c20', head: 'hood', c: '#3f5a2e' },
  cleric: { a: '#e8dfc8', A: '#bfb49a', b: '#d8b14a', l: '#e8dfc8', f: '#7a5230', head: 'circlet', robe: true },
  wizard: { a: '#3f56a3', A: '#2c3d78', b: '#d8b14a', l: '#3f56a3', f: '#4a3a2c', head: 'hat', p: '#3f56a3', robe: true },
  sorcerer: { a: '#7a3fa3', A: '#572c78', b: '#e0a040', l: '#7a3fa3', f: '#3a2c20', head: 'none', robe: true },
  warlock: { a: '#3a2a4a', A: '#261c33', b: '#9a5ad8', l: '#3a2a4a', f: '#1f1c18', head: 'horns', robe: true },
  druid: { a: '#7a5a34', A: '#5a4226', b: '#5a9a3c', l: '#7a5a34', f: '#3a2c20', head: 'leaves', robe: true },
  bard: { a: '#b8433a', A: '#8a2f28', b: '#e8c86a', l: '#3a3a5a', f: '#3a2c20', head: 'cap', p: '#3a5a8a' },
  barbarian: { a: 'skin', A: 'shade', b: '#8a6a44', l: '#5a4226', f: '#3a2c20', head: 'wild', fur: '#9a8466' },
  monk: { a: '#d98a3a', A: '#a8652a', b: '#5a3a24', l: '#d98a3a', f: '#5a3a24', head: 'topknot' },
}

/** Draw a head piece / class detail onto the grid. */
function dress(g, cls, look) {
  const set = (r, c, ch) => { if (r >= 0 && r < g.length && c >= 0 && c < 16) g[r][c] = ch }
  const each = (fn) => g.forEach((row, r) => row.forEach((ch, c) => fn(r, c, ch)))
  const head = look.head
  if (head === 'helmet') {
    each((r, c, ch) => { if (r <= 7 && ch === 'h') g[r][c] = 'm' })
    for (let c = 3; c <= 12; c++) set(6, c, g[6][c] === 's' ? 'm' : g[6][c])
    set(7, 9, 'm'); set(8, 9, 'm') // the nose guard
    set(2, 7, 'q'); set(2, 8, 'q'); set(1, 8, 'q'); set(3, 6, 'q') // a plume
  } else if (head === 'hood') {
    each((r, c, ch) => { if (ch === 'h') g[r][c] = 'c' })
    for (let r = 6; r <= 12; r++) { set(r, 2, r < 11 ? 'c' : g[r][2]); if (r >= 8) set(r, 3, 'c') }
    for (let c = 5; c <= 12; c++) if (g[6][c] === 's') g[6][c] = 'S'
    set(2, 7, 'c'); set(2, 8, 'c'); set(1, 6, 'c')
  } else if (head === 'hat') {
    for (let c = 1; c <= 14; c++) set(5, c, 'p')
    for (let c = 4; c <= 11; c++) set(4, c, 'p')
    for (let c = 5; c <= 10; c++) set(3, c, 'p')
    for (let c = 6; c <= 9; c++) set(2, c, 'p')
    set(1, 8, 'p'); set(1, 9, 'p'); set(0, 10, 'p'); set(4, 7, 'b'); set(4, 8, 'b')
  } else if (head === 'cap') {
    for (let c = 3; c <= 12; c++) { set(4, c, 'p'); set(5, c, 'p') }
    set(3, 5, 'p'); set(3, 6, 'p'); set(3, 7, 'p'); set(3, 8, 'p')
    set(2, 4, 'F'); set(1, 3, 'F'); set(0, 2, 'F'); set(3, 4, 'F') // a feather
  } else if (head === 'circlet') {
    for (let c = 4; c <= 11; c++) if (g[6][c] === 's' || g[6][c] === 'h') g[6][c] = 'b'
    set(5, 7, 'b'); set(5, 8, 'y')
  } else if (head === 'horns') {
    set(3, 3, 'n'); set(2, 2, 'n'); set(1, 2, 'n'); set(3, 12, 'n'); set(2, 13, 'n'); set(1, 13, 'n')
  } else if (head === 'leaves') {
    for (const c of [3, 6, 9, 12]) { set(4, c, 'g'); set(3, c + 1, 'g') }
  } else if (head === 'wild') {
    for (const [r, c] of [[2, 4], [2, 8], [2, 11], [3, 2], [3, 13], [4, 1], [11, 2], [12, 2]]) set(r, c, 'h')
  } else if (head === 'topknot') {
    each((r, c, ch) => { if (ch === 'h' && r <= 7) g[r][c] = 's' })
    set(2, 7, 'h'); set(2, 8, 'h'); set(1, 7, 'h'); set(1, 8, 'h'); set(3, 7, 'h'); set(3, 8, 'h')
  } else if (head === 'bald') {
    each((r, c, ch) => { if (ch === 'h') g[r][c] = r >= 8 ? 'S' : 's' })
  }
  if (look.long) for (let r = 10; r <= 15; r++) { set(r, 2, 'h'); if (r <= 13) set(r, 3, 'h') }
  if (cls.robe) for (const r of [19, 20]) for (let c = 3; c <= 12; c++) set(r, c, c === 3 || c === 12 ? 'A' : 'a')
  if (cls.a === 'skin') each((r, c, ch) => { if (r >= 13 && r <= 18 && (ch === 'a' || ch === 'A')) g[r][c] = ch === 'a' ? 's' : 'S' })
  if (cls.fur) { for (let c = 3; c <= 7; c++) set(13, c, 'u'); set(14, 3, 'u'); set(14, 4, 'u') }
  if (cls.b === '#d8b14a' && (look.cls === 'cleric' || look.cls === 'paladin')) { set(14, 9, 'y'); set(15, 8, 'y'); set(15, 9, 'y'); set(15, 10, 'y'); set(16, 9, 'y') } // a holy symbol
  if (cls.shield) {
    for (let r = 14; r <= 19; r++) for (let c = 0; c <= 3; c++) if (!(r === 19 && (c === 0 || c === 3))) set(r, c, c === 0 ? 'K' : 'k')
    set(16, 1, 'b'); set(16, 2, 'b'); set(15, 2, 'b'); set(17, 2, 'b')
  }
}

// ---- weapons: [dRow, dCol, letter] from the forward hand ----
const W = {
  sword: [[0, 0, 'w'], [-1, -1, 'y'], [-1, 0, 'y'], [-1, 1, 'y'], ...[2, 3, 4, 5, 6, 7, 8].map((i) => [-i, 0, i === 8 ? 'm' : 'M'])],
  short: [[0, 0, 'w'], [-1, -1, 'y'], [-1, 0, 'y'], [-1, 1, 'y'], ...[2, 3, 4, 5, 6].map((i) => [-i, 0, 'M'])],
  dagger: [[0, 0, 'w'], [-1, 0, 'y'], [-2, 0, 'M'], [-3, 0, 'M'], [-4, 0, 'm']],
  scimitar: [[0, 0, 'w'], [-1, -1, 'y'], [-1, 0, 'y'], [-2, 0, 'M'], [-3, 0, 'M'], [-4, 1, 'M'], [-5, 1, 'M'], [-6, 2, 'M'], [-7, 3, 'm']],
  mace: [[1, 0, 'w'], [0, 0, 'w'], [-1, 0, 'w'], [-2, 0, 'w'], [-3, 0, 'w'], [-4, -1, 'M'], [-4, 0, 'M'], [-4, 1, 'M'], [-5, -1, 'M'], [-5, 0, 'm'], [-5, 1, 'M'], [-6, 0, 'M'], [-5, -2, 'm'], [-5, 2, 'm']],
  club: [[1, 0, 'w'], [0, 0, 'w'], [-1, 0, 'w'], [-2, 0, 'w'], [-3, 0, 'W'], [-4, 0, 'W'], [-4, 1, 'W'], [-5, 0, 'W'], [-5, 1, 'W'], [-6, 0, 'W']],
  spear: [...[3, 2, 1, 0, -1, -2, -3, -4, -5, -6, -7].map((i) => [i, 0, 'w']), [-8, 0, 'M'], [-9, 0, 'm'], [-8, -1, 'M'], [-8, 1, 'M']],
  bow: [[-6, 0, 'w'], [-5, 1, 'w'], [-4, 1, 'w'], [-3, 2, 'w'], [-2, 2, 'w'], [-1, 2, 'w'], [0, 2, 'w'], [1, 2, 'w'], [2, 1, 'w'], [3, 1, 'w'], [4, 0, 'w'], ...[-5, -4, -3, -2, -1, 0, 1, 2, 3].map((i) => [i, 0, 'L'])],
  crossbow: [[0, -1, 'w'], [0, 0, 'w'], [0, 1, 'w'], [0, 2, 'w'], [0, 3, 'w'], [-1, 3, 'M'], [-2, 3, 'M'], [1, 3, 'M'], [2, 3, 'M'], [-1, 2, 'L'], [1, 2, 'L'], [0, 4, 'm']],
  staff: [...[3, 2, 1, 0, -1, -2, -3, -4, -5, -6, -7, -8].map((i) => [i, 0, 'w']), [-9, 0, 'g'], [-9, -1, 'g'], [-9, 1, 'g'], [-10, 0, 'g']],
}
export function weaponKind(name) {
  const n = (name || '').toLowerCase()
  if (/crossbow/.test(n)) return 'crossbow'
  if (/bow/.test(n)) return 'bow'
  if (/javelin|spear|pike|trident|halberd|glaive/.test(n)) return 'spear'
  if (/scimitar/.test(n)) return 'scimitar'
  if (/dagger|knife|sickle/.test(n)) return 'dagger'
  if (/shortsword|rapier/.test(n)) return 'short'
  if (/sword|axe/.test(n)) return 'sword'
  if (/mace|hammer|flail|morningstar|maul/.test(n)) return 'mace'
  if (/club|greatclub/.test(n)) return 'club'
  if (/staff/.test(n)) return 'staff'
  return null // bites, claws, fists: no weapon drawn
}

// ---- four-legged: wolf and dog (18 × 14, facing right) ----
const BEAST = [
  '..................',
  '.............ee...',
  '............eeee..',
  '...........ggggEg.',
  '..........gggggggn',
  '.t.......ggggggTT.',
  '..tgggggggggggg...',
  '..gggggggggggggg..',
  '..gGGGGGGGGGGgg...',
  '...GGGGGGGGGGg....',
  '...gg.gg...gg.gg..',
  '...gg.gg...gg.gg..',
  '...ff.ff...ff.ff..',
  '..................',
]
const BEAST_FACES = {
  ok: [],
  hurt: [[1, 13, '.'], [1, 14, '.'], [2, 15, '.'], [2, 11, 'e'], [3, 15, 'x']],
  bad: [[1, 13, '.'], [1, 14, '.'], [2, 15, '.'], [2, 11, 'e'], [3, 15, 'x'], [6, 15, 'p'], [7, 16, 'p'], [5, 15, 'g'], [5, 16, 'g']],
  down: [[3, 15, 'x'], [5, 15, 'g'], [5, 16, 'g'], [6, 15, 'p']],
}

const MONSTERS = {
  wolf: { body: 'beast', pal: { g: '#8a8f99', G: '#c3c7cf', e: '#6a6f79', E: '#f2d04a', n: INK, T: '#f4f1e8', t: '#8a8f99', f: '#6a6f79', p: '#e07a8a', x: INK } },
  mastiff: { body: 'beast', pal: { g: '#b08a55', G: '#d8bc8a', e: '#7a5a34', E: INK, n: INK, T: '#f4f1e8', t: '#b08a55', f: '#7a5a34', p: '#e07a8a', x: INK }, collar: true },
  'goblin-warrior': { body: 'human', scale: 0.86, look: { head: 'bald' }, pal: { s: '#7aa84a', S: '#5a8034', h: '#5a8034', E: '#f2d04a', a: '#7a5a34', A: '#5a4226', b: '#3a2c20', l: '#4a3a2c', f: '#2c2218' }, ears: true },
  'goblin-minion': { body: 'human', scale: 0.8, look: { head: 'bald' }, pal: { s: '#8ab25a', S: '#668a3c', h: '#668a3c', E: '#f2d04a', a: '#8a7a5a', A: '#6a5c44', b: '#5a3a24', l: '#4a3a2c', f: '#2c2218' }, ears: true },
  bandit: { body: 'human', look: { head: 'hood' }, pal: { s: '#d9a77c', S: '#b5845c', h: '#3a2a1c', c: '#5a3a24', a: '#6b4a2c', A: '#4f361f', b: '#2c2218', l: '#3a3030', f: '#1f1c18' }, mask: true },
  tough: { body: 'human', scale: 1.1, look: { head: 'bald' }, pal: { s: '#c98f68', S: '#a06e4c', h: '#a06e4c', a: '#5a4226', A: '#3e2e1b', b: '#8a6a44', l: '#3a3030', f: '#1f1c18' }, vest: true },
}

const BASE_PAL = { E: INK, M: '#7a2a2a', O: '#5a1a1a', d: '#9fd0ea', r: '#c0453a', m: '#b7c0cc', q: '#c0453a', y: '#e8c45a', n: '#e8dcc6', g: '#5a9a3c', F: '#f4f1e8', k: '#7a8aa3', K: '#566377', u: '#9a8466', w: '#7a5230', W: '#5a3a24', M2: '#c9ced6', L: '#e8dcc6' }
const WEAPON_PAL = { w: '#7a5230', W: '#5a3a24', M: '#d6dbe2', m: '#f4f6f8', y: '#e8c45a', L: '#e8dcc6', g: '#7fd3f0' }

const shade = (hex, f) => { const n = parseInt(hex.slice(1), 16); const ch = (v) => Math.max(0, Math.min(255, Math.round(v * f))); return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => ch(v).toString(16).padStart(2, '0')).join('')}` }

/** The letters grid of a creature in a state ('ok' | 'hurt' | 'bad' | 'down'), and its palette. */
function build(look, state, weapon) {
  const mon = MONSTERS[look.kind]
  if (mon && mon.body === 'beast') {
    const g = BEAST.map((r) => [...r])
    for (const [r, c, ch] of BEAST_FACES[state]) g[r][c] = ch
    if (mon.collar) { g[6][11] = 'r'; g[6][12] = 'r'; g[7][12] = 'y' }
    return { g, pal: { ...BASE_PAL, ...mon.pal, r: '#c0453a' }, scale: 1, hand: null, baseW: 18 }
  }
  const g = HUMAN.map((r) => [...r])
  let pal, scale = 1
  if (mon) {
    pal = { ...BASE_PAL, ...mon.pal, h2: mon.pal.h }
    scale = mon.scale || 1
    dress(g, {}, { ...mon.look })
  } else {
    const cls = CLASS[look.cls] || CLASS.fighter
    const skin = look.skin || '#d9a77c', hair = look.hair || '#5a3a24'
    pal = { ...BASE_PAL, s: skin, S: shade(skin, 0.82), h: hair, h2: shade(hair, 0.8), a: cls.a === 'skin' ? skin : cls.a, A: cls.A === 'shade' ? shade(skin, 0.82) : cls.A, b: cls.b, l: cls.l, f: cls.f, c: cls.c || '#3a3a3a', p: cls.p || cls.a, m: cls.m || '#b7c0cc' }
    dress(g, cls, { head: cls.head, long: look.long, cls: look.cls })
  }
  for (const [r, c, ch] of FACES[state]) if (g[r][c] !== '.' && !(mon?.mask && r >= 11)) g[r][c] = ch
  if (mon?.ears) { g[8][1] = 's'; g[7][0] = 's'; g[9][1] = 'S'; g[8][14] = 's'; g[7][15] = 's'; g[9][14] = 'S' }
  if (mon?.mask) for (let r = 11; r <= 12; r++) for (let c = 4; c <= 13; c++) if (g[r][c] !== '.') g[r][c] = 'r'
  if (mon?.vest) for (let r = 13; r <= 16; r++) for (const c of [2, 3, 13, 14]) if (g[r][c] !== '.') g[r][c] = 's'
  if (mon?.mask) pal.r = '#a8322c'
  // the weapon in the forward hand (the grid grows to the right so long weapons fit; the body stays centred)
  for (const row of g) row.push('.', '.', '.', '.')
  const wk = weaponKind(weapon)
  if (wk) for (const [dr, dc, ch] of W[wk]) { const r = HAND.r + dr, c = HAND.c + dc; if (r >= 0 && r < g.length && c >= 0 && c < row0(g)) g[r][c] = `w:${ch}` }
  return { g, pal, scale, hand: HAND, baseW: 16 }
}

const row0 = (g) => g[0].length
const cache = new Map()
/** Compile a grid into SVG paths: one per color, plus the dark outline around every filled pixel. */
function compile(look, state, weapon) {
  const id = `${look.kind || ''}|${look.cls || ''}|${look.skin || ''}|${look.hair || ''}|${look.long ? 1 : 0}|${state}|${weaponKind(weapon) || ''}`
  if (cache.has(id)) return cache.get(id)
  const { g, pal, scale, baseW } = build(look, state, weapon)
  const rows = g.length, cols = g[0].length
  const filled = (r, c) => r >= 0 && r < rows && c >= 0 && c < cols && g[r][c] !== '.'
  const byColor = new Map()
  const add = (color, r, c) => { if (!byColor.has(color)) byColor.set(color, []); byColor.get(color).push([r, c]) }
  const outline = []
  for (let r = -1; r <= rows; r++) {
    for (let c = -1; c <= cols; c++) {
      if (filled(r, c)) {
        const ch = g[r][c]
        const color = ch.startsWith('w:') ? WEAPON_PAL[ch.slice(2)] : pal[ch]
        add(color || '#ff00ff', r, c)
      } else if (filled(r - 1, c) || filled(r + 1, c) || filled(r, c - 1) || filled(r, c + 1)) outline.push([r, c])
    }
  }
  const x0 = -baseW / 2, y0 = -rows
  // pixels as runs along each row (fewer path commands)
  const toPath = (cells) => {
    const set = new Set(cells.map(([r, c]) => `${r},${c}`)), done = new Set()
    let d = ''
    for (const [r, c] of cells.sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
      if (done.has(`${r},${c}`)) continue
      let n = 1
      while (set.has(`${r},${c + n}`)) { done.add(`${r},${c + n}`); n++ }
      d += `M${c + x0} ${r + y0}h${n}v1h${-n}z`
    }
    return d
  }
  const all = [...byColor.values()].flat()
  const out = { paths: [...byColor.entries()].map(([color, cells]) => ({ color, d: toPath(cells) })), outline: toPath(outline), silhouette: toPath(all), scale, rows }
  cache.set(id, out)
  return out
}

/** The face state for an HP fraction. */
export const faceFor = (u) => (u.hp <= 0 ? 'down' : u.hp <= u.maxHp / 4 ? 'bad' : u.hp <= u.maxHp / 2 ? 'hurt' : 'ok')

const SIDE_RIM = { hero: '#9be08f', helper: '#f0cf6e', enemy: '#ff9a82' }
const hpColor = (u) => (u.hp <= u.maxHp / 4 ? '#e0533f' : u.hp <= u.maxHp / 2 ? '#e8b64a' : '#7fd36b')

/** A creature on the board, its feet at (0, 0): shadow, a ring in its side's color, the pixel body, HP bar, badges. */
export function Sprite({ u, facing = 1, active, down, weapon }) {
  const look = u.look || { cls: (u.icon || '').replace('class.', '') }
  const sp = compile(look, faceFor(u), weapon || u.attacks?.[0]?.name)
  const k = P * sp.scale
  const side = u.side === 'hero' ? (u.ai ? 'helper' : 'hero') : 'enemy'
  const top = -sp.rows * k
  const frac = Math.max(0, u.hp) / u.maxHp
  return (
    <g className="mini">
      <ellipse cx="0" cy="1" rx="15" ry="5.2" fill="rgba(0,0,0,.4)" />
      <ellipse className="mini-ring" cx="0" cy="0" rx="13.5" ry="4.6" fill="none" stroke={SIDE_RIM[side]} strokeWidth="1.8" opacity=".9" />
      <g className="mini-body">
        <g transform={`scale(${(facing < 0 ? -k : k).toFixed(3)} ${k.toFixed(3)})`} shapeRendering="crispEdges">
          <path d={sp.outline} fill={INK} />
          {sp.paths.map((p) => <path key={p.color} d={p.d} fill={p.color} />)}
          <path className="mini-flash" d={sp.silhouette} fill="#fff" opacity="0" />
        </g>
        {u.blessed && <ellipse className="mini-bless" cx="0" cy={top * 0.5} rx="16" ry={-top * 0.58} fill="none" stroke="#f6d77a" strokeWidth="1.6" />}
      </g>
      {!down && (
        <g className="mini-hp" transform={`translate(0 ${(top - 6).toFixed(1)})`}>
          <rect x="-13" y="-1" width="26" height="5" rx="1.5" fill={INK} />
          <rect x="-12" y="0" width={24 * frac} height="3" rx="1" fill={hpColor(u)} />
        </g>
      )}
      {u.marked && <g transform={`translate(14 ${(top + 6).toFixed(1)})`}><path d="M0 -5 L1.6 -1.6 L5 0 L1.6 1.6 L0 5 L-1.6 1.6 L-5 0 L-1.6 -1.6Z" fill="#fff4b0" stroke={INK} strokeWidth="1" /></g>}
      {u.conc && <g transform={`translate(-15 ${(top + 6).toFixed(1)})`}><path d="M0 -4.5 L4 0 L0 4.5 L-4 0Z" fill="#c3a6f7" stroke={INK} strokeWidth="1.2" /></g>}
      {active && <path className="mini-arrow" d={`M-5 ${(top - 18).toFixed(1)} h10 l-5 7z`} fill="#f2c94c" stroke={INK} strokeWidth="1.5" strokeLinejoin="round" />}
    </g>
  )
}

/** Every look the quests use, for a picture sheet (scripts/sprites.cjs) and tests. */
export const SHEET_LOOKS = [
  ...Object.keys(CLASS).map((cls) => ({ cls, skin: '#d9a77c', hair: '#5a3a24' })),
  ...Object.keys(MONSTERS).map((kind) => ({ kind })),
]
export { compile as compileSprite }
