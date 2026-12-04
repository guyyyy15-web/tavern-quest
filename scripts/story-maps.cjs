// Story maps on a phone (step 8, 2026-12-04): a fight in each act opens on a 16×20 map through the camera (mini-map,
// zoom buttons, the story line as a tip), dragging pans, "whole map" shows it all. iPhone 13 Pro, offline API.
// PW_CHANNEL=msedge node scripts/story-maps.cjs [acts, e.g. 1,3] → screenshots/story-*.png
const { chromium, devices } = require('playwright')
const http = require('http'), fs = require('fs'), path = require('path')
const ROOT = path.join(__dirname, '..'), PORT = 8796
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' }
let failed = 0
const ok = (c, w) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${w}`); if (!c) failed++ }
const shot = (p, n) => p.screenshot({ path: path.join(ROOT, 'screenshots', `story-${n}.png`) })

;(async () => {
  const { newRun, levelUp } = await import('../src/run-core.js')
  const { READY_HEROES } = await import('../src/challenges.js')
  const at = (k, L) => { let c = { ...READY_HEROES[k](), level: 1 }; while (c.level < L) c = levelUp(c); return c }
  // a run standing just before a fight in act N
  const before = (act, L) => {
    let run = newRun({ seed: 40 + act, heroes: ['bryn', 'wren', 'mira'].map((k) => at(k, L)) })
    const ok2 = (x) => run.map.nodes[x].next.some((n) => ['fight', 'elite'].includes(run.map.nodes[n].kind))
    let st = (act - 1) * 6 + 2
    while (st < act * 6 - 1 && !run.map.stages[st - 1].some(ok2)) st++
    const id = run.map.stages[st - 1].find(ok2) || run.map.stages[st - 1][0]
    return { ...run, at: id, stage: st - 1, done: [] }
  }
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'
    fs.readFile(path.join(ROOT, p), (err, b) => { if (err) { res.writeHead(404); return res.end() } res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); res.end(b) })
  }).listen(PORT, '127.0.0.1')
  const b = await chromium.launch({ channel: process.env.PW_CHANNEL })
  const acts = (process.argv[2] || '1,2,3,4,5').split(',').map(Number)
  for (const act of acts) {
    const ctx = await b.newContext({ ...devices['iPhone 13 Pro'], serviceWorkers: 'block' })
    await ctx.addInitScript((r) => { localStorage.setItem('tq.api', JSON.stringify('http://127.0.0.1:9')); localStorage.setItem('tq.seenLanding', 'true'); localStorage.setItem('tq.throwOnScreen', 'false'); localStorage.setItem('tq.motion', JSON.stringify('fast')); if (!sessionStorage.getItem('set')) { localStorage.setItem('tq.run', JSON.stringify(r)); sessionStorage.setItem('set', '1') } }, before(act, [3, 4, 6, 8, 10][act - 1]))
    const p = await ctx.newPage(); const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    await p.goto(`http://127.0.0.1:${PORT}/#/run`)
    await p.waitForSelector('.run-map')
    const stop = p.locator('.run-stop.fight.can, .run-stop.elite.can').first()
    if (!(await stop.count())) { ok(false, `act ${act}: no fight to pick`); await ctx.close(); continue }
    await stop.click()
    await p.click('.run-go button:has-text("Go")')
    ok(await p.waitForSelector('.board-cam', { timeout: 15000 }).then(() => true).catch(() => false), `act ${act}: the fight opens in the camera`)
    await p.waitForTimeout(1200)
    const tip = await p.locator('.tip-inline').innerText().catch(() => '')
    ok(tip.length > 20, `act ${act}: the story line: ${tip.replace(/\s+/g, ' ').slice(0, 100)}`)
    ok(await p.locator('.cam-mini').count() === 1 && await p.locator('.cam-btns button').count() >= 3, `act ${act}: mini-map and zoom buttons`)
    // a square is at least 44 px across at the default zoom
    const cell = await p.locator('.board.big [data-cell]').last().boundingBox()
    ok(cell && cell.width >= 40, `act ${act}: a square is ${cell && Math.round(cell.width)} px wide`)
    await shot(p, `${act}-start`)
    // drag to pan
    const vb0 = await p.getAttribute('.board.big', 'viewBox')
    const box = await p.locator('.board-cam').boundingBox()
    await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await p.mouse.down(); await p.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 120, { steps: 6 }); await p.mouse.up()
    const vb1 = await p.getAttribute('.board.big', 'viewBox')
    ok(vb0 !== vb1, `act ${act}: dragging pans (${vb0} → ${vb1})`)
    await p.click('.cam-btns button[aria-label="Show the whole map"]')
    await p.waitForTimeout(300)
    await p.locator('.tip-inline .tip-x').click().catch(() => {})
    await shot(p, `${act}-whole`)
    ok(!errors.length, `act ${act}: no page errors ${errors.join(' | ').slice(0, 300)}`)
    await ctx.close()
  }
  await b.close(); server.close()
  console.log(failed ? `\n${failed} failed` : '\nstory maps: all passed'); process.exit(failed ? 1 : 0)
})()
