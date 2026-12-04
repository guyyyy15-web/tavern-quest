# Work plan: masteries, death saves, a full roguelike, every spell, enemy casters, summons (2026-12-03)

Guy's ask: weapon masteries + death saves; more single-player: maps, bosses, a full roguelike with 4 themed bosses
and a 5th final, hardest one; spells that change the map and every spell implemented, including Counterspell (needs
enemy casters) and summons with their own stat blocks; quests together scaled to the party; a polished, accessible UX.

## What I checked
| Check | Result |
|---|---|
| Weapon masteries | the sheet has them (`attacks[].mastery` from the class choices, `MASTERY` texts in basics.js); the board drops them |
| Death saves | the sheet tracks them; on the board a hero at 0 HP is simply down |
| Spells | 205 fight spells; the board plays 97; 107 are still "DM decides" (list in the appendix) |
| Training run | 20 stages, one boss at the end (ogre / green wyrmling / wight), 5 themes |
| Boss candidates in the SRD data | owlbear, hobgoblin captain, bandit captain, mummy, vampire spawn, troll, young red/green/black dragon, chimera, manticore… all with attacks the board plays |
| Enemy casters | mage, priest, lich exist as creatures, but with attacks only: no spell lists |
| Quests together | heroes of any level take the quest's places: high-level parties walk through |

## Order (each step: tests, phone check, PR; deploy only after Guy says yes)
1. **Weapon masteries + death saves** (one round)
   - All 8 masteries on the board for heroes who chose them: Cleave, Graze, Nick, Push, Sap, Slow, Topple, Vex; the fighter's Tactical Master (Push/Sap/Slow instead).
   - Death saves: a hero at 0 HP is Unconscious and rolls at the start of each turn (10+ success, 1 = two failures, 20 = back with 1 HP); damage at 0 = a failure (a crit two); 3 successes = stable, 3 failures = dead. Healing brings them up; a Stabilize action (an ally next to them, Medicine DC 10) and Spare the Dying. The fight is lost only when no hero is standing.
   - UI: the mastery on each attack button (long press explains it); death-save pips on the token; the roll shown with the dice.
2. **Quests together, scaled to the party** (half a round)
   - The party's strength vs the quest's design (levels and number of heroes) → more of the quest's creatures and more HP, never fewer; the quest card says how it was scaled.
3. **The roguelike as a campaign** (two rounds)
   - 5 acts × 6 stages. Act bosses with their own arena maps and themes: 1 the Wildwood (an owlbear + its brood), 2 the goblin warrens (a hobgoblin captain + goblin boss), 3 the bandit fort (a bandit captain + a mage), 4 the crypt (a vampire spawn / mummy court), 5 the dragon's lair (a young red dragon: the final boss).
   - Boss rules: a second phase at half HP (calls help, changes tactics), legendary actions for the final boss (extra moves between the heroes' turns), lair actions on its map.
   - New maps per act (themed generators + hand-made arenas), rewards after each boss (a full rest, a better item), an act map with the bosses ahead, new sprites where needed. Balance with bots (target: the final boss beaten in a minority of runs).
4. **Spells that change the map** (one and a half rounds) — done 2026-12-04 (Reverse Gravity and Storm of Vengeance stay "DM decides")
   - Zones that change the board: difficult terrain (Entangle, Web, Grease, Spike Growth, Sleet Storm, Plant Growth), darkness and fog (no sight in or through), Silence, clouds that hurt and drift (Stinking Cloud, Cloudkill, Incendiary Cloud, Insect Plague), walls you draw on the map (Wall of Fire/Stone/Ice/Thorns/Force, Wind Wall, Blade Barrier, Prismatic Wall), Gust of Wind, Earthquake, Reverse Gravity, Forcecage, Resilient Sphere, Antilife Shell, Guardian of Faith, Faithful Hound.
5. **Every other spell** (one and a half rounds) — done 2026-12-04 (the reactions wait for step 6, the summons with stat blocks for step 7)
   - Control and debuffs (Command, Suggestion, Confusion, Phantasmal Killer/Force, Heat Metal, Flesh to Stone, Irresistible Dance, Power Words, Eyebite, Dominate, Bestow Curse, Ray of Enfeeblement, Enlarge/Reduce…), buffs and protection (Mage Armor, Resistance, Protection spells, Fire Shield, Beacon of Hope, Aura of Life, Freedom of Movement, Fly, Levitate, Blink…), big ones (Chain Lightning, Meteor Swarm, Prismatic Spray, Delayed Blast Fireball…).
   - A few can't change a board fight in a meaningful way (Wish, Time Stop, Plane Shift, Maze, Etherealness, Mislead…): each gets the nearest honest effect on the board, and the spell sheet says what it does here.
6. **Enemy casters + Counterspell** (one round) — done 2026-12-04 (mage, archmage, lich, priest, acolyte, druid, cultist fanatic)
   - Spell lists for SRD casters (mage, priest, lich and new run casters), the AI casts them; heroes get Counterspell, Hellish Rebuke and Feather Fall as reactions (the same Ask / Always / Never prefs), and a mage can counterspell the heroes.
7. **Summons with their own stat blocks** (one round) — done 2026-12-04 (Giant Insect, Animate Objects, Summon Dragon; the other conjure spells of the SRD 5.2 are zones/auras, done in steps 4–5)
   - Animate Objects, Summon Dragon, Giant Insect, Conjure Fey and the other summons: units on the board in our own words, scaled by the slot, played by the caster's player (or the bot), gone when concentration ends.
8. **Bigger maps that tell a story, and moving around them** (two rounds) — done 2026-12-04 (run fights 16×20, act bosses 20×24, doors, goals, barrels, the camera; quests keep 10×10, DM random maps unchanged) (Guy, 2026-12-04: "make the maps bigger, tell a story, more interesting and strategic")
   - Today: run maps are 8×11 squares and quest maps 10×10, all of the board on the screen at once. New sizes: about 16×20 for fights, up to 24×30 for an act's boss arena and the big quest maps.
   - Getting around on a phone: drag to pan, pinch or buttons to zoom, the view follows whoever's turn it is (and the creature that's moving), a "my hero" button, zoom to fit, and a mini-map corner with the creatures and zones on it. Tap targets stay at least 44 px at the default zoom. A keyboard and screen reader can still reach every square and creature.
   - Maps that tell a story: each act and quest gets places with a past (the Wildwood's ruined watchtower and owlbear den, the warrens' tunnels and goblin market, the fort's gate, walls and yard, the crypt's sunken halls and sarcophagi, the dragon's hoard over lava). A line or two when the fight opens says where you are and what happened there; landmarks have names in the terrain probe.
   - Goals beyond "kill them all", on some maps: free the prisoners, reach the exit, hold the altar for 3 rounds, close the gate before help arrives, grab the cache and run.
   - Strategy in the ground: chokepoints and more than one way round (flanks), high ground, lines of cover, doors to open and close, levers and secret passages, hazards that matter (lava, deep water, a bridge that can fall, barrels that burn), cover that breaks. Enemies set up with roles: archers on the walls, guards at the door, a caster behind them; help arriving from the map's edges on bigger fights.
   - How: hand-made set pieces for the boss arenas and quests; generators for the rest (rooms and corridors for the warrens and crypt, the fort's layout, clearings and paths in the woods), each map checked by code: every creature can reach the others, fair distances to start, no ambush in the first turn, the hard parts away from the heroes' start. Bots measure fight length and balance before and after.
   - Speed on a phone: draw only what's in view, keep the ground drawn once, and test a full fight on a 390 px phone.
9. **UX and quality pass** (half a round) — done 2026-12-04 (full regression passed; the camera only where squares would be too small; quest.cjs taps squares outside the window)
   - Walk every new flow on a phone (390 px) and desktop: run map, boss intros, death saves, summons, zones, the big maps and moving around them; accessibility scan; full regression (unit, server, campaign, quests on both devices, live tests); then a PR and Guy's yes to deploy.

## Principles
- Numbers from the SRD 5.2 (spells.js / monsters.js as audited), our own words; no book text.
- The rules stay pure and shared: everything works the same in solo, quests together and live fights.
- Each step lands with its own tests; balance is measured with bots before and after.

## Appendix: spells still "DM decides" (107)
resistance, sorcerous-burst, spare-the-dying, animal-friendship, charm-person, command, feather-fall, fog-cloud, hellish-rebuke, jump, mage-armor, protection-from-evil-and-good, sanctuary, acid-arrow, calm-emotions, darkness, dragons-breath, enhance-ability, enlarge-reduce, enthrall, flame-blade, gust-of-wind, heat-metal, levitate, phantasmal-force, protection-from-poison, ray-of-enfeeblement, silence, suggestion, warding-bond, beacon-of-hope, bestow-curse, blink, counterspell, fly, protection-from-energy, stinking-cloud, wind-wall, aura-of-life, charm-monster, compulsion, confusion, conjure-minor-elementals, conjure-woodland-beings, dominate-beast, faithful-hound, fire-shield, freedom-of-movement, giant-insect, guardian-of-faith, phantasmal-killer, resilient-sphere, vitriolic-sphere, wall-of-fire, animate-objects, antilife-shell, arcane-hand, cloudkill, conjure-elemental, dispel-evil-and-good, dominate-person, greater-restoration, insect-plague, mislead, summon-dragon, telekinesis, wall-of-force, wall-of-stone, blade-barrier, chain-lightning, conjure-fey, eyebite, flesh-to-stone, globe-of-invulnerability, irresistible-dance, mass-suggestion, wall-of-ice, wall-of-thorns, arcane-sword, conjure-celestial, delayed-blast-fireball, divine-word, etherealness, fire-storm, forcecage, plane-shift, prismatic-spray, reverse-gravity, antimagic-field, befuddlement, dominate-monster, earthquake, holy-aura, incendiary-cloud, maze, power-word-stun, mass-heal, meteor-swarm, power-word-heal, power-word-kill, prismatic-wall, shapechange, storm-of-vengeance, time-stop, true-polymorph, weird, wish.
