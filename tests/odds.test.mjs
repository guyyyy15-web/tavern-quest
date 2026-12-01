import { test } from 'node:test'
import assert from 'node:assert/strict'
import { diceRange, hitChance, failChance, chanceWord, weaponOdds, spellOdds, bestOdds } from '../src/odds.js'
import { CHALLENGES, startChallenge } from '../src/challenges.js'

test('dice ranges', () => {
  assert.deepEqual(diceRange('1d8+3'), [4, 11])
  assert.deepEqual(diceRange('2d6+1d6-1'), [2, 17])
  assert.deepEqual(diceRange('4d6'), [4, 24])
  assert.deepEqual(diceRange('d4'), [1, 4])
})

test('hit chance: d20 + to hit vs AC, nat 20 hits, nat 1 misses, advantage, disadvantage, Bless', () => {
  assert.equal(hitChance({ toHit: 5, ac: 15 }), 11 / 20)
  assert.ok(Math.abs(hitChance({ toHit: 5, ac: 15, mode: 'adv' }) - (1 - (9 / 20) ** 2)) < 1e-9)
  assert.ok(Math.abs(hitChance({ toHit: 5, ac: 15, mode: 'dis' }) - (11 / 20) ** 2) < 1e-9)
  assert.equal(hitChance({ toHit: 0, ac: 30 }), 1 / 20, 'only a 20')
  assert.equal(hitChance({ toHit: 30, ac: 2 }), 19 / 20, 'a 1 still misses')
  assert.equal(hitChance({ toHit: 5, ac: 15, bless: true }), (12 + 13 + 14 + 15) / 4 / 20)
  assert.equal(failChance(13, 2), 10 / 20)
  assert.deepEqual([0.7, 0.5, 0.2].map(chanceWord), ['High', 'Medium', 'Low'])
})

test('odds on the board: the javelin against a wolf, Sacred Flame and a heal; out of reach → damage only', () => {
  const s = startChallenge(CHALLENGES[0], { seed: 3 })
  const u = s.units.hero, jav = u.attacks.find((a) => a.id === 'javelin'), wolf = s.units['wolf-1']
  const o = weaponOdds(s, u, jav, wolf)
  assert.ok(o && o.lo === 4 && o.hi === 9 && o.p > 0 && o.p < 1 && ['High', 'Medium', 'Low'].includes(o.word))
  const far = bestOdds(s, u, (t) => weaponOdds(s, u, u.attacks.find((a) => a.id === 'longsword'), t), '1d8+3')
  assert.deepEqual([far.lo, far.hi, far.p], [4, 11, null], 'no wolf next to Bryn yet')
  const b = startChallenge(CHALLENGES[2], { seed: 3 })
  const mira = Object.values(b.units).find((x) => x.name === 'Mira')
  const flame = mira.spells.find((x) => x.id === 'sacred-flame'), word = mira.spells.find((x) => x.id === 'healing-word')
  const bandit = Object.values(b.units).find((x) => x.side === 'enemy' && Math.abs(x.pos.x - mira.pos.x) <= 12)
  const so = spellOdds(b, mira, flame, bandit)
  if (so) assert.ok(so.lo === 1 && so.hi === 8 && so.p > 0)
  const ho = spellOdds(b, mira, word, mira)
  assert.ok(ho.heal && ho.lo === 2 + mira.spellMod && ho.p === null)
})
