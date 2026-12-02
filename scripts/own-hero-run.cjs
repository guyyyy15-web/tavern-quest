// A hero the player built (imported from a backup) goes into the training run, a fight opens and a few turns play.
// Guy (2026-12-01): "it doesn't work with the characters I built". Runs on an iPhone 13 Pro, offline API.
// PW_CHANNEL=msedge node scripts/own-hero-run.cjs
const { chromium, devices } = require('playwright')
const http = require('http'), fs = require('fs'), path = require('path')
const ROOT = process.env.APP_ROOT || path.join(__dirname, '..'), PORT = 8783
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.webmanifest': 'application/manifest+json' }
let failed = 0
const ok = (c, w) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${w}`); if (!c) failed++ }

;(async () => {
  const { newCharacter } = await import('../src/engine/engine.js')
  // Built by hand in the wizard, like Guy's own: a level 7 monk, and a level 5 paladin + level 3 warlock for a party.
  const monk = { ...newCharacter(), name: 'Kagebushi', classId: 'monk', level: 7, subclassId: 'open-hand', speciesId: 'human', backgroundId: 'criminal',
    scores: { STR: 12, DEX: 14, CON: 13, INT: 8, WIS: 17, CHA: 10 }, scoreMethod: 'standard',
    choices: { 'class.skills': ['acrobatics', 'insight'], 'background.abilities': { mode: '2-1', plus2: 'DEX', plus1: 'INT' }, 'species.skillful.skill': ['perception'], 'species.versatile.feat': ['skilled'], 'species.versatile.feat>skilled.skills': ['athletics', 'history', 'religion'], 'asi-4.asi': { type: 'feat', feat: 'grappler', ability: 'STR' }, 'monk-tools.tool': ['instrument'], 'species.human-size.size': ['medium'] },
    equipment: { weapons: ['quarterstaff'] } }
  const pal = { ...newCharacter(), name: 'Aldric', classId: 'paladin', level: 5, speciesId: 'dwarf', backgroundId: 'soldier', scores: { STR: 16, DEX: 10, CON: 14, INT: 8, WIS: 12, CHA: 15 }, equipment: { weapons: ['longsword'] } }
  const wl = { ...newCharacter(), name: 'Nyx', classId: 'warlock', level: 3, speciesId: 'tiefling', backgroundId: 'sage', scores: { STR: 8, DEX: 14, CON: 14, INT: 12, WIS: 10, CHA: 16 }, spells: { cantrips: ['eldritch-blast'], prepared: ['hex'] } }

  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'
    fs.readFile(path.join(ROOT, p), (err, b) => { if (err) { res.writeHead(404); return res.end() } res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); res.end(b) })
  }).listen(PORT, '127.0.0.1')
  const b = await chromium.launch({ channel: process.env.PW_CHANNEL })
  for (const [label, pick] of [['the monk alone', ['Kagebushi']], ['a party of 3', ['Kagebushi', 'Aldric', 'Nyx']]]) {
    const ctx = await b.newContext({ ...devices['iPhone 13 Pro'], serviceWorkers: 'block' })
    await ctx.addInitScript(() => { localStorage.setItem('tq.api', JSON.stringify('http://127.0.0.1:9')); localStorage.setItem('tq.seenLanding', 'true'); localStorage.setItem('tq.throwOnScreen', 'false'); localStorage.setItem('tq.motion', JSON.stringify('fast')) })
    const p = await ctx.newPage(); const errors = []
    p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load|ERR_CONNECTION|net::/.test(m.text())) errors.push(m.text()) })
    await p.goto(`http://127.0.0.1:${PORT}/`)
    await p.setInputFiles('input[aria-label="Backup file"]', { name: 'h.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ kind: 'party-sheets-backup', v: 1, characters: [monk, pal, wl] })) })
    await p.waitForSelector('.char-card:has-text("Kagebushi")')
    await p.click('.quest-entry button:has-text("Training run")')
    for (const n of pick) await p.click(`.run-mine label:has-text("${n}")`)
    await p.click('button:has-text("Start with th")'); await p.waitForSelector('.run-map svg')
    await p.locator('.run-stop.can').first().click({ force: true }); await p.click('.run-go button:has-text("Go")')
    const board = await p.waitForSelector('svg.board', { timeout: 15000 }).then(() => true).catch(() => false)
    ok(board, `${label}: the fight opens on the board`)
    if (board) {
      // play a few turns: end the heroes' turns and let the monsters move
      for (let i = 0; i < 6; i++) {
        const end = p.locator('button:has-text("End turn")')
        if (await end.isVisible().catch(() => false) && await end.isEnabled().catch(() => false)) await end.click().catch(() => {})
        await p.waitForTimeout(700)
      }
      ok(await p.isVisible('svg.board'), `${label}: still on the board after a few turns`)
      await p.screenshot({ path: path.join(ROOT, `screenshots/own-hero-${pick.length}.png`) })
    } else await p.screenshot({ path: path.join(ROOT, `screenshots/own-hero-${pick.length}-fail.png`) })
    ok(errors.length === 0, `${label}: no page errors ${errors.join(' | ').slice(0, 600)}`)
    await ctx.close()
  }
  await b.close(); server.close()
  console.log(failed ? `\n${failed} failed` : '\nown heroes: all passed'); process.exit(failed ? 1 : 0)
})()
