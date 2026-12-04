// The camera over a big board (step 8 of docs/plan-solo-spells-2026-12-03.md, 2026-12-04): the board's SVG is shown
// through a window (its viewBox) that the player drags to pan, pinches or uses buttons to zoom, that follows whoever's
// turn it is, with "my hero", "whole map" and a mini-map in the corner. Small boards keep showing everything at once.
// Taps still reach the squares and creatures: a drag of more than a few pixels swallows the click that follows it.
import React, { useState, useEffect, useRef, useLayoutEffect } from 'react'
import { pts } from './board-art.jsx'

/**
 * A board is "big" when it can't be shown whole with squares a finger can hit (about 40 px; the board is at most
 * 620 px wide): on a 390 px phone anything over 10 across or 13 deep, on a desktop over 15 across.
 */
export const isBig = (board, width = 390) => {
  const cols = Math.max(10, Math.floor(Math.min(620, width) / 40))
  return board.w > cols || board.h > Math.max(13, Math.round(cols * 1.3))
}
const COLS = 7 // squares across at the default zoom (near squares ≈ 50 px on a 390 px phone)
const clamp = (n, a, b) => Math.max(a, Math.min(b, n))

/**
 * props: v (the view from makeView), board, big, label (the svg's aria-label), focus ({ key, x, y }: keep it in view),
 * me ({ x, y }: "my hero"), mini ({ cells: [{ c, fill }], dots: [{ id, x, y, side }] }), children (the svg's content).
 */
export function BoardCam({ v, board, big, label, focus, me, mini, children }) {
  const box = useRef(null)
  const [aspect, setAspect] = useState(1.15) // height / width of the window on screen
  const fullW = v.W, minW = v.S * 4, defW = Math.min(fullW, v.S * COLS + v.S * 0.6)
  const [cam, setCam] = useState(() => ({ w: defW, x: 0, y: 0, fresh: true }))
  const camRef = useRef(cam); camRef.current = cam
  const fit = (c) => {
    const w = clamp(c.w, minW, Math.max(fullW, v.H / aspect)), h = w * aspect
    const x = w >= fullW ? (fullW - w) / 2 : clamp(c.x, -v.S * 0.5, fullW - w + v.S * 0.5)
    const bottom = v.floor.y + v.S * 0.4 // the slab's foot: nothing to see below it
    const y = h >= bottom ? (bottom - h) / 2 : clamp(c.y, -v.S * 0.5, bottom - h)
    return { w, x, y }
  }
  const set = (c) => setCam(fit(c))
  const centerOn = (p, w = camRef.current.w, at = 0.5) => set({ w, x: p.x - w / 2, y: p.y - w * aspect * at })
  // the window's shape follows the box on screen
  useLayoutEffect(() => {
    if (!big || !box.current) return
    const el = box.current
    const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(); if (r.width > 0) setAspect(r.height / r.width) })
    ro.observe(el)
    return () => ro.disconnect()
  }, [big])
  // follow: whoever's turn it is (and the one walking) stays in the middle part of the window
  useEffect(() => {
    if (!big || !focus) return
    const c = camRef.current, h = c.w * aspect, m = c.w * 0.2
    if (c.fresh) { centerOn(focus, c.w, 0.62); return } // more of the way ahead than behind
    if (focus.x < c.x + m || focus.x > c.x + c.w - m || focus.y < c.y + h * 0.22 || focus.y > c.y + h * 0.82) centerOn(focus, c.w, 0.55)
  }, [big, focus?.key, Math.round((focus?.x || 0) / 8), Math.round((focus?.y || 0) / 8), aspect])
  // drag to pan, pinch to zoom; a drag swallows the click that ends it
  const ptrs = useRef(new Map()), drag = useRef(null), dragged = useRef(false)
  const toSvg = (dx, dy) => { const r = box.current.getBoundingClientRect(); return { x: (dx * camRef.current.w) / r.width, y: (dy * camRef.current.w) / r.width } }
  const onDown = (e) => {
    if (!big) return
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (ptrs.current.size === 1) { drag.current = { x: e.clientX, y: e.clientY, cam: { ...camRef.current } }; dragged.current = false }
    if (ptrs.current.size === 2) { const [a, b] = [...ptrs.current.values()]; drag.current = { pinch: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, cam: { ...camRef.current } }; dragged.current = true }
  }
  const onMove = (e) => {
    if (!big || !ptrs.current.has(e.pointerId) || !drag.current) return
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const d = drag.current
    if (ptrs.current.size >= 2 && d.pinch) {
      const [a, b] = [...ptrs.current.values()], dist = Math.hypot(a.x - b.x, a.y - b.y)
      const r = box.current.getBoundingClientRect(), k = d.pinch / Math.max(1, dist)
      const w = clamp(d.cam.w * k, minW, fullW * 1.05), fx = (d.mid.x - r.left) / r.width, fy = (d.mid.y - r.top) / r.height
      set({ w, x: d.cam.x + fx * (d.cam.w - w), y: d.cam.y + fy * (d.cam.w - w) * aspect })
      return
    }
    if (d.pinch) return
    const dx = e.clientX - d.x, dy = e.clientY - d.y
    if (!dragged.current && Math.hypot(dx, dy) < 8) return
    dragged.current = true
    const s = toSvg(dx, dy)
    set({ w: d.cam.w, x: d.cam.x - s.x, y: d.cam.y - s.y })
  }
  const onUp = (e) => { ptrs.current.delete(e.pointerId); if (!ptrs.current.size) drag.current = null; else if (ptrs.current.size === 1) { const [p] = [...ptrs.current.values()]; drag.current = { x: p.x, y: p.y, cam: { ...camRef.current } } } }
  const onClickCapture = (e) => { if (dragged.current) { e.stopPropagation(); e.preventDefault(); dragged.current = false } }
  const zoom = (k, at) => { const c = camRef.current, w = clamp(c.w * k, minW, fullW * 1.05), p = at || { x: c.x + c.w / 2, y: c.y + (c.w * aspect) / 2 }; set({ w, x: p.x - ((p.x - c.x) * w) / c.w, y: p.y - ((p.y - c.y) * w) / c.w }) }
  const onWheel = (e) => { if (!big) return; const r = box.current.getBoundingClientRect(), c = camRef.current; zoom(e.deltaY > 0 ? 1.15 : 1 / 1.15, { x: c.x + ((e.clientX - r.left) / r.width) * c.w, y: c.y + ((e.clientY - r.top) / r.height) * c.w * aspect }) }
  useEffect(() => { const el = box.current; if (!big || !el) return; const h = (e) => { e.preventDefault(); onWheel(e) }; el.addEventListener('wheel', h, { passive: false }); return () => el.removeEventListener('wheel', h) })
  const onKey = (e) => {
    const c = camRef.current, step = v.S * 2
    const k = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
    if (k) { e.preventDefault(); set({ ...c, x: c.x + k[0], y: c.y + k[1] }) }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); zoom(1 / 1.25) }
    else if (e.key === '-') { e.preventDefault(); zoom(1.25) }
  }
  if (!big) return <svg className="board" viewBox={`0 0 ${v.W.toFixed(0)} ${v.H.toFixed(0)}`} role="group" aria-label={label}>{children}</svg>
  const h = cam.w * aspect
  return (
    <div className="board-cam" ref={box} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onClickCapture={onClickCapture}>
      <svg className="board big" viewBox={`${cam.x.toFixed(1)} ${cam.y.toFixed(1)} ${cam.w.toFixed(1)} ${h.toFixed(1)}`} preserveAspectRatio="xMidYMid meet" role="group" aria-label={label}
        tabIndex={0} onKeyDown={onKey}>
        {children}
      </svg>
      <div className="cam-btns" onPointerDown={(e) => e.stopPropagation()}>
        <button className="icon-btn" onClick={() => zoom(1 / 1.3)} aria-label="Zoom in">＋</button>
        <button className="icon-btn" onClick={() => zoom(1.3)} aria-label="Zoom out">－</button>
        <button className="icon-btn" onClick={() => set({ w: Math.max(fullW, v.H / aspect), x: 0, y: 0 })} aria-label="Show the whole map">⤢</button>
        {me && <button className="icon-btn" onClick={() => centerOn(me, cam.w > fullW * 0.9 ? defW : cam.w)} aria-label="Go to my hero">◎</button>}
      </div>
      {mini && (
        <svg className="cam-mini" viewBox={`0 0 ${v.W.toFixed(0)} ${v.H.toFixed(0)}`} aria-hidden="true" onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); centerOn({ x: ((e.clientX - r.left) / r.width) * v.W, y: ((e.clientY - r.top) / r.height) * v.H }) }}>
          {mini.cells.map(({ c, fill }) => <polygon key={`${c.x},${c.y}`} points={pts(v.tile(c))} fill={fill} />)}
          {mini.dots.map((d) => <circle key={d.id} cx={d.x} cy={d.y} r={v.S * 0.45} className={`mini-dot ${d.side}`} />)}
          <rect className="mini-cam" x={cam.x} y={cam.y} width={cam.w} height={h} />
        </svg>
      )}
    </div>
  )
}
