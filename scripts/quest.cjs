// Plays quest 1 (two wolves) to the end in a real browser, on a phone and on a computer, through the screen only:
// walk to the nook, attack whatever is in reach, Second Wind when hurt, end turn; until Victory or Defeated.
// node scripts/quest.cjs  (PW_CHANNEL=msedge on the Windows laptop). Screens go to screenshots/quest-*.png.
const { chromium, devices } = require('playwright')
const http = require('http')
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..')
const PORT = 8781
const OFFLINE_API = 'http://127.0.0.1:9'
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }
let failed = 0
const ok = (cond, what) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`); if (!cond) failed++ }

async function play(p, label) {
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(`http://127.0.0.1:${PORT}/`)
  await p.click('button:has-text("Quests")')
  ok(await p.isVisible('h2:has-text("Two wolves in the woods")'), `${label}: quest list shows quest 1`)
  await p.click('button:has-text("Play with Bryn")')
  await p.waitForSelector('svg.board')
  ok(await p.locator('.token').count() === 3, `${label}: Bryn and two wolves on the board`)
  fs.mkdirSync(path.join(ROOT, 'screenshots'), { recursive: true })
  await p.screenshot({ path: path.join(ROOT, `screenshots/quest-${label}-1-start.png`) })

  let moved = false, attacked = false, turns = 0
  for (let i = 0; i < 400; i++) {
    if (await p.isVisible('.board-over')) break
    // tips first
    if (await p.isVisible('.tip-bubble button:has-text("Got it")')) { await p.click('.tip-bubble button:has-text("Got it")'); continue }
    const mine = await p.locator('.board-title small').innerText()
    if (!/your turn/.test(mine)) { await p.waitForTimeout(250); continue }
    turns++
    if (!moved) {
      // into the nook: two taps (path, then go)
      const nook = p.locator('.cell.lit[aria-label^="Move to A10,"]')
      if (await nook.count()) {
        await nook.click(); ok(await p.isVisible('text=Tap the square again'), `${label}: first tap shows the path`)
        await nook.click(); moved = true
        await p.waitForTimeout(500)
        ok((await p.locator('.board-log li').first().innerText()).includes('Bryn moves'), `${label}: Bryn walked`)
        await p.screenshot({ path: path.join(ROOT, `screenshots/quest-${label}-2-moved.png`) })
      } else moved = true
    }
    const hp = await p.locator('.hud-hero').innerText()
    const [cur, max] = hp.match(/(\d+)\/(\d+)/).slice(1).map(Number)
    const sw = p.locator('.action-bar .act:has-text("Second Wind")')
    if (cur <= max / 2 && (await sw.count()) && (await sw.getAttribute('aria-disabled')) !== 'true') { await sw.click(); await p.waitForTimeout(300) }
    for (const w of ['Longsword', 'Javelin']) {
      const b = p.locator(`.action-bar .act:has-text("${w}")`)
      if ((await b.getAttribute('aria-disabled')) === 'true') break
      await b.click()
      const t = p.locator('.token.target')
      if (await t.count()) {
        await t.first().click(); attacked = true
        await p.waitForTimeout(400)
        if (turns === 1 || !fs.existsSync(path.join(ROOT, `screenshots/quest-${label}-3-attack.png`))) await p.screenshot({ path: path.join(ROOT, `screenshots/quest-${label}-3-attack.png`) })
        break
      }
      await b.click() // off again
    }
    if (await p.isVisible('.board-over')) break
    if (await p.isVisible('.tip-bubble button:has-text("Got it")')) await p.click('.tip-bubble button:has-text("Got it")')
    await p.click('.action-bar .act.end')
    await p.waitForTimeout(300)
  }
  ok(await p.isVisible('.board-over'), `${label}: the fight ended (${turns} turns)`)
  const result = await p.locator('.board-over h2').innerText().catch(() => '?')
  ok(/Victory|Defeated/.test(result), `${label}: result shown: ${result}`)
  ok(attacked || result === 'Defeated', `${label}: Bryn attacked (or fell first)`)
  ok(await p.locator('.board-log li').count() > 0, `${label}: the log tells what happened`)
  await p.screenshot({ path: path.join(ROOT, `screenshots/quest-${label}-4-over.png`) })
  // try again starts a fresh board
  await p.click('.board-over button:has-text("again")')
  await p.waitForSelector('svg.board')
  ok(!(await p.isVisible('.board-over')) && (await p.locator('.board-title small').innerText()).includes('Round 1'), `${label}: Try again starts over`)
  await p.click('button[aria-label="Leave the quest"]')
  const stars = await p.locator('.quest-card .quest-stars').getAttribute('aria-label')
  ok(result === 'Victory' ? !stars.startsWith('0') : true, `${label}: best stars saved (${stars})`)
  ok(errors.length === 0, `${label}: no page errors ${errors.join(' | ')}`)
  return result
}

;(async () => {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'
    fs.readFile(path.join(ROOT, p), (err, b) => { if (err) { res.writeHead(404); return res.end() } res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); res.end(b) })
  }).listen(PORT, '127.0.0.1')
  const b = await chromium.launch({ channel: process.env.PW_CHANNEL })
  const results = []
  for (const [label, opts] of [['phone', devices['iPhone 13 Pro']], ['desktop', { viewport: { width: 1280, height: 860 } }]]) {
    // a phone that would win and lose: several runs until one of each, at most 6
    const ctx = await b.newContext({ ...opts, serviceWorkers: 'block' })
    await ctx.addInitScript((api) => { localStorage.setItem('tq.api', JSON.stringify(api)); localStorage.setItem('tq.seenLanding', 'true'); localStorage.setItem('tq.throwOnScreen', 'false') }, OFFLINE_API)
    const p = await ctx.newPage()
    results.push(`${label}: ${await play(p, label)}`)
    await ctx.close()
  }
  // the 3D dice: one javelin throw with dice on screen (software WebGL), the attack lands in the log
  {
    const b3 = await chromium.launch({ channel: process.env.PW_CHANNEL, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
    const ctx = await b3.newContext({ ...devices['iPhone 13 Pro'], serviceWorkers: 'block' })
    await ctx.addInitScript((api) => { localStorage.setItem('tq.api', JSON.stringify(api)); localStorage.setItem('tq.seenLanding', 'true'); localStorage.setItem('tq.throwOnScreen', 'true') }, OFFLINE_API)
    const p = await ctx.newPage()
    const errors = []; p.on('pageerror', (e) => errors.push(e.message))
    await p.goto(`http://127.0.0.1:${PORT}/#/quest`)
    await p.click('button:has-text("Play with Bryn")'); await p.waitForSelector('svg.board')
    await p.click('.action-bar .act:has-text("Javelin")')
    await p.locator('.token.target').first().click()
    await p.waitForSelector('canvas', { timeout: 15000 }).catch(() => {})
    ok(await p.locator('canvas').count() > 0, '3D: the dice are thrown on screen')
    const logged = await p.waitForFunction(() => /Javelin/.test(document.querySelector('.board-log li')?.textContent || ''), null, { timeout: 30000 }).then(() => true).catch(() => false)
    ok(logged, '3D: the attack lands in the log with the thrown faces')
    await p.screenshot({ path: path.join(ROOT, 'screenshots/quest-phone-5-3d.png') })
    ok(errors.length === 0, `3D: no page errors ${errors.join(' | ')}`)
    await b3.close()
  }
  await b.close(); server.close()
  console.log(results.join(' · '))
  console.log(failed ? `${failed} failed` : 'quest: all passed')
  process.exit(failed ? 1 : 0)
})()
