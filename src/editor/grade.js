/**
 * The Look tool: how the picture is toned, as the editor shows it and the
 * export makes it. Texts and captions sit on top and are never darkened.
 *
 *   bright    -1 (darker) to 1 (brighter), 0 as filmed
 *   mood       0 to 1: less colour and more contrast, the moody, dark look
 *   vignette   0 to 1: the edges shaded so the eye goes to the middle
 *   vx, vy     where the middle of the vignette is (0 to 1 across, down)
 *
 * The preview uses CSS filters and a gradient; the export uses FFmpeg's
 * colorchannelmixer, eq and vignette. The numbers are chosen so both look
 * the same.
 */
export const PLAIN_GRADE = { bright: 0, mood: 0, vignette: 0, vx: 0.5, vy: 0.5 }

/** Ready-made looks. */
export const GRADES = [
  { id: 'none', name: 'As filmed', grade: PLAIN_GRADE },
  { id: 'moody', name: 'Moody', grade: { bright: -0.15, mood: 0.6, vignette: 0.5, vx: 0.5, vy: 0.5 } },
  { id: 'dark', name: 'Darker', grade: { bright: -0.3, mood: 0.2, vignette: 0.3, vx: 0.5, vy: 0.5 } },
  { id: 'spot', name: 'Spotlight', grade: { bright: -0.05, mood: 0.25, vignette: 0.85, vx: 0.5, vy: 0.5 } }
]

const clamp = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(Math.max(Number(v), lo), hi) : d)

/** A look made safe, or null when it changes nothing. */
export function cleanGrade (g) {
  if (!g || typeof g !== 'object') return null
  const out = {
    bright: clamp(g.bright, -1, 1, 0),
    mood: clamp(g.mood, 0, 1, 0),
    vignette: clamp(g.vignette, 0, 1, 0),
    vx: clamp(g.vx, 0, 1, 0.5),
    vy: clamp(g.vy, 0, 1, 0.5)
  }
  return out.bright || out.mood || out.vignette ? out : null
}

/** The three numbers both sides use: brightness multiplier, saturation, contrast. */
export function toneOf (g) {
  return {
    k: (1 + 0.5 * g.bright) * (1 - 0.12 * g.mood),
    sat: 1 - 0.65 * g.mood,
    con: 1 + 0.35 * g.mood
  }
}

/** CSS filter for the picture in the preview. */
export function cssFilter (g) {
  const c = cleanGrade(g)
  if (!c) return ''
  const { k, sat, con } = toneOf(c)
  return `brightness(${k.toFixed(3)}) saturate(${sat.toFixed(3)}) contrast(${con.toFixed(3)})`
}

/** CSS for the vignette laid over the picture in the preview. */
export function cssVignette (g) {
  const c = cleanGrade(g)
  if (!c || !c.vignette) return null
  const a = (0.25 + 0.6 * c.vignette).toFixed(3)
  const inner = Math.round(62 - 30 * c.vignette)
  return `radial-gradient(ellipse farthest-corner at ${(c.vx * 100).toFixed(1)}% ${(c.vy * 100).toFixed(1)}%, rgba(0,0,0,0) ${inner}%, rgba(0,0,0,${a}) 100%)`
}

/** FFmpeg filters for the export, or '' when there is nothing to do. */
export function ffmpegGrade (g) {
  const c = cleanGrade(g)
  if (!c) return ''
  const { k, sat, con } = toneOf(c)
  const parts = []
  if (Math.abs(k - 1) > 1e-3) parts.push(`colorchannelmixer=rr=${k.toFixed(4)}:gg=${k.toFixed(4)}:bb=${k.toFixed(4)}`)
  if (Math.abs(sat - 1) > 1e-3 || Math.abs(con - 1) > 1e-3) parts.push(`eq=contrast=${con.toFixed(4)}:saturation=${sat.toFixed(4)}`)
  if (c.vignette) parts.push(`vignette=angle=${(0.25 + 0.6 * c.vignette).toFixed(4)}:x0=w*${c.vx.toFixed(4)}:y0=h*${c.vy.toFixed(4)}`)
  return parts.join(',')
}
