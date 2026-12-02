# Combat rules the board lacks (SRD 5.2): research, 2026-12-02

Ranked list from a read-only scan of rules-core/board-core/monster-ai vs the SRD 5.2. Built in the reactions/resources
round: reactions, OA markers, class resources, Shove/Grapple/Jump/Dodge, Dash while restrained, OA advantage, helpless
creatures, Shocking Grasp = no OA only, one slot a turn. Still to do, by board value:

1. Weapon masteries (Cleave, Graze, Nick, Push, Sap, Slow, Topple, Vex): derive() has `mastery`, heroUnit drops it. M
2. Death saves and Unconscious at 0 HP (DC 10, nat 1/20, damage at 0, stabilize). M
3. A shared conditions engine: Poisoned, Frightened, Blinded, Charmed, Incapacitated, Invisible, Unconscious. M
4. Monster resistances / immunities / vulnerabilities (import from Open5e srd-2024). S–M
5. Help action (advantage for an ally's next attack). S
6. Cover tiers: three-quarters +5, total; cover vs melee and DEX saves. S
7. Hide (DC 15, unseen attacker advantage). M
8. Control spells: Hold Person, Web, Entangle, Sleep, Faerie Fire. M
9. Movement/zone spells: Misty Step, Spike Growth, Moonbeam, Spiritual Weapon, Haste. M
10. Two-weapon fighting (Light, Nick). M
11. Combat feats: GWM, Sharpshooter, Polearm Master, Sentinel, War Caster, Alert, Savage Attacker, Shield Master, Crossbow Expert. M
12. Fighting styles: Great Weapon Fighting, Protection, Interception. S
13. Ready action (preset triggers). L
14. Temporary HP from spells (Heroism, False Life, Armor of Agathys). S (temp HP itself is in)
15. Moving through creatures costs double (2024); squeezing. S–M
16. Light and vision on cave maps. L
17. Surprise (disadvantage on initiative). S
18. Upcasting (slot picker with the new damage). S–M
19. Exhaustion (2024: −2 per level to d20 tests, −5 ft). S
20. Study / Search / Utilize. S–M

Wrong vs SRD still open: Improved Critical (Champion) dropped by heroUnit; Rage on DEX finesse attacks; Spirit Guardians
doesn't hurt on entering; crossing an ally costs nothing extra; cover only vs ranged.
