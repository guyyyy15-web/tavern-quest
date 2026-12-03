// The run's acts on a phone (2026-12-03): the act map, the boss's intro sheet, a boss fight with its HP bar,
// legendary pips and the lair, an old 20-stage run moved to the new road. iPhone 13 Pro, offline API.
// PW_CHANNEL=msedge node scripts/run-acts.cjs → screenshots/acts-*.png
const { chromium, devices } = require('playwright')
const http = require('http'), fs = require('fs'), path = require('path')
const ROOT = path.join(__dirname, '..'), PORT = 8787
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' }
let failed = 0
const ok = (c, w) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${w}`); if (!c) failed++ }
const shot = (p, n) => p.screenshot({ path: path.join(ROOT, 'screenshots', `acts-${n}.png`) })

;(async () => {
  const { newRun, goTo, levelUp } = await import('../src/run-core.js')
  const { READY_HEROES } = await import('../src/challenges.js')
  const at = (k, L) => { let c = { ...READY_HEROES[k](), level: 1 }; while (c.level < L) c = levelUp(c); return c }
  // a run standing on the camp before a boss (act 1 and act 5)
  const before = (act, L) => {
    let run = newRun({ seed: 42, heroes: ['bryn', 'wren', 'mira'].map((k) => at(k, L)) })
    const st = act * 6 - 1, id = run.map.stages[st].find((x) => run.map.nodes[x].kind === 'rest')
    run = { ...run, at: id, stage: st, done: [] }
    return run
  }
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'
    fs.readFile(path.join(ROOT, p), (err, b) => { if (err) { res.writeHead(404); return res.end() } res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); res.end(b) })
  }).listen(PORT, '127.0.0.1')
  const b = await chromium.launch({ channel: process.env.PW_CHANNEL })
  for (const [label, run] of [['act5', before(5, 10)], ['act1', before(1, 3)], ['old', { ...newRun({ seed: 9, heroes: [at('bryn', 4)] }), v: 1, stage: 12 }]]) {
    const ctx = await b.newContext({ ...devices['iPhone 13 Pro'], serviceWorkers: 'block' })
    await ctx.addInitScript((r) => { localStorage.setItem('tq.api', JSON.stringify('http://127.0.0.1:9')); localStorage.setItem('tq.seenLanding', 'true'); localStorage.setItem('tq.throwOnScreen', 'false'); localStorage.setItem('tq.motion', JSON.stringify('fast')); if (!sessionStorage.getItem('set')) { localStorage.setItem('tq.run', JSON.stringify(r)); sessionStorage.setItem('set', '1') } }, run)
    const p = await ctx.newPage(); const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    await p.goto(`http://127.0.0.1:${PORT}/#/run`)
    await p.waitForSelector('.run-map')
    if (label === 'old') {
      await p.waitForSelector('.run-toast')
      ok(/5 acts/.test(await p.locator('.run-toast').innerText()), 'old run: told the road is longer')
      ok(/Act 1 · stage 0\/30/.test(await p.locator('.quest-top').innerText()), 'old run: from stage 1 of 30')
      await shot(p, 'old')
      ok(!errors.length, `old: no page errors ${errors.join(' | ')}`)
      await ctx.close(); continue
    }
    ok(await p.locator('.run-act').count() === 5, `${label}: five act bands on the map`)
    ok(await p.locator('.run-stop.boss').count() === 5, `${label}: five bosses`)
    await shot(p, `${label}-map`)
    const boss = p.locator('.run-stop.boss.can')
    ok(await boss.count() === 1, `${label}: the boss is the next stop`)
    await boss.click()
    const go = await p.locator('.run-go').innerText()
    ok(label === 'act5' ? /Cindermaw/.test(go) && /last boss/.test(go) : /Rotclaw/.test(go) && /Ends act 1/.test(go), `${label}: the Go line names the boss: ${go.replace(/\n/g, ' ')}`)
    await p.click('.run-go button:has-text("Go")')
    await p.waitForSelector('.sheet:has(.boss-rules)')
    const sheet = await p.locator('.sheet').innerText()
    ok(label === 'act5' ? /Legendary actions/.test(sheet) && /lair/i.test(sheet) : /bloodied/.test(sheet) && !/Legendary/.test(sheet), `${label}: the intro explains its rules`)
    await shot(p, `${label}-intro`)
    await p.click('.sheet button:has-text("Fight!")')
    await p.waitForSelector('.board-screen .boss-bar')
    ok(/Cindermaw|Rotclaw/.test(await p.locator('.boss-bar').innerText()), `${label}: the boss's bar`)
    console.log('boss bar box', JSON.stringify(await p.locator('.boss-bar').boundingBox()), await p.locator('.boss-bar').evaluate((e) => getComputedStyle(e).display + ' ' + e.parentElement.className))
    ok((await p.locator('.boss-leg i').count()) === (label === 'act5' ? 2 : 0), `${label}: legendary pips only for the last boss`)
    // end turns until something boss-like happens (or 25 turns)
    for (let i = 0; i < 25; i++) {
      const log = await p.locator('.board-log').innerText().catch(() => '')
      if (label === 'act5' ? /legendary|The lair/.test(log) : /bloodied/.test(log)) break
      if (await p.isVisible('.board-over')) break
      const end = p.locator('.action-bar .act.end')
      if (await end.count() && await end.isEnabled().catch(() => false)) await end.click().catch(() => {})
      await p.waitForTimeout(700)
    }
    await shot(p, `${label}-fight`)
    ok(!errors.length, `${label}: no page errors ${errors.join(' | ')}`)
    await ctx.close()
  }
  await b.close(); server.close()
  console.log(failed ? `${failed} failed` : 'all ok')
  process.exit(failed ? 1 : 0)
})()
