// A picture sheet of every pixel sprite in its 3 faces (fine, hurt, badly hurt) and fallen, with a weapon:
// node scripts/sprites.mjs → screenshots/sprites.png (PW_CHANNEL=msedge on the Windows laptop). Check it by eye.
import { build } from 'esbuild'
import { writeFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const entry = `
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Sprite, SHEET_LOOKS } from './src/ui/sprites.jsx'
const W = { fighter: 'Longsword', paladin: 'Longsword', rogue: 'Shortsword', ranger: 'Shortbow', cleric: 'Mace', wizard: 'Quarterstaff', sorcerer: 'Dagger', warlock: 'Dagger', druid: 'Quarterstaff', bard: 'Rapier', barbarian: 'Greataxe', monk: 'Spear' }
const KW = { 'goblin-warrior': 'Scimitar', 'goblin-minion': 'Dagger', bandit: 'Light Crossbow', tough: 'Mace', 'hobgoblin-warrior': 'Longsword', 'goblin-boss': 'Scimitar', 'kobold-warrior': 'Dagger', 'gnoll-warrior': 'Spear', cultist: 'Sickle', 'priest-acolyte': 'Mace', guard: 'Spear', scout: 'Shortsword', spy: 'Shortsword', 'bandit-captain': 'Scimitar', skeleton: 'Shortsword', wight: 'Longsword', ogre: 'Greatclub', 'hobgoblin-captain': 'Greatsword', mage: 'Quarterstaff', berserker: 'Greataxe', 'warrior-veteran': 'Greatsword', priest: 'Mace', 'cultist-fanatic': 'Dagger', 'bugbear-warrior': 'Morningstar' }
const rows = SHEET_LOOKS.map((look) => {
  const name = look.cls || look.kind
  const cells = [[1, 'ok'], [0.45, 'hurt'], [0.2, 'bad'], [0, 'down']].map(([f, t]) => {
    const u = { side: look.kind && look.kind !== 'mastiff' ? 'enemy' : 'hero', hp: Math.round(20 * f), maxHp: 20, look, attacks: [{ name: W[name] || KW[name] || 'Bite' }] }
    return '<svg viewBox="-24 -62 48 70" width="96" height="140">' + renderToStaticMarkup(React.createElement(Sprite, { u, down: f === 0 })) + '</svg>'
  }).join('')
  return '<div class="r"><b>' + name + '</b>' + cells + '</div>'
}).join('')
export const html = '<style>body{background:#2c3524;color:#eee;font:14px sans-serif;display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:8px}.r{display:flex;align-items:center;background:#1b2417;border-radius:8px;padding:2px 8px}.r b{width:80px}</style>' + rows
`
const out = process.env.TEMP ? `${process.env.TEMP}/tqs` : '/tmp/tqs'
mkdirSync(out, { recursive: true })
await build({ stdin: { contents: entry, resolveDir: process.cwd(), loader: 'jsx' }, bundle: true, platform: 'node', format: 'cjs', outfile: `${out}/sheet.cjs`, jsx: 'transform', logLevel: 'error' })
const { html } = require(`${out}/sheet.cjs`)
const { chromium } = require('playwright')
const b = await chromium.launch({ channel: process.env.PW_CHANNEL })
const p = await b.newPage({ viewport: { width: 1500, height: 900 } })
await p.setContent(html)
mkdirSync('screenshots', { recursive: true })
await p.screenshot({ path: 'screenshots/sprites.png', fullPage: true })
await b.close()
console.log('screenshots/sprites.png')
