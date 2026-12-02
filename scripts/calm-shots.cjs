// Phone screenshots of what a player meets in the first minutes: the quests map and card, a quest fight (start and
// after an attack), the full fight log, the "More" actions, a run fight, the run map with a stop picked, the end screen.
// PW_CHANNEL=msedge node scripts/calm-shots.cjs after   → screenshots/calm-after-*.png  (or "before")
const { chromium, devices } = require('playwright')
const http = require('http'), fs = require('fs'), path = require('path')
const ROOT = path.join(__dirname, '..'), PORT = 8785, TAG = process.argv[2] || 'after'
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' }
const shot = (p, name) => p.screenshot({ path: path.join(ROOT, `screenshots/calm-${TAG}-${name}.png`) })
const settle = (p) => p.waitForSelector('.board-screen:not(.busy)', { timeout: 20000 }).catch(() => {})
const enabled = async (loc) => (await loc.count()) > 0 && (await loc.first().getAttribute('aria-disabled')) !== 'true'

;(async () => {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'
    fs.readFile(path.join(ROOT, p), (err, b) => { if (err) { res.writeHead(404); return res.end() } res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); res.end(b) })
  }).listen(PORT, '127.0.0.1')
  fs.mkdirSync(path.join(ROOT, 'screenshots'), { recursive: true })
  const b = await chromium.launch({ channel: process.env.PW_CHANNEL })
  const ctx = await b.newContext({ ...devices['iPhone 13 Pro'], serviceWorkers: 'block' })
  await ctx.addInitScript(() => { localStorage.setItem('tq.api', JSON.stringify('http://127.0.0.1:9')); localStorage.setItem('tq.seenLanding', 'true'); localStorage.setItem('tq.throwOnScreen', 'false'); localStorage.setItem('tq.motion', JSON.stringify('fast')) })
  const p = await ctx.newPage()
  await p.goto(`http://127.0.0.1:${PORT}/#/quest`); await p.waitForSelector('.journey')
  await shot(p, '1-quests')
  await p.click('.stop-btn[aria-label^="Quest 1:"]'); await p.waitForTimeout(300)
  await shot(p, '2-quest-card')
  await p.click('.sheet button.primary:has-text("Play")'); await p.waitForSelector('svg.board'); await p.waitForTimeout(500)
  await shot(p, '3-quest-fight-start')
  for (let i = 0; i < 6 && await p.isVisible('.tip-inline button'); i++) await p.click('.tip-inline button')
  await p.click('.action-bar .act:has-text("Javelin")'); await p.locator('.token.target').first().click({ force: true }); await settle(p); await p.waitForTimeout(300)
  await shot(p, '4-quest-fight-attack')
  if (await p.isVisible('.board-log button')) { await p.click('.board-log button'); await p.waitForTimeout(300); await shot(p, '5-fight-log'); await p.keyboard.press('Escape').catch(() => {}); await p.goBack().catch(() => {}); await p.waitForTimeout(300) }
  if (await p.isVisible('.action-bar .act.more')) { await p.click('.action-bar .act.more'); await p.waitForTimeout(200); await shot(p, '6-more-actions'); await p.click('.action-bar .act.more') }
  // end screen: keep ending the turn until the fight is over
  for (let i = 0; i < 200 && !(await p.isVisible('.board-over')); i++) {
    for (let k = 0; k < 4 && await p.isVisible('.tip-inline button'); k++) await p.click('.tip-inline button')
    const end = p.locator('.action-bar .act.end')
    if (await enabled(end)) await end.click(); else await p.waitForTimeout(250)
  }
  await p.waitForTimeout(600)
  await shot(p, '9-end-screen')
  // the training run: the map with a stop picked, then its fight
  await p.goto(`http://127.0.0.1:${PORT}/`); await p.reload(); await p.waitForSelector(".quest-entry"); await p.click(".quest-entry button:has-text(\"Training run\")"); await p.waitForTimeout(500)
  if (await p.isVisible('button:has-text("Start with them")')) await p.click('button:has-text("Start with them")')
  await p.waitForSelector('.run-map svg')
  await p.locator('.run-stop.can').first().click({ force: true }); await p.waitForTimeout(400)
  await shot(p, '7-run-map-stop')
  await p.locator('.sheet button:has-text("Go"), .run-go button').first().click()
  await p.waitForSelector('svg.board', { timeout: 15000 }); await p.waitForTimeout(800)
  await shot(p, '8-run-fight')
  await b.close(); server.close()
  console.log('shots done')
})()
