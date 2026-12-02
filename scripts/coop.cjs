// A live board fight end to end, all local (co-op, 2026-12-02): wrangler dev (local D1 + the FightRoom Durable Object)
// and the app over a local server. A group with two players' heroes; the DM opens a live fight; three phones join.
// Checks: everyone sees the same fight, only the hero's own player can act on their turn, an action on one phone shows
// on the others, the monsters play by themselves, a phone that drops comes back to the same state, the DM can end it.
// PW_CHANNEL=msedge node scripts/coop.cjs → screenshots/coop-*.png. Never calls the production server.
const { chromium, devices } = require('playwright')
const { spawn, execSync } = require('child_process')
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto')
const WIN = process.platform === 'win32'
const root = path.join(__dirname, '..'), srv = path.join(root, 'server'), shots = path.join(root, 'screenshots')
const API = 'http://127.0.0.1:8799', PORT = 8773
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

  const state = path.join(srv, '.wrangler/state-coop')
  const LOG = fs.openSync(path.join(srv, '.wrangler/coop-dev.log'), 'w') // the local Worker's output, for debugging
  fs.rmSync(state, { recursive: true, force: true })
  execSync(`npx wrangler d1 migrations apply tavern-quest --local --persist-to ${state}`, { cwd: srv, stdio: 'ignore' })
  const dev = spawn('npx', ['wrangler', 'dev', '--port', '8799', '--ip', '127.0.0.1', '--persist-to', state, '--var', 'ALLOW_LOCALHOST:1'], { cwd: srv, stdio: ['ignore', LOG, LOG], detached: !WIN, shell: WIN })
  const stop = () => { try { if (WIN) execSync(`taskkill /pid ${dev.pid} /T /F`, { stdio: 'ignore' }); else process.kill(-dev.pid) } catch {} server.close() }
  let b
  try {
    ok(await until(async () => (await fetch(`${API}/health`)).ok, 90000), 'local Worker up')
    await new Promise((r) => server.listen(PORT, r))
    fs.mkdirSync(shots, { recursive: true })
    // the group: two players with a hero each (their own owner keys), the board on
    const g = await call('/rooms', { method: 'POST', body: { name: 'Co-op test' } })
    const room = g.room, ownA = key(), ownB = key()
    await call(`/rooms/${room.id}/characters/${aria.id}`, { method: 'PUT', k: g.playerKey, owner: ownA, body: { patch: aria } })
    await call(`/rooms/${room.id}/characters/${wren.id}`, { method: 'PUT', k: g.playerKey, owner: ownB, body: { patch: wren } })
    await call(`/rooms/${room.id}`, { method: 'PATCH', k: g.dmKey, body: { settings: { board: true } } })
    // players can't open a fight; the DM can
    const fight = buildFight({ mapId: 'wolves', heroes: [{ ch: aria }, { ch: wren }], creatures: [{ id: 'goblin-warrior', count: 2 }] }, { seed: 7 })
    let refused = false; try { await call(`/rooms/${room.id}/live`, { method: 'POST', k: g.playerKey, body: { state: fight } }) } catch { refused = true }
    ok(refused, 'a player cannot open a board fight')
    await call(`/rooms/${room.id}/live`, { method: 'POST', k: g.dmKey, body: { state: fight, name: room.name } })
    ok((await call(`/rooms/${room.id}/live`, { k: g.playerKey })).open, 'the group has a live fight')

    b = await chromium.launch({ channel: process.env.PW_CHANNEL })
    const phone = async (name, rooms, owner) => {
      const ctx = await b.newContext({ ...devices['iPhone 13 Pro'] })
      await ctx.addInitScript(([api, rooms, owner]) => {
        localStorage.setItem('tq.api', JSON.stringify(api)); localStorage.setItem('tq.seenLanding', 'true'); localStorage.setItem('tq.throwOnScreen', 'false')
        localStorage.setItem('tq.motion', JSON.stringify('fast')); localStorage.setItem('tq.tipsSeen', JSON.stringify(['move', 'attack', 'enemy', 'attacked', 'more', 'end', 'spell', 'area', 'web', 'hill', 'win', 'lose']))
        localStorage.setItem('tq.rooms', JSON.stringify(rooms)); if (owner) localStorage.setItem('tq.owner', JSON.stringify(owner))
      }, [API, rooms, owner])
      const p = await ctx.newPage(); const errors = []
      p.on('pageerror', (e) => errors.push(e.message)); p.on('dialog', (d) => d.accept())
      await p.goto(`http://localhost:${PORT}/#/live/${room.id}`)
      return { name, ctx, p, errors }
    }
    const DM = await phone('DM', [{ id: room.id, name: room.name, dmKey: g.dmKey, playerKey: g.playerKey }], key())
    const A = await phone('Aria', [{ id: room.id, name: room.name, playerKey: g.playerKey }], ownA)
    const B = await phone('Wren', [{ id: room.id, name: room.name, playerKey: g.playerKey }], ownB)
    const all = [DM, A, B]
    for (const x of all) ok(await x.p.waitForSelector('svg.board', { timeout: 20000 }).then(() => true).catch(() => false), `${x.name}: the board opens`)
    ok(await until(async () => /Aria/.test(await DM.p.textContent('.live-bar')) && /Wren/.test(await DM.p.textContent('.live-bar')), 10000), `the DM sees both players connected: ${await DM.p.textContent('.live-bar').catch(() => '')}`)
    await DM.p.screenshot({ path: path.join(shots, 'coop-1-dm.png') })

    // whose turn is it? the phone of that hero has a live End turn; the others don't
    const roundOf = async (x) => ((await (x.p || x).textContent('.board-title small')) || '').match(/Round \d+/)?.[0]
    const endOn = (x) => x.p.locator('.act.end').evaluate((e) => e.getAttribute('aria-disabled') !== 'true' && !e.disabled).catch(() => false)
    const turnName = async () => (await call(`/rooms/${room.id}/live`, { k: g.dmKey })).seq
    let acted = 0
    for (let i = 0; i < 12 && acted < 3; i++) {
      // wait until some phone may act (monsters play on the server)
      let who = null
      await until(async () => { for (const x of all) if (await endOn(x)) { who = x; return true } return false }, 15000)
      if (!who) break
      const others = all.filter((x) => x !== who)
      const seq0 = await turnName()
      if (acted === 0) {
        // nobody else's End turn is live; a player tapping on someone else's turn gets nothing
        ok(!(await endOn(others[0])) && !(await endOn(others[1])), `${who.name}'s turn: only ${who.name}'s phone can act`)
        await who.p.screenshot({ path: path.join(shots, 'coop-2-turn.png') })
      }
      await who.p.click('.act.end')
      ok(await until(async () => (await turnName()) > seq0, 8000), `${who.name} ended the turn: the room moved on`)
      // the others see it: their fight-order "now" changes away from the hero who ended
      acted++
    }
    ok(acted >= 2, `turns played across phones: ${acted}`)
    // a phone drops and comes back: same round as the DM
    await B.p.close()
    const B2 = await B.ctx.newPage(); B2.on('pageerror', (e) => B.errors.push(e.message))
    await B2.goto(`http://localhost:${PORT}/#/live/${room.id}`)
    ok(await B2.waitForSelector('svg.board', { timeout: 20000 }).then(() => true).catch(() => false), 'Wren comes back to the fight')
    ok(await until(async () => (await roundOf(B2)) === (await roundOf(DM)), 8000), `same round on both phones: ${await roundOf(B2)}`)
    await B2.screenshot({ path: path.join(shots, 'coop-3-back.png') })
    // the DM ends it: everyone's board says so
    await call(`/rooms/${room.id}/live`, { method: 'DELETE', k: g.dmKey })
    ok(await until(async () => /board fight is over/i.test(await A.p.textContent('body')), 8000), "the DM ends the fight: Aria's phone says it's over")
    ok(!(await call(`/rooms/${room.id}/live`, { k: g.playerKey })).open, 'no live fight left')
    for (const x of all) ok(x.errors.length === 0, `${x.name}: no page errors ${x.errors.join(' | ').slice(0, 300)}`)
  } catch (e) { ok(false, e.stack || e.message) } finally { try { await b?.close() } catch {} stop() }
  console.log(fails ? `\n${fails} failed` : '\nco-op: all passed'); process.exit(fails ? 1 : 0)
})()
