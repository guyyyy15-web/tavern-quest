// After a board fight (co-op, 2026-12-02): what the fight changed on a hero, as a patch to the sheet's state and short
// lines to show before saving. HP, temporary HP, spell slots (normal slots of a level first, then pact slots) and the
// uses of class resources and self-heals. `d` = derive(ch) from BEFORE the fight (what the board unit started from).

/** Resources the board tracks on the unit: sheet resource id → how many are left on the unit (undefined = not tracked). */
const LEFT = {
  'action-surge': (u) => u.surge ?? 0,
  rage: (u) => u.rage?.uses,
  focus: (u) => u.focus?.left,
  'bardic-inspiration': (u) => u.inspiration?.uses,
  'channel-divinity': (u) => u.channel?.uses,
  'wild-shape': (u) => u.wild?.uses,
  'lay-on-hands': (u) => u.layHands,
  'favored-enemy': (u) => u.freeMarks ?? 0,
  'sorcery-points': (u) => u.sorcery?.left,
  'innate-sorcery': (u) => u.innate,
  'uncanny-metabolism': (u) => u.metabolism ?? 0,
}

export function sheetChanges(ch, d, u) {
  const st = ch.state || {}
  const used = { ...(st.used || {}) }
  const lines = []
  const res = (id) => (d.resources || []).find((r) => r.id === id)
  const before = st.hp ?? d.hp.value
  const hp = Math.max(0, Math.min(d.hp.max ?? d.hp.value, u.hp))
  if (hp !== before) lines.push(`HP ${before} → ${hp}${hp === 0 ? ' (down: death saves on your sheet)' : ''}`)
  const temp = u.shape ? 0 : Math.max(0, u.temp || 0) // Wild Shape's temp HP ends with the form
  // spell slots: what the unit spent at each level, taken from slot-L first, then the pact slots
  const slotRes = (d.resources || []).filter((r) => /^slot-\d$/.test(r.id) || r.id === 'pact-slots')
  const levelOf = (r) => (r.id === 'pact-slots' ? (r.level || Math.min(5, Math.ceil((d.level || 1) / 2))) : Number(r.id.slice(5)))
  const spentAt = []
  for (const L of [...new Set(slotRes.map(levelOf))]) {
    const start = slotRes.filter((r) => levelOf(r) === L).reduce((t, r) => t + Math.max(0, r.max - (used[r.id] ?? r.used ?? 0)), 0)
    let spent = Math.max(0, start - (u.slotsBy?.[L] ?? start))
    if (spent) spentAt.push(`${spent} × level ${L}`)
    for (const r of slotRes.filter((x) => levelOf(x) === L).sort((a, b) => (a.id === 'pact-slots') - (b.id === 'pact-slots'))) {
      if (!spent) break
      const was = used[r.id] ?? r.used ?? 0, take = Math.min(spent, r.max - was)
      if (take > 0) { used[r.id] = was + take; spent -= take }
    }
  }
  if (spentAt.length) lines.push(`Spell slots: ${spentAt.join(', ')}`)
  // class resources
  for (const [id, get] of Object.entries(LEFT)) {
    const r = res(id), left = r ? get(u) : undefined
    if (!r || left == null) continue
    const now = Math.max(0, Math.min(r.max, r.max - left))
    if (now !== (used[id] ?? r.used ?? 0)) { if (now > (used[id] ?? r.used ?? 0)) lines.push(`${r.name || id}: ${now - (used[id] ?? r.used ?? 0)} used`); used[id] = now }
  }
  // self-heals with uses (Second Wind…)
  for (const a of (d.actions || []).filter((x) => x.heal && x.cost?.resource)) {
    const r = res(a.cost.resource), h = (u.heals || []).find((x) => x.id === a.id)
    if (!r || !h) continue
    const now = Math.max(0, r.max - h.uses)
    if (now > (used[r.id] ?? r.used ?? 0)) { lines.push(`${a.name}: used`); used[r.id] = now }
  }
  if (temp) lines.push(`${temp} temporary HP left`)
  return { patch: { hp, temp, used }, lines }
}
