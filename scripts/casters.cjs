// Enemy casters on a phone (step 6, 2026-12-04): a wizard 9 against a goblin and a mage (DM fight, the computer plays
// them): the mage's card lists its spells and Protective Magic; the wizard's Fireball meets the mage's Counterspell.
// PW_CHANNEL=msedge node scripts/casters.cjs → screenshots/casters-*.png
const { chromium, devices } = require('playwright')
const http = require('http'), fs = require('fs'), path = require('path')
const ROOT = process.env.APP_ROOT || path.join(__dirname, '..'), PORT = 8794
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.webmanifest': 'application/manifest+json' }
let failed = 0
const ok = (c, w) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${w}`); if (!c) failed++ }

;(async () => {
  const { newCharacter } = await import('../src/engine/engine.js')
  const monk = { ...newCharacter(), id: 'wz1', name: 'Velka', classId: 'wizard', level: 9, speciesId: 'human', backgroundId: 'sage',
    scores: { STR: 8, DEX: 14, CON: 14, INT: 16, WIS: 12, CHA: 10 }, spells: { cantrips: ['fire-bolt', 'light'], prepared: ['fireball', 'counterspell', 'shield', 'magic-missile'] } }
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
  for (let i = 0; i < 6 && await p.locator('.forge-creatures button[aria-label^="One "][aria-label$=" less"]').count(); i++) await p.locator('.forge-creatures button[aria-label^="One "][aria-label$=" less"]').first().click()
  await p.fill('input[aria-label="Search creatures"]', 'mage'); await p.click('.forge-results button:has-text("+ Mage")')
  await p.click('button:has-text("Save and play here")')
  ok(await p.waitForSelector('svg.board', { timeout: 15000 }).then(() => true).catch(() => false), 'the fight opens')
  for (let i = 0; i < 40 && !(await p.locator('.res-row .res-pip:text-is("Action")').count()); i++) {
    if (await p.isVisible('.react-ask')) await p.click('.react-ask button:has-text("Yes")')
    await p.waitForTimeout(500)
  }
  const tipBtn = p.locator('.tip-bubble button'); for (let i = 0; i < 6 && await tipBtn.isVisible().catch(() => false); i++) await tipBtn.click()
  const castOn = async (name, cellNear) => {
    await p.click('.act:has(span:text-is("Spells"))'); await p.waitForSelector('.sheet:has-text("spells")')
    ok(!(await p.isVisible(`.spell-row:has(b:text-is("${name}")) .dm-tag`)), `${name} plays on the board`)
    await p.click(`.spell-row:has(b:text-is("${name}")) button:has-text("Cast")`)
    // a goblin, or (a wall) open ground 3 squares in front of the wizard
    const spot = cellNear && await p.evaluate(() => { const h = document.querySelector('.token.hero'); return `${h.dataset.x},${+h.dataset.y - 3}` })
    const gob = spot ? p.locator(`[data-cell="${spot}"]`).first() : p.locator('.token.enemy').first()
    await gob.dispatchEvent('click'); await p.waitForTimeout(300)
    const n = await p.locator('.aim-cell').count()
    await gob.dispatchEvent('click'); await p.waitForTimeout(2500)
    return n
  }
  const nextTurn = async () => { await p.click('.act.end'); for (let i = 0; i < 40 && !(await p.locator('.res-row .res-pip:text-is("Action")').count()); i++) { if (await p.isVisible('.react-ask')) await p.click('.react-ask button:has-text("No")'); await p.waitForTimeout(500) } }
  // the mage's card: its spells and Protective Magic
  await p.locator('.token.enemy:has-text("Mage"), .token.enemy').last().dispatchEvent('click').catch(() => {})
  await p.waitForTimeout(300)
  const all0 = await p.evaluate(() => document.body.innerText)
  ok(/Spells \(DC 14\)/.test(all0) && /Protective Magic/.test(all0), 'the mage card lists its spells and Protective Magic')
  await p.screenshot({ path: path.join(ROOT, 'screenshots/casters-1-card.png') })
  for (let i = 0; i < 3 && await p.isVisible('.scrim'); i++) { await p.locator('.sheet-head button[aria-label="Close"], .sheet button:has-text("Close")').last().click(); await p.waitForTimeout(300) }
  // Fireball on the mage: its Protective Magic may counter it (a CON save decides)
  await p.click('.act:has(span:text-is("Spells"))'); await p.waitForSelector('.sheet:has-text("spells")')
  ok(/the board offers it/.test(await p.textContent('.spell-row:has(b:text-is("Counterspell"))')), 'Counterspell: the board offers it as a reaction')
  await p.click('.spell-row:has(b:text-is("Fireball")) button:has-text("Cast")')
  const mage = p.locator('.token.enemy').last()
  await mage.dispatchEvent('click'); await p.waitForTimeout(300); await mage.dispatchEvent('click'); await p.waitForTimeout(2500)
  await p.click('.log-last').catch(() => {}); await p.waitForTimeout(400)
  const all = await p.evaluate(() => document.body.innerText)
  ok(/Counterspell!/.test(all), 'the mage counterspells the Fireball')
  await p.screenshot({ path: path.join(ROOT, 'screenshots/casters-2-counter.png') })
  ok(errors.length === 0, `no page errors ${errors.join(' | ').slice(0, 500)}`)
  await b.close(); server.close()
  console.log(failed ? `\n${failed} failed` : '\ncasters: all passed'); process.exit(failed ? 1 : 0)
})()
