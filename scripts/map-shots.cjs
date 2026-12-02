// Every ready map on the board, for a look by eye (2026-12-02): node scripts/map-shots.cjs → screenshots/map-<id>.png
const { chromium, devices } = require('playwright')
const http = require('http'), fs = require('fs'), path = require('path')
const ROOT = path.join(__dirname, '..'), PORT = 8787
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' }
;(async () => {
  const { MAP_TEMPLATES } = await import('../src/content/map-templates.js')
  const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; fs.readFile(path.join(ROOT, p), (err, b) => { if (err) { res.writeHead(404); return res.end() } res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); res.end(b) }) }).listen(PORT, '127.0.0.1')
  const b = await chromium.launch({ channel: process.env.PW_CHANNEL })
  const only = process.argv.slice(2)
  for (const m of MAP_TEMPLATES.filter((x) => !only.length || only.includes(x.id))) {
    const ctx = await b.newContext({ ...devices['iPhone 13 Pro'], serviceWorkers: 'block' })
    await ctx.addInitScript((id) => { localStorage.setItem('tq.api', JSON.stringify('http://127.0.0.1:9')); localStorage.setItem('tq.seenLanding', 'true'); localStorage.setItem('tq.motion', JSON.stringify('fast')); localStorage.setItem('tq.tipsSeen', JSON.stringify(['move', 'attack', 'enemy', 'attacked', 'more', 'end', 'spell', 'area'])); localStorage.setItem('tq.fights', JSON.stringify([{ id: 'm', name: id, mapId: `map:${id}`, heroes: [{ ready: 'bryn', level: 3 }, { ready: 'mira', level: 3 }], creatures: [{ id: 'goblin-warrior', count: 3 }, { id: 'ogre', count: 1 }] }])) }, m.id)
    const p = await ctx.newPage()
    await p.goto(`http://127.0.0.1:${PORT}/#/forge`); await p.waitForSelector('.forge')
    await p.click('button[aria-label^="Play"][aria-label$="on this screen"]'); await p.waitForSelector('svg.board'); await p.waitForTimeout(800)
    await p.screenshot({ path: path.join(ROOT, `screenshots/map-${m.id}.png`) })
    await ctx.close()
  }
  await b.close(); server.close(); console.log('map shots done')
})()
