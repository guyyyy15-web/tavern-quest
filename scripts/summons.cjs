// Summons on a phone (step 7, 2026-12-04): a druid 9 picks the centipede form of Giant Insect in the spell sheet, taps a
// square twice, the insect joins on her side, and its turn (right after hers) shows its jab and its spew.
// PW_CHANNEL=msedge node scripts/summons.cjs → screenshots/summons-*.png
const { chromium, devices } = require('playwright')
const http = require('http'), fs = require('fs'), path = require('path')
const ROOT = process.env.APP_ROOT || path.join(__dirname, '..'), PORT = 8795
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.webmanifest': 'application/manifest+json' }
let failed = 0
const ok = (c, w) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${w}`); if (!c) failed++ }

;(async () => {
  const { newCharacter } = await import('../src/engine/engine.js')
  const monk = { ...newCharacter(), id: 'wz1', name: 'Velka', classId: 'druid', level: 9, speciesId: 'human', backgroundId: 'sage',
    scores: { STR: 8, DEX: 14, CON: 14, INT: 16, WIS: 12, CHA: 10 }, spells: { cantrips: ['produce-flame'], prepared: ['giant-insect', 'entangle', 'healing-word'] } }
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
  await p.click('.quest-entry button:has-text("DM: fights")')
  await p.click('button:has-text("A new fight")')
  for (const n of ['Bryn', 'Mira']) { const box = p.locator(`.forge-hero label:has-text("${n}") input`); if (await box.isChecked()) await box.uncheck() }
  await p.check('.forge-hero label:has-text("Velka") input')
  await p.click('button:has-text("Save and play here")')
  ok(await p.waitForSelector('svg.board', { timeout: 15000 }).then(() => true).catch(() => false), 'the fight opens')
  for (let i = 0; i < 40 && !(await p.locator('.res-row .res-pip:text-is("Action")').count()); i++) {
    if (await p.isVisible('.react-ask')) await p.click('.react-ask button:has-text("Yes")')
    await p.waitForTimeout(500)
  }
  const tipBtn = p.locator('.tip-bubble button'); for (let i = 0; i < 6 && await tipBtn.isVisible().catch(() => false); i++) await tipBtn.click()
  // Giant Insect: pick the spider in the spell sheet, then a square 3 in front of the druid
  await p.click('.act:has(span:text-is("Spells"))'); await p.waitForSelector('.sheet:has-text("spells")')
  const row = '.spell-row:has(b:text-is("Giant Insect"))'
  ok(!(await p.isVisible(`${row} .dm-tag`)), 'Giant Insect plays on the board')
  ok(/fights for you/.test(await p.textContent(`${row} .spell-note`)), 'its note says what it does here')
  await p.click(`${row} .form-seg button:has-text("Centipede")`)
  ok(await p.getAttribute(`${row} .form-seg button:has-text("Centipede")`, 'aria-checked') === 'true', 'the form is picked')
  await p.screenshot({ path: path.join(ROOT, 'screenshots/summons-1-sheet.png') })
  await p.click(`${row} button:has-text("Cast")`)
  const heroes0 = await p.locator('.token.hero').count()
  const spot = await p.evaluate(() => { const h = document.querySelector('.token.hero'); return `${h.dataset.x},${Math.max(0, +h.dataset.y - 3)}` })
  const cell = p.locator(`[data-cell="${spot}"]`).first()
  await cell.dispatchEvent('click'); await p.waitForTimeout(300)
  ok(/tap again to summon/.test(await p.evaluate(() => document.body.innerText)), 'the board asks to tap again')
  await cell.dispatchEvent('click'); await p.waitForTimeout(2500)
  ok(await p.locator('.token.hero').count() === heroes0 + 1, 'a new token on the druid\'s side')
  await p.click('.log-last').catch(() => {}); await p.waitForTimeout(400)
  ok(/Giant Centipede joins the fight/.test(await p.evaluate(() => document.body.innerText)), 'the log says it joins')
  for (let i = 0; i < 3 && await p.isVisible('.scrim'); i++) { await p.locator('.sheet-head button[aria-label="Close"]').last().click(); await p.waitForTimeout(300) }
  await p.screenshot({ path: path.join(ROOT, 'screenshots/summons-2-board.png') })
  // its turn comes right after the druid's: the bar has its jab and its spew
  await p.click('.act.end'); await p.waitForTimeout(1500)
  const bar = await p.textContent('.action-bar')
  ok(/Poison Jab/.test(bar) && /Venomous Spew/.test(bar), `the centipede's turn: ${bar.replace(/\s+/g, ' ').slice(0, 120)}`)
  await p.screenshot({ path: path.join(ROOT, 'screenshots/summons-3-turn.png') })
  ok(errors.length === 0, `no page errors ${errors.join(' | ').slice(0, 500)}`)
  await b.close(); server.close()
  console.log(failed ? `\n${failed} failed` : '\nsummons: all passed'); process.exit(failed ? 1 : 0)
})()
