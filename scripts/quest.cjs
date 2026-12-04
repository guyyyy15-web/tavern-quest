// Plays the quests in a real browser through the screen only, like a player would: the journey map, then each quest
// to the end (walk toward the nearest enemy, Bless, Healing Word a fallen friend, Second Wind when hurt, attack,
// end turn), on an iPhone 13 Pro and on a desktop; plus one 3D dice throw.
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
// QUEST_ONLY=3,6 plays only those quests (the others are skipped, their unlocks still happen)
const playOnly = (p, label, n, title) => (process.env.QUEST_ONLY && !process.env.QUEST_ONLY.split(',').includes(String(n)) ? 'skipped' : playQuest(p, label, n, title))
const shot = (p, name) => p.screenshot({ path: path.join(ROOT, `screenshots/quest-${name}.png`) })

/** The lit square closest to the nearest enemy (from the tokens' positions), or null. */
const bestStep = (p) => p.evaluate(() => {
  const pos = (g) => ({ x: Number(g.dataset.x), y: Number(g.dataset.y) })
  const foes = [...document.querySelectorAll('.token.enemy:not(.down)')].map(pos).filter(Boolean)
  if (!foes.length) return null
  let best = null, bd = Infinity
  for (const g of document.querySelectorAll('.cell.lit')) {
    const m = g.getAttribute('aria-label').match(/Move to ([A-Z])(\d+)/)
    const c = { x: m[1].charCodeAt(0) - 65, y: Number(m[2]) - 1 }
    // only squares a player can see and tap (a tall building may hide the ones behind it)
    const r = g.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    if (!hit || !g.contains(hit)) { g.scrollIntoView({ block: 'center' }); const r2 = g.getBoundingClientRect(), h2 = document.elementFromPoint(r2.left + r2.width / 2, r2.top + r2.height / 2); if (!h2 || !g.contains(h2)) continue }
    const d = Math.min(...foes.map((f) => Math.max(Math.abs(f.x - c.x), Math.abs(f.y - c.y))))
    if (d >= 1 && d < bd) { bd = d; best = g.getAttribute('aria-label') }
  }
  return best
})

/** Wait until the board has played its animations. */
const settle = (p) => p.waitForSelector('.board-screen:not(.busy)', { timeout: 20000 }).catch(() => {})
async function dismissTips(p) { for (let i = 0; i < 6 && await p.isVisible('.tip-inline button'); i++) await p.click('.tip-inline button') }
const enabled = async (loc) => (await loc.count()) > 0 && (await loc.first().getAttribute('aria-disabled')) !== 'true'

async function playQuest(p, label, n, title) {
  const errors = []
  const onErr = (e) => errors.push(e.message)
  p.on('pageerror', onErr)
  await p.click(`.stop-btn[aria-label^="Quest ${n}:"]`)
  ok(await p.isVisible(`.sheet :text("${title}")`), `${label} q${n}: the quest card opens`)
  await p.click('.sheet button.primary:has-text("Play")')
  await p.waitForSelector('svg.board')
  await shot(p, `${label}-q${n}-1-start`)
  await dismissTips(p)
  const seen = { move: 0, attack: 0, cast: 0 }
  let blessed = false, turns = 0, idle = 0
  // a square or creature may be outside the camera's window on a big board: click it there, else send the click to it
  const tap = async (loc) => { try { await loc.click({ timeout: 1500 }) } catch { await loc.dispatchEvent('click') } }
  const tryAttack = async () => {
    const names = await p.locator('.action-bar .act:not(.spell):not(.end):not(.more):not(.cls)').evaluateAll((bs) => bs.map((b) => b.querySelector('span')?.textContent).filter((t) => t && !/Dash|Disengage|Second Wind/.test(t)))
    const spells = await p.locator('.action-bar .act.spell').evaluateAll((bs) => bs.map((b) => b.querySelector('span')?.textContent).filter((t) => /Sacred Flame|Guiding Bolt/.test(t)))
    for (const w of [...names, ...spells]) {
      const b = p.locator(`.action-bar .act:has(span:text-is("${w}"))`)
      if (!(await enabled(b))) continue
      if (!(await b.isVisible()) && await p.isVisible('.act.more')) await p.click('.act.more') // a button behind More
      if (!(await b.isVisible())) { console.log(`     (${w}: not on screen)`); await p.screenshot({ path: path.join(ROOT, 'screenshots/quest-hidden-button.png') }); continue }
      await b.click()
      const t = p.locator('.token.target:not(.friend)')
      if (await t.count()) { await tap(t.first()); if (spells.includes(w)) seen.cast++; else seen.attack++; await settle(p); return true }
      if (await b.isVisible()) await b.click() // a mode toggles off; an action (Tear web) is gone once done
    }
    return false
  }
  for (let i = 0; i < 800 && turns < 60; i++) {
    if (await p.isVisible('.board-over')) break
    await dismissTips(p)
    if (!(await enabled(p.locator('.action-bar .act.end')))) { await p.waitForTimeout(250); if (++idle > 240) break; continue }
    idle = 0; turns++
    const bless = p.locator('.action-bar .act:has(span:text-is("Bless"))')
    if (!blessed && await enabled(bless)) { await bless.click(); blessed = true; seen.cast++; await settle(p) }
    const hw = p.locator('.action-bar .act:has(span:text-is("Healing Word"))')
    if (await enabled(hw)) {
      await hw.click()
      const hurt = await p.locator('.token.target.friend').evaluateAll((gs) => gs.map((g) => g.getAttribute('aria-label')).find((l) => { const m = l.match(/(\d+) of (\d+) HP/); return m && Number(m[1]) <= Number(m[2]) / 3 }))
      if (hurt) { await tap(p.locator(`.token.target.friend[aria-label="${hurt}"]`)); seen.cast++; await settle(p) } else await hw.click()
    }
    const hp = (await p.locator('.hud-hero').innerText()).match(/(\d+)\/(\d+)/)
    const sw = p.locator('.action-bar .act:has(span:text-is("Second Wind"))')
    if (hp && Number(hp[1]) <= Number(hp[2]) / 2 && await enabled(sw)) { await sw.click(); await settle(p) }
    let hit = await tryAttack()
    if (!hit && !(await p.isVisible('.board-over'))) {
      const step = await bestStep(p)
      if (step) {
        const cell = p.locator(`.cell.lit[aria-label="${step}"]`)
        await tap(cell); await tap(cell); seen.move++
        await settle(p)
        if (seen.move === 1) await shot(p, `${label}-q${n}-2-moved`)
        if (!(await p.isVisible('.board-over'))) hit = await tryAttack()
      }
    }
    if (hit && seen.attack + seen.cast <= 2) await shot(p, `${label}-q${n}-3-attack`)
    if (await p.isVisible('.board-over')) break
    await dismissTips(p)
    if (await enabled(p.locator('.action-bar .act.end'))) await p.click('.action-bar .act.end')
    await p.waitForTimeout(250)
  }
  const over = await p.isVisible('.board-over')
  const result = over ? await p.locator('.board-over h2').innerText() : `unfinished after ${turns} turns`
  ok(over, `${label} q${n}: the fight ended (${turns} hero turns): ${result}`)
  ok(seen.attack + seen.cast > 0, `${label} q${n}: walked ${seen.move}×, attacked ${seen.attack}×, cast ${seen.cast}×`)
  ok(await p.locator('.board-log li').count() > 0, `${label} q${n}: the log tells what happened`)
  ok(await p.locator('.fight-order li').count() >= 2, `${label} q${n}: the fight order shows everyone`)
  await shot(p, `${label}-q${n}-4-over`)
  ok(errors.length === 0, `${label} q${n}: no page errors ${errors.join(' | ')}`)
  p.off('pageerror', onErr)
  if (over) await p.click('.board-over button:has-text("Back to the map")')
  else await p.click('button[aria-label="Leave the quest"]')
  await p.waitForSelector('.journey')
  return result
}

;(async () => {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'
    fs.readFile(path.join(ROOT, p), (err, b) => { if (err) { res.writeHead(404); return res.end() } res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); res.end(b) })
  }).listen(PORT, '127.0.0.1')
  fs.mkdirSync(path.join(ROOT, 'screenshots'), { recursive: true })
  const b = await chromium.launch({ channel: process.env.PW_CHANNEL })
  const results = []
  for (const [label, opts] of [['phone', devices['iPhone 13 Pro']], ['desktop', { viewport: { width: 1280, height: 860 } }]].filter(([l]) => !process.env.QUEST_DEVICE || process.env.QUEST_DEVICE === l)) {
    const ctx = await b.newContext({ ...opts, serviceWorkers: 'block' })
    await ctx.addInitScript((api) => { localStorage.setItem('tq.api', JSON.stringify(api)); localStorage.setItem('tq.seenLanding', 'true'); localStorage.setItem('tq.throwOnScreen', 'false') }, OFFLINE_API)
    const p = await ctx.newPage()
    await p.goto(`http://127.0.0.1:${PORT}/`)
    await p.click('button:has-text("Quests")')
    await p.waitForSelector('.journey')
    ok(await p.locator('.stop').count() === 7, `${label}: the map shows 5 quests and 2 to come`)
    ok(await p.locator('.stop.locked').count() === 6, `${label}: only quest 1 is open at first`)
    await shot(p, `${label}-0-map`)
    results.push(`${label} q1: ${await playOnly(p, label, 1, 'Two wolves in the woods')}`)
    // open the rest (as if quests 1 and 2 were won), then play them
    await p.evaluate(() => localStorage.setItem('tq.quest', JSON.stringify({ wolves: 1, goblins: 1, bridge: 1, hills: 1, ...JSON.parse(localStorage.getItem('tq.quest') || '{}') })))
    await p.click('button[aria-label="Back to the Tavern"]'); await p.click('button:has-text("Quests")'); await p.waitForSelector('.journey')
    ok(await p.locator('.stop.locked').count() === 2, `${label}: quests 2 to 5 open after wins`)
    results.push(`${label} q2: ${await playOnly(p, label, 2, 'Goblin ambush')}`)
    results.push(`${label} q3: ${await playOnly(p, label, 3, 'The bandits\' bridge')}`)
    results.push(`${label} q4: ${await playOnly(p, label, 4, 'Goblin hills')}`)
    results.push(`${label} q5: ${await playOnly(p, label, 5, 'The bandit tower')}`)
    await p.evaluate(() => localStorage.setItem('tq.quest', JSON.stringify({ ...JSON.parse(localStorage.getItem('tq.quest') || '{}'), tower: 1, cave: 1 })))
    await p.click('button[aria-label="Back to the Tavern"]'); await p.click('button:has-text("Quests")'); await p.waitForSelector('.journey')
    results.push(`${label} q6: ${await playOnly(p, label, 6, 'The spider cave')}`)
    results.push(`${label} q7: ${await playOnly(p, label, 7, 'The ogre king')}`)
    await shot(p, `${label}-5-map-after`)
    await ctx.close()
  }
  // the training run: the map, then the first stop's fight opens on the board (a crash here once hid behind the run)
  {
    const ctx = await b.newContext({ ...devices['iPhone 13 Pro'], serviceWorkers: 'block' })
    await ctx.addInitScript((api) => { localStorage.setItem('tq.api', JSON.stringify(api)); localStorage.setItem('tq.seenLanding', 'true'); localStorage.setItem('tq.throwOnScreen', 'false') }, OFFLINE_API)
    const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message))
    await p.goto(`http://127.0.0.1:${PORT}/`); await p.waitForSelector('.quest-entry')
    await shot(p, 'phone-0-home-play')
    for (const [btn, sel] of [['DM: fights', '.forge'], ['Quests:', '.journey']]) {
      await p.click(`.quest-entry button:has-text("${btn}")`)
      ok(await p.waitForSelector(sel, { timeout: 8000 }).then(() => true).catch(() => false), `home: "${btn}" opens its screen`)
      await p.goBack(); ok(await p.waitForSelector('.quest-entry', { timeout: 5000 }).then(() => true).catch(() => false), `home: Back from "${btn}" → home`)
    }
    await p.click('.quest-entry button:has-text("Training run")')
    await p.click('button:has-text("Start with them")'); await p.waitForSelector('.run-map svg')
    await p.locator('.run-stop.can').first().click({ force: true }); await p.click('.run-go button:has-text("Go")')
    ok(await p.waitForSelector('svg.board', { timeout: 15000 }).then(() => true).catch(() => false), "run: the first stop's fight opens on the board")
    await p.goBack(); await p.waitForTimeout(400)
    ok(await p.isVisible('.run-map svg'), 'run: phone Back from the fight → the run map')
    ok(errors.length === 0, `run: no page errors ${errors.join(' | ')}`)
    await ctx.close()
  }
  // the 3D dice: one throw with dice on screen (software WebGL), the attack lands in the log
  {
    const b3 = await chromium.launch({ channel: process.env.PW_CHANNEL, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
    const ctx = await b3.newContext({ ...devices['iPhone 13 Pro'], serviceWorkers: 'block' })
    await ctx.addInitScript((api) => { localStorage.setItem('tq.api', JSON.stringify(api)); localStorage.setItem('tq.seenLanding', 'true'); localStorage.setItem('tq.throwOnScreen', 'true') }, OFFLINE_API)
    const p = await ctx.newPage()
    const errors = []; p.on('pageerror', (e) => errors.push(e.message))
    await p.goto(`http://127.0.0.1:${PORT}/#/quest`)
    await p.click('.stop-btn[aria-label^="Quest 1:"]'); await p.click('.sheet button.primary:has-text("Play")'); await p.waitForSelector('svg.board')
    await dismissTips(p)
    await p.click('.action-bar .act:has-text("Javelin")')
    await p.locator('.token.target').first().click()
    await p.waitForSelector('canvas', { timeout: 15000 }).catch(() => {})
    ok(await p.locator('canvas').count() > 0, '3D: the dice are thrown on screen')
    const logged = await p.waitForFunction(() => /Javelin/.test(document.querySelector('.board-log li')?.textContent || ''), null, { timeout: 30000 }).then(() => true).catch(() => false)
    ok(logged, '3D: the attack lands in the log with the thrown faces')
    await shot(p, 'phone-6-3d')
    ok(errors.length === 0, `3D: no page errors ${errors.join(' | ')}`)
    await b3.close()
  }
  await b.close(); server.close()
  console.log(results.join(' · '))
  console.log(failed ? `${failed} failed` : 'quest: all passed')
  process.exit(failed ? 1 : 0)
})()
