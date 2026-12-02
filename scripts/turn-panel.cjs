// The turn panel on a phone (2026-12-02): a level 7 monk in a DM fight: class buttons with costs, the resources sheet,
// Jump's landing squares, the opportunity-attack warning on a path, and a reaction question during the monsters' turn.
// PW_CHANNEL=msedge node scripts/turn-panel.cjs → screenshots/turn-*.png
const { chromium, devices } = require('playwright')
const http = require('http'), fs = require('fs'), path = require('path')
const ROOT = process.env.APP_ROOT || path.join(__dirname, '..'), PORT = 8784
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.webmanifest': 'application/manifest+json' }
let failed = 0
const ok = (c, w) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${w}`); if (!c) failed++ }

;(async () => {
  const { newCharacter } = await import('../src/engine/engine.js')
  const monk = { ...newCharacter(), id: 'monk1', name: 'Kagebushi', classId: 'monk', level: 7, subclassId: 'open-hand', speciesId: 'human', backgroundId: 'criminal',
    scores: { STR: 12, DEX: 16, CON: 13, INT: 8, WIS: 16, CHA: 10 }, equipment: { weapons: ['quarterstaff'] } }
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'
    fs.readFile(path.join(ROOT, p), (err, b) => { if (err) { res.writeHead(404); return res.end() } res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); res.end(b) })
  }).listen(PORT, '127.0.0.1')
  const b = await chromium.launch({ channel: process.env.PW_CHANNEL })
  const ctx = await b.newContext({ ...devices['iPhone 13 Pro'], serviceWorkers: 'block' })
  // a saved DM fight: the monk against 3 goblins on the woods map
  const fight = { id: 'ftest', name: 'Monk test', mapId: 'wolves', heroes: [{ mine: 'monk1' }], creatures: [{ id: 'goblin-warrior', count: 3 }] }
  await ctx.addInitScript((f) => { localStorage.setItem('tq.api', JSON.stringify('http://127.0.0.1:9')); localStorage.setItem('tq.seenLanding', 'true'); localStorage.setItem('tq.throwOnScreen', 'false'); localStorage.setItem('tq.motion', JSON.stringify('fast')); localStorage.setItem('tq.react', JSON.stringify({ oa: 'ask', deflect: 'ask' })) }, fight)
  const p = await ctx.newPage(); const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(`http://127.0.0.1:${PORT}/`)
  await p.setInputFiles('input[aria-label="Backup file"]', { name: 'h.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ kind: 'party-sheets-backup', v: 1, characters: [monk] })) })
  await p.waitForSelector('.char-card:has-text("Kagebushi")')
  await p.click('.quest-entry button:has-text("DM: build a fight")')
  await p.click('button:has-text("A new fight")')
  for (const n of ['Bryn', 'Mira']) { const box = p.locator(`.forge-hero label:has-text("${n}") input`); if (await box.isChecked()) await box.uncheck() }
  await p.check('.forge-hero label:has-text("Kagebushi") input')
  await p.click('button:has-text("Save and play")')
  ok(await p.waitForSelector('svg.board', { timeout: 15000 }).then(() => true).catch(() => false), 'the fight opens')
  // wait for the monk's turn
  for (let i = 0; i < 40 && !(await p.locator('.res-row .res-pip:text-is("Action")').count()); i++) {
    if (await p.isVisible('.react-ask')) await p.click('.react-ask button:has-text("Yes")')
    await p.waitForTimeout(500)
  }
  await p.screenshot({ path: path.join(ROOT, 'screenshots/turn-0-start.png') })
  const tipBtn = p.locator('.tip-bubble button'); for (let i = 0; i < 6 && await tipBtn.isVisible().catch(() => false); i++) await tipBtn.click()
  ok(await p.locator('.act.cls').count() >= 2, `class and basic buttons: ${await p.locator('.act.cls span').allInnerTexts()}`)
  ok(/bonus · 1 Focus/.test(await p.getAttribute('.act.cls:has(span:text-is("Flurry"))', 'title')), 'Flurry tells its cost')
  await p.screenshot({ path: path.join(ROOT, 'screenshots/turn-1-bar.png') })
  await p.click('.res-row'); await p.waitForSelector('.sheet:has-text("this turn")')
  ok(await p.isVisible('.res-list li:has-text("Focus Points")'), 'the resources sheet lists Focus Points')
  ok(await p.isVisible('.cost-list li:has-text("Stunning Strike")'), 'and what Stunning Strike costs')
  await p.screenshot({ path: path.join(ROOT, 'screenshots/turn-2-resources.png') })
  await p.click('.sheet button:has-text("Reactions")'); await p.waitForSelector('.pref-row')
  ok(await p.isVisible('.pref-row:has-text("Deflect Attacks")'), 'reaction prefs: Deflect Attacks')
  await p.screenshot({ path: path.join(ROOT, 'screenshots/turn-3-reactions.png') })
  await p.click('.sheet-head button[aria-label="Close"]')
  if (await p.isVisible('.act.more') && !(await p.isVisible('#more-acts'))) await p.click('.act.more')
  await p.click('.act.cls:has(span:text-is("Jump"))')
  ok(await p.locator('.jump-cell').count() > 0, `jump: ${await p.locator('.jump-cell').count()} landing squares lit`)
  await p.screenshot({ path: path.join(ROOT, 'screenshots/turn-4-jump.png') })
  if (await p.isVisible('.act.more') && !(await p.isVisible('#more-acts'))) await p.click('.act.more')
  await p.click('.act.cls:has(span:text-is("Jump"))') // off again
  // end the turn and let the goblins come; answer the reactions when asked
  await p.click('.act.end'); let asked = 0
  for (let i = 0; i < 60; i++) {
    if (await p.isVisible('.react-ask')) { asked++; if (asked === 1) await p.screenshot({ path: path.join(ROOT, 'screenshots/turn-5-ask.png') }); await p.click('.react-ask button:has-text("Yes")') }
    if (await p.locator('.res-row .res-pip:text-is("Action")').count() && !(await p.isVisible('.react-ask'))) break
    await p.waitForTimeout(400)
  }
  console.log(`     (reaction questions: ${asked})`)
  ok(errors.length === 0, `no page errors ${errors.join(' | ').slice(0, 500)}`)
  await b.close(); server.close()
  console.log(failed ? `\n${failed} failed` : '\nturn panel: all passed'); process.exit(failed ? 1 : 0)
})()
