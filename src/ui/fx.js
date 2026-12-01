// Sounds and haptics for what happens in the game (on by default, Guy 2026-11-25; Tavern settings turns them off).
// Sounds are synthesized with Web Audio (no files, works offline); haptics use navigator.vibrate where it exists
// (Android; iPhones have no web vibration). Every effect also has a visible sign, so nothing depends on sound.
import { getSetting, setSetting } from './store.js'

let ctx = null
const audio = () => {
  if (!ctx) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return null; ctx = new A() }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {})
  return ctx
}
// recorded sounds (Kenney "RPG Audio" + "Impact Sounds", CC0; sounds/*.wav, or inlined by the demo page as window.TQ_SOUNDS)
const SAMPLES = ['step1', 'step2', 'step-stone', 'slash1', 'slash2', 'hit-armor', 'hit-flesh', 'bite', 'thud', 'potion', 'coins', 'page', 'latch']
const SAMPLE_FOR = { step: ['step1', 'step2'], 'step-stone': ['step-stone'], swing: ['slash1', 'slash2'], hit: ['hit-flesh'], 'hit-armor': ['hit-armor'], bite: ['bite'], thud: ['thud'], potion: ['potion'], coins: ['coins'], page: ['page'], latch: ['latch'] }
const VOL = { step: 0.35, 'step-stone': 0.35 }
const buffers = {}
let loading = null
function loadSamples() {
  if (loading || typeof fetch !== 'function') return
  const c = audio(); if (!c) return
  loading = Promise.all(SAMPLES.map(async (n) => {
    try {
      const url = (typeof window !== 'undefined' && window.TQ_SOUNDS?.[n]) || `sounds/${n}.wav`
      const data = await (await fetch(url)).arrayBuffer()
      buffers[n] = await new Promise((ok, no) => c.decodeAudioData(data, ok, no))
    } catch { /* the synthesized sound stays */ }
  }))
}
const playSample = (c, name, v = 0.6) => { const src = c.createBufferSource(), g = c.createGain(); src.buffer = buffers[name]; g.gain.value = v; src.connect(g).connect(c.destination); src.start() }
// iOS starts audio only from a tap: the first tap anywhere unlocks it (and starts loading the recorded sounds)
if (typeof window !== 'undefined') window.addEventListener('pointerdown', () => { if (soundsOn()) { audio(); loadSamples() } }, { once: true, capture: true })

export const soundsOn = () => getSetting('table', {}).sounds !== false
const tone = (c, { f = 440, f2 = null, t = 0, d = 0.15, type = 'sine', v = 0.18 }) => {
  const o = c.createOscillator(), g = c.createGain(), at = c.currentTime + t
  o.type = type; o.frequency.setValueAtTime(f, at); if (f2) o.frequency.exponentialRampToValueAtTime(f2, at + d)
  g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(v, at + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, at + d)
  o.connect(g).connect(c.destination); o.start(at); o.stop(at + d + 0.02)
}
// a burst of filtered noise: swishes, thuds, fire, thunder (no files: a buffer of random samples)
let noiseBuf = null
const noise = (c, { t = 0, d = 0.15, f = 1200, f2 = null, q = 1, filter = 'bandpass', v = 0.12 }) => {
  if (!noiseBuf) { noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate); const a = noiseBuf.getChannelData(0); for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1 }
  const src = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(), at = c.currentTime + t
  src.buffer = noiseBuf; fl.type = filter; fl.Q.value = q; fl.frequency.setValueAtTime(f, at); if (f2) fl.frequency.exponentialRampToValueAtTime(f2, at + d)
  g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(v, at + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, at + d)
  src.connect(fl).connect(g).connect(c.destination); src.start(at); src.stop(at + d + 0.02)
}
// each sound short (≤ 0.6 s) and quiet: a table full of phones
const SOUNDS = {
  hurt: [{ f: 220, f2: 110, d: 0.18, type: 'square', v: 0.08 }],
  down: [{ f: 196, f2: 98, d: 0.35, type: 'sawtooth', v: 0.08 }, { f: 147, f2: 73, t: 0.2, d: 0.4, type: 'sawtooth', v: 0.06 }],
  heal: [{ f: 523, d: 0.12 }, { f: 659, t: 0.1, d: 0.12 }, { f: 784, t: 0.2, d: 0.2 }],
  up: [{ f: 392, d: 0.12 }, { f: 523, t: 0.1, d: 0.25 }],
  turn: [{ f: 587, d: 0.12, type: 'triangle' }, { f: 880, t: 0.12, d: 0.3, type: 'triangle' }],
  crit: [{ f: 523, d: 0.1, type: 'triangle' }, { f: 659, t: 0.08, d: 0.1, type: 'triangle' }, { f: 784, t: 0.16, d: 0.1, type: 'triangle' }, { f: 1047, t: 0.24, d: 0.35, type: 'triangle' }],
  fumble: [{ f: 330, f2: 165, d: 0.4, type: 'triangle', v: 0.1 }],
  'conc-broke': [{ f: 1200, f2: 300, d: 0.3, type: 'triangle', v: 0.08 }],
  level: [{ f: 523, d: 0.14 }, { f: 659, t: 0.14, d: 0.14 }, { f: 784, t: 0.28, d: 0.14 }, { f: 1047, t: 0.42, d: 0.4 }],
  // the board (src/ui/quest.jsx plays them with the animations)
  step: [{ noise: 1, f: 700, d: 0.05, q: 0.7, v: 0.03 }],
  swing: [{ noise: 1, f: 2400, f2: 700, d: 0.16, q: 1.2, v: 0.08 }],
  arrow: [{ noise: 1, f: 3500, f2: 1500, d: 0.22, q: 2, v: 0.06 }, { f: 880, f2: 660, d: 0.06, type: 'triangle', v: 0.04 }],
  hit: [{ f: 140, f2: 60, d: 0.14, v: 0.16 }, { noise: 1, f: 900, d: 0.08, q: 0.8, v: 0.1 }],
  miss: [{ noise: 1, f: 1600, f2: 3000, d: 0.18, q: 1, v: 0.05 }],
  bite: [{ noise: 1, f: 2000, d: 0.03, q: 3, v: 0.12 }, { noise: 1, f: 1500, t: 0.07, d: 0.04, q: 3, v: 0.12 }],
  spell: [{ f: 880, d: 0.12, type: 'triangle', v: 0.06 }, { f: 1320, t: 0.06, d: 0.14, type: 'triangle', v: 0.05 }, { f: 1760, t: 0.12, d: 0.2, type: 'sine', v: 0.04 }],
  fire: [{ noise: 1, f: 500, f2: 200, d: 0.5, filter: 'lowpass', v: 0.16 }, { noise: 1, f: 2500, d: 0.25, q: 0.6, v: 0.04 }],
  thunder: [{ f: 80, f2: 40, d: 0.5, type: 'sawtooth', v: 0.08 }, { noise: 1, f: 300, f2: 90, d: 0.55, filter: 'lowpass', v: 0.2 }],
  gas: [{ noise: 1, f: 600, d: 0.5, q: 0.5, v: 0.08 }],
  web: [{ noise: 1, f: 4000, f2: 2500, d: 0.2, q: 4, v: 0.05 }],
  thud: [{ f: 90, f2: 45, d: 0.2, v: 0.16 }, { noise: 1, f: 400, d: 0.12, filter: 'lowpass', v: 0.12 }],
  zap: [{ f: 1400, f2: 300, d: 0.14, type: 'sawtooth', v: 0.05 }, { f: 1600, f2: 400, t: 0.1, d: 0.12, type: 'sawtooth', v: 0.04 }],
  roar: [{ f: 110, f2: 70, d: 0.45, type: 'sawtooth', v: 0.09 }, { noise: 1, f: 500, f2: 250, d: 0.45, q: 0.7, v: 0.07 }],
  chime: [{ f: 1318, d: 0.25, v: 0.05 }, { f: 1760, t: 0.08, d: 0.3, v: 0.04 }, { f: 2093, t: 0.16, d: 0.35, v: 0.03 }],
  'step-stone': [{ noise: 1, f: 1200, d: 0.04, q: 0.7, v: 0.03 }],
  'hit-armor': [{ f: 700, f2: 400, d: 0.12, type: 'triangle', v: 0.08 }, { noise: 1, f: 2500, d: 0.08, q: 1, v: 0.08 }],
  coins: [{ f: 2000, d: 0.05, type: 'triangle', v: 0.05 }, { f: 2600, t: 0.06, d: 0.06, type: 'triangle', v: 0.05 }],
  page: [{ noise: 1, f: 3000, f2: 1500, d: 0.18, q: 0.6, v: 0.04 }],
  latch: [{ f: 900, d: 0.04, type: 'square', v: 0.04 }],
  potion: [{ f: 600, f2: 900, d: 0.06, v: 0.06 }, { f: 700, f2: 1000, t: 0.08, d: 0.06, v: 0.06 }, { f: 800, f2: 1200, t: 0.16, d: 0.08, v: 0.06 }],
}
const BUZZ = { hurt: [40], down: [80, 60, 80], turn: [30, 40, 30], crit: [20, 30, 20, 30, 60], 'conc-broke': [50], level: [30, 30, 30] }

/** Play what happened: a sound (if on) and a short buzz (where phones can). */
export function feel(kind) {
  if (!kind) return
  if (soundsOn()) {
    const c = audio()
    if (c) {
      const names = (SAMPLE_FOR[kind] || []).filter((n) => buffers[n])
      if (names.length) playSample(c, names[Math.floor(Math.random() * names.length)], VOL[kind] ?? 0.6)
      else { loadSamples(); for (const n of SOUNDS[kind] || []) (n.noise ? noise : tone)(c, n) }
    }
  }
  if (BUZZ[kind] && navigator.vibrate && soundsOn()) try { navigator.vibrate(BUZZ[kind]) } catch {}
}
/** Effects that start outside the sheet (a critical hit from roll()) reach the avatar through this event. */
export const announce = (kind, text = '') => { window.dispatchEvent(new CustomEvent('tq-fx', { detail: { kind, text } })); feel(kind) }

/** Turn sounds (and buzzes) on or off for this phone (the Tavern setting). */
export const setSounds = (on) => { setSetting('table', { ...getSetting('table', {}), sounds: !!on }) }
