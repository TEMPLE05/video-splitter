/**
 * Raising or lowering the voice in the preview (the Voice pitch dial), through
 * public/pitch-worklet.js. A video's sound only goes through it once a piece
 * with a changed pitch first plays on that video, so editing without the dial
 * is untouched. After that the sound stays routed through it, passing straight
 * through whenever the pitch is natural.
 */
let ctx = null
let ready = null
const nodes = new WeakMap() // video element -> { node, pending }

function context () {
  if (!ctx) {
    ctx = new AudioContext()
    ready = ctx.audioWorklet.addModule('/pitch-worklet.js')
  }
  return ctx
}

/** Plays `el`'s sound `tone` semitones higher (or lower, when negative). */
export function setTone (el, tone, muted) {
  if (!el) return
  const ratio = 2 ** ((Number(tone) || 0) / 12)
  let n = nodes.get(el)
  if (!n) {
    if (Math.abs(ratio - 1) < 1e-3) return
    n = { node: null, ratio, muted }
    nodes.set(el, n)
    const c = context()
    ready.then(() => {
      const node = new AudioWorkletNode(c, 'pitch-shifter', { outputChannelCount: [2] })
      c.createMediaElementSource(el).connect(node).connect(c.destination)
      n.node = node
      apply(n)
    }).catch(() => { nodes.delete(el) })
  }
  // Called many times a second while playing: only real changes go through.
  if (n.node && n.ratio === ratio && n.muted === muted) return
  n.ratio = ratio
  n.muted = muted
  apply(n)
  if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {})
}

function apply (n) {
  if (!n.node) return
  const t = n.node.context.currentTime
  n.node.parameters.get('ratio').setValueAtTime(n.ratio, t)
  n.node.parameters.get('gain').setValueAtTime(n.muted ? 0 : 1, t)
}
