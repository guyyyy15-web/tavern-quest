// Deploys the site (static files only) to the Worker "tavern-quest" (Cloudflare Workers static assets):
// https://tavern-quest.guyyyy15-web.workers.dev. Ask Guy first; log it in ../../logs/deploy-log.md.
// Copies only the files the page needs into a temp folder and runs wrangler from an EMPTY folder, so no
// wrangler.toml is picked up (running from server/ once deployed the server code under this name by mistake).
import { mkdtempSync, mkdirSync, cpSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
const SITE = ['index.html', 'style.css', 'app.js', 'dice3d.js', 'sw.js', 'manifest.webmanifest', 'join.html', 'dm.html', 'initiative.html', 'ogl.html', 'bestiary.json', 'og.png', 'og-dm.png', 'og-init.png', 'og-join.png', 'icons', 'landing', 'sounds']
const out = mkdtempSync(join(tmpdir(), 'tq-site-')), empty = mkdtempSync(join(tmpdir(), 'tq-wr-'))
for (const f of SITE) cpSync(f, join(out, f), { recursive: true })
console.log(`site: ${readdirSync(out).length} entries in ${out}`)
const wrangler = join(process.cwd(), 'server', 'node_modules', '.bin', process.platform === 'win32' ? 'wrangler.cmd' : 'wrangler')
execFileSync(wrangler, ['deploy', '--name', 'tavern-quest', '--assets', out, '--compatibility-date', '2025-11-01'], { cwd: empty, stdio: 'inherit', shell: process.platform === 'win32' })
