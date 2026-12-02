# Work plan: every combat spell on the board + live co-op fights (2026-12-02)

Guy's ask: (1) the board shows every spell a hero can use in a fight (not Light, Mending…); (2) real co-op: the DM
opens a fight in the group, everyone joins from their phone and sees it live.

## What I checked (2026-12-02)

| Check | Result |
|---|---|
| Unit tests on `main` (b6757a3) | 179 pass, 0 fail |
| Spells the board plays | 22 (`BOARD_SPELLS`); `heroUnit` drops every other spell (rules-core.js:182) |
| SRD spells in `src/content/spells.js` | 339; 177 have mechanical fields (damage 97, save 128, attack 21, heal 9, buff 12), 50 have `higher` |
| Combat spells (rough) | ~190; levels 0–5 (what heroes 1–10 use) ~150 |
| Conditions in rules-core | ad-hoc flags: prone, restrained, paralyzed, stunned, grappled, marked, mocked, turned, dodging… no Frightened, Charmed, Blinded, Poisoned, Invisible, Incapacitated, no repeat saves |
| Durable Objects on the Free plan | Yes, SQLite-backed only (Cloudflare docs, updated 2026-11-13/18). Free: 100k requests/day, 13k GB-s/day, 5M rows read, 100k rows written, 5 GB |
| WebSocket billing | Connect = 1 request; incoming messages 20:1; outgoing free; Hibernation = no duration while idle. A 2-hour fight with 5 phones ≈ a few hundred requests |
| Wrangler | 4.160.1; new class needs `[[durable_objects.bindings]]` + `[[migrations]] new_sqlite_classes` |
| Rules engine size for the server | rules-core 59 KB min (21 KB gz), monster-ai 14 KB, turn-actions 9 KB: fits a Worker easily |
| Board state flow | `Board` (quest.jsx:287) owns `s`; `act()` → `applyAsking()` → `setS` + `enqueue(events)`; monsters play in a `turnKey` effect. One clean seam to swap "apply here" for "send to the room" |

## Principles
- Rules stay pure and shared: the room runs the same `apply()` as the phone.
- Every spell a hero has for fights shows from day one; ones not simulated yet say "DM decides" and still spend the slot.
- Numbers from the SRD 5.2 PDF / Open5e srd-2024, never memory (as in the 12-01 audit).
- Local first: everything runs and is tested on this laptop (wrangler dev runs Durable Objects locally). Deploy only after Guy says yes; log every server action.
- Two tracks can run in parallel only with separate files (see "Who touches what").

## Track A: spells

**A1. Catalog** (`src/content/spell-board.js` + `scripts/spell-audit.mjs`)
- Tag all 339: `fight: false` (Light, Mending, Detect Magic, Comprehend Languages, rituals that take minutes…) or `fight: 'data' | 'code' | 'dm'`.
- Audit report: every `fight` spell with range, casting time, save/attack, dice, `higher`; compare with Open5e srd-2024; fixes in a `FIX` map like monsters.

**A2. Spells on the board UI** (`src/ui/spell-sheet.jsx`)
- 190 spells can't live in the action bar: a "Spells" button opens a sheet by level, slots left, cost (action/bonus/reaction, slot level), why not now; long press = summary. The 3–4 most used stay pinned on the bar.
- Upcasting: pick the slot level; scaling from `higher` (structured: `perLevel: { dice: '1d6' }`, `targets: +1`…).
- "DM decides" kind: spends action + slot, starts concentration, logs "Mira casts Hold Person on the ogre (DM decides)"; the DM resolves with the 🛠 card.

**A3. Conditions engine** (rules-core)
- `u.conds: [{ id, by, until: 'end-of-turn'|'start-of-turn'|'conc'|'save', save: { ability, dc, when: 'end' } }]` with one table of effects (attacks, saves, speed, actions, reactions, sight) covering the 15 SRD conditions + Invisible.
- Keep the existing flags working through getters while moving them over (no big-bang rewrite).
- Repeat saves at the end of the target's turn; ending on concentration loss / caster down.

**A4. Data-driven spells** (~100): single-target attack/save, multi-target, areas (cone, cube, sphere, line, cylinder), heal, buff (adv, AC, temp HP, speed), condition on a failed save, damage over time, concentration.

**A5. Special spells** (~60, by how many heroes have them at levels 1–10): Misty Step, Spiritual Weapon, Shield of Faith, Hold Person, Web, Haste, Counterspell (reaction, uses the Ask flow), Spike Growth, Moonbeam, Call Lightning, summons, walls, Banishment, Polymorph…

**A6. AI**: monsters and bot heroes use the new spells sensibly (bots are how we measure balance).

## Track B: live co-op

**B1. The room on the server** (`server/src/fight-room.js`, Durable Object `FightRoom`, SQLite)
- One per group fight. Stores state, an event log with `seq`, members (role dm/player, which unit, owner-key hash).
- Routes: `POST /rooms/:id/live` (DM key: open a fight with a state built on the DM's phone), `GET /rooms/:id/live` → WebSocket (player key or DM key + owner key). Reuses the D1 hashes; never logs bodies.
- Authoritative: an intent is applied only if the sender controls that unit and it's their turn; the room runs monster turns (`nextIntent`) and DM edits (`dmEdit`, DM only).
- Reactions: the room holds the intent, sends `ask` to the owner's phone(s); 30 s or owner offline → their saved pref.
- Dice: the acting phone throws and sends `faces` (friends, trusted); others see the same faces replayed.

**B2. Protocol** (`src/live-core.js`, pure + tests)
- client → `hello {seq}`, `intent`, `answer`, `dm`, `ping`; room → `welcome {state, seq, members}`, `events {seq, events, state}`, `ask`, `presence`, `error`.
- Reconnect: missed events since `seq`, or the full state if too far behind.

**B3. The board takes a source** (split quest.jsx)
- `useFightSource()`: local (today) or live (WebSocket). `act()` → `source.send`; incoming events → `setS` + `enqueue`. Monster loop runs only locally.
- quest.jsx (1170 lines) split into the board view, the play loop and the HUD, so both tracks can work.

**B4. Lobby and flow**
- DM: Initiative screen → "▦ Play live on the board" (map, creatures) → the room opens.
- Players: the group's fight banner → "Join the board fight" → their own character (heroUnit built on their phone from `derive()`).
- Presence dots, whose turn, "Your turn!" sound/buzz; DM: skip a turn, pause, let the AI play a missing hero.
- End: each player's phone writes back its own HP, slots, uses and conditions (with a short summary to confirm); the recap uses the room's log.

## Who touches what (for two parallel sessions)
- A: `rules-core.js`, `turn-actions.js`, `monster-ai.js`, `src/content/spell-board.js`, `src/ui/spell-sheet.jsx`, tests/spells*.
- B: `server/`, `src/live-core.js`, `src/ui/live.js`, the quest.jsx split, the initiative/rooms screens, tests/live*.
- Shared seam (done by me at merge): the Spells button in the board's action bar.

## Tests per step
- A: a table test casts every fight spell once in a sandbox fight (no throw, sensible events); SRD numbers checked for data spells; condition effects unit tests; campaign + rules-audit stay green; bot balance (quests + `run-balance.mjs`) within ±5 pts of today; turn-panel.cjs with a wizard 5 and a cleric 5 (spell sheet, upcast, a DM-decides spell).
- B: `live-core` unit tests (ordering, reconnect, permissions); server tests against `wrangler dev` (two players + DM, wrong-turn intents rejected, ask timeout); Playwright with 3 browser contexts (DM + 2 phones): join, move, attack seen on the other phone, a reaction asked on the right phone, a phone drops and comes back, end and write-back; a11y on the lobby; smoke + smoke:rooms + quest stay green.
- Release: PR, all tests, Guy's yes, deploy site + server (migration for the DO), `live.cjs`, then a real game night test with 2–3 phones.

## Order
1. A1 + A2 (catalog, spell sheet, DM decides, upcasting): every spell shows. Done 2026-12-02 (PR #9).
2. B1–B4 co-op MVP: done 2026-12-02 without splitting quest.jsx (the board takes a `live` source). Round 2 done the same day: HP/slots back to the sheets, DM skip, DM taking a monster.
3. A3 + A4 conditions + data spells: done 2026-12-02 (57 more spells, 79 played; conditions engine; buffs; teleport).
4. A5 + A6 special spells and AI: done 2026-12-02 (19 more, 98 played; zones, repeat casts, smites, Haste/Slow, Bane, Banishment, Polymorph; bot heroes). The plan is complete; what stays "DM decides" is listed in CLAUDE.md.

## Defaults I'll use unless Guy says otherwise
- Out-of-fight spells: hidden on the board (they stay on the sheet).
- Monsters in co-op: AI plays them; the DM can take over any creature or edit it.
- Dice: each player throws on their own phone; everyone sees the result.
- End of fight: HP/slots go back to the sheets after the player confirms.

## Risks
- The quest.jsx split is the delicate part (animations, asks, DM tools): do it first, behind the existing tests.
- Turn order with phones asleep: timeouts + DM skip.
- rules-core keeps growing (1200 lines): spells go in their own module (`src/spells-core.js`).
- Free plan writes (100k rows/day): store events in batches per intent, not per event.
