// Idle live rooms close by themselves (2026-12-02, Guy: no sockets running for nothing), all local with short times
// (wrangler dev --var LIVE_IDLE_MS:5000 LIVE_OVER_MS:3000): a fight nobody plays closes, a phone that only pings
// doesn't keep it open, a phone that plays does. node scripts/live-idle.cjs. Never calls the production server.
const { chromium, devices } = require('playwright')
const { spawn, execSync } = require('child_process')
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto')
const WIN = process.platform === 'win32'
const root = path.join(__dirname, '..'), srv = path.join(root, 'server'), shots = path.join(root, 'screenshots')
const API = 'http://127.0.0.1:8796', PORT = 8775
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

  const state = path.join(srv, '.wrangler/state-idle')
  const LOG = fs.openSync(path.join(srv, '.wrangler/idle-dev.log'), 'w') // the local Worker's output, for debugging
  fs.rmSync(state, { recursive: true, force: true })
  execSync(`npx wrangler d1 migrations apply tavern-quest --local --persist-to ${state}`, { cwd: srv, stdio: 'ignore' })
  const dev = spawn('npx', ['wrangler', 'dev', '--port', '8796', '--ip', '127.0.0.1', '--persist-to', state, '--var', 'ALLOW_LOCALHOST:1', '--var', 'LIVE_IDLE_MS:5000', '--var', 'LIVE_OVER_MS:3000'], { cwd: srv, stdio: ['ignore', LOG, LOG], detached: !WIN, shell: WIN })
  const stop = () => { try { if (WIN) execSync(`taskkill /pid ${dev.pid} /T /F`, { stdio: 'ignore' }); else process.kill(-dev.pid) } catch {} server.close() }
  let b
  try {
    ok(await until(async () => (await fetch(`${API}/health`)).ok, 90000), 'local Worker up')
    await new Promise((r) => server.listen(PORT, r))
    fs.mkdirSync(shots, { recursive: true })
    const g = await call('/rooms', { method: 'POST', body: { name: 'Thursday table' } })
    const room = g.room, ownA = key()
    await call(`/rooms/${room.id}/characters/${aria.id}`, { method: 'PUT', k: g.playerKey, owner: ownA, body: { patch: aria } })
    const { buildFight } = await import('../src/forge-core.js')
    const fight = () => buildFight({ mapId: 'map:clearing', heroes: [{ ch: aria }], creatures: [{ id: 'goblin-warrior', count: 1 }] }, { seed: 4 })
    const status = () => call(`/rooms/${room.id}/live`, { k: g.playerKey })
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    const connect = async () => {
      const { ticket } = await call(`/rooms/${room.id}/live/ticket`, { method: 'POST', k: g.playerKey, owner: ownA })
      const ws = new WebSocket(`${API.replace('http', 'ws')}/rooms/${room.id}/live/ws?t=${ticket}`)
      const got = []; let closed = null
      ws.onmessage = (e) => got.push(JSON.parse(e.data)); ws.onclose = (e) => { closed = e.code }
      await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
      return { ws, got, closed: () => closed }
    }
    // 1. a fight nobody plays: closed after the idle time, its storage gone, the Initiative fight's board flag dropped
    await call(`/rooms/${room.id}/encounter`, { method: 'PUT', k: g.dmKey, body: { data: { combatants: [], active: true, live: true }, rev: 0 } })
    ok((await call(`/rooms/${room.id}/encounter`, { k: g.dmKey })).data.live === true, 'the Initiative fight says it is on the board')
    await call(`/rooms/${room.id}/live`, { method: 'POST', k: g.dmKey, body: { state: fight(), dmCreatures: false } })
    ok((await status()).open, 'a fight is on')
    await sleep(9000)
    ok(!(await status()).open, 'nobody played for the idle time: the room closed by itself')
    ok(!(await call(`/rooms/${room.id}/encounter`, { k: g.dmKey })).data.live, 'and the Initiative fight no longer points at it')
    // 2. a phone that only pings (an open tab) doesn't keep it open; it's told why and disconnected
    await call(`/rooms/${room.id}/live`, { method: 'POST', k: g.dmKey, body: { state: fight(), dmCreatures: false } })
    const a = await connect()
    a.ws.send('{"t":"hello"}')
    const pinger = setInterval(() => { try { a.ws.send('{"t":"ping"}') } catch {} }, 1000)
    await sleep(2500)
    ok(a.got.some((m) => m.t === 'pong'), 'pings are answered')
    await sleep(7000)
    clearInterval(pinger)
    ok(!(await status()).open, 'only pings: still closed when idle')
    ok(a.got.some((m) => m.t === 'closed' && m.why === 'idle') && a.closed() === 4001, `the phone was told (idle) and disconnected: ${a.closed()}`)
    // 3. a phone that plays keeps it open
    await call(`/rooms/${room.id}/live`, { method: 'POST', k: g.dmKey, body: { state: fight(), dmCreatures: false } })
    const b2 = await connect()
    b2.ws.send('{"t":"hello"}')
    for (let i = 0; i < 4; i++) { await sleep(2000); b2.ws.send(JSON.stringify({ t: 'prefs', react: { oa: 'always' } })) }
    ok((await status()).open, 'a phone sending messages keeps the room open (8 s > 5 s idle time)')
    b2.ws.close()
    await sleep(9000)
    ok(!(await status()).open, 'then idle again: closed')
    // 4. the DM plays the creatures (the default) but isn't connected: the fight doesn't freeze, the computer plays them
    await call(`/rooms/${room.id}/live`, { method: 'POST', k: g.dmKey, body: { state: fight() } })
    const c = await connect()
    c.ws.send('{"t":"hello"}')
    await sleep(1500)
    for (let i = 0; i < 3; i++) { c.ws.send(JSON.stringify({ t: 'intent', intent: { t: 'end' } })); await sleep(1000) }
    const goblinActed = c.got.some((m) => m.t === 'events' && m.events.some((e) => e.t === 'turn' && /goblin/.test(e.id)))
    const backToAria = c.got.filter((m) => m.t === 'events' && m.events.some((e) => e.t === 'turn' && e.id === 'hero')).length
    ok(goblinActed && backToAria >= 1, `no DM connected: the goblin's turns are played (${goblinActed}, Aria's turns again: ${backToAria})`)
    c.ws.close()
    await call(`/rooms/${room.id}/live`, { method: 'DELETE', k: g.dmKey })
  } catch (e) { ok(false, e.stack || e.message) } finally { stop() }
  console.log(fails ? `\n${fails} failed` : '\nlive idle: all passed'); process.exit(fails ? 1 : 0)
})()
