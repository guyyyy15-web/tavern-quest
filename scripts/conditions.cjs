// Spells the board plays from their data on a phone (step 3, 2026-12-02): a wizard 5 in a DM fight casts Web on the
// goblins (Restrained on a failed save, vines on the token), then Misty Step next turn.
// PW_CHANNEL=msedge node scripts/conditions.cjs → screenshots/cond-*.png
const { chromium, devices } = require('playwright')
const http = require('http'), fs = require('fs'), path = require('path')
const ROOT = process.env.APP_ROOT || path.join(__dirname, '..'), PORT = 8786
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.webmanifest': 'application/manifest+json' }
let failed = 0
const ok = (c, w) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${w}`); if (!c) failed++ }

;(async () => {
  const { newCharacter } = await import('../src/engine/engine.js')
  const monk = { ...newCharacter(), id: 'wz1', name: 'Velka', classId: 'wizard', level: 5, speciesId: 'human', backgroundId: 'sage',
    scores: { STR: 8, DEX: 14, CON: 14, INT: 16, WIS: 12, CHA: 10 }, spells: { cantrips: ['fire-bolt', 'light'], prepared: ['web', 'misty-step', 'shield', 'magic-missile'] } }
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'
    fs.readFile(path.join(ROOT, p), (err, b) => { if (err) { res.writeHead(404); return res.end() } res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); res.end(b) })
  }).listen(PORT, '127.0.0.1')
  const b = await chromium.launch({ channel: process.env.PW_CHANNEL })
  const ctx = await b.newContext({ ...devices['iPhone 13 Pro'], serviceWorkers: 'block' })
  // a saved DM fight: the monk against 3 goblins on the woods map
  const fight = { id: 'ftest', name: 'Monk test', mapId: 'wolves', heroes: [{ mine: 'monk1' }], creatures: [{ id: 'goblin-warrior', count: 3 }] }
  await ctx.addInitScript((f) => { localStorage.setItem('tq.api', JSON.stringify('http://127.0.0.1:9')); localStorage.setItem('tq.seenLanding', 'true'); localStorage.setItem('tq.throwOnScreen', 'false'); localStorage.setItem('tq.motion', JSON.stringify('fast'));  }, fight)
  const p = await ctx.newPage(); const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(`http://127.0.0.1:${PORT}/`)
  await p.setInputFiles('input[aria-label="Backup file"]', { name: 'h.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ kind: 'party-sheets-backup', v: 1, characters: [monk] })) })
  await p.waitForSelector('.char-card:has-text("Velka")')
  await p.click('.quest-entry button:has-text("DM: build a fight")')
  await p.click('button:has-text("A new fight")')
  for (const n of ['Bryn', 'Mira']) { const box = p.locator(`.forge-hero label:has-text("${n}") input`); if (await box.isChecked()) await box.uncheck() }
  await p.check('.forge-hero label:has-text("Velka") input')
  await p.click('button:has-text("Save and play")')
  ok(await p.waitForSelector('svg.board', { timeout: 15000 }).then(() => true).catch(() => false), 'the fight opens')
  for (let i = 0; i < 40 && !(await p.locator('.res-row .res-pip:text-is("Action")').count()); i++) {
    if (await p.isVisible('.react-ask')) await p.click('.react-ask button:has-text("Yes")')
    await p.waitForTimeout(500)
  }
  const tipBtn = p.locator('.tip-bubble button'); for (let i = 0; i < 6 && await tipBtn.isVisible().catch(() => false); i++) await tipBtn.click()
  await p.click('.act:has(span:text-is("Spells"))'); await p.waitForSelector('.sheet:has-text("spells")')
  ok(!(await p.isVisible('.spell-row:has(b:text-is("Web")) .dm-tag')), 'Web plays on the board')
  await p.click('.spell-row:has(b:text-is("Web")) button:has-text("Cast")')
  // aim at a goblin: the first tap shows the area, the second casts
  const gob = p.locator('.token.enemy').first()
  await gob.dispatchEvent('click'); await p.waitForTimeout(300)
  ok(await p.locator('.aim-cell').count() >= 9, `the 20-ft square shows: ${await p.locator('.aim-cell').count()} squares`)
  await p.screenshot({ path: path.join(ROOT, 'screenshots/cond-1-aim.png') })
  await gob.dispatchEvent('click')
  await p.waitForTimeout(2500)
  const body = await p.evaluate(() => document.body.innerText)
  const caught = await p.locator('.token .vine-wrap').count()
  ok(/Web/.test(body), 'the log tells about Web')
  ok(caught > 0 || /saved|DEX/i.test(body), `goblins caught in the web: ${caught}`)
  await p.screenshot({ path: path.join(ROOT, 'screenshots/cond-2-web.png') })
  // next turn: Misty Step to a square
  await p.click('.act.end')
  for (let i = 0; i < 40 && !(await p.locator('.res-row .res-pip:text-is("Action")').count()); i++) { if (await p.isVisible('.react-ask')) await p.click('.react-ask button:has-text("No")'); await p.waitForTimeout(500) }
  const before = await p.getAttribute('.token.hero', 'data-x') + ',' + await p.getAttribute('.token.hero', 'data-y')
  await p.click('.act:has(span:text-is("Spells"))'); await p.waitForSelector('.sheet:has-text("spells")')
  await p.click('.spell-row:has(b:text-is("Misty Step")) button:has-text("Cast")')
  ok(/tap where to go/.test(await p.evaluate(() => document.body.innerText)), 'Misty Step asks where to go')
  // the free squares 2 away from the hero
  const target = await p.evaluate(() => { const h = document.querySelector('.token.hero'); const x = +h.dataset.x, y = +h.dataset.y; const taken = new Set([...document.querySelectorAll('.token')].map((t) => `${t.dataset.x},${t.dataset.y}`)); for (const [dx, dy] of [[0, -2], [2, 0], [-2, 0], [0, 2], [2, -2], [-2, -2]]) { const k = `${x + dx},${y + dy}`; if (!taken.has(k)) return { x: x + dx, y: y + dy } } return null })
  ok(!!target, 'a free square nearby')
  if (target) {
    const cell = p.locator(`[data-cell="${target.x},${target.y}"]`)
    if (await cell.count()) { await cell.first().dispatchEvent('click'); await p.waitForTimeout(200); await cell.first().dispatchEvent('click') }
    await p.waitForTimeout(1500)
    const after = await p.getAttribute('.token.hero', 'data-x') + ',' + await p.getAttribute('.token.hero', 'data-y')
    ok(after === `${target.x},${target.y}`, `Misty Step moved the wizard: ${before} → ${after}`)
  }
  await p.screenshot({ path: path.join(ROOT, 'screenshots/cond-3-misty.png') })
  ok(errors.length === 0, `no page errors ${errors.join(' | ').slice(0, 500)}`)
  await b.close(); server.close()
  console.log(failed ? `\n${failed} failed` : '\nconditions: all passed'); process.exit(failed ? 1 : 0)
})()
