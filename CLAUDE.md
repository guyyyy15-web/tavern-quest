# Tavern Quest: rules for Claude sessions

Tavern Quest: a web app (phone first, desktop too) where Guy's D&D group plays together on a game board when they can't meet in person. Private use for one group of friends. Answer Guy in Hebrew; UI copy in English, short.
Started 2026-11-30 as a copy of Tavern Table (`guyyyy15-web/party-sheets` at `a7267c8`). The plan: https://claude.ai/artifact/LFY85YgoaKYp7CA5xjzEBa
Local-first: the copy in `Desktop/Claude-Workspace/projects/tavern-quest` is the source of truth; touch servers only to deploy, and ask Guy first.

## Repos
- This repo (`tavern-quest`) is the new project.
- `guyyyy15-web/party-sheets` ("Tavern Table") is the app we copied from. Never change it, except one tag `v1` on its `main`, after Guy says yes.

## Content and copyright (Guy's decisions, settled, do not reopen)
- Rules and creatures: SRD 5.2 (CC BY 4.0) and the open creature books already in party-sheets (bestiary.json, OGL 1.0a, credits in ogl.html).
- Guy decided (2026-11-23) to use the 2024 Player's Handbook subclasses, feats and backgrounds as mechanics in our own words (`source: 'PHB 2024'`), plus his table's homebrew. Keep that.
- Art and sound: Kenney (CC0), game-icons.net (CC BY 3.0, credited), Web Audio tones made in code.
- The DM's own creatures and uploaded maps are private data for his table.
- Never paste text, art or maps from official non-SRD books. If a request touches that, offer the open alternative and keep working; don't stop the project over it.

## Decisions
- Separate everything: new repo, new link (Cloudflare Pages project `tavern-quest`, GitHub integration, like `hechatzer`), new Worker `tavern-quest-sync`, new D1 `tavern-quest`, storage keys `tq.*`, IndexedDB `tavern-quest`. Never touch other Workers, D1 or R2 on the account (party-sheets-sync, nekamot-sync, chatzer-sync…). Never add a wrangler.json at the repo root.
- Kept from Tavern Table on purpose: backup kind `party-sheets-backup` (a hero moves between the apps) and the account crypto salts in `src/ui/account.js` (open question: shared accounts).
- Same stack as party-sheets: React + esbuild (`npm run build`), committed bundle, service worker, Cloudflare Worker + D1.
- New pure modules with node tests: `board-core.js` (square and hex grids, Red Blob Games axial coordinates, distance, A* path, movement range, line of sight, difficult terrain) and `rules-core.js` (a turn as events → new state; the same code on the phone and on the server; seeded RNG for replay).
- Board drawn in SVG inside React. PixiJS only later, if big maps need it.
- Real time (phase 3): one Durable Object per table (SQLite, WebSocket Hibernation). The client sends intents; the room checks them with rules-core and broadcasts; reconnect replays the events missed.
- Monsters in solo and co-op: simple AI (go to the nearest hero, attack, flee at 25% if an animal).

## Phases
0. Copy and rename (done 2026-12-01: tag v1, repo, D1 + Worker live). Left: Cloudflare Pages project (Guy, dashboard).
1. First solo challenge: a level 1 fighter against 2 wolves on a 10×10 square board. board-core and rules-core with tests; wolf AI (Pack Tactics from the SRD); board screen on the phone (select, path, action bar, the existing 3D dice, damage numbers); a short tutorial; win, lose, retry; a browser test that plays it to the end on a phone and a desktop.

## Quests (phase 1, built 2026-12-01)
- `src/board-core.js` (pure, tests/board.test.mjs): square + hex (odd-r rows ↔ axial), distance (square: diagonal = 5 ft), `reachable` (Dijkstra; foes block, friends can be crossed), `path` (A*), `line`/`lineOfSight` (walls only), `center` for drawing.
- `src/rules-core.js` (pure, tests/rules.test.mjs): `newFight` (seeded initiative, `heroesFirst` for lessons), `apply(state, intent)` → { state, events }; intents move / dash / attack / heal / end. Seeded mulberry32 in `state.rng`; `faces` in an intent = dice thrown on screen (solo). Melee reach, ranged normal/long (long or a foe next to you = disadvantage), line of sight, Pack Tactics (TRAITS map), crit doubles dice, nat 1 misses, a hurt beast (≤ 25%) flees and leaves at the edge. `heroUnit` takes the numbers from `derive()` (AC, HP, speed, attacks, self-heals like Second Wind); `monsterUnit` from monsters.js.
- `src/monster-ai.js`: `nextIntent` (flee / heal when ≤ half / attack the most hurt in reach / walk to the nearest square next to a hero), `playMonsterTurn`. Tests also use it to play the hero.
- `src/challenges.js`: quest data (board, tips, stars) + `startChallenge`. Quest 1 "Two wolves in the woods": Bryn (fighter 1, Defense, chain mail + shield, longsword, javelins), a one-wolf nook at A10. Balance (500 seeds, bot hero): 72% wins, 81% using the nook.
- UI `src/ui/quest.jsx` (`#/quest`, Home "Quests" button): SVG board, tap twice to walk (path preview), attack → red-ringed targets, 3D dice (`attackPlan` → d20s, `d20Outcome`, `damageSides`), floating numbers, log in words, tips queue, Victory/Defeated + stars (`tq.quest`), bring your own hero.
- Tests: `npm run quest` (plays quest 1 to the end on iPhone 13 Pro and desktop, + one 3D throw); a11y scans the list and the board.

## Quests, phase 2 (built 2026-12-01 overnight; Guy gave full creative direction)
- Rules added in rules-core: opportunity attacks (leaving reach; one reaction a round), Disengage (action, or bonus with Cunning Action / Nimble Escape), half cover +2 AC from `cover` squares (logs; not when the log is next to the attacker), `water` (blocks feet, not sight), advantage and disadvantage cancel, Sneak Attack (`sneakApplies`: once a turn, finesse/ranged, advantage or a friend next to the target), thrown weapons run out (5), spells `BOARD_SPELLS` (Sacred Flame save, Guiding Bolt attack + `marked`, Healing Word / Cure Wounds incl. bringing a fallen hero up, Bless with concentration; slots from `slot-1`), concentration CON save on damage, `fell` flag. Each roll takes only its own thrown faces (`take`).
- Helpers: `monsterUnit(m, { side: 'hero' })` is played by the AI (`isAI`), fights with the heroes, doesn't count for losing. Monster DEX saves use the creature's init bonus (the data has no scores).
- AI (monster-ai.js): archers (ranged as good as melee) keep distance, Disengage with Nimble Escape, shoot from cover; brawlers don't walk out of reach; heroes' bot (tests) heals the fallen, Blesses, prefers closing to melee over throwing at disadvantage.
- Quests (challenges.js, `parseMap` rows: . T ~ # , =): 2 "Goblin ambush" (Wren, rogue 2 + Biscuit the mastiff vs a goblin archer + 2 minions; stars: win, Biscuit stands, ≤5 rounds), 3 "The bandits' bridge" (Bryn fighter 2 + Mira cleric 2 vs a Tough + 2 bandits across a river; stars: win, nobody fell, ≤8 rounds). Bot balance (300 seeds): 72% / 46% / 94%.
- UI: a journey map (`.journey`, unlock by stars, 2 locked "coming later"), quest card sheet, fight order strip, spells in the action bar (aim self/foe/friend), Disengage/Dash (bonus for the rogue), water/log/planks on the board, Bless ring, Guiding Bolt mark, star rules on the end screen, Next quest.
- `npm run quest` plays all three quests through the screen on phone and desktop. Demo: `node scripts/demo.mjs` → demo/index.html (one file, not committed), published privately as https://claude.ai/artifact/BG5vV7FFeqvC2n8277hpiq.

## How Guy works
- Hebrew answers, short progress notes on long work.
- Ideas: propose a short ranked list and ask before building; build only what he picked.
- Every release: tests and smoke on phones, PR, merge once everything passes, then a live check. Design for the iPhone 13 Pro (390 px).

## Running the tests on the Windows laptop
- Playwright isn't a devDependency: `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm i --no-save playwright`, then run browser scripts with `PW_CHANNEL=msedge` (uses installed Edge, no browser download).
- Known on Windows: smoke "landing: Share gives the link" fails and smoke:rooms stops at the recap image download (Edge has a native share sheet, so it shares instead of downloading).

---

# Inherited from Tavern Table (engine, content and release rules carry over)
Read the names below as renamed: Tavern Table → Tavern Quest, `ps.*` → `tq.*`, `party-sheets` (IndexedDB/D1) → `tavern-quest`, `party-sheets-sync` → `tavern-quest-sync`, GitHub Pages → Cloudflare Pages.


- Edit `src/`, then `npm run build`: `app.js` and `dice3d.js` are committed and must match `src/` (a test checks).
  The build sets `VERSION` in `sw.js` from the files' content. New files the page needs go in `FILES` in `sw.js`.
- Rules are data in `src/content/`, applied by `src/engine/engine.js` (pure, no DOM). A character stores only its
  choices and state; never store a derived number. Every derived number keeps its `sources`.
- Content: the SRD 5.2 (CC-BY-4.0) plus, by Guy's decision (2026-11-23, a private app for his groups), the 2024
  Player's Handbook subclasses, feats and backgrounds (all 16, `src/content/backgrounds.js`) as **mechanics in our own words** (`source: 'PHB 2024'`, shown with a PHB
  tag), and every official expansion subclass (`src/content/ext-subclasses-*.js`, `expansion: true`, tagged with its
  book; older ones follow the 2024 rule: features below level 3 arrive at 3). Never paste book text or flavor text;
  summaries say what it does, with the numbers.
- Homebrew (Guy's table, 2026-11-30): 4 backgrounds from "Plane Themes Backgrounds" (Scientist, Wayfarer Guildmember,
  Horizon Walker, Multiversal Envoy) in `src/content/backgrounds.js`, `source: 'Homebrew: Plane Themes'`, shown with a
  Homebrew tag, open to everyone. New homebrew gets a `Homebrew: …` source and a SHORT entry in `src/ui/common.jsx`.
- Look (release 1 of the plan in the Claude doc "Tavern Table — next update plan", Guy approved 2026-11-25): a tavern
  at night palette, fonts Cinzel (titles) / Atkinson Hyperlegible (text) / JetBrains Mono (numbers) from Google Fonts
  (the service worker keeps them for offline). Names in an adventurous fantasy tone, not high English: the Tavern
  (home), Tables (groups), The Fight (initiative), Your turn, Catch your breath / Sleep it off (rests), Tavern settings
  (this phone's settings). On phones the sheet's tabs sit at the bottom.
- Avatars (`src/engine/avatar.js` pure, `src/content/avatars.js` our layers, UI `src/ui/avatar.jsx`): DiceBear
  "Adventurer" (Lisa Wischofsky, CC BY 4.0, credited on the home page) + our class mark (hat, hood, horns…), species
  marks and the class color. A character stores only `avatar: { seed, hair, hairColor, skin, eyes, mouth, glasses,
  layer }`; with none, the look comes from its id (same on every phone). A photo or emoji (`portrait`) still wins when
  chosen. "Your look" in the wizard's first step and in the character settings. After drawing layers: `node
  scripts/avatars.mjs` → screenshots/avatars.png, check it by eye.
- Living avatar (release 2; `src/engine/avatar-state.js` pure + tests, UI `src/ui/live-avatar.jsx`): the ring is the
  HP (green → gold at half → red at a quarter → grey at 0, death-save pips), badges for concentration, Rage, spells
  on them and conditions; one-time effects with words (−7, +5, Your turn!, Critical!, Bless ends, Level 6!) from
  `avatarEvents(prev, next)`. Only the phone's own sheet (`live`) plays sounds and listens for `tt-fx` (criticals and
  natural 1s from app.jsx roll()). Sounds are Web Audio tones (`src/ui/fx.js`, no files), on by default, with a
  short buzz on Android; Tavern settings turns both off. Reduce motion: no movement, the words stay. The sheet opens
  with the hero strip (avatar, how hurt in a word, concentration/Rage/conditions chips); the avatar also shows in the
  fight order, the runner's list and the DM cards.
- Icons: game-icons.net (CC BY 3.0, credited on the home page). `node scripts/pick-icons.mjs` copies the ones in use
  into `src/content/icons-data.js` (the page carries only those; no CDN). Use `<GameIcon id="w.longsword" />`.
- Saves: IndexedDB `party-sheets` (localStorage fallback). The character shape has `v: 1`; a change to it must read
  older characters too. Backups must keep importing.
- Dice thrown on screen take their result from the physics (`readTop`), never a separate random number.
- A new class or rule needs a sample character in `tests/engine.test.mjs` with numbers checked against the SRD.
- Campaign checks: `tests/campaign.test.mjs` levels one character per class 1→20 against an oracle typed from the
  SRD tables (scores, HP, AC, saves, attacks, slots, resources, rests, fights); `npm run campaign` does a Cleric and a
  Fighter 1→20 through the real Level up sheet with a fight at 5. Run both after any rules change.
- Before pushing: `npm test`, `npm run smoke`, `npm run smoke:rooms` and `npm run a11y` (and `npm run campaign` after rules changes), and look at screenshots/ after UI changes. After a
  release: `node scripts/live.cjs` (the real site, iPhone 13 Pro, SE and an Android Pixel 7; it also checks the bottom
  tabs and a sheet's last button are on screen).
- Level-up UX (`src/engine/levelup.js` `levelDiff` + `headlines`, UI `src/ui/levelup.jsx`): the card after "Become
  level N" and the next-level preview on the sheet both come from `levelDiff`, so they agree; `state.leveledAt` shows a
  "What's new" link for a day. The plan for the next UX steps is the Claude doc "Party Sheets — Level-up UX plan".
- Play style and advice (`src/content/builds.js` 37 paths, `src/engine/advice.js`): after picking a class the player
  answers "How do you want to play?" (`ch.build`, a choice). `recommend` / `recommendAsi` / `recommendSpells` tag up to
  3 options per choice with a reason in real numbers; no path → the class's first path. A path's expansion subclass
  falls back to a core one when the group hasn't allowed expansions.
- Term cards (`src/content/glossary.js` ~118 terms in our own words, `src/engine/explain.js` "For you" lines that call
  `derive()` with the item swapped in, UI `src/ui/glossary.jsx`): ⓘ on armor and conditions, weapon properties as
  links, "What it is" in the how-it's-made sheets, a searchable Rules glossary (📖 on the sheet, Table settings).
- Landing page (`src/ui/landing.jsx`, release 3): a first visit with no characters and no account sees it: the 12
  class avatars, Start / Sign in, "Try a turn" (a demo rogue against a goblin with the real engine and dice, nothing
  saved), 5 points, 8 screens with a line each (`landing/*.jpg`), Share, credits. Shown once (`ps.seenLanding`), never
  on invite, DM or restore links; "About Tavern Table" in Tavern settings reopens it. The screens come from the test
  runs: `npm run smoke` and `npm run smoke:rooms`, then `node scripts/shots.cjs` (re-run after UI changes). Link
  previews: `node scripts/og.cjs` (with avatars) and the og: tags in the .html pages. Test scripts set
  `ps.seenLanding` except smoke, which checks the landing page.
- Print / PDF (release 3; `src/engine/print.js` pure + tests/print.test.mjs, UI `src/ui/print.jsx`): from the
  character settings, a paper sheet in our own design (no official frames or logo), A4 or Letter: page 1 numbers,
  skills, attacks, resources with tick circles; page 2 features, gear, notes; page 3 spells with slot circles. All
  numbers from derive(). smoke prints a real PDF and counts its pages.
- Feat spells (`src/content/feat-spells.js`, `featSpellsOf` in `src/engine/spells.js`): Magic Initiate, Fey/Shadow
  Touched, Ritual Caster, Telepathic, Telekinetic pick real spells (choices of kind `spell`; options read the feature's
  own picks via `c.own(key)`, a background's `featChoice` fixes Magic Initiate's list). `d.featSpells` carry their own
  ability, DC, attack and free-cast resource; the Spells tab shows them under "From feats" (also for non-casters).
- Changing scores and skills after the hero is made (Guy, 2026-11-30; `src/ui/edit-stats.jsx`): ✎ Change on the Checks
  tab (and "Change scores" in an ability's math sheet). Stored as choices: base `ch.scores`, `ch.scoreBonus` { STR: n }
  (shown as "Your change", total 1–30) and `ch.skillEdits` { id: 'none' | 'prof' | 'expertise' }, which win over class,
  background and feats in `derive()` (an added skill's source is "Added by you"). "Undo my changes" clears skillEdits.
- Advantage is tracked per character (`state.edge`: + advantage, − disadvantage, the sheet's tracker). While it isn't
  0, every d20 roll first asks whether it applies (app.jsx `askEdge`); there is no global Advantage switch.
- "Start my turn" (`src/ui/turn.jsx`): move → pick an attack or cantrip → roll to hit → Hit/Miss (crit/NAT 1 handled)
  → damage → next attack (Extra Attack) → bonus action → done. Same roll() as the sheet. 3D dice are on by default
  wherever WebGL works (Reduce motion doesn't turn them off; the tray can).
- **The turn** (`src/ui/turnstate.js`, pure + tests/turn.test.mjs; `TurnBar` on My Turn and Spells): `state.turn` =
  { action, bonus, reaction, slot, moved, dash, spent }. New turn when the fight reaches you, on "Start my turn", or
  "New turn". Casting takes its part of the turn by casting time (`timeKind`) and, with a slot, the turn's one slot
  (2024: one spell slot a turn; cantrips and feat free casts don't count); features take theirs by `kind`; the turn
  guide's attack takes the action (Extra Attack inside it); Action Surge gives the action back. Using something already
  used asks first (`allowed`, confirm: the DM may allow it). One damage/healing roll per casting, then "who gets it"
  (`Deliver`: heal yourself at once, others/enemies as claims). After a slot spell, features with `onCast` are offered
  (`AfterCast`: Glamour's Beguiling Magic after Enchantment/Illusion, paid with its use or `alt` Bardic Inspiration,
  the condition sent as a claim). Claims carry `heal` / `condition`; those never apply automatically.
  Once-per-turn features (`perTurn`: set by the content, else read from "once per turn" in the summary) lock in
  `turn.once` until the next turn. Damage while concentrating rolls the CON save first (`concentrationDC`: 10 or half
  the damage, ≤ 30) and ends the spell on a fail; at 0 HP it simply ends.
- **Spells on friends** (`src/engine/buffs.js` pure, `buff` on spells in `src/content/spells.js`, checked against the
  SRD 5.2.1): a buff lives on the target, `state.buffs` [{ id, spell, name, from (caster's char id), fromName, conc,
  effects, note, until, after }]; effects are resolved numbers (`on`: ac, acMin, acBase, speed, hpMax, tempHp, attack,
  save, check, damage, resist), so `derive()` never needs the caster's sheet; every number keeps its source ("Shield of
  Faith (from Mira)"). Dice buffs (Bless, Bane) ride on d20 rolls as `dice` (`rollD20With` in src/dice.js). Casting
  picks targets (`BuffTargets` in spells.jsx): you at once, a party member through `POST /rooms/:id/characters/:t/buffs`
  (only for your own caster, X-Owner; cleaned by `cleanBuff`, ≤ 12 per character, ≤ 4 KB), an enemy as a claim with a
  condition (Bane, Reduce). Concentration ending anywhere (new concentration spell, failed CON save, 0 HP, Rage, long
  rest, End) goes through the sheet's `setState` → `endConcentration`: own buffs go at once, the others queue in
  `state.concEnds` and are DELETEd (`?from=<caster>&conc=1`) with retries. Haste leaves its lethargy (`after`); Shield
  and Parry last `until: 'turn'`; `turnStartPatch` runs at each new turn (Heroism's temp HP). Rage is a buff on yourself.
- **Rules triggers** (`src/content/triggers.js`, applied by `src/engine/riders.js`, tests in tests/rules-audit.test.mjs):
  ON_HIT (offered right after "Hit" in the turn guide: Sneak Attack, Divine Strike, GWM, Hunter's Mark/Hex while
  concentrating, smite spells with `afterHit` and a slot…; cost, bonus action and once-per-turn enforced), ON_HURT (the
  HP sheet's "You were hit": Shield, Uncanny Dodge, Deflect, Parry…), AT_ZERO, ON_CAST, DAMAGE_REDUCTION (Heavy Armor
  Master). Damage taken: reductions → halving → resistance → vulnerability (`finalDamage`). `spellDamage` effects add a
  modifier to a spell's damage (Potent Spellcasting, Empowered Evocation, Agonizing Blast, Elemental Affinity); `adv`
  effects give advantage (Danger Sense, Feral Instinct). A new feature that fires on a hit, when hit or after casting
  gets a line in triggers.js and a test.
- Heights on phones: never size by `vh` alone (it slides under Safari's and Chrome's toolbars): every vh has a `dvh`
  twin after it (tests/layout.test.mjs checks style.css).
- Phones (≤ 599 px): the sheet's top is a sticky app bar (`.char-top`; the tabs stick under it at `--bar-h`, measured
  by a ResizeObserver), tighter spacing, and each attack folds its math/properties/mastery behind ⓘ (`.attack.open`).
  Design for the iPhone 13 Pro (390 px, Guy); live.cjs also checks the SE so nothing breaks there.
- Wizard: the Next button is never `disabled` (`aria-disabled` instead). Whatever a step still needs carries
  `data-need="true"` + `data-key`; Next too early adds `.show-missing` (red outline + "Needed to continue") and scrolls
  there; answering one scrolls to the next open one. Scroll with `scrollToEl` (vertical only).
- Spellcasting: class data in `src/content/casters.js`, spells in `src/content/spells.js` (SRD only, own words),
  the math in `src/engine/spells.js` (`spellcastingOf`, `spellRoll`). A character stores `spells: { cantrips, prepared }`
  and `state.concentration`; slots are resources `slot-N` / `pact-slots` in `state.used`.
- Accuracy: rules were audited against the SRD 5.2 PDF on 2026-11-23. When adding content, check the PDF, not memory.

## Groups (rooms) — server in `server/`

- Cloudflare Worker `party-sheets-sync` (https://party-sheets-sync.guyyyy15-web.workers.dev) + D1 `party-sheets`
  (WEUR). Never touch other Workers/D1/R2 on the account (nekamot-sync, chatzer-sync, squad-journal…).
  Deploy: `cd server && npm run deploy` (remote migrations, then wrangler deploy). Schema changes go in a new
  `server/migrations/NNNN_name.sql`; never edit an applied one.
- Not encrypted (Guy's call): characters are plain JSON. The server keeps only SHA-256 hashes of the invite key,
  the DM key and each phone's owner key. Never log request bodies.
- **Every character is saved on the server** (Guy, 2026-11-23), in a group or not: `PUT/GET/DELETE /me/characters/:id`
  with the owner key (`X-Owner`), `GET /me/characters` to restore. The phone's copy is a cache for offline use. The
  sheet shows Saved / Saving… / Not saved with **Save now**; the home screen warns when something isn't saved.
  The cloud key link `#/restore/<ownerKey>` (Table settings) brings every character back on a new phone; a restored
  character keeps its key in `ch.ownerKey` (local only). Deleting a character deletes it on the server; leaving a
  group (or the admin deleting the group) keeps it saved, with no group. Limit: 50 characters per owner.
- **Accounts** (`src/ui/account.js`, like Chatzer's saved duckling): a vault = { owner key, username, groups with
  their keys, the sign-in methods }, AES-GCM encrypted on the phone. Its id + key come from Face ID (passkey, WebAuthn
  PRF, salt `party-sheets-vault-v1`, rpId = location.hostname) or username + password (PBKDF2 600k on the phone).
  Server: `vaults` (ciphertext + owner_hash) and `usernames` (hash → vault) for unique names; it never sees the
  password or the contents. Signing in sets the owner key, restores the groups and `/me/characters`, and opens the
  latest character. The vault is re-saved when the groups change (`ps-rooms` event). Sign out clears this phone only.
  Passkeys are tied to the host `guyyyy15-web.github.io` (moving domains needs Related Origin Requests).
- Links: `#/join/<room>.<playerKey>` and `#/dm/<room>.<dmKey>`; the app clears them from the address bar.
  One room per character (`ch.roomId`, local only). Players see the party list; the DM sees every full sheet.
- DM quick actions (PATCH) may change only `hp`, `temp`, `conditions`, `inspiration`, `exhaustion`, `deathSaves`.
  Never choices or level.
- Sync (`src/ui/sync.js`, pure parts in `src/sync-core.js`): one request per sync. Send `diff(local, base)` (PUT,
  merged by field; `state` one level deeper) or fetch the server copy. Every 10 s and 0.8 s after a change; the DM
  screen refreshes every 5 s. The same `mergePatch` runs on both sides.
- **Initiative** (`src/encounter-core.js` pure + tested, UI `src/ui/initiative.jsx`, migration 0005): a third link per
  group, `#/init/<room>.<initKey>`, made (or remade) by the DM in Links (`POST /rooms/:id/init-link`, only its hash
  kept). Role `init` sees sheets without gold, items or notes (`privateless`) and may PATCH HP/conditions like the DM.
  One fight per room (`encounters`: JSON + rev; `PUT` with the last seen rev, 409 → re-apply). Players' rolls arrive by
  themselves (`POST …/encounter/initiative`, own character only) from the sheet's fight banner or the Init stat; every
  number can be typed by hand (real dice). Enemies by kind × count, no HP: `dmg` counts damage taken from 0 (healing
  down), the DM says when one falls (`dead`, skipped in the order). Players see the order, enemies' damage and
  conditions. Poll: runner 3 s, players 5 s.
  No enemy AC (Guy, 2026-11-25): each enemy has a look instead, `icon` (one of ENEMY_ICONS), `color` (ENEMY_COLORS) and
  a short `note` everyone sees, set when added and editable later (`setLook`, alone or for its whole kind). Players'
  rows are blue, enemies' red unless colored. A player's order sheet (`PartyOrder`) loads the party's sheets
  (`GET /rooms/:id?sheets=1`, `partySheet`: no notes, gold, item text, gifts or photo) every 5 s while open: HP,
  conditions, concentration → on whom (`state.concTargets`), spells on them; tap a hero for a read-only sheet.
  Attacks in a fight: when the turn reaches a player while their sheet is open, the turn guide opens by itself
  ("Who are you attacking?" → to hit → damage). The damage is POSTed to `…/encounter/claim`: with `enc.auto` it is added
  to the enemy at once, else it waits in `enc.claims` for the runner (✓ with the amount editable, or ✕). Players never
  get the claims list. The runner can take anyone out of the fight (tap their number → Remove).
- **SRD creatures** (Guy, 2026-11-26; `src/content/monsters.js`, 331 from the SRD 5.2, generated by `node scripts/monsters.mjs
  <open5e pages dir>` from Open5e's srd-2024 JSON, CC BY 4.0, then checked against the SRD 5.2.1 PDF: its `FIX` map holds
  the corrections; tests/monsters.test.mjs is the PDF oracle). Each has a picture from game-icons (`icon: 'g.…'`, picked by
  name, else by type; pick-icons.mjs copies them all). Add enemies: a search box (`findCreatures` in bestiary.js) → pick → count, HP
  average or rolled per creature. `npc.monster` (SRD id, a book's `tob2.…` or the table's `my.…`) + `npc.hp`: the runner alone sees HP and the stat block (AC, speed,
  attack buttons that roll to hit and damage, saves with DC/recharge, "Hits <hero>" → claim on that PC); `hideEnemies`
  never sends `hp`. At 0 HP the row asks "fell?" (the DM still decides).
- **The DM's creatures** (Guy, 2026-11-30; `src/ui/creatures.jsx`, `src/creature-core.js` pure + tests/creatures.test.mjs,
  `src/ui/bestiary.js`): "+ Creatures" searches the SRD (in the app), the open books in `bestiary.json` (≈2100, loaded on
  the first search, kept by the service worker; built by `node scripts/books.mjs <dir of Open5e pages per book>`:
  Black Flag SRD CC BY 4.0; Tome of Beasts 1 (2023) and 2, Creature Codex, Monstrous Menagerie under the OGL 1.0a, whose
  text and section 15 are in `ogl.html`; ToB3 left out, Open5e's copy lacks its actions) and the table's own. Not the
  official non-SRD books (Monster Manual etc.): the DM types those into their own creatures. ✎ copies any creature into
  the builder (every number, attacks, special moves with DC, resist, notes, picture; quick changes Elite / Tougher /
  Weaker / Minion via `applyTemplate`). The table's own: D1 `creatures` (migration 0006), `GET/PUT/DELETE
  /rooms/:id/creatures[/my.<id>]`, DM or Initiative link only, `cleanCreature`, ≤ 200 per room, ≤ 6 KB each.
  In a fight: `npc.side: 'ally'` fights with the party (green, players see its HP, its attacks hit enemies, the recap
  counts it as a hero); `npc.pic` is the picture (players' phones need no bestiary); `npc.mods` { ac, hit, dmg } changes
  one creature only ("Adjust this one", `setMods`/`setSide`, applied by `withMods`), never sent to players.
- **Fight log and recap**: `enc.log` (≤ LOG_MAX 300: dmg, heal, fell, hit-pc; crits marked) is written by applyClaim,
  hurt, setDead and the stat block; End fight (`endFight`) keeps the log, `recap(enc)` sums it (most damage, biggest
  hit, healer, tank, crits, who felled what). `src/ui/recap.jsx`: the card on the runner's screen and for players
  (the fight banner says "The fight is over · see the recap" for 6 h), Share → a 1080-wide PNG (navigator.share files,
  else a download; smoke:rooms saves it as screenshots/rooms-9b-recap-image.png).
- The DM deletes a group in Links (`DELETE /rooms/:id`: characters stay saved in no group, the fight goes); others
  can remove it from their phone; a group that answers 404 is forgotten. The wizard's 🗑 deletes a half-made hero.
- **Items** (`src/content/items.js` `cleanItem`/`itemLine`, UI `src/ui/items.jsx`, engine in `derive()`): a character's
  `items` [{ id, name, kind weapon|armor|shield|wondrous|potion|gear, base, bonus 0–3, ac, save, attune, attuned,
  equipped, qty, potion, desc, from dm|custom }]. Equipped weapons join the attacks (+bonus to hit and damage, with a
  source), worn armor/shield set AC (+bonus), wondrous items add AC/saves; an item that needs attunement works only when
  attuned (3 at most). Potions: Drink rolls the SRD healing dice and takes one off. The DM gives items from the DM
  screen (🎁 → `state.gifts`, a DM PATCH key, ≤ 10, ≤ 8 KB); the player's sheet shows each gift: Hold/Wear it, Into my
  bag, or Decline. Players add their own (tagged custom). Gear tab: items first.
- Logo: the d20 from game-icons (`ui.d20`; icons/icon.svg → `node scripts/icons.cjs`; og.png → `node scripts/og.cjs`).
  Links sheet: each link has Copy and Share (share text is a short sentence + the URL).
- Link previews: each kind of link opens through its own page (`join.html`, `dm.html`, `initiative.html`) with its own
  og: title, description and image (`og-join.png`, `og-dm.png`, `og-init.png`; all made by `node scripts/og.cjs`),
  which forwards to `./` + the hash at once (the key after # never reaches a server). Old `#/join/…` links still work.
- Group settings (`rooms.settings`, DM only): `expansions` = subclasses from the expansion books (`expansion: true`,
  tagged with their book). A character in no group follows the phone's Table setting.
- Admin screen (`#/admin`, `src/ui/admin.jsx`, `GET /admin/stats`): the first password set becomes the admin's
  (`settings.admin_hash`, salted SHA-256), then it's locked. To reset: delete that row in D1 `party-sheets`.
  Usage counts writes only (`usage` table: groups made, characters joined, player changes, DM actions), never content.
- Limits: 256 KB per character, 12 per room, 10 new rooms per client per hour, 5000 rooms in total.
- Tests never call production: `smoke`, `a11y` and `live.cjs` point the API at a closed local port (offline); `npm run test:server` (API, local wrangler dev) and `npm run smoke:rooms` (two phones
  and a DM through a local Worker, with axe). The app reads the API address from localStorage `ps.api` (tests only).

## Board look, round 2 (2026-12-01, Guy's notes after playing)
- 2.5D board (`src/ui/board-art.jsx` `makeView`): perspective rows, levels lift the ground (`LIFT`), cliff faces down to lower neighbors and the slab; square and hex (pointy top, odd-r) both drawn. Drawn row by row (cells, then their props); creatures in one layer above, and trees/raised ground nearer than a creature drawn again see-through (`.xray`) so nobody hides.
- Height (board-core): `height` { 'x,y': 1–3 } (each level 5 ft), `stairs`; climbing up costs 5 ft more a level (SRD climbing) unless stairs; down is free; sight: trees block unless an end stands higher, ground higher than both ends blocks; ledge = half cover for the one on top vs attackers below not next to it; logs don't cover against a higher attacker. **High ground (Guy's table rule, 2026-12-01): ranged attacks (and spell attacks) down at a lower target have advantage** (`highGround`, event `high`). Maps: `parseMap(rows, levels)` with S = stairs; `built: true` draws raised squares as a building (stone walls, plank roof, crates).
- Animation queue in Board: `s` is the rules' state, `view` what the board shows; `enqueue(events)` plays each action (walk square by square, lunge, projectile/slash/bite, impact, pops in lanes) before the next; buttons wait (`busy`); the end screen waits for the last blow.
- Pixel sprites (`src/ui/sprites.jsx`, our own art in code): humanoid body dressed per class (12 looks), skin/hair from `avatarLook`, the weapon used in hand, 3 faces by HP (fine/hurt/badly hurt) + fallen; monsters wolf, mastiff, goblins, bandit, tough. `node scripts/sprites.mjs` → screenshots/sprites.png.
- UI: the action bar wraps (no sideways scroll), End turn across the bottom lights up when nothing is left; no legend: tap a square to see what it is (`.terrain-probe`).
- Quests 4 "Goblin hills" (hex, a hill with 2 archers; Bryn + Wren; bot 61%) and 5 "The bandit tower" (a house with a roof, a watchtower, stairs; Bryn + Mira; bot 64%). `QUEST_DEVICE=phone|desktop` runs `npm run quest` for one device (both take > 10 min).

## Training run (2026-12-01, Guy's vision: a solo roguelike for practice)
- `src/run-core.js` (pure, tests/run.test.mjs): a seeded map of 20 stages (2–3 stops each, roads to near stops; fight, elite, event ?, rest/camp, treasure, boss at 20; camps sure at 10 and 19). Guy's rules: the run works on COPIES of the heroes (real sheets never change); if the party falls → back to stage 1 at the starting levels on a new map (`partyFell`, best stage kept).
- Fights built for the party: monster XP budget `budgetFor(level)` (ours, tuned by bots) × stage growth × stop kind, one theme (woods, goblins, bandits, dead, kobolds; bosses ogre / green wyrmling / wight), a generated portrait battle map (square or hex, trees, brambles, logs, a rise with a ramp, always a path).
- Between fights: HP and spent slots/uses carry over; a short rest after a win gives back half max HP; camps (long rest) restore all; potions in the bag (2d4+2). XP ×3 in training runs (`XP_MULT`), SRD thresholds (`XP_AT`); `levelUp` fills open choices with the app's advice (subclass, ASI…).
- Bot balance (`node scripts/run-balance.mjs 16`): average end stage ≈ 14, a few runs won.
- UI `src/ui/run.jsx`: start (ready party / your hero / up to 4 of yours), the parchment map (our ink drawings; scrolls inside its box), party bar (sprite, level, HP, XP), stop sheets, results (XP, level ups), fall and win. Board takes `start` (a ready state) and `run` (end screen: Collect XP).
- Sprites for every run monster (`MONSTERS` in sprites.jsx: beasts, spiders, dragons, goblinoids, kobold, gnoll, harpy, cultists, guards, the dead, ogre); unknown kinds draw as a hooded figure, never a hero.
- Animations (Guy, 2026-12-01): the board and run map play full animations by default even when the phone asks to Reduce motion (`tq.motion` 'full' | 'fast', the ⏩ button on the board; `useMotionClass` puts `motion-full` on <html> so the app-wide reduce rule stands aside). 'fast' skips walking, effects and the dice roll.
- Loot (`rollLoot`, `giveLoot`, `leaveLoot`): fights drop 45%, tough fights and treasure always; rarity by stage (potions; from 4: greater potions, +1 weapon the party carries, +1 shield, Cloak of Protection; from 12: +1 armor, Ring of Protection, superior potions). Items go into the run copy's `ch.items` (worn, attuned) so derive() counts them; a +1 weapon replaces the plain one.
- Sizes (SRD, Guy 2026-12-01): `size` on units (monsterUnit from the creature's size: Tiny/Small/Medium 1, Large 2, Huge 3, Gargantuan 4); `footprint` (square N×N from the top-left square; hex: Large 3 hexes, Huge+ 7), `fits`, reachable/path with `size`; rules use `gap` (closest squares of two bodies) for reach, adjacency, opportunity attacks, spells; sight and cover by the best pair of squares (`sightBetween`, `coverBetween`). Big AI walks to the reachable square that gets it closest. Drawn across their squares (`midOf`, `scaleOf` in quest.jsx). Run maps place big foes first where they fit.
- Class features on the board (heroUnit from derive): Extra Attack (`perAction`, `attacksLeft`), Action Surge (`surge`), Rage (+2/3/4 melee weapon damage, half B/P/S damage), Divine Smite (paladin 2+: ready it, the next melee weapon hit spends the bonus action and a slot: +2d8, +3d8 vs undead/fiends), a monk's bonus Unarmed Strike (`martial`), rangers always have Hunter's Mark; spells added: Eldritch Blast (beams), Ray of Frost (−10 ft), Produce Flame, Shocking Grasp (no reactions), Vicious Mockery (disadvantage), Chromatic Orb, Magic Missile (never misses), Hunter's Mark, Hex; damage cantrips grow at 5/11/17 (`scaleCantrip`). Any spell slot (and pact slots) casts the board's level-1 spells. `damageExpr` is shared by the plan (3D dice) and the strike.
- Run balance after features (20 bot runs): 5 won, average end stage 13.4 (`grow = 0.58 + 0.62 × stage/20`).
- Monster abilities (`src/content/monster-actions.js`, SRD 5.2 checked 2026-12-01 against Open5e srd-2024; saves from the stat blocks): Multiattack (`multi`: count/use or seq; an attack outside it stands alone), extra damage riders, Prone (wolves, mastiff, dire wolf, brown bear's claw; standing costs half speed; adv within 5 ft, dis beyond), charges (boars, minotaur skeleton: 20+ ft moved first, approximated as 20 ft walked this turn), worg's exposing bite (next attack has adv), specter's Life Drain (max HP down for the fight), ghoul's claw (CON DC 10 or Paralyzed until the end of its next turn: no actions, attacks against have adv, hits from 5 ft are crits), breath weapons (15-ft cone via board-core `cone`, Recharge 5–6, one damage roll, half on a save), giant spider's Web (DEX DC 13, Restrained until the web, AC 10 / 5 HP, is torn: `break` action, yourself or a friend next to you), Parry (+2 AC reaction), Undead Fortitude, Bloodied Fury, Rampage (simplified: no half-speed move). Not played yet: harpy's Luring Song, shadow's Strength drain, goblin boss's Redirect Attack, sunlight sensitivity.
- Run balance with monster abilities (20 bot runs): 3 won, average end stage 15.5 (`grow = 0.5 + 0.5 × stage/20`). Quest 4 (hills) fell to 44% bot wins (goblins' advantage damage).
- Area spells (SRD 5.2 checked on Open5e): Burning Hands (15-ft cone), Thunderwave (15-ft cube from you, push 10 ft), Shatter (10-ft sphere, level 2), Fireball (20-ft sphere, level 3), Spirit Guardians (15-ft aura, conc: half speed, WIS save at the end of a foe's turn). Spell slots by level (`slotsBy`, `hasSlot`, `spendSlot`: the lowest slot that fits; no upcasting yet). Aim on the board: tap a square (template + who's caught, friends too), tap again to cast.
- Run: potions in a fight (bonus action, the run's bag goes in as `state.bag`, what's left comes back), 10 events (`EVENTS`), `gainXp` shared by fights and events. Sounds synthesized in fx.js (steps, swings, arrows, hits, misses, spells, fire, thunder, gas, webs, potions); 🔊 on the board.
- Quests 6 "The spider cave" (hex, `theme: 'cave'`: stone floor, rocks, webs = difficult; Bryn/Ilsa/Mira level 3 vs 2 giant spiders + 6 wolf spiders; bot 55%) and 7 "The ogre king" (built hall with a throne at level 2; 4 heroes level 4 vs the Ogre King, goblin boss, goblins, hobgoblins, 2 worgs; bot 75%). Ready wizard `ilsa`; quest heroes take `level` (raised with the run's `levelUp`). A test checks every quest's creatures stand on open squares that fit them.
- Hosting (Guy, 2026-12-01: keep the new app separate from Tavern Table for now): the site is the Worker `tavern-quest` with static assets only (`npm run deploy:site`, runs wrangler from an empty folder), at https://tavern-quest.guyyyy15-web.workers.dev; the server stays `tavern-quest-sync` + D1 `tavern-quest`, whose ALLOWED_ORIGINS now lists the workers.dev site (and pages.dev). Wrangler 4.16x turns `pages project create` into a Worker deploy: never run it from server/.

## UX and DM round (2026-12-01, Guy: back buttons, quick entry, DM editing, groups with or without the board)
- The phone's Back (`src/ui/back.js` `useBack(onBack, active)`): one guard history entry while any screen or sheet is registered; Back runs the newest. Every `Sheet` closes with Back; app views go home; quests: board → map, run fight → run map, run → quests, forge fight → builder.
- Home: `QuestEntry` (Quests with ★ stars, "Continue your training run" when one is under way); links `#/quest` and `#/run`.
- DM tools (`src/forge-core.js` pure + tests/forge.test.mjs, UI `src/ui/forge.jsx`): "DM: build a fight" on the quests screen: saved fights (`tq.fights`), a map (7 quest maps or a random one per theme), ready heroes at a level or the player's own, any SRD creature with attacks (search) and counts; `buildFight` places big ones first so every body fits. On the board (`dm` prop) the 🛠 button: tap a creature → `DmCard` (HP ±1/5/10, Prone/Restrained/Paralyzed/Blessed/Marked, move to a tapped square, remove), "+ Add a creature" (`dmEdit` ops hp/cond/move/remove/add; not a turn; only while it isn't the monsters' turn). DM fights never save quest stars (`noRecord`).
- Groups (Guy): group settings "How do fights run?": Initiative only (default) or Initiative + the board (`rooms.settings.board`, the server accepts the key). With the board on, the initiative screen of a running fight shows "▦ Play this fight on the board": the party's sheets + the fight's SRD creatures on a chosen map, on the DM's screen with the DM tools. Not synced back to the sheets yet; co-op for everyone comes with phase 3.
- Landing page (Guy, 2026-12-01): a "A game on its own: play before the session" section (`GAME` in landing.jsx: quest, run, dragon, dmfight pictures in landing/) with "Play a quest now" and "Start a training run" (no hero or account needed; `onPlay` in app.jsx).
- Tests added: forge (unit), a11y scans the training run, the DM's fight builder and the DM card; smoke:rooms checks "initiative only" by default, the DM switching the group to the board, and a fight opening on the board from the Initiative screen. Fixed on the way: `.conds` class clash (the sheet's conditions list stopped taking taps), the account re-save running after a sign-out.

## Spell audit and home entry (2026-12-01)
- Every board spell checked against the SRD 5.2 (Open5e srd-2024). Fixed: Magic Missile darts (`darts`, each rolled alone, split over targets via `intent.targets`; the board asks "dart N of 3"), Eldritch Blast beams (own target each, retarget if one drops), Bless d4 on saves too (`saveRoll`), Guiding Bolt's mark ends after the caster's next turn, Vicious Mockery's disadvantage ends after the target's turn, worg's expose ends at its next turn, Hunter's Mark/Hex on every attack roll and moved with no slot, Chromatic Orb leaps on matching d8s, spell attacks take prone/restrained/mocked disadvantage. The AI splits darts/beams weakest first. Still simplified: Produce Flame as one action, Bless picks its targets, Chromatic Orb always fire, no upcasting.
- Home: "Play on the board" (QuestEntry): Quests, Training run (start or continue), DM: build a fight; routes `#/quest`, `#/run`, `#/forge`, `#/welcome` (landing). The quest test starts the run from home and checks Back.
- Fixed: a hook after an early return in RunView (React #300) crashed opening a run fight.

## Reactions, class resources, basic actions (2026-12-02, Guy + Tamir's notes after playing)
- Reactions follow prefs per hero (`u.react`, kept on the phone as `tq.react`; defaults: opportunity attacks Always, Shield / Uncanny Dodge / Deflect Attacks Ask). Ask = smart: asked only when it changes the outcome (Shield only if +5 AC turns the hit into a miss). `apply()` returns `{ state: prev, events: [], ask }`; the board asks (`ReactionAsk`, "Always yes" / "Never ask") and applies the SAME intent again with `intent.react[ask.key]` (seeded dice repeat). `playMonsterTurn` answers Yes when nobody can be asked (tests, bots).
- Class resources on the board (`heroUnit` from derive): monk Focus (Flurry after the Attack action, Patient Defense, Step of the Wind, Stunning Strike readied, Open Hand Topple/Push/Addle, Deflect Attacks + redirect, Uncanny Metabolism at initiative), bard Bardic Inspiration (auto-used when it can turn a failed attack/save), cleric Channel Divinity (Divine Spark heal/harm, Turn Undead + Sear Undead), paladin Lay on Hands, druid Wild Shape (`WILD_FORMS`, temp HP = level, `useBestiary(monsterById)` once in turn-panel.jsx), sorcerer Sorcery Points + Metamagic (Quickened, Empowered, Heightened, Careful, Distant, Seeking; `MetaBar`), Innate Sorcery, Font of Magic, barbarian Reckless Attack, rogue Steady Aim + Uncanny Dodge, fighter Tactical Shift, ranger free Hunter's Marks, Shield as a reaction spell.
- Basic actions (2024): Shove (push 5 ft / Prone; falls of 10+ ft hurt 1d6 per 10 ft), Grapple (speed 0, dragged at double cost, Break free), Jump (STR score ft after 10 ft of moving, half standing; over water/brambles), Dodge, Hide (DC 15 Stealth, only out of sight or behind cover; unseen = advantage; attacking or a foe's passive Perception ends it; Cunning Action: bonus).
- Fixed vs SRD: Dash while Restrained/Grappled, opportunity attacks roll with adv/dis, helpless creatures (Paralyzed/Stunned) don't react or crowd, Shocking Grasp only stops opportunity attacks, one spell slot a turn (also Divine Smite).
- `src/turn-actions.js` (pure): `turnActions(s, u)` (each feature/action with cost, aim, options, why not), `costText`, `metaOptions`. UI `src/ui/turn-panel.jsx`: `ResourceRow` (the HUD pips, tap → `ResourceSheet`: everything left + what each option costs), `ReactionPrefs`, `OptionSheet`, `MetaBar`, `ReactionAsk`. Board: opportunity-attack markers on the path preview (`opportunityRisk`), jump squares, new effects in board-art (shield, deflect, notes, stars, sunburst, puff, grab, fist, afterimage) and markers (stunned, grappled, dodging, shielded, turned, inspired, hidden).
- Calm board (Tamir: "too many texts and screens"; built in a parallel agent, merged here as a patch): tips once (`tq.tipsSeen`), one-line log (tap → full), action bar ≤ 2 rows with More (basic actions live there), long-press info on buttons, run stops without sheets.
- Tests: tests/actions.test.mjs; `scripts/turn-panel.cjs` (a built monk 7 in a DM fight on a phone: buttons, resources sheet, reaction prefs, jump squares, a reaction question). Research notes for the next rounds: docs/rules-gaps-2026-12-02.md (weapon masteries, death saves, conditions engine, monster resistances, Help, cover tiers…).

## Every fight spell on the board (2026-12-02, step 1 of docs/plan-coop-and-spells.md)
- `src/content/spell-board.js` (pure, tests/spells-board.test.mjs): `isFightSpell` (cast in an action/bonus/reaction AND mechanics in spells.js or `FIGHT_EXTRA`; `NOT_FIGHT` takes out talk/travel spells; ~190 of 339), `dmSpell`, `rangeFt`, `castTime`, `upcastOf` (from the `higher` text: dice / darts / targets). `BY_FEATURE`: Divine Smite and Shield show through their own buttons.
- `heroUnit` lists every fight spell from derive()'s prepared list (always-prepared too) and the feats' spells (`boardSpellsOf`). BOARD_SPELLS play fully; the rest are kind `dm` ("DM decides": takes the action/bonus, the slot, concentration, logs "· DM decides"; reaction spells are listed but say "tell the DM"; feat spells use their free cast first, `uses`). In quests and runs (no DM) DM spells show as "Needs a DM".
- Higher slots: `intent.slot` + `upcast(sp, L)` (more dice/darts/targets, spends that slot); the board keeps `castAt` for the aimed spell.
- UI `src/ui/spell-sheet.jsx`: the Spells button on the bar opens every spell by level, slots left, cost, why not now, the SRD summary, slot chips (only when a higher slot adds something). The bar itself shows only the spells the board plays. Test: `PW_CHANNEL=msedge node scripts/spells-board.cjs` (a cleric 5 in a DM fight).
- Next (plan step 3): a conditions engine and ~100 spells played from their data, so fewer say "DM decides".

## Live co-op board fights (2026-12-02, step 2 of docs/plan-coop-and-spells.md)
- `src/live-core.js` (pure, tests/live.test.mjs): the room. `openRoom(state)`, `handle(room, who, msg, { online, now, edit })` → `{ out: [{ to: 'all'|'me'|'dm'|{chars}, msg }] }`, `tick` (reaction timeout = Yes after `ASK_MS` 30 s), `controls` (a player plays heroes whose `charId` is theirs; the DM plays heroes whose player isn't connected; monsters/helpers are the room's: `nextIntent`, one `events` message per action, also right after a `hello` when monsters go first). Messages in: hello, prefs, intent, answer, dm (dmEdit); out: welcome (state, role, chars, online), events (seq, events, slim state: log ≤ 40), ask, waiting, error, presence, closed.
- Server: Durable Object `FightRoom` (`server/src/fight-room.js`, SQLite-backed = free plan, WebSocket Hibernation, binding `FIGHTS`, migration tag `v1-fights`), one per group (`idFromName(roomId)`). Worker routes: `POST /rooms/:id/live` (DM/init key: open with the DM phone's state, ≤ 600 KB), `GET` (status), `DELETE` (end; phones get `closed`), `POST /live/ticket` (role + the caller's characters in the group from X-Owner → a one-time 60 s ticket), `GET /live/ws?t=` (WebSocket; browsers can't send the key header). The Worker re-wraps DO replies (read-only headers) and passes 101 through. Bundle ≈ 345 KB gz. The encounter carries `live: true` while one is on.
- Phone: `src/ui/live.js` (`useLive(room)`: ticket → WebSocket, reconnects, ping 30 s; `mineFn`; open/status/end), `LiveBoard` in initiative.jsx, route `#/live/<roomId>`. Board `live` prop: `act()` sends intents, room events go through the same animation queue, asks open `ReactionAsk` on the right phone, DM tools send `dm` ops, the local monster loop is off, the "Live · names" line shows who's connected. DM: "Play this fight on the board" → "Everyone plays from their own phone" (default on) → every player's fight banner becomes "▦ The fight is on the board · join"; "Open the live board" / "End it" on the initiative screen.
- Round 2 (2026-12-02): the DM skips a turn (`skip`, "Skip X's turn" on the Live line) and takes over a creature (`take` → `u.dm`: the room stops playing it, `controls`/`mineFn` give it to the DM; DM card: "I play this one" / "Let it play by itself"; `roomPlays`). End of a live fight (win, loss or the DM ending it: the board stays, `ended`): `LiveEnd` (src/ui/live-end.jsx) lists what changed per own hero from `sheetChanges` (src/fight-sheet.js, pure, tests/fight-sheet.test.mjs: HP, temp HP, spell slots slot-L first then pact, class uses, self-heals), worked out once, and "Save to X's sheet" (app.jsx `update`, synced); the DM sends HP to sheets of players who weren't there (`runnerPatch`). Not yet: a turn clock, spectators, monster special moves (breath, web) for DM-played creatures. Test: `PW_CHANNEL=msedge node scripts/coop.cjs` (local wrangler dev, DM + 2 phones; the server log goes to server/.wrangler/coop-dev.log). smoke:rooms unchecks live to keep the screen-only board path tested.

## Conditions and spells from data (2026-12-02, step 3 of docs/plan-coop-and-spells.md)
- `src/content/spell-play.js` `SPELL_PLAY` (57 spells, numbers from spells.js; merged into BOARD_SPELLS, so the board plays 79): its header lists the fields (half, cond {id, until conc|caster-next|damage|fight, repeat, escape, then}, also, prone, noReaction, breaksConc, buff {ac, acMin, maxHp, temp, resist, weapon, favor, images, invisible, blur, deathWard, heroism, expedite}, targets/multi, only 'humanoid', choose, lifesteal, cures, up). Shapes: sphere, square (at a point), cone, line (from you), cube (from you).
- Conditions engine in rules-core: `u.conds` + flags (`addCond`, `dropCond`, `condMods`, `endTurnConds` repeat saves and Sleep's `then`, `dropByConc` on concentration end, damage ends `until: 'damage'`); `helpless` now includes Unconscious and Incapacitated (no reactions, no flanking help), `autoFails` (STR/DEX) for Paralyzed/Stunned/Unconscious; Incapacitated ends concentration; Charmed can't attack the charmer; Blinded/Poisoned/Frightened attack at disadvantage; Blinded/Outlined/Unconscious targets give advantage; Invisible/Blur; Unconscious hit from 5 ft = crit. A spell's Restrained (`u.restrained.spell`): `break` = an action, STR check (heroes: best of Athletics/Acrobatics) vs the DC.
- Buffs (`u.buffs`, `addBuff`/`removeBuff`): AC, AC minimum, HP max, temp HP, resistance (`u.bResist`, halved in `hurt`), Magic Weapon (+1 hit/damage), Divine Favor dice, Mirror Image (d6 per image, 3+), Invisibility (ends on attack/cast/damage unless Greater), Death Ward, Heroism (temp HP each turn), Expeditious Retreat (bonus Dash). New kinds: teleport (Misty Step, Dimension Door: tap a square twice), cure (Lesser Restoration), multi heals (most hurt first).
- UI: condition markers on tokens (blind band, poison bubbles, held ring, vines, zzz, heart, !, faerie glow, mirror ghosts, faith shield), log lines and pops for cond-on/off, buff, teleport, image, death ward, resist; the bar shows the first six played spells (all are in the Spells sheet); cells carry `data-cell`. Tests: tests/conditions.test.mjs (every SPELL_PLAY spell cast once in a sandbox), `PW_CHANNEL=msedge node scripts/conditions.cjs` (Web + Misty Step on a phone).
- Not yet (step 4): Spiritual Weapon, Moonbeam, Spike Growth, Call Lightning, summons, walls, Haste/Slow, Counterspell, Banishment, Polymorph, Bane; persistent zones (difficult terrain from Entangle/Web/Sleet Storm, clouds) and smite spells stay "DM decides" or partial.

## Spells with their own rules (2026-12-02, step 4 of docs/plan-coop-and-spells.md; the plan is done)
- 19 more in `SPELL_PLAY` (98 played): `again` (cast again while concentrating, that part of the turn, no slot: Spiritual Weapon, Call Lightning, Moonbeam, Flaming Sphere, Conjure Animals, Vampiric Touch, Sunbeam), zones (`s.zones`, kind 'zone', `zoneCells`, `zoneHits`: trigger cast / end of a turn in it / moved; Spike Growth `perMove` in `walk`; gone with concentration), smites (kind 'smite' → `u.smiteSpell`, the next melee weapon hit: Searing, Ensnaring, Shining), Haste (+2 AC, double speed, `extraAttack`, lethargy after), Slow (cond 'slow': −2 AC and DEX saves, half speed, no reactions, one attack), Bane (cond 'baned': −1d4 attacks and saves), Banishment (cond 'banished': `gone` while it lasts; the fight isn't won while one is away; back at the nearest free square), Polymorph (cond 'polymorphed' → a frog, temp HP = its HP, back when they're gone), Dispel Magic (ends conditions and buffs on a creature), Revivify, Ice Knife (burst), Shillelagh, True Strike. Bot heroes use the repeat spells and Spiritual Weapon.
- Co-op leftovers done: a DM-played creature gets Breath / Web buttons (`creatureActions` in turn-actions.js, aim 'foe-range'); a turn clock on the Live line (orange after 90 s).
- Still "DM decides" on purpose: summons with their own stat blocks (Giant Insect, Animate Objects, Summon Dragon), walls, Counterspell and other reaction spells (no enemy casters on the board), Heat Metal, Phantasmal Killer/Force, Confusion, Command, Suggestion, Enlarge/Reduce, Fly, Darkness/Silence/Fog (no vision rules on the board). Tests: tests/special-spells.test.mjs.

## Finding live fights + ready maps (2026-12-02, Guy: "as a player I don't see how to join the DM's map")
- `useLiveStatus(room)` (live.js, polls GET /live every 15 s and on focus) and `LiveJoin` (src/ui/live-ui.jsx): "▦ Join the board fight" on the table card (home) and on the character sheet; for the DM (dmKey/initKey) "▦ Start a board fight" on the card → `StartBoardFight` (a saved fight, or a map + creatures) → `startTableFight` (the table's saved characters + creatures → openLive → #/live). The fight builder is "DM: fights": Play (this screen) or ▦ Live (`LiveWithTable`: the fight's map and creatures with the table's own heroes); the editor has "Save and play here" / "…live with a table". The sheet's fight banner no longer carries the live link (LiveJoin does).
- UX fixes: the dice button is hidden on live boards (it covered the action bar); the table card header wraps instead of squeezing the name; link buttons have no underline; the Live line says who is playing now ("the DM plays Wren", "Aria's player is playing", "the monsters move").
- Ready maps: `src/content/map-templates.js` `MAP_TEMPLATES` (12, our designs: clearing, ford, twin bridges, hill ruins, village, canyon, swamp, camp, graveyard, cave tunnels, underground lake, tower yard), ids `map:<id>` first in `MAPS` (groups: Ready maps, Quest maps, Random); `MapPicker` + `MapThumb` (src/ui/map-picker.jsx) in the builder, the Start sheet and the Initiative board sheet. tests/maps.test.mjs (every template fits 4 heroes + an ogre + 5 goblins and every hero can walk to a creature); `node scripts/map-shots.cjs [ids]` → screenshots/map-*.png; `scripts/live-entry.cjs` (DM starts from the card, player joins from card and sheet, builder → live).

## The DM plays the creatures; quests together (2026-12-02, Guy)
- Live fights: by default the DM plays every creature and helper (`openRoom(..., { dmCreatures })` sets `u.dm`; the Worker passes `dmCreatures: dm && body.dmCreatures !== false`). `CreatureControl` ("🎮 I play the creatures" / "🤖 The computer does") in the Start sheet, the builder's Live sheet and the Initiative board sheet. On the board: "🤖 Computer plays this turn" (msg `auto`: the computer plays the current unit's turn, for whoever controls it) on the Live line; DM tools bar: "I play / Computer plays the creatures" (msg `takeAll`).
- Quests together (`mode: 'quest'`): the quest card's "👥 Play together with your table" → `QuestTogether` → `startQuestTogether` (the table's saved heroes take the quest's hero spots, `startChallenge(c, { chs })` + `questSpots` for extra heroes) → `openLive(…, { mode: 'quest' })`. Any table member may open one (players with the player key) when no fight is on (409 otherwise) and end it. No DM: the computer plays the creatures; a hero whose player isn't connected can be played by anyone at the table (`controls`, `mineFn`), its reactions are a Yes; anyone may skip. The end card shows the quest's stars and every phone keeps them (`tq.quest`).
- Tests: tests/live.test.mjs (DM creatures + auto + takeAll; quest mode), scripts/live-entry.cjs (DM plays a wolf, the computer takes its turn; a player starts quest 1 together, the DM sees Join, a second quest is refused, a player ends it). coop.cjs opens its fight with `dmCreatures: false` to keep testing "I play this one".

## Idle live rooms close by themselves (2026-12-02, Guy: no sockets running for nothing)
- FightRoom: `room.lastAt` (any phone message but a ping) and one alarm (`schedule`: the earlier of a reaction's timeout and the idle time). No message for `LIVE_IDLE_MS` (default 2 h), or `LIVE_OVER_MS` (default 15 min) after the fight is over → `closeRoom`: phones get `{ t: 'closed', why: 'idle' | 'over' }` and are disconnected (4001), `storage.deleteAll()` (the fight and unused tickets), and the group's encounter drops `live` (D1 `json_remove`, the Worker passes `roomId` at open). The phone shows why ("nobody played for a long while").
- Pings never wake the room: `ctx.setWebSocketAutoResponse('{"t":"ping"}' → '{"t":"pong"}')`, so an open tab costs nothing and doesn't keep a room alive. Test: `node scripts/live-idle.cjs` (wrangler dev with 5 s / 3 s).
- The DM away (2026-12-02, found by the live check after v2026-12-02-7): the DM's creatures are played by the computer while no DM is connected (`room.dmHere`, set by the Durable Object before every message/alarm; `roomPlays(u, room)`), and when the DM disconnects on a creature's turn the room plays on (`resume` in `webSocketClose`). The DM gets them back on reconnecting. Tested in tests/live.test.mjs and scripts/live-idle.cjs (step 4).

## Weapon masteries, death saves, quests together scaled (2026-12-03, steps 1–2 of docs/plan-solo-spells-2026-12-03.md)
- Masteries on the board for the weapons a hero chose (`a.mastery`, `a.abil`, `a.light` from heroUnit): Topple, Vex, Sap, Slow, Push, Graze, Cleave, Nick (+ the off-hand Light attack, `intent.offhand`). Death saves: `u.dying` { ok, fail, stable }, rolled in startTurn; damage while down = a failure; `stabilize` (Medicine DC 10) and Spare the Dying. tests/masteries-death.test.mjs.
- Quests together: `questScale(c, chs)` (party XP power vs the quest's heroes) → extra creatures (small quests), HP ×, +hit/+damage; `s.scaled` + a log line.

## The run in five acts (2026-12-03, step 3; Guy: 4 themed bosses and a 5th, the last and hardest)
- run-core: `STAGES` 30, `ACT_LEN` 6, `ACTS` (Wildwood / Goblin Warrens / Bandit Fort / Sunken Crypt / Ember Lair: theme, map look `cave|crypt|lair`, `built` for the fort, boss with name, intro, guards, `phase2`, and for the last `legendary` + `lair`). A boss alone on stages 6/12/18/24/30, a camp before each. `encounterFor`: act themes (sometimes a neighbor's); a boss takes `BOSS_SHARE` of `budgetFor × BOSS_MULT[act]` and is `scaleFoe`d to it (HP f^0.75, dice f^0.5, hit/DC ±log2 f); a guard too strong comes scaled down. After an act's boss: long rest, a boss item + a greater potion, `run.actDone`; the last boss wins. `xpMultFor(level)`: about a level every two fights (bosses near levels 2–3, 4, 6, 8, 10–12). Old 20-stage runs: `upgradeRun` (same party, new road from stage 1, a toast).
- rules-core bosses (`u.boss`): `bossPhase` in hurt at half HP (once: help next to it acting right after it, +hit/+damage, temp HP, breath back; event `phase`), `legendaryAfter` after each hero's turn (sweep in reach else a spit at the nearest seen; DEX saves; back to max on its turn; event `legendary`), `lairActions` each new round (bursts under N heroes; event `lair`). UI: boss intro sheet, act-done sheet, act bands + boss names on the parchment map, a boss bar in the board header (HP, half mark, legendary pips), lava/crypt/lair floors, sprites for the new creatures.
- Balance (40 bot runs, `node scripts/run-balance.mjs 40`): act bosses won 92/77/91/90% by those who reach them, the dragon 50%; 9/40 runs won. `node scripts/boss-check.mjs 2,4,6,8,10 24` fights each boss at set levels. Phone check: `PW_CHANNEL=msedge node scripts/run-acts.cjs`. Tests: tests/run-acts.test.mjs.

## Spells that change the map (2026-12-04, step 4 of docs/plan-solo-spells-2026-12-03.md)
- board-core `zt` layers on the board (`d` difficult, `rough` ×4, `dark` no sight into/through beyond 5 ft, `wall` solid+opaque, `glass` solid+see-through, `wind` stops arrows), rebuilt by rules-core `syncTerrain` into a NEW board object (the WeakMap sets cache follows the object; never mutate `s.board.zt` in place: use `setZones`). `seePoint` (aiming at a spot ignores darkness), `clearShot` (Wall of Force stops attacks and targeted spells; Wind Wall ranged weapon attacks).
- Zones (`zoneOf`): sphere, own `cells` (walls: `wallCells`, a row across the caster's line through the spot; squares), or `follow` (aim 'self', Antilife Shell `keepOut` in `blockers`). Triggers cast / end / move / `start` / `enter` (once a turn, `firstThisTurn`) / `owner-start` (Faithful Hound); `near` (Wall of Fire's end-of-turn reach), `drift` (Cloudkill, Incendiary Cloud move away from the caster at its turn start, in `startZones`), `nauseate` (Stinking Cloud), `silence` (`silenced`: no spells without `noV`, thunder does nothing), `pool` (Guardian of Faith 60). `conc: false` zones (Grease, Plant Growth, Guardian, Hound, Prismatic Wall) stay all fight. Area spells with `leave` keep their ground (Entangle, Web, Grease, Sleet Storm, Black Tentacles); a creature caught while walking stops there.
- Cond `sealed` (Resilient Sphere, Forcecage): `gone` but drawn in its bubble; the fight isn't won while one is sealed. Gust of Wind: a line, STR or pushed 15 ft, again as a bonus action. Still "DM decides": Reverse Gravity, Storm of Vengeance.
- UI: zones drawn under the creatures by what they do (`zoneClass`, `.z-*` in style.css), creatures in the dark dim, the terrain probe names the spells on a square, zone aim hints. Tests: tests/map-spells.test.mjs; phone: `PW_CHANNEL=msedge node scripts/map-spells.cjs`. Known: scripts/quest.cjs crashes the Edge tab late in its run on the step-3 build too (not from this step).

## Every other spell (2026-12-04, step 5 of docs/plan-solo-spells-2026-12-03.md)
- About 75 more spells play on the board (spell-play.js, the step-5 block). Each spell whose board version is less than the whole spell has a `note` (shown as "On the board:" in the spell sheet). Still "DM decides": the reactions (Counterspell, Hellish Rebuke, Feather Fall: step 6) and the summons with stat blocks (Giant Insect, Animate Objects, Summon Dragon: step 7).
- New conds (rules-core `addCond`/`dropCond`/`condMods`): `pacified` (loses its turns; ends when hurt, or `wake` with a concentration spell; a fight where every foe is pacified is won), `commanded` (one lost turn), `confused` (d10 at turn start, 1–6 lost), `dominated` (switches `side`, `ai`; `hurtSave` = a save each time it's hurt), `stunned` (cond version, no `by`), `petrified`/`shifted` (`gone`, out of the fight), `levitated` (no melee either way), `hampered`/`enfeebled`/`reduced`/`haunted`/`dancing` (disadvantage), `nomagic`, `acid` (`later`: damage at the end of its turn). Cond options: `hurt` (damage on each failed repeat save; `true` = the spell's dice), `after` (`then` only after N failed repeats), `dc` (its own DC).
- Buff flags (`BUFF_FLAGS`, set/cleared generically by addBuff/removeBuff): ward (Resistance), pfe, sanctuary (its DC; a foe's WIS save in `strike` and save spells), bond (Warding Bond, the caster shares the damage in `hurt`), saveBonus, hope, holy, lifeAura, fireShield, freeMove, glide (+ `speedMin`: `groundFor` gives a board without difficult/rough for moving), blink, ethereal (`foes` and `caughtIn` skip it; ends when it attacks), globe (stored for step 6), elemental, enhance. `acBase` (Mage Armor), `resistPick` (Protection from Energy: the foes' damage type).
- New kinds: `pw` (Power Word Kill/Stun/Heal), `divine`, `wish` (up to ten friends full HP), `timestop` (`u.timeStop` extra turns in the end handler; hurting anyone ends it), `shape` (Shapechange: `SHAPES`), `prism`, `none` (Enthrall). `readyOnly` (Flame Blade, Dragon's Breath: the first cast readies, `again` uses it). Area: `aim: 'self'`, `plus` (a second damage type), `only` kinds in `caughtIn`. Save: `noSave`, `sure`, `saveAdv`, `curse` (uses `markTarget`). Heal: `pool` (Mass Heal), Beacon of Hope maximizes. Zones: `antimagic` (`antimagicked`: no casting inside, nothing reaches in), `healFriends` (Conjure Celestial). Auras are generic (`u.aura.spell`; only Spirit Guardians halves speed).
- Tests: tests/other-spells.test.mjs; phone: `PW_CHANNEL=msedge node scripts/other-spells.cjs` (spells-board.cjs now casts Calm Emotions on the board).

## Enemy casters + Counterspell (2026-12-04, step 6 of docs/plan-solo-spells-2026-12-03.md)
- `src/content/caster-spells.js` `CASTERS` (from the SRD 2024 stat blocks on Open5e): mage, archmage, lich, priest, priest-acolyte, druid, cultist-fanatic — spell DC/attack, spells at will or N a day (`atWill`, `uses`), the priest's shared Divine Aid (`share`), Protective Magic (`protect`: free Counterspell/Shield N times). `monsterUnit` spreads `casterOf(m)`; `usesLeft`/`canCastNow` (exported) and `pay`/`useUp` spend uses before slots.
- Counterspell before a cast resolves (`counterspeller`: a foe within 60 ft who sees the caster, has its reaction, Counterspell + a level 3 slot or Protective Magic; the AI counters only level 2+ or damage spells; heroes by their Ask/Always/Never pref). The caster makes a CON save vs the counterer's DC; on a fail the spell fails and nothing is spent. Heroes' reactions added: Hellish Rebuke (when hurt, DEX save 2d10 fire), Feather Fall (in `fall()`); `kind: 'react'` spells say "the board offers it". Shield/Protective Magic in `strike` and vs Magic Missile (`canShield`/`payShield`). Globe of Invulnerability now blocks low spells.
- AI (monster-ai.js): any caster picks spells (`heroSpells` with `ok`): Power Word Kill on ≤100 HP, damage on the weakest, control on the strongest, Misty Step away from melee. Run: `scaleFoe` scales a caster's DC/attack/dice and drops high spells for weak versions; `BOSS_MULT[5]` 1.65 (48 bot runs: 5 won, 28% of those who reach the dragon).
- UI: the creature card lists "Spells (DC …)", Divine Aid and Protective Magic left; log lines for countered/counter/rebuke/feather. Tests: tests/casters.test.mjs; phone: `PW_CHANNEL=msedge node scripts/casters.cjs`.

## Summons with their own stat blocks (2026-12-04, step 7 of docs/plan-solo-spells-2026-12-03.md)
- Giant Insect (spider / centipede / wasp), Animate Objects (Medium / Large / Huge) and Summon Dragon (fire / cold / lightning / acid / poison) are kind `summon` (spell-play.js, `forms` picked in the spell sheet's `.form-seg`, sent as `intent.form`). rules-core `summonBodies(u, kind, L, form)` builds them from the SRD 5.2.1 stat blocks (checked in the PDF): the caster's spell attack/DC, AC/HP/attacks by the slot. They stand at the tapped square (more objects around it), join `s.order` right after the caster, carry `u.summon = { by, kind, spell }` and the caster's `charId` (its player plays them; bots and enemy casters: the AI).
- Gone (`unsummon` event) at 0 HP (no death saves) or when the caster's concentration ends (`dropByConc`). Never heroes for losing, stars, party lists or saving to sheets (`!u.summon` in checkOver, quest.jsx `players`, challenges, forge-core, run.jsx, live-end).
- New unit fields: `immune` (damage types, in `hurt`), `condImmune` (in `addCond`), attack `root` (Speed 0 until the start of the attacker's next turn: cond until `by-start`), `breath.every` (a draconic spirit breathes every turn with its Multiattack, no action), `spew` (intent `spew`, bonus action, CON or Poisoned). Summons get the creature buttons (`creatureActions`). The dragon's shared resistance is a conc buff on the caster. Simplified (said in the notes): the jab's 1d4 poison counts as piercing; Animate Objects needs no bonus action to command.
- Sprites: giant-centipede, giant-wasp, draconic-spirit, animated-object. Tests: tests/summons.test.mjs; phone: `PW_CHANNEL=msedge node scripts/summons.cjs`. No spell is "DM decides" any more (the path stays for book spells).

## Bigger story maps and the camera (2026-12-04, step 8 of docs/plan-solo-spells-2026-12-03.md)
- `src/map-gen.js` (pure, tests/map-gen.test.mjs) `storyMap(act, boss, rnd, heroes, foes)`: run fights 16×20, act bosses 20×24, built from each act's set pieces (Wildwood: old road, stream + ford + plank bridge, ruined watchtower or owlbear den; Warrens: rooms + 2-wide corridors carved from rock, doors, goblin market or sump, a tunnel out; Fort: palisade walk at level 2 with a gate of doors, towers, storehouse, barrels; Crypt: hall of coffins, flooded chapel or ossuary, altar; Lair: lava river with a rock bridge, kobold shrine, barrels; boss arenas of their own). `board.names` (landmarks, shown by the terrain probe), `state.story` (shown as the first tip). Foes by role (run-core `roleOf`: casters at the back, archers high, the rest in front); every hero can walk to every foe and nobody starts within 8 squares. run-core `battleMap(..., roles)` uses it for run fights; the DM's random maps keep the old generator.
- Doors (board-core `doorCells`, `doors` = the closed ones, `isDoor`/`isClosedDoor`): a closed door blocks sight; walking through opens it (`walk` → `setDoor`, a new board object); "Close door" (basic action, free, once a turn, `doorsToClose`, intent `door`).
- Goals (`state.goal` from the map: hold = a hero on its squares with no foe there at the start of N rounds wins (`holdCheck`); grab = step on it for a greater healing potion in the bag; escape = every hero out at the top wins (less XP), `u.escaped`). The goal line over the board, its squares drawn gold/blue. Barrels (`board.barrels`, part of `cover`): fire areas and fire breath make them burst, 3d6 fire DEX 13 half next to them, chaining (`burnBarrels`).
- The camera (`src/ui/board-cam.jsx` `BoardCam`, `isBig(board, width)`: squares would be under ~40 px in the board's width, max 620 px: on a phone over 10 across or 13 deep, on a desktop over 15 across; so quests 2, 3, 5, 7 get the camera on phones only): the SVG's viewBox is the window; drag pans, pinch / wheel / ＋－ zoom, ⤢ the whole map, ◎ my hero, a mini-map (tap to jump), arrows and +/− on the focused board; it follows whoever's turn it is (the one walking too), placed a bit low so more of the way ahead shows. A drag swallows the click after it. About 7 squares across by default (near squares ≈ 54 px on a 390 px phone). On phones the window is the screen height less the controls (`.board-cam`; the small board's max-height rule doesn't apply).
- Phone check: `PW_CHANNEL=msedge node scripts/story-maps.cjs [acts]` → screenshots/story-*.png. Quests keep their hand-made 10×10 maps (the lessons).
