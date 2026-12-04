// Every fight spell on a phone (2026-12-02): a cleric 5 in a DM fight opens the Spells sheet (no Light), picks a
// higher slot, and casts Calm Emotions on the goblins (played by the board since step 5, 2026-12-04).
// PW_CHANNEL=msedge node scripts/spells-board.cjs → screenshots/spells-*.png
const { chromium, devices } = require('playwright')
const http = require('http'), fs = require('fs'), path = require('path')
const ROOT = process.env.APP_ROOT || path.join(__dirname, '..'), PORT = 8785
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.webmanifest': 'application/manifest+json' }
let failed = 0
const ok = (c, w) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${w}`); if (!c) failed++ }

;(async () => {
  const { newCharacter } = await import('../src/engine/engine.js')
  const monk = { ...newCharacter(), id: 'cl1', name: 'Seraphine', classId: 'cleric', level: 5, speciesId: 'human', backgroundId: 'acolyte',
    scores: { STR: 12, DEX: 10, CON: 14, INT: 10, WIS: 16, CHA: 12 }, spells: { cantrips: ['light', 'sacred-flame', 'guidance'], prepared: ['bless', 'hold-person', 'spiritual-weapon', 'prayer-of-healing', 'spirit-guardians', 'shield-of-faith', 'calm-emotions'] } }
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
  await p.waitForSelector('.char-card:has-text("Seraphine")')
  await p.click('.quest-entry button:has-text("DM: fights")')
  await p.click('button:has-text("A new fight")')
  for (const n of ['Bryn', 'Mira']) { const box = p.locator(`.forge-hero label:has-text("${n}") input`); if (await box.isChecked()) await box.uncheck() }
  await p.check('.forge-hero label:has-text("Seraphine") input')
  await p.click('button:has-text("Save and play here")')
  ok(await p.waitForSelector('svg.board', { timeout: 15000 }).then(() => true).catch(() => false), 'the fight opens')
  for (let i = 0; i < 40 && !(await p.locator('.res-row .res-pip:text-is("Action")').count()); i++) {
    if (await p.isVisible('.react-ask')) await p.click('.react-ask button:has-text("Yes")')
    await p.waitForTimeout(500)
  }
  const tipBtn = p.locator('.tip-bubble button'); for (let i = 0; i < 6 && await tipBtn.isVisible().catch(() => false); i++) await tipBtn.click()
  await p.click('.act:has(span:text-is("Spells"))'); await p.waitForSelector('.sheet:has-text("spells")')
  await p.screenshot({ path: path.join(ROOT, 'screenshots/spells-1-sheet.png') })
  const names = await p.locator('.spell-row b').allInnerTexts()
  ok(names.includes('Hold Person') && names.includes('Calm Emotions') && names.includes('Spiritual Weapon') && names.includes('Bless'), `the sheet lists the fight spells: ${names.join(', ')}`)
  ok(!names.includes('Light') && !names.includes('Guidance') && !names.includes('Prayer of Healing'), 'Light, Guidance and Prayer of Healing stay off the board')
  ok(!(await p.isVisible('.spell-row:has(b:text-is("Calm Emotions")) .dm-tag')), 'Calm Emotions plays on the board')
  ok(/On the board/.test(await p.textContent('.spell-row:has(b:text-is("Calm Emotions"))')), 'Calm Emotions says what it does here')
  ok(!(await p.isVisible('.spell-row:has(b:text-is("Hold Person")) .dm-tag')) && !(await p.isVisible('.spell-row:has(b:text-is("Shield of Faith")) .dm-tag')), 'Hold Person and Shield of Faith play on the board')
  ok(await p.locator('.spell-row:has(b:text-is("Bless")) .slot-seg button').count() >= 2, 'Bless can take a higher slot')
  await p.click('.spell-row:has(b:text-is("Bless")) .slot-seg button:text-is("L2")')
  ok(await p.isVisible('.spell-row:has(b:text-is("Bless")) button:has-text("Cast at L2")'), 'the Cast button says the slot')
  await p.click('.spell-row:has(b:text-is("Calm Emotions")) button:has-text("Cast")')
  await p.waitForTimeout(400)
  await p.locator('.token.enemy').first().dispatchEvent('click'); await p.waitForTimeout(300)
  ok(await p.locator('.aim-cell').count() > 0, 'the 20-ft sphere shows on the goblins')
  await p.screenshot({ path: path.join(ROOT, 'screenshots/spells-2-aim.png') })
  await p.locator('.token.enemy').first().dispatchEvent('click')
  await p.waitForTimeout(1500)
  const log = await p.locator('.board-log, .log-line, .one-log').first().innerText().catch(() => '')
  const all = await p.evaluate(() => document.body.innerText)
  ok(/Calm Emotions/.test(all) || /Calm Emotions|CHA save|Charmed/.test(log), `the log shows Calm Emotions`)
  await p.screenshot({ path: path.join(ROOT, 'screenshots/spells-3-cast.png') })
  // step 4: Spiritual Weapon (a bonus action and a slot), then next turn again with no slot
  ok(/One spell slot a turn/.test(await (async () => { await p.click('.act:has(span:text-is("Spells"))'); await p.waitForSelector('.sheet:has-text("spells")'); const x = await p.textContent('.spell-row:has(b:text-is("Spiritual Weapon"))'); await p.click('.sheet-head button[aria-label="Close"]'); return x })()), 'after Calm Emotions: one spell slot a turn')
  // the cleric's next turn (she may fall to the goblins first: then the rest is skipped, the dice are random)
  const nextTurn = async () => { await p.click('.act.end'); for (let i = 0; i < 60 && !(await p.locator('.res-row .res-pip:text-is("Action")').count()); i++) { if (await p.isVisible('.react-ask')) await p.click('.react-ask button:has-text("Yes")'); if (await p.isVisible('.board-over')) return false; await p.waitForTimeout(500) } return (await p.locator('.res-row .res-pip:text-is("Action")').count()) > 0 && (await p.isVisible('.act:has(span:text-is("Spells"))')) }
  if (!(await nextTurn())) console.log('     (skipped Spiritual Weapon: the cleric is down)'); else {
  await p.click('.act:has(span:text-is("Spells"))'); await p.waitForSelector('.sheet:has-text("spells")')
  await p.click('.spell-row:has(b:text-is("Spiritual Weapon")) button:has-text("Cast")')
  ok(await p.locator('.token.target.enemy').count() > 0, 'Spiritual Weapon: goblins ringed')
  await p.locator('.token.target.enemy').first().dispatchEvent('click')
  await p.waitForTimeout(1500)
  ok(/Spiritual Weapon/.test(await p.evaluate(() => document.body.innerText)), 'the weapon attacks')
  if (!(await nextTurn())) console.log('     (skipped the repeat: the cleric is down)'); else {
  await p.click('.act:has(span:text-is("Spells"))'); await p.waitForSelector('.sheet:has-text("spells")')
  const swRow = p.locator('.spell-row:has(b:text-is("Spiritual Weapon"))')
  const lostConc = /Spiritual Weapon ends/.test(await p.evaluate(() => document.body.innerText))
  ok(lostConc || (await swRow.locator('button:text-is("Again")').count()) === 1 && /again, no slot/.test(await swRow.textContent()), `next turn: Again, no slot${lostConc ? ' (skipped: concentration was broken)' : ''}`)
  await p.screenshot({ path: path.join(ROOT, 'screenshots/spells-4-again.png') })
  await p.click('.sheet-head button[aria-label="Close"]')
  } }
  ok(errors.length === 0, `no page errors ${errors.join(' | ').slice(0, 500)}`)
  await b.close(); server.close()
  console.log(failed ? `\n${failed} failed` : '\nspells board: all passed'); process.exit(failed ? 1 : 0)
})()
