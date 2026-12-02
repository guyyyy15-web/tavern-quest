// Finding a live board fight (2026-12-02, Guy: "as a player I don't see how to join the DM's map"), all local: a DM starts
// one from the table card on the home screen, the player sees Join on the table card and on the sheet, joins, and the
// DM's fight builder can send a saved fight live. PW_CHANNEL=msedge node scripts/live-entry.cjs → screenshots/entry-*.png
const { chromium, devices } = require('playwright')
const { spawn, execSync } = require('child_process')
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto')
const WIN = process.platform === 'win32'
const root = path.join(__dirname, '..'), srv = path.join(root, 'server'), shots = path.join(root, 'screenshots')
const API = 'http://127.0.0.1:8797', PORT = 8774
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.json': 'application/json', '.jpg': 'image/jpeg', '.wav': 'audio/wav' }
const server = http.createServer((req, res) => {
  const f = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'))
  if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); return res.end() }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res)
})
let fails = 0
const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++ }
const until = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true } catch {} await new Promise((r) => setTimeout(r, 300)) } return false }
const key = () => crypto.randomBytes(24).toString('base64url')
const call = async (p, { method = 'GET', k, owner, body } = {}) => {
  const r = await fetch(API + p, { method, headers: { ...(k ? { Authorization: `Bearer ${k}` } : {}), ...(owner ? { 'X-Owner': owner } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${j.error}`); return j
}

;(async () => {
  const { newCharacter, derive } = await import('../src/engine/engine.js')
  const { buildFight } = await import('../src/forge-core.js')
  const hero = (name, o) => { const c = { ...newCharacter(), id: `c${crypto.randomBytes(5).toString('hex')}`, name, speciesId: 'human', ...o }; c.state.hp = derive(c).hp.value; return c }
  const aria = hero('Aria', { classId: 'fighter', level: 3, backgroundId: 'soldier', scores: { STR: 16, DEX: 12, CON: 14, INT: 10, WIS: 12, CHA: 8 } })
  const wren = hero('Wren', { classId: 'rogue', level: 3, backgroundId: 'criminal', scores: { STR: 10, DEX: 16, CON: 14, INT: 12, WIS: 12, CHA: 10 } })

  const state = path.join(srv, '.wrangler/state-entry')
  const LOG = fs.openSync(path.join(srv, '.wrangler/entry-dev.log'), 'w') // the local Worker's output, for debugging
  fs.rmSync(state, { recursive: true, force: true })
  execSync(`npx wrangler d1 migrations apply tavern-quest --local --persist-to ${state}`, { cwd: srv, stdio: 'ignore' })
  const dev = spawn('npx', ['wrangler', 'dev', '--port', '8797', '--ip', '127.0.0.1', '--persist-to', state, '--var', 'ALLOW_LOCALHOST:1'], { cwd: srv, stdio: ['ignore', LOG, LOG], detached: !WIN, shell: WIN })
  const stop = () => { try { if (WIN) execSync(`taskkill /pid ${dev.pid} /T /F`, { stdio: 'ignore' }); else process.kill(-dev.pid) } catch {} server.close() }
  let b
  try {
    ok(await until(async () => (await fetch(`${API}/health`)).ok, 90000), 'local Worker up')
    await new Promise((r) => server.listen(PORT, r))
    fs.mkdirSync(shots, { recursive: true })
    const g = await call('/rooms', { method: 'POST', body: { name: 'Thursday table' } })
    const room = g.room, ownA = key()
    await call(`/rooms/${room.id}/characters/${aria.id}`, { method: 'PUT', k: g.playerKey, owner: ownA, body: { patch: aria } })
    await call(`/rooms/${room.id}/characters/${wren.id}`, { method: 'PUT', k: g.playerKey, owner: key(), body: { patch: wren } })
    b = await chromium.launch({ channel: process.env.PW_CHANNEL })
    const phone = async (name, rooms, owner) => {
      const ctx = await b.newContext({ ...devices['iPhone 13 Pro'] })
      await ctx.addInitScript(([api, rooms, owner]) => {
        localStorage.setItem('tq.api', JSON.stringify(api)); localStorage.setItem('tq.seenLanding', 'true'); localStorage.setItem('tq.throwOnScreen', 'false'); localStorage.setItem('tq.motion', JSON.stringify('fast'))
        localStorage.setItem('tq.tipsSeen', JSON.stringify(['move', 'attack', 'enemy', 'attacked', 'more', 'end', 'spell', 'area', 'web', 'hill', 'win', 'lose']))
        localStorage.setItem('tq.rooms', JSON.stringify(rooms)); localStorage.setItem('tq.owner', JSON.stringify(owner))
        localStorage.setItem('tq.fights', JSON.stringify([{ id: 'f1', name: 'Wolves at dusk', mapId: 'wolves', heroes: [], creatures: [{ id: 'wolf', count: 2 }] }]))
      }, [API, rooms, owner])
      const p = await ctx.newPage(); const errors = []
      p.on('pageerror', (e) => errors.push(e.message)); p.on('dialog', (d) => d.accept())
      return { name, ctx, p, errors }
    }
    const DM = await phone('DM', [{ id: room.id, name: room.name, dmKey: g.dmKey, playerKey: g.playerKey }], key())
    const A = await phone('Aria', [{ id: room.id, name: room.name, playerKey: g.playerKey }], ownA)
    await A.p.goto(`http://localhost:${PORT}/#/restore/${ownA}`); await A.p.waitForSelector('.char-card:has-text("Aria")', { timeout: 15000 })
    await DM.p.goto(`http://localhost:${PORT}/`); await DM.p.waitForSelector('.room')
    await A.p.screenshot({ path: path.join(shots, 'entry-1-player-home.png'), fullPage: true })
    ok(!(await A.p.isVisible('.live-join')) && !(await A.p.isVisible('.live-start')), 'player, no fight yet: no Join, no Start')
    ok(await DM.p.isVisible('.room .live-start'), 'DM: "Start a board fight" on the table card')
    await DM.p.screenshot({ path: path.join(shots, 'entry-2-dm-home.png'), fullPage: true })
    // the DM starts one from the card: a saved fight
    await DM.p.click('.room .live-start'); await DM.p.waitForSelector('.sheet:has-text("Board fight")')
    await DM.p.screenshot({ path: path.join(shots, 'entry-3-dm-start.png') })
    await DM.p.click('.sheet button:has-text("Wolves at dusk")')
    ok(await DM.p.waitForSelector('svg.board', { timeout: 20000 }).then(() => true).catch(() => false), 'DM: the board opens')
    ok(await until(async () => /Live/.test(await DM.p.textContent('.live-bar')), 10000), 'DM: live')
    // the player: Join on the table card (the home screen checks every 15 s; a reload is immediate) and on the sheet
    await A.p.reload(); await A.p.waitForSelector('.room')
    ok(await until(() => A.p.isVisible('.room .live-join'), 20000), 'player: Join on the table card')
    await A.p.screenshot({ path: path.join(shots, 'entry-4-player-join.png'), fullPage: true })
    await A.p.click('.char-card:has-text("Aria")')
    ok(await until(() => A.p.isVisible('.live-join'), 20000), 'player: Join on the sheet too')
    await A.p.screenshot({ path: path.join(shots, 'entry-5-player-sheet.png') })
    await A.p.click('.live-join')
    ok(await A.p.waitForSelector('svg.board', { timeout: 20000 }).then(() => true).catch(() => false), 'player: on the board')
    ok(await until(async () => /Aria/.test(await DM.p.textContent('.live-bar')), 10000), 'the DM sees Aria connected')
    await A.p.screenshot({ path: path.join(shots, 'entry-6-player-board.png') })
    // the DM's fight builder: Live with a table
    await call(`/rooms/${room.id}/live`, { method: 'DELETE', k: g.dmKey })
    await DM.p.goto(`http://localhost:${PORT}/#/forge`); await DM.p.waitForSelector('.forge')
    await DM.p.screenshot({ path: path.join(shots, 'entry-7-forge.png') })
    await DM.p.click('button[aria-label="Play Wolves at dusk live with a table"]'); await DM.p.waitForSelector('.sheet:has-text("live with a table")')
    await DM.p.click('.sheet .opt-list button:has-text("Thursday table")')
    ok(await DM.p.waitForSelector('svg.board', { timeout: 20000 }).then(() => true).catch(() => false), 'builder → live with the table')
    ok((await call(`/rooms/${room.id}/live`, { k: g.playerKey })).open, 'the table has a live fight')
    await call(`/rooms/${room.id}/live`, { method: 'DELETE', k: g.dmKey })
    for (const x of [DM, A]) ok(x.errors.length === 0, `${x.name}: no page errors ${x.errors.join(' | ').slice(0, 300)}`)
  } catch (e) { ok(false, e.stack || e.message) } finally { try { await b?.close() } catch {} stop() }
  console.log(fails ? `\n${fails} failed` : '\nlive entry: all passed'); process.exit(fails ? 1 : 0)
})()
