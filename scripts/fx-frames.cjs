// Frames of one attack on the 2.5D board (no 3D dice), to look at the effects by eye: screenshots/fx-*.png.
// node scripts/fx-frames.cjs  (PW_CHANNEL=msedge on the Windows laptop; serve the folder on 8782 first: node scripts/serve.cjs 8782)
const { chromium, devices } = require('playwright')
const path = require('path')
;(async () => {
  const b = await chromium.launch({ channel: process.env.PW_CHANNEL })
  const ctx = await b.newContext({ ...devices['iPhone 13 Pro'], serviceWorkers: 'block' })
  await ctx.addInitScript(() => { localStorage.setItem('tq.api', '"http://127.0.0.1:9"'); localStorage.setItem('tq.seenLanding', 'true'); localStorage.setItem('tq.throwOnScreen', 'false'); localStorage.setItem('tq.quest', JSON.stringify({ wolves: 1, goblins: 1 })) })
  const p = await ctx.newPage()
  await p.goto('http://127.0.0.1:8782/#/quest')
  const q = process.argv[2] || '1'
  await p.click(`.stop-btn[aria-label^="Quest ${q}:"]`); await p.click('.sheet button.primary:has-text("Play")'); await p.waitForSelector('svg.board')
  for (let i = 0; i < 6 && await p.isVisible('.tip-inline button'); i++) await p.click('.tip-inline button')
  const board = p.locator('.board-wrap')
  const weapon = process.argv[3] || 'Javelin'
  await p.click(`.action-bar .act:has(span:text-is("${weapon}"))`)
  await p.waitForTimeout(100)
  await p.locator('.token.target').first().click()
  for (let i = 0; i < 8; i++) { await board.screenshot({ path: path.join(__dirname, `../screenshots/fx-${q}-${i}.png`) }); await p.waitForTimeout(110) }
  await b.close()
})()
