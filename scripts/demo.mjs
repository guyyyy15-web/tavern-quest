// Builds the quests demo as one HTML file (style, dice and app inlined): demo/index.html.
// Used to show the quests on a phone without a site: publish that file as a private page.
import { build } from 'esbuild'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { bundle3d } from './build.mjs'

const r = await build({ entryPoints: ['src/demo.jsx'], bundle: true, minify: true, write: false, format: 'iife', target: 'safari15', jsx: 'transform', define: { 'process.env.NODE_ENV': '"production"' }, legalComments: 'none' })
// a "</script" inside the code would end the inline script early
const safe = (s) => s.replace(/<\/script/gi, '<\\/script')
const js = safe(r.outputFiles[0].text)
const dice = safe(await bundle3d())
const css = readFileSync('style.css', 'utf8')
import { readdirSync } from 'node:fs'
const sounds = Object.fromEntries(readdirSync('sounds').filter((f) => f.endsWith('.wav')).map((f) => [f.slice(0, -4), `data:audio/wav;base64,${readFileSync(`sounds/${f}`).toString('base64')}`]))
const html = `<title>Tavern Quest Board</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cinzel:wght@600;700&family=Atkinson+Hyperlegible:wght@400;700&family=JetBrains+Mono:wght@400;700&display=swap">
<style>${css}
html, body { background: var(--ink); color: var(--text); color-scheme: dark; }
body { padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px)); }
#root { max-width: 720px; margin: 0 auto; padding-block: 12px 32px; }
.demo-foot { max-width: 720px; margin: 0 auto 24px; font-size: .8rem; color: var(--muted); }
</style>
<div id="root"></div>
<p class="demo-foot">Tavern Quest · quests preview built on the laptop. Rules: SRD 5.2 by Wizards of the Coast LLC, CC BY 4.0. Icons: game-icons.net (CC BY 3.0). Sounds: Kenney (CC0).</p>
<script>window.TQ_SOUNDS = ${JSON.stringify(sounds)}</script>
<script>${dice}</script>
<script>${js}</script>
`
mkdirSync('demo', { recursive: true })
writeFileSync('demo/index.html', html)
console.log('demo/index.html', Math.round(html.length / 1024), 'KB')
