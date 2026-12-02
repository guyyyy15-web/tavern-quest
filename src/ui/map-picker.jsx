// The DM's map picker (2026-12-02): ready maps, quest maps and random ones in groups, with a small drawing of the
// chosen map (trees and rock, water, cover, rough ground, bridges, stairs, raised ground) and a line about it.
import React, { useMemo } from 'react'
import { MAPS, mapPreview } from '../forge-core.js'

const COLORS = { open: '#5f8f4a', cave: '#58545b', wall: '#2f4a28', caveWall: '#2a272c', water: '#3c7fb8', cover: '#8a5a32', difficult: '#7d6a3a', bridge: '#b78b55', stairs: '#c9b48a', built: '#7b6a5a' }

/** A small drawing of a board (square or hex). */
export function MapThumb({ board, width = 200 }) {
  const b = board
  const sets = useMemo(() => Object.fromEntries(['walls', 'water', 'cover', 'difficult', 'bridge', 'stairs'].map((k) => [k, new Set(b[k] || [])])), [b])
  if (!b) return null
  const hex = b.kind === 'hex', cell = width / (b.w + (hex ? 0.5 : 0)), rowH = hex ? cell * 0.87 : cell
  const cave = b.theme === 'cave'
  const color = (k) => sets.walls.has(k) ? (cave ? COLORS.caveWall : b.built ? COLORS.built : COLORS.wall) : sets.water.has(k) ? COLORS.water : sets.bridge.has(k) ? COLORS.bridge : sets.stairs.has(k) ? COLORS.stairs : sets.cover.has(k) ? COLORS.cover : sets.difficult.has(k) ? COLORS.difficult : cave ? COLORS.cave : COLORS.open
  const cells = []
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
    const k = `${x},${y}`, z = b.height?.[k] || 0
    cells.push(<rect key={k} x={x * cell + (hex && y % 2 ? cell / 2 : 0)} y={y * rowH} width={cell - 1} height={rowH - 1} rx={hex ? cell / 3 : 1} fill={b.built && z ? COLORS.built : color(k)} opacity={1 - (z ? 0 : 0.12)} stroke={z ? '#f1e6d2' : 'none'} strokeOpacity={0.25 * z} strokeWidth={z} />)
  }
  return <svg className="map-thumb" viewBox={`0 0 ${width} ${b.h * rowH}`} width={width} height={b.h * rowH} role="img" aria-label="The map, seen from above">{cells}</svg>
}

/** A select in groups + the drawing and the blurb of the chosen map. */
export function MapPicker({ value, onChange, label = 'Map' }) {
  const groups = [...new Set(MAPS.map((m) => m.group))]
  const m = MAPS.find((x) => x.id === value)
  const board = useMemo(() => { try { return mapPreview(value) } catch { return null } }, [value])
  const random = value?.startsWith('random:')
  return (
    <div className="map-picker">
      <label className="field"><span className="muted small">{label}</span>
        <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
          {groups.map((g) => <optgroup key={g} label={g}>{MAPS.filter((x) => x.group === g).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>)}
        </select>
      </label>
      <div className="map-preview">
        {board && <MapThumb board={board} />}
        <p className="muted small">{random ? 'A new map is made each time you start.' : m?.blurb || ''}</p>
      </div>
    </div>
  )
}
