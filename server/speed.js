import { SPEED_MAX, SPEED_MIN, cleanKnots, isSteady, knotsOf, lengthWith, partAt, spanOf, timeTo } from '../src/editor/curve.js'

/**
 * Speed, as the editor sets it on a piece: a steady speed, a ramp from one
 * speed to another, or a curve through any number of points, with the voice
 * kept or let go high and low, and optional smooth slow motion. The maths is
 * src/editor/curve.js, which the editor's preview uses too.
 *
 * Between two points the speed changes evenly, so the time to play the
 * footage has a closed form (see curve.js) and the picture is retimed
 * exactly, one stretch per pair of points. Sound cannot follow a curve in one
 * filter, so a changing speed's sound is played in short steps, each at its
 * own steady speed, which sounds the same.
 */
export { SPEED_MAX, SPEED_MIN }

const n6 = (v) => Number(v).toFixed(6)

/**
 * The speed settings of a piece from a request, or null at normal speed:
 * { knots, a, b, steady, pitch, tone, smooth }, a and b being the speeds at
 * its two ends, tone the voice raised or lowered in semitones (-12 to 12).
 */
export function cleanSpeed (seg) {
  if (!seg) return null
  const tone = toneOf(seg)
  let k = Array.isArray(seg.curve) ? cleanKnots(seg.curve) : knotsOf(seg)
  if (!k || k.every((q) => q.v === 1)) {
    // Normal speed, but the voice raised or lowered: still needs its sound redone.
    if (!tone) return null
    k = [{ u: 0, v: 1 }, { u: 1, v: 1 }]
  }
  const slowest = Math.min(...k.map((q) => q.v))
  return {
    knots: k,
    a: k[0].v,
    b: k[k.length - 1].v,
    steady: isSteady(k),
    pitch: seg.pitch === 'shift' ? 'shift' : 'keep',
    tone,
    smooth: Boolean(seg.smooth) && slowest < 1
  }
}

/** How long a video piece lasts in the edit. */
export const playedLength = (p) => (p.speed ? lengthWith(p.end - p.start, p.speed.knots) : p.end - p.start)

/**
 * The setpts filter that retimes a piece's picture, given how much footage
 * the input has before the piece (borrowed for a transition, in source
 * seconds). Empty at normal speed.
 */
export function pictureSpeed (p, before) {
  const sp = p.speed
  if (!sp) return ''
  if (sp.steady) return `setpts=(PTS-STARTPTS)/${n6(sp.a)},`
  const L = p.end - p.start
  const k = sp.knots
  const X = '((PTS-STARTPTS)*TB)'
  const Bt = before / sp.a
  // Before the piece at its first speed, through each stretch between two
  // points on its own closed form, after it at its last speed.
  let e = `${n6(Bt + lengthWith(L, k))}+(${X}-${n6(before + L)})/${n6(sp.b)}`
  for (let i = k.length - 1; i >= 1; i--) {
    const a = k[i - 1]
    const b = k[i]
    const Ls = L * (b.u - a.u)
    if (Ls <= 1e-9) continue
    const s0 = before + L * a.u // where this stretch starts in the input
    const t0 = Bt + timeTo(L, k, a.u) // and on the timeline
    const into = `(${X}-${n6(s0)})`
    const here = Math.abs(b.v - a.v) < 1e-6
      ? `${n6(t0)}+${into}/${n6(a.v)}`
      : `${n6(t0)}+${n6(Ls / (b.v - a.v))}*log((${n6(a.v)}+${n6((b.v - a.v) / Ls)}*${into})/${n6(a.v)})`
    e = `if(lt(${X},${n6(s0 + Ls)}),${here},${e})`
  }
  e = `if(lt(${X},${n6(before)}),${X}/${n6(sp.a)},${e})`
  return `setpts='(${e})/TB',`
}

/** Made-up in-between frames for smooth slow motion; empty when not asked for. */
export const smoothFrames = (p, fps) => (p.speed && p.speed.smooth ? `minterpolate=fps=${fps}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1,` : '')

/** The voice raised or lowered, in semitones, from a request: -12 to 12. */
export const toneOf = (seg) => {
  const t = Math.round((Number(seg && seg.tone) || 0) * 2) / 2
  return Math.min(Math.max(t, -12), 12)
}

/** Faster or slower without touching the pitch; atempo takes 0.5 to 2 at a time, so bigger changes chain. */
function atempo (k) {
  if (Math.abs(k - 1) < 1e-4) return ''
  const parts = []
  let r = k
  while (r > 2) { parts.push(2); r /= 2 }
  while (r < 0.5) { parts.push(0.5); r /= 0.5 }
  parts.push(r)
  return parts.map((x) => `atempo=${n6(x)}`).join(',')
}

/**
 * One steady change of speed for sound at `rate` samples a second, the voice
 * following the speed (`pitch` 'shift': played faster, so higher, like a
 * record) or keeping its pitch.
 */
function tempo (k, pitch, rate) {
  if (Math.abs(k - 1) < 1e-4) return 'anull'
  if (pitch === 'shift') return `asetrate=${Math.max(1000, Math.round(rate * k))},aresample=${rate}`
  return atempo(k)
}

// Rubber Band (FFmpeg's rubberband filter) changes pitch cleanly; the server
// says at start whether this FFmpeg has it.
let rubberband = false
export function useRubberband (yes) { rubberband = Boolean(yes) }

/**
 * The Voice pitch dial: the sound raised or lowered by `tone` semitones,
 * keeping its length. Rubber Band when there is one, as music apps do it;
 * otherwise faster-then-slowed, which smears a little.
 */
function toneFilter (tone, rate, fast) {
  if (!tone) return ''
  const f = 2 ** (tone / 12)
  // The preview asks for the quicker setting, so it can play almost at once;
  // the export always takes the best.
  if (rubberband) return fast ? `rubberband=pitch=${n6(f)}:pitchq=speed:channels=together` : `rubberband=pitch=${n6(f)}:pitchq=quality:window=standard`
  return `asetrate=${Math.max(1000, Math.round(rate * f))},aresample=${rate},${atempo(1 / f)}`
}

/**
 * Filter text that plays a piece's sound at its speed. `input` is the sound
 * already in the wanted format; `before` and `after` are footage beyond the
 * piece in source seconds. Returns the text, ending at `output`.
 */
export function soundSpeed (p, input, output, before, after, rate, tag, fast = false) {
  const sp = p.speed
  if (!sp) return `${input}anull${output}`
  // The dial's change of pitch comes last, over the whole piece at once.
  const tone = toneFilter(sp.tone, rate, fast)
  if (tone) return speedOnly(p, input, `[tn${tag}]`, before, after, rate, tag) + `;[tn${tag}]${tone}${output}`
  return speedOnly(p, input, output, before, after, rate, tag)
}

function speedOnly (p, input, output, before, after, rate, tag) {
  const sp = p.speed
  if (sp.steady) return `${input}${tempo(sp.a, sp.pitch, rate)}${output}`
  // Steps: the footage before at the first speed, the curve in pieces of
  // about a quarter second each, the footage after at the last speed.
  const L = p.end - p.start
  const T = lengthWith(L, sp.knots)
  const n = Math.min(120, Math.max(4, Math.ceil(T / 0.25)))
  const steps = []
  if (before > 0.001) steps.push({ s0: 0, s1: before, k: sp.a })
  // Equal timeline steps, so each one's footage follows from the curve.
  const srcAt = (t) => partAt(L, sp.knots, t) * L
  for (let i = 0; i < n; i++) {
    const t0 = (T * i) / n
    const t1 = (T * (i + 1)) / n
    const s0 = srcAt(t0)
    const s1 = i === n - 1 ? L : srcAt(t1)
    steps.push({ s0: before + s0, s1: before + s1, k: (s1 - s0) / (t1 - t0) })
  }
  if (after > 0.001) steps.push({ s0: before + L, s1: before + L + after, k: sp.b })
  const labels = steps.map((_, j) => `[sp${tag}_${j}]`)
  const outs = steps.map((_, j) => `[sq${tag}_${j}]`)
  const parts = [`${input}asetpts=PTS-STARTPTS,asplit=${steps.length}${labels.join('')}`]
  steps.forEach((st, j) => {
    parts.push(`${labels[j]}atrim=start=${n6(st.s0)}:end=${n6(st.s1)},asetpts=PTS-STARTPTS,${tempo(st.k, sp.pitch, rate)}${outs[j]}`)
  })
  parts.push(`${outs.join('')}concat=n=${steps.length}:v=0:a=1${output}`)
  return parts.join(';')
}

/** How far into a piece, on the timeline, a moment of its footage plays. */
export function intoOf (p, source) {
  const sp = p.speed
  if (!sp) return source - p.start
  const L = p.end - p.start
  if (source <= p.start) return (source - p.start) / sp.a
  if (source >= p.end) return lengthWith(L, sp.knots) + (source - p.end) / sp.b
  return timeTo(L, sp.knots, (source - p.start) / L)
}


