/**
 * The editor's preview of a raised or lowered voice (the Voice pitch dial).
 *
 * A pitch shifter of the simplest kind that sounds fine for a preview: the
 * sound goes into a short delay line and is read back by two taps that move
 * through it a little faster (higher) or slower (lower) than it is written,
 * each fading in and out half a cycle apart so the jumps never show. The
 * export does it properly with FFmpeg; this only has to sound close.
 *
 * `ratio` is the change of pitch (2 an octave up, 0.5 an octave down);
 * `gain` is 0 while the preview is muted.
 */
class PitchShifter extends AudioWorkletProcessor {
  static get parameterDescriptors () {
    return [
      { name: 'ratio', defaultValue: 1, minValue: 0.25, maxValue: 4, automationRate: 'k-rate' },
      { name: 'gain', defaultValue: 1, minValue: 0, maxValue: 1, automationRate: 'k-rate' }
    ]
  }

  constructor () {
    super()
    this.win = Math.round(sampleRate * 0.06) // 60 ms of sound under each tap
    this.size = this.win * 4
    this.bufs = [new Float32Array(this.size), new Float32Array(this.size)]
    this.w = 0
    this.phase = 0
  }

  read (buf, pos) {
    const n = this.size
    let p = pos % n
    if (p < 0) p += n
    const i = Math.floor(p)
    const f = p - i
    return buf[i] * (1 - f) + buf[(i + 1) % n] * f
  }

  process (inputs, outputs, params) {
    const input = inputs[0]
    const output = outputs[0]
    const ratio = params.ratio[0]
    const gain = params.gain[0]
    if (!input || !input.length) return true
    const frames = input[0].length
    const plain = Math.abs(ratio - 1) < 1e-3
    for (let ch = 0; ch < output.length; ch++) {
      const inp = input[Math.min(ch, input.length - 1)]
      const out = output[ch]
      const buf = this.bufs[Math.min(ch, 1)]
      let w = this.w
      let phase = this.phase
      for (let i = 0; i < frames; i++) {
        buf[w] = inp[i]
        if (plain) {
          out[i] = inp[i] * gain
        } else {
          // Two taps half a cycle apart; each one's delay shrinks (higher) or
          // grows (lower) and wraps, and it is silent at the wrap.
          const p1 = phase
          const p2 = (phase + 0.5) % 1
          const g1 = 1 - Math.abs(2 * p1 - 1)
          const g2 = 1 - Math.abs(2 * p2 - 1)
          const s = this.read(buf, w - p1 * this.win) * g1 + this.read(buf, w - p2 * this.win) * g2
          out[i] = s * gain
          phase += (1 - ratio) / this.win
          phase -= Math.floor(phase)
        }
        w = (w + 1) % this.size
      }
      if (ch === output.length - 1) { this.w = w; this.phase = phase }
    }
    return true
  }
}

registerProcessor('pitch-shifter', PitchShifter)
