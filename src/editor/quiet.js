import { isImage, slicePiece } from './model.js'

/**
 * Cut the quiet parts: the pauses in someone talking, found from the
 * waveform the timeline already draws (peaks, `rate` a second), and cut out,
 * keeping a little either side of each so words are not clipped.
 *
 * "Quiet" is judged per piece, between its background level and its
 * speaking level, so a noisy room or a soft voice both work.
 */
const PAD = 0.12

/** Source moments to cut out of a piece: [[from, to], ...]. */
export function quietRuns (p, wave, minGap) {
  if (!wave || !wave.peaks || !wave.rate) return []
  const { peaks, rate } = wave
  const i0 = Math.max(0, Math.floor(p.start * rate))
  const i1 = Math.min(peaks.length, Math.ceil(p.end * rate))
  if (i1 - i0 < rate) return []
  const vals = Array.from(peaks.slice(i0, i1)).sort((a, b) => a - b)
  const floor = vals[Math.floor(vals.length * 0.15)]
  const speech = vals[Math.floor(vals.length * 0.9)]
  if (!(speech > floor + 0.02)) return []
  const level = floor + 0.22 * (speech - floor)
  const runs = []
  let from = null
  for (let i = i0; i <= i1; i++) {
    const quiet = i < i1 && peaks[i] < level
    if (quiet && from === null) from = i
    if (!quiet && from !== null) {
      const a = from / rate
      const b = i / rate
      if (b - a >= minGap) {
        // Keep a little either side; a pause at the very start or end goes whole.
        const s0 = a <= p.start + 0.05 ? p.start : a + PAD
        const s1 = b >= p.end - 0.05 ? p.end : b - PAD
        if (s1 - s0 > 0.1) runs.push([s0, s1])
      }
      from = null
    }
  }
  return runs
}

/**
 * The pieces with their pauses cut out. `waveOf(p)` gives a piece's waveform.
 * Returns { pieces, count, seconds } (how many pauses, how much footage).
 */
export function cutQuiet (pieces, waveOf, minGap) {
  const out = []
  let count = 0
  let seconds = 0
  for (const p of pieces) {
    if (isImage(p)) { out.push(p); continue }
    const runs = quietRuns(p, waveOf(p), minGap)
    if (!runs.length) { out.push(p); continue }
    let at = p.start
    let first = true
    for (const [a, b] of runs) {
      if (a - at >= 0.1) {
        const part = slicePiece(p, at, a)
        if (!first) { delete part.transition; delete part.blend }
        out.push(part)
        first = false
      }
      count++
      seconds += b - a
      at = b
    }
    if (p.end - at >= 0.1) {
      const part = slicePiece(p, at, p.end)
      if (!first) { delete part.transition; delete part.blend }
      out.push(part)
    }
  }
  return { pieces: out.length ? out : pieces, count, seconds }
}
