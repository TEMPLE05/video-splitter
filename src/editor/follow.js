import { intoAt, isImage, lengthOf, offsets, sourceAt, total as totalOf } from './model.js'

/**
 * Captions that follow the video.
 *
 * Captions are worked out from what is heard, at timeline times. Left at
 * those times they drift as soon as the edit changes: a piece slowed down or
 * given a speed curve, trimmed, split, moved or deleted. So each caption
 * word is also pinned to where it was heard:
 *
 *   { c: clipId, s: seconds }   a moment of a clip's footage, or
 *   { snd: soundId, f: seconds }   a moment of an added sound's file.
 *
 * Whenever the pieces or the sounds change, the captions are placed again
 * from their pins. A word whose footage was cut out goes; a caption with no
 * words left is put aside (in `offCaptions`) and comes back if its footage
 * does. A caption moved or retimed by hand is pinned again where it now is.
 */

const EPS = 1e-3

/** Where timeline moment T comes from: a clip's footage or an added sound. */
export function pinAt (pieces, sounds, mainId, T, from = 'clip') {
  if (from !== 'clip') {
    const x = (sounds || []).find((q) => T >= q.at - EPS && T <= q.at + q.len + EPS)
    if (x) return { snd: x.id, f: x.from + (T - x.at) }
    if (from === 'sounds') return null
  }
  const offs = offsets(pieces)
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i]
    const len = lengthOf(p)
    if (T < offs[i] - EPS || T > offs[i] + len + EPS) continue
    if (isImage(p)) return null
    // Into the piece, in footage: the piece's own timing, curve and all.
    const s = sourceAt(p, Math.min(Math.max(T - offs[i], 0), len))
    return { c: p.src || mainId, s }
  }
  return null
}

/**
 * Where a pin is on the timeline now, or null if its moment is no longer in
 * the edit. Footage used twice is found nearest `near`.
 */
export function timeOf (pieces, sounds, mainId, pin, near) {
  if (!pin) return null
  if (pin.snd) {
    const x = (sounds || []).find((q) => q.id === pin.snd)
    if (!x || pin.f < x.from - EPS || pin.f > x.from + x.len + EPS) return null
    return x.at + (pin.f - x.from)
  }
  const offs = offsets(pieces)
  let best = null
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i]
    if (isImage(p) || (p.src || mainId) !== pin.c) continue
    if (pin.s < p.start - EPS || pin.s > p.end + EPS) continue
    const t = offs[i] + intoAt(p, Math.min(Math.max(pin.s, p.start), p.end))
    if (best === null || (near != null && Math.abs(t - near) < Math.abs(best - near))) best = t
  }
  return best
}

/** A caption with every word, and its own start and end, pinned. */
export function pinCaption (c, pieces, sounds, mainId, from) {
  const pin = (T) => pinAt(pieces, sounds, mainId, T, from)
  return {
    ...c,
    from,
    pins: { a: pin(c.start), b: pin(c.end) },
    words: (c.words || []).map((w) => ({ ...w, pa: pin(w.a), pb: pin(w.b) }))
  }
}

/** Where a pinned caption sits in this edit, or null if none of it is left. */
function place (c, pieces, sounds, mainId) {
  const at = (pin, near) => timeOf(pieces, sounds, mainId, pin, near)
  const words = []
  for (const w of c.words || []) {
    const a = at(w.pa, w.a)
    const b = at(w.pb, w.b)
    if (a == null || b == null || b < a) continue
    words.push({ ...w, a, b })
  }
  if (c.words && c.words.length && !words.length) return null
  let start = at(c.pins && c.pins.a, c.start)
  let end = at(c.pins && c.pins.b, c.end)
  if (words.length) {
    // Never narrower than its words, and only as wide as the footage left.
    start = start == null ? words[0].a : Math.min(start, words[0].a)
    end = end == null ? words[words.length - 1].b : Math.max(end, words[words.length - 1].b)
    if (words.length < c.words.length) {
      start = words[0].a
      end = Math.max(words[words.length - 1].b, start + 0.3)
    }
  }
  if (start == null || end == null || !(end > start)) return null
  const lost = c.words && words.length < c.words.length
  return { ...c, start, end, words, ...(lost ? { text: words.map((w) => w.w).join(' ') } : {}) }
}

const same = (x, y) => Math.abs(x - y) < 1e-4

/** Whether a caption is where its pins say, i.e. it was not moved by hand. */
function inPlace (c, pieces, sounds, mainId) {
  if (!c.pins) return false
  const p = place(c, pieces, sounds, mainId)
  return Boolean(p) && same(p.start, c.start) && same(p.end, c.end) &&
    (c.words || []).every((w, i) => p.words[i] && same(p.words[i].a, w.a) && same(p.words[i].b, w.b))
}

/**
 * The edit after a change, with its captions following it. `before` is the
 * edit as it was: pieces or sounds that changed move the captions; captions
 * that changed by hand are pinned again where they now are.
 */
export function follow (next, before, mainId) {
  const texts = next.texts || []
  if (!texts.some((x) => x.caption) && !(next.offCaptions || []).length) return next
  const cutsChanged = !before || next.pieces !== before.pieces || next.sounds !== before.sounds
  const textsChanged = !before || next.texts !== before.texts

  // Captions edited by hand, or from an older edit that has no pins yet:
  // pinned where they are, in the edit as it was before this change.
  const ref = before || next
  const old = new Map((before && before.texts ? before.texts : []).map((x) => [x.id, x]))
  let out = texts
  if (textsChanged || texts.some((x) => x.caption && !x.pins)) {
    out = texts.map((x) => {
      if (!x.caption) return x
      const was = old.get(x.id)
      const moved = !x.pins || (textsChanged && was && was !== x && !inPlace(x, ref.pieces, ref.sounds || [], mainId))
      return moved ? pinCaption(x, ref.pieces, ref.sounds || [], mainId, x.from || 'clip') : x
    })
  }
  if (!cutsChanged) return out === texts ? next : { ...next, texts: out }

  // The cuts changed: every pinned caption, and those put aside, find their place.
  const kept = []
  const off = []
  const len = totalOf(next.pieces)
  for (const x of [...out, ...(next.offCaptions || [])]) {
    if (!x.caption || !x.pins) { kept.push(x); continue }
    const p = place(x, next.pieces, next.sounds || [], mainId)
    if (p && p.start < len) kept.push(p)
    else off.push(x)
  }
  return { ...next, texts: kept, offCaptions: off }
}
