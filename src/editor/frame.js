// The finished frame's shape and size. Must match ASPECTS and frameSize on
// the server, which renders the export, so text drawn here lands in place.
export const ASPECTS = { '9:16': 9 / 16, '1:1': 1, '4:5': 4 / 5, '16:9': 16 / 9, '3:4': 3 / 4 }

const even = (n) => Math.max(2, Math.round(n / 2) * 2)

/**
 * Where the video sits in the frame (Canvas: Size and Position): `s` times
 * the size that just fits (1), its middle at x, y across and down the frame.
 * Null when it is simply fitted in the middle.
 */
export function placeOf (look) {
  const p = look && look.place
  if (!p) return null
  const s = Math.min(Math.max(Number(p.s) || 1, 0.5), 3)
  const x = Math.min(Math.max(Number.isFinite(Number(p.x)) ? Number(p.x) : 0.5, 0), 1)
  const y = Math.min(Math.max(Number.isFinite(Number(p.y)) ? Number(p.y) : 0.5, 0), 1)
  return Math.abs(s - 1) < 1e-3 && Math.abs(x - 0.5) < 1e-3 && Math.abs(y - 0.5) < 1e-3 ? null : { s, x, y }
}

export function frameSize (info, look) {
  const crop = look.crop
  const vw = info.width * (crop ? crop.w : 1)
  const vh = info.height * (crop ? crop.h : 1)
  const A = ASPECTS[look.canvas]
  let W = vw
  let H = vh
  if (A && vw / vh > A + 0.01) H = vw / A
  else if (A && vw / vh < A - 0.01) W = vh * A
  const scale = Math.min(1, 1920 / Math.max(W, H))
  return { W: even(W * scale), H: even(H * scale) }
}
