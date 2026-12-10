/**
 * Speed curves: the maths shared by the editor's preview (model.js) and the
 * export (server/speed.js), so what plays is exactly what is exported.
 *
 * A piece's speed is a list of points, `knots`, each { u, v }: u is how far
 * through the piece's footage (0 at its start, 1 at its end) and v the speed
 * there (0.1 to 10). Between two points the speed changes evenly across the
 * footage. A steady speed is two points at the same speed; "slow then fast"
 * is two points at different speeds; a curve is any number of points.
 *
 * With speed v(u) changing evenly from a to b over L seconds of footage, the
 * time it takes to play is the integral of L / v, which has a closed form
 * both ways, so nothing is approximated.
 */
export const SPEED_MIN = 0.1
export const SPEED_MAX = 10
export const MAX_KNOTS = 40

export const clampSpeed = (v) => Math.min(Math.max(Number(v) || 1, SPEED_MIN), SPEED_MAX)

/** Timeline seconds to play u of L seconds of footage going from speed a to b. */
export const spanOf = (L, a, b, u = 1) => (Math.abs(b - a) < 1e-6 ? (L * u) / a : (L / (b - a)) * Math.log((a + (b - a) * u) / a))

/** The other way: how much (0 to 1) of that footage has played after t seconds. */
const partAfter = (L, a, b, t) => (Math.abs(b - a) < 1e-6 ? (t * a) / L : (a * (Math.exp((t * (b - a)) / L) - 1)) / (b - a))

/**
 * Points made safe: numbers, in order, inside 0 to 1, a point at each end,
 * none on top of another, at most MAX_KNOTS. Null if there is nothing usable.
 */
export function cleanKnots (list) {
  if (!Array.isArray(list)) return null
  let k = list
    .filter((p) => p && Number.isFinite(Number(p.u)) && Number.isFinite(Number(p.v)))
    .map((p) => ({ u: Math.min(Math.max(Number(p.u), 0), 1), v: clampSpeed(p.v) }))
    .sort((a, b) => a.u - b.u)
  if (!k.length) return null
  const out = []
  for (const p of k) {
    if (out.length && p.u - out[out.length - 1].u < 1e-4) out[out.length - 1] = p
    else out.push(p)
  }
  k = out
  if (k[0].u > 0) k.unshift({ u: 0, v: k[0].v })
  if (k[k.length - 1].u < 1) k.push({ u: 1, v: k[k.length - 1].v })
  if (k.length === 1) k.push({ u: 1, v: k[0].v })
  if (k.length > MAX_KNOTS) k = [...k.slice(0, MAX_KNOTS - 1), k[k.length - 1]]
  return k
}

/**
 * A piece's points from what it stores: `curve` (any number of points), or
 * `speed` with an optional `speedEnd` (the older steady speed and ramp).
 * Null at normal speed.
 */
/**
 * A smooth curve through the points (Smooth): the speed eases in and out of
 * each one instead of turning a sharp corner. A monotone cubic through the
 * points, on the log of the speed (so halving and doubling bend alike), flat
 * at every peak, dip and end, then sampled into short straight stretches, so
 * all the closed-form timing above still applies unchanged.
 */
export function easeKnots (k) {
  if (!k || k.length < 2) return k
  const n = k.length
  const xs = k.map((q) => q.u)
  const ys = k.map((q) => Math.log(q.v))
  const d = []
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / Math.max(1e-9, xs[i + 1] - xs[i]))
  const m = new Array(n).fill(0)
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue }
    const a = m[i] / d[i]
    const b = m[i + 1] / d[i]
    const h = a * a + b * b
    if (h > 9) { const t = 3 / Math.sqrt(h); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i] }
  }
  const per = Math.max(1, Math.floor((MAX_KNOTS - 1) / (n - 1)))
  const out = []
  for (let i = 0; i < n - 1; i++) {
    const h = xs[i + 1] - xs[i]
    for (let s = 0; s < per; s++) {
      const t = s / per
      const t2 = t * t
      const t3 = t2 * t
      const y = (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1]
      out.push({ u: xs[i] + t * h, v: clampSpeed(Math.exp(y)) })
    }
  }
  out.push({ u: 1, v: k[n - 1].v })
  return out
}

/** The points as placed (before Smooth), or null at normal speed. */
export function placedKnots (p) {
  if (!p) return null
  if (Array.isArray(p.curve)) return cleanKnots(p.curve)
  if (p.speed != null || p.speedEnd != null) {
    const a = clampSpeed(p.speed ?? 1)
    return [{ u: 0, v: a }, { u: 1, v: p.speedEnd != null ? clampSpeed(p.speedEnd) : a }]
  }
  return null
}

export function knotsOf (p) {
  if (!p) return null
  let k = null
  if (Array.isArray(p.curve)) {
    k = cleanKnots(p.curve)
    if (p.ease && k && k.length >= 2 && !isSteady(k)) k = easeKnots(k)
  }
  else if (p.speed != null || p.speedEnd != null) {
    const a = clampSpeed(p.speed ?? 1)
    k = [{ u: 0, v: a }, { u: 1, v: p.speedEnd != null ? clampSpeed(p.speedEnd) : a }]
  }
  if (!k || k.every((q) => q.v === 1)) return null
  return k
}

export const isSteady = (k) => !k || k.every((q) => q.v === k[0].v)

/** Speed at u (0 to 1) of the footage. */
export function speedAt (k, u) {
  if (!k) return 1
  if (u <= 0) return k[0].v
  if (u >= 1) return k[k.length - 1].v
  for (let i = 1; i < k.length; i++) {
    if (u <= k[i].u) {
      const a = k[i - 1]
      const b = k[i]
      return b.u - a.u < 1e-9 ? b.v : a.v + ((b.v - a.v) * (u - a.u)) / (b.u - a.u)
    }
  }
  return k[k.length - 1].v
}

/** Timeline seconds to play footage up to u, for L seconds of footage. */
export function timeTo (L, k, u) {
  if (!k) return L * u
  let t = 0
  for (let i = 1; i < k.length; i++) {
    const a = k[i - 1]
    const b = k[i]
    const Ls = L * (b.u - a.u)
    if (Ls <= 0) continue
    if (u >= b.u) { t += spanOf(Ls, a.v, b.v, 1); continue }
    if (u > a.u) t += spanOf(Ls, a.v, b.v, (u - a.u) / (b.u - a.u))
    break
  }
  return t
}

/** How long L seconds of footage take to play. */
export const lengthWith = (L, k) => (k ? timeTo(L, k, 1) : L)

/** The other way: how far (0 to 1) through the footage it is after t seconds. */
export function partAt (L, k, t) {
  if (!k) return L > 0 ? t / L : 0
  if (t <= 0) return 0
  let acc = 0
  for (let i = 1; i < k.length; i++) {
    const a = k[i - 1]
    const b = k[i]
    const Ls = L * (b.u - a.u)
    if (Ls <= 0) continue
    const T = spanOf(Ls, a.v, b.v, 1)
    if (t <= acc + T) return a.u + (b.u - a.u) * partAfter(Ls, a.v, b.v, t - acc)
    acc += T
  }
  return 1
}

/** The points of the part of the footage from u0 to u1, stretched to 0 to 1 again. */
export function sliceKnots (k, u0, u1) {
  if (!k || u1 - u0 < 1e-9) return k
  const out = [{ u: 0, v: speedAt(k, u0) }]
  for (const q of k) if (q.u > u0 + 1e-9 && q.u < u1 - 1e-9) out.push({ u: (q.u - u0) / (u1 - u0), v: q.v })
  out.push({ u: 1, v: speedAt(k, u1) })
  return out
}

/** Rounded for saving, so edits stay small and compare cleanly. */
export const tidyKnots = (k) => k.map((q) => ({ u: Math.round(q.u * 10000) / 10000, v: Math.round(q.v * 1000) / 1000 }))

/** Ready-made curves to start from, then drag about. */
export const CURVES = [
  { id: 'middle', name: 'Slow in the middle', knots: [{ u: 0, v: 1.5 }, { u: 0.38, v: 1.5 }, { u: 0.5, v: 0.3 }, { u: 0.62, v: 1.5 }, { u: 1, v: 1.5 }] },
  { id: 'start', name: 'Slow start', knots: [{ u: 0, v: 0.3 }, { u: 0.3, v: 0.5 }, { u: 0.45, v: 1.5 }, { u: 1, v: 1.5 }] },
  { id: 'end', name: 'Slow finish', knots: [{ u: 0, v: 1.5 }, { u: 0.55, v: 1.5 }, { u: 0.7, v: 0.5 }, { u: 1, v: 0.3 }] },
  { id: 'up', name: 'Speeding up', knots: [{ u: 0, v: 0.5 }, { u: 0.5, v: 1 }, { u: 1, v: 3 }] },
  { id: 'flash', name: 'Quick flashes', knots: [{ u: 0, v: 1 }, { u: 0.15, v: 3 }, { u: 0.3, v: 0.5 }, { u: 0.45, v: 3 }, { u: 0.6, v: 0.5 }, { u: 0.75, v: 3 }, { u: 0.9, v: 0.5 }, { u: 1, v: 1 }] }
]
