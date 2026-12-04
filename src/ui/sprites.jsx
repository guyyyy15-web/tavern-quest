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
  } else if (head === 'crown') {
    each((r, c, ch) => { if (ch === 'h' && r <= 7) g[r][c] = 's' })
    for (let c = 4; c <= 11; c++) set(5, c, 'p')
    for (const c of [4, 7, 8, 11]) set(4, c, 'p')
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

// ---- more bodies: a spider (18 × 11) and a dragon (18 × 14), facing right ----
const SPIDER = [
  '..................',
  '..................',
  '...l..bbbbb..l....',
  '....l.bbbbbbl..hh.',
  '..llbbbbBbbbbbhhhh',
  '.l..bbbBbBbbbhhEhE',
  '.l.lbbbbbbbbbbhhhh',
  'l.l..bbbbbbb.l.hh.',
  '..l.l.l..l.l.l.l..',
  '.l..l..l..l..l..l.',
  '..................',
]
const SPIDER_FACES = { ok: [], hurt: [[5, 15, 'x']], bad: [[5, 15, 'x'], [5, 17, 'x'], [6, 16, 'p']], down: [[5, 15, 'x'], [5, 17, 'x']] }
const DRAGON = [
  '..................',
  '....w.............',
  '...www........hh..',
  '..wwwww......hhhhn',
  '.wwwwwww....hhEhhh',
  '..wwgwwww..gghhhhh',
  '....ggggggggghhTT.',
  '...ggggGGGGggg....',
  '..ggggGGGGGGgg....',
  '.tgggGGGGGGggg....',
  't..ggggggggg......',
  '...gg.gg..gg.gg...',
  '...ff.ff..ff.ff...',
  '..................',
]
const DRAGON_FACES = { ok: [], hurt: [[4, 14, 'x']], bad: [[4, 14, 'x'], [6, 16, 'p'], [2, 14, '.']], down: [[4, 14, 'x'], [6, 15, 'p']] }
const BODIES = { beast: [BEAST, BEAST_FACES], spider: [SPIDER, SPIDER_FACES], dragon: [DRAGON, DRAGON_FACES] }
const beast = (g, G, e, E, extra = {}) => ({ body: 'beast', pal: { g, G, e, E, n: INK, T: '#f4f1e8', t: g, f: e, p: '#e07a8a', x: INK }, ...extra })
const human = (pal, extra = {}) => ({ body: 'human', ...extra, pal })
const UNDEAD_CLOTH = { a: '#5a5448', A: '#403c33', b: '#3a3026', l: '#3a3a36', f: '#2a2824' }

const MONSTERS = {
  wolf: { body: 'beast', pal: { g: '#8a8f99', G: '#c3c7cf', e: '#6a6f79', E: '#f2d04a', n: INK, T: '#f4f1e8', t: '#8a8f99', f: '#6a6f79', p: '#e07a8a', x: INK } },
  mastiff: { body: 'beast', pal: { g: '#b08a55', G: '#d8bc8a', e: '#7a5a34', E: INK, n: INK, T: '#f4f1e8', t: '#b08a55', f: '#7a5a34', p: '#e07a8a', x: INK }, collar: true },
  'goblin-warrior': { body: 'human', scale: 0.86, look: { head: 'bald' }, pal: { s: '#7aa84a', S: '#5a8034', h: '#5a8034', E: '#f2d04a', a: '#7a5a34', A: '#5a4226', b: '#3a2c20', l: '#4a3a2c', f: '#2c2218' }, ears: true },
  'goblin-minion': { body: 'human', scale: 0.8, look: { head: 'bald' }, pal: { s: '#8ab25a', S: '#668a3c', h: '#668a3c', E: '#f2d04a', a: '#8a7a5a', A: '#6a5c44', b: '#5a3a24', l: '#4a3a2c', f: '#2c2218' }, ears: true },
  bandit: { body: 'human', look: { head: 'hood' }, pal: { s: '#d9a77c', S: '#b5845c', h: '#3a2a1c', c: '#5a3a24', a: '#6b4a2c', A: '#4f361f', b: '#2c2218', l: '#3a3030', f: '#1f1c18' }, mask: true },
  tough: { body: 'human', scale: 1.1, look: { head: 'bald' }, pal: { s: '#c98f68', S: '#a06e4c', h: '#a06e4c', a: '#5a4226', A: '#3e2e1b', b: '#8a6a44', l: '#3a3030', f: '#1f1c18' }, vest: true },
  // the woods
  worg: beast('#4a4a52', '#7a7a84', '#2c2c32', '#e0533f', { scale: 1.12 }),
  'dire-wolf': beast('#7a6a58', '#a89a86', '#4f4436', '#f2d04a', { scale: 1.25 }),
  boar: beast('#6b4a30', '#8a6848', '#4a3020', INK, { tusks: true }),
  'giant-boar': beast('#5a3c26', '#7a5a3a', '#3a2616', INK, { tusks: true, scale: 1.35 }),
  'black-bear': beast('#2f2a26', '#5a4f46', '#1f1c18', '#c9a35a', { scale: 1.25, bear: true }),
  'brown-bear': beast('#7a4f2c', '#a87850', '#4f3218', INK, { scale: 1.35, bear: true }),
  owlbear: beast('#7a5a3a', '#e0c89a', '#4f3a24', '#f2d04a', { scale: 1.45, bear: true, beak: true }),
  'giant-wolf-spider': { body: 'spider', pal: { b: '#6b5a44', B: '#a8906a', h: '#4f4232', E: '#e0533f', l: '#3a3026', p: '#8fd06b', x: INK } },
  'giant-spider': { body: 'spider', scale: 1.3, pal: { b: '#2c2a30', B: '#c0453a', h: '#1f1d22', E: '#e0533f', l: '#1b1a1e', p: '#8fd06b', x: INK } },
  // goblins and kin
  'hobgoblin-warrior': human({ s: '#c8743f', S: '#9a5530', h: '#3a2a1c', E: '#f2d04a', a: '#8a3a2a', A: '#6a2a1c', b: '#c9a35a', l: '#3a3030', f: '#1f1c18', m: '#8e99a8' }, { look: { head: 'helmet' }, ears: true, shield: true }),
  'goblin-boss': human({ s: '#6a9a3c', S: '#4f7a2a', h: '#4f7a2a', E: '#f2d04a', a: '#5a3a5a', A: '#3e2840', b: '#d8b14a', l: '#3a3030', f: '#1f1c18', p: '#d8b14a' }, { scale: 0.92, look: { head: 'crown' }, ears: true }),
  'kobold-warrior': human({ s: '#b0563a', S: '#8a3e28', h: '#8a3e28', E: '#f2d04a', a: '#6b5a3a', A: '#4f422a', b: '#3a2c20', l: '#6b5a3a', f: '#3a2c20' }, { scale: 0.74, look: { head: 'bald' }, horns: true, tail: true }),
  'gnoll-warrior': human({ s: '#b8955a', S: '#8f7040', h: '#5a4226', E: '#e0533f', a: '#5a4a32', A: '#3e3222', b: '#8a6a44', l: '#3a3026', f: '#2a2018' }, { scale: 1.1, look: { head: 'wild' }, ears: true, spots: true }),
  harpy: human({ s: '#d9a77c', S: '#b5845c', h: '#3a2a3a', E: '#e0533f', a: '#6a5a7a', A: '#4f4260', b: '#8a7aa0', l: '#c9a35a', f: '#c9a35a', W: '#7a6a8a' }, { look: { head: 'wild' }, wings: true }),
  cultist: human({ s: '#d9a77c', S: '#b5845c', h: '#2c2028', c: '#5a2a5a', a: '#5a2a5a', A: '#3e1c3e', b: '#c0453a', l: '#5a2a5a', f: '#1f1c18' }, { look: { head: 'hood' }, robe: true }),
  'priest-acolyte': human({ s: '#c98f68', S: '#a06e4c', h: '#3a2a1c', a: '#e8dfc8', A: '#bfb49a', b: '#d8b14a', l: '#e8dfc8', f: '#7a5230' }, { look: { head: 'circlet' }, robe: true, holy: true }),
  // bandits and town
  guard: human({ s: '#d9a77c', S: '#b5845c', h: '#5a3a24', a: '#3f56a3', A: '#2c3d78', b: '#c9ced6', l: '#3a3a5a', f: '#1f1c18', m: '#b7c0cc' }, { look: { head: 'helmet' }, shield: true }),
  scout: human({ s: '#c98f68', S: '#a06e4c', h: '#5a3a24', c: '#4f6b39', a: '#4f6b39', A: '#38502a', b: '#7a5230', l: '#4a3a2c', f: '#3a2c20' }, { look: { head: 'hood' } }),
  spy: human({ s: '#d9a77c', S: '#b5845c', h: '#1f1c18', c: '#2a2a30', a: '#2a2a30', A: '#1c1c22', b: '#7a2a2a', l: '#1f1f24', f: '#141418' }, { look: { head: 'hood' }, mask: true }),
  'bandit-captain': human({ s: '#c98f68', S: '#a06e4c', h: '#2c2018', a: '#8a2a2a', A: '#5f1c1c', b: '#d8b14a', l: '#2c2a30', f: '#1f1c18', p: '#2c2018' }, { scale: 1.08, look: { head: 'hat' } }),
  // the dead
  zombie: human({ s: '#8aa07a', S: '#6a805c', h: '#4a4a3a', E: '#e8e4c0', ...UNDEAD_CLOTH }, { look: { head: 'bald' }, torn: true }),
  skeleton: human({ s: '#e8e2cc', S: '#bdb69e', h: '#e8e2cc', E: INK, a: '#e8e2cc', A: '#bdb69e', b: '#9a9276', l: '#e8e2cc', f: '#bdb69e' }, { look: { head: 'bald' }, bones: true }),
  ghoul: human({ s: '#9aa8b0', S: '#77858c', h: '#5a6066', E: '#e0533f', ...UNDEAD_CLOTH }, { look: { head: 'bald' }, torn: true }),
  shadow: human({ s: '#2a2638', S: '#1c1928', h: '#1c1928', E: '#c3a6f7', a: '#2a2638', A: '#1c1928', b: '#1c1928', l: '#2a2638', f: '#1c1928' }, { look: { head: 'bald' }, ghost: 0.75, robe: true }),
  specter: human({ s: '#b8d8e8', S: '#8ab0c4', h: '#8ab0c4', E: '#2a3a4a', a: '#b8d8e8', A: '#8ab0c4', b: '#8ab0c4', l: '#b8d8e8', f: '#8ab0c4' }, { look: { head: 'bald' }, ghost: 0.62, robe: true }),
  wight: human({ s: '#a8a8a0', S: '#86867e', h: '#3a3a3a', E: '#7fd3f0', a: '#3a3a42', A: '#26262c', b: '#6a6a72', l: '#2c2c32', f: '#1c1c20', m: '#4a4a52' }, { scale: 1.05, look: { head: 'helmet' } }),
  'minotaur-skeleton': human({ s: '#e8e2cc', S: '#bdb69e', h: '#e8e2cc', E: INK, a: '#e8e2cc', A: '#bdb69e', b: '#9a9276', l: '#e8e2cc', f: '#bdb69e', n: '#d8cfa8' }, { scale: 1.35, look: { head: 'horns' }, bones: true }),
  'ogre-zombie': human({ s: '#8aa07a', S: '#6a805c', h: '#4a4a3a', E: '#e8e4c0', ...UNDEAD_CLOTH }, { scale: 1.45, look: { head: 'bald' }, torn: true, vest: true }),
  // big ones
  ogre: human({ s: '#a8a070', S: '#868050', h: '#4a3a24', a: '#6b5a3a', A: '#4f422a', b: '#3a2c20', l: '#5a4a32', f: '#2a2018' }, { scale: 1.5, look: { head: 'bald' }, vest: true }),
  'green-dragon-wyrmling': { body: 'dragon', scale: 1.3, pal: { g: '#4f8a3c', G: '#a8c86a', h: '#3f7a2e', w: '#2e5a24', E: '#f2d04a', n: INK, T: '#f4f1e8', t: '#4f8a3c', f: '#2e5a24', p: '#e07a8a', x: INK } },
  // the run's acts and bosses (2026-12-03)
  'hobgoblin-captain': human({ s: '#c8743f', S: '#9a5530', h: '#3a2a1c', E: '#f2d04a', a: '#5a1c1c', A: '#3e1212', b: '#d8b14a', l: '#2c2a30', f: '#1f1c18', m: '#c9ced6', p: '#d8b14a' }, { scale: 1.12, look: { head: 'crown' }, ears: true, shield: true }),
  'bugbear-warrior': human({ s: '#a8743f', S: '#86582c', h: '#5a3a1c', E: '#f2d04a', a: '#5a4a32', A: '#3e3222', b: '#7a5a34', l: '#3a3026', f: '#2a2018' }, { scale: 1.2, look: { head: 'wild' }, ears: true }),
  berserker: human({ s: '#d9a77c', S: '#b5845c', h: '#c0703a', a: '#7a5a3a', A: '#5a4226', b: '#3a2c20', l: '#4a3a2c', f: '#2c2218' }, { scale: 1.1, look: { head: 'wild' }, vest: true }),
  'warrior-veteran': human({ s: '#c98f68', S: '#a06e4c', h: '#4a4a4a', a: '#6a6f79', A: '#4a4f59', b: '#7a2a2a', l: '#3a3a42', f: '#1f1c18', m: '#b7c0cc' }, { look: { head: 'helmet' }, shield: true }),
  priest: human({ s: '#d9a77c', S: '#b5845c', h: '#e8dfc8', a: '#f4f1e8', A: '#cfc6b0', b: '#d8b14a', l: '#f4f1e8', f: '#7a5230' }, { look: { head: 'circlet' }, robe: true, holy: true }),
  mage: human({ s: '#d9a77c', S: '#b5845c', h: '#e8e4dc', c: '#3f56a3', a: '#3f56a3', A: '#2c3d78', b: '#d8b14a', l: '#3f56a3', f: '#1f1c18' }, { look: { head: 'hood' }, robe: true }),
  'cultist-fanatic': human({ s: '#c98f68', S: '#a06e4c', h: '#1f1c18', c: '#7a1c1c', a: '#7a1c1c', A: '#5a1212', b: '#d8b14a', l: '#5a1212', f: '#1f1c18' }, { look: { head: 'hood' }, robe: true, mask: true }),
  'vampire-spawn': human({ s: '#e8e4e8', S: '#c0bcc4', h: '#1c1418', E: '#e0533f', a: '#2a1420', A: '#1c0c14', b: '#a8322c', l: '#1c1418', f: '#0f0a0c', W: '#4a1424' }, { scale: 1.05, look: { head: 'none', long: true }, wings: true }),
  mummy: human({ s: '#d8cfa8', S: '#b0a682', h: '#d8cfa8', E: '#5ad0e0', a: '#d8cfa8', A: '#b0a682', b: '#9a9276', l: '#d8cfa8', f: '#b0a682' }, { look: { head: 'bald' }, torn: true, bones: true }),
  ghast: human({ s: '#8a9a8a', S: '#6a7a6a', h: '#4a524a', E: '#f2d04a', ...UNDEAD_CLOTH }, { scale: 1.05, look: { head: 'bald' }, torn: true }),
  magmin: human({ s: '#e07a2a', S: '#a8401c', h: '#ffd04a', E: '#fff1a8', a: '#a8401c', A: '#7a2a14', b: '#3a1c10', l: '#a8401c', f: '#3a1c10' }, { scale: 0.75, look: { head: 'wild' } }),
  'hell-hound': beast('#2c1c1c', '#7a2a1c', '#1a1010', '#ff7a2a', { scale: 1.15 }),
  salamander: { body: 'dragon', scale: 1.25, pal: { g: '#c0502a', G: '#f2a65a', h: '#a8401c', w: '#c0502a', E: '#fff1a8', n: INK, T: '#f4f1e8', t: '#c0502a', f: '#7a2a14', p: '#ffd04a', x: INK } },
  // summons (step 7): the giant insects, a draconic spirit, an animated suit of armor
  'giant-centipede': { body: 'spider', scale: 1.3, pal: { b: '#7a2e1c', B: '#d0733a', h: '#5a1f12', E: '#f2d04a', l: '#4a1c10', p: '#8fd06b', x: INK } },
  'giant-wasp': { body: 'spider', scale: 1.3, pal: { b: '#2a2420', B: '#f2c22a', h: '#1f1a16', E: '#e0533f', l: '#2a2420', p: '#bfe3f2', x: INK } },
  'draconic-spirit': { body: 'dragon', scale: 1.3, pal: { g: '#7a8fb8', G: '#d6e2f5', h: '#5f7398', w: '#9fb4dc', E: '#bff2ff', n: INK, T: '#f4f1e8', t: '#7a8fb8', f: '#4a5a7a', p: '#bff2ff', x: INK } },
  'animated-object': human({ s: '#8e99a8', S: '#6b7584', h: '#4a5260', a: '#8e99a8', A: '#6b7584', b: '#7a5230', l: '#6b7584', f: '#3a3f48', m: '#b7c0cc' }, { scale: 0.95, look: { head: 'helmet' }, shield: true }),
  'young-red-dragon': { body: 'dragon', scale: 1.65, pal: { g: '#9a2a24', G: '#e8a040', h: '#7a1c18', w: '#5a1210', E: '#ffd04a', n: INK, T: '#f4f1e8', t: '#9a2a24', f: '#5a1210', p: '#ffd04a', x: INK } },
  'red-dragon-wyrmling': { body: 'dragon', scale: 1.45, pal: { g: '#a8322c', G: '#e0a040', h: '#8a2a24', w: '#6a1c18', E: '#f2d04a', n: INK, T: '#f4f1e8', t: '#a8322c', f: '#6a1c18', p: '#f2d04a', x: INK } },
}
/** A creature we have no picture for: a cloaked figure in its type's colors (never a hero by mistake). */
const UNKNOWN = human({ s: '#8a7a6a', S: '#6a5c4e', h: '#3a3030', c: '#4a4040', a: '#4a4040', A: '#332c2c', b: '#7a6a5a', l: '#3a3030', f: '#1f1c18' }, { look: { head: 'hood' }, robe: true })

const BASE_PAL = { E: INK, M: '#7a2a2a', O: '#5a1a1a', d: '#9fd0ea', r: '#c0453a', m: '#b7c0cc', q: '#c0453a', y: '#e8c45a', n: '#e8dcc6', g: '#5a9a3c', F: '#f4f1e8', k: '#7a8aa3', K: '#566377', u: '#9a8466', w: '#7a5230', W: '#5a3a24', M2: '#c9ced6', L: '#e8dcc6' }
const WEAPON_PAL = { w: '#7a5230', W: '#5a3a24', M: '#d6dbe2', m: '#f4f6f8', y: '#e8c45a', L: '#e8dcc6', g: '#7fd3f0' }

const shade = (hex, f) => { const n = parseInt(hex.slice(1), 16); const ch = (v) => Math.max(0, Math.min(255, Math.round(v * f))); return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => ch(v).toString(16).padStart(2, '0')).join('')}` }

/** The letters grid of a creature in a state ('ok' | 'hurt' | 'bad' | 'down'), and its palette. */
function build(look, state, weapon) {
  const mon = look.kind ? MONSTERS[look.kind] || UNKNOWN : null
  if (mon && BODIES[mon.body]) {
    const [grid, faces] = BODIES[mon.body]
    const g = grid.map((r) => [...r])
    for (const [r, c, ch] of faces[state]) g[r][c] = ch
    if (mon.collar) { g[6][11] = 'r'; g[6][12] = 'r'; g[7][12] = 'y' }
    if (mon.tusks) { g[5][16] = 'T'; g[4][17] = 'T' }
    if (mon.bear) { g[1][13] = '.'; g[1][14] = '.'; g[2][12] = 'e'; g[2][15] = 'e'; g[2][13] = 'g'; g[2][14] = 'g'; g[4][17] = '.'; g[5][15] = 'g'; g[5][16] = 'g' }
    if (mon.beak) { g[4][16] = 'y'; g[4][17] = 'y'; g[5][16] = 'y'; g[3][12] = 'G'; g[3][13] = 'G' }
    return { g, pal: { ...BASE_PAL, ...mon.pal, r: '#c0453a', y: '#e8c45a' }, scale: mon.scale || 1, hand: null, baseW: 18, ghost: mon.ghost }
  }
  const g = HUMAN.map((r) => [...r])
  let pal, scale = 1
  if (mon) {
    pal = { ...BASE_PAL, ...mon.pal, h2: mon.pal.h }
    scale = mon.scale || 1
    dress(g, { robe: mon.robe, shield: mon.shield, b: mon.holy ? '#d8b14a' : null }, { ...mon.look, cls: mon.holy ? 'cleric' : '' })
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
  if (mon?.horns) { g[3][4] = 'n'; g[2][3] = 'n'; g[3][11] = 'n'; g[2][12] = 'n' }
  if (mon?.tail) { g[18][1] = 'S'; g[19][0] = 'S'; g[17][2] = 'S' }
  if (mon?.spots) for (const [r, c] of [[7, 9], [10, 6], [8, 12]]) if (g[r][c] === 's') g[r][c] = 'S'
  if (mon?.wings) for (let r = 12; r <= 17; r++) { g[r][0] = 'W'; g[r][1] = 'W'; if (r < 16) g[r][15] = 'W' }
  if (mon?.torn) for (const [r, c] of [[18, 5], [18, 9], [16, 12], [14, 4]]) if (g[r][c] !== '.') g[r][c] = 's'
  if (mon?.bones) { for (const [r, c] of [[14, 6], [14, 8], [14, 10], [16, 6], [16, 8], [16, 10]]) if (g[r][c] !== '.') g[r][c] = 'A'; for (const [r, c] of [[8, 7], [9, 7], [8, 11], [9, 11]]) g[r][c] = 'E' }
  // the weapon in the forward hand (the grid grows to the right so long weapons fit; the body stays centred)
  for (const row of g) row.push('.', '.', '.', '.')
  const wk = weaponKind(weapon)
  if (wk) for (const [dr, dc, ch] of W[wk]) { const r = HAND.r + dr, c = HAND.c + dc; if (r >= 0 && r < g.length && c >= 0 && c < row0(g)) g[r][c] = `w:${ch}` }
  return { g, pal, scale, hand: HAND, baseW: 16, ghost: mon?.ghost }
}

const row0 = (g) => g[0].length
const cache = new Map()
/** Compile a grid into SVG paths: one per color, plus the dark outline around every filled pixel. */
function compile(look, state, weapon) {
  const id = `${look.kind || ''}|${look.cls || ''}|${look.skin || ''}|${look.hair || ''}|${look.long ? 1 : 0}|${state}|${weaponKind(weapon) || ''}`
  if (cache.has(id)) return cache.get(id)
  const { g, pal, scale, baseW, ghost } = build(look, state, weapon)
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
  const out = { paths: [...byColor.entries()].map(([color, cells]) => ({ color, d: toPath(cells) })), outline: toPath(outline), silhouette: toPath(all), scale, rows, ghost }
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
  const k = P * ((u.size || 1) > 1 ? 1 : sp.scale) // a big creature's size comes from its squares on the board
  const side = u.side === 'hero' ? (u.ai ? 'helper' : 'hero') : 'enemy'
  const top = -sp.rows * k
  const frac = Math.max(0, u.hp) / u.maxHp
  return (
    <g className="mini">
      <ellipse cx="0" cy="1" rx="15" ry="5.2" fill="rgba(0,0,0,.4)" />
      <ellipse className="mini-ring" cx="0" cy="0" rx="13.5" ry="4.6" fill="none" stroke={SIDE_RIM[side]} strokeWidth="1.8" opacity=".9" />
      <g className="mini-body">
        <g transform={`scale(${(facing < 0 ? -k : k).toFixed(3)} ${k.toFixed(3)})`} shapeRendering="crispEdges" opacity={sp.ghost || undefined}>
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
