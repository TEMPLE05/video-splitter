import { useEffect, useRef, useState } from 'react'
import Thumb from './Thumb.jsx'
import { Check, Close } from './icons.jsx'
import { listLookalikes, probeVideo, thumbUrl, videoUrl } from './api.js'

const sizeOf = (b) => b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB'
const timeOf = (s) => { s = Math.round(s || 0); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') }
const bin = () => (navigator.platform.toLowerCase().startsWith('mac') ? 'Trash' : 'Recycle Bin')

/** What a match is, in a few words. `aIsShorter` says which of the two is the cut. */
export function matchLabel (kind, aIsShorter) {
  if (kind === 'same') return 'Look like the same video'
  return aIsShorter ? 'The left one looks like a cut from the right one' : 'The right one looks like a cut from the left one'
}

/**
 * Two videos side by side, playing in step, to decide which to keep.
 *
 * `left` and `right` are { id, name, bucket (null if not sorted yet), size }.
 * `offset`: a moment x seconds into the left one is at x + offset in the right.
 * `onKeep('left' | 'right' | 'both')` does the work and resolves when done;
 * the window shows any error it throws.
 */
export default function Compare ({ left, right, kind, offset = 0, leftIsShorter, keepLeftNote, onKeep, onClose }) {
  const [facts, setFacts] = useState({})
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)
  const [playing, setPlaying] = useState(true)
  const [sound, setSound] = useState(null) // 'left' | 'right' | null
  const vids = { left: useRef(null), right: useRef(null) }

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !busy) { e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose, busy])

  useEffect(() => {
    let stale = false
    for (const [side, v] of [['left', left], ['right', right]]) {
      probeVideo(v.id).then((p) => { if (!stale) setFacts((f) => ({ ...f, [side]: p })) }).catch(() => {})
    }
    return () => { stale = true }
  }, [left.id, right.id])

  /** Both from the start of the part they share. */
  function together () {
    const l = vids.left.current
    const r = vids.right.current
    if (!l || !r) return
    l.currentTime = Math.max(0, -offset)
    r.currentTime = Math.max(0, offset)
    if (playing) { l.play().catch(() => {}); r.play().catch(() => {}) }
  }

  function playPause () {
    const next = !playing
    setPlaying(next)
    for (const ref of [vids.left, vids.right]) {
      const v = ref.current
      if (!v) continue
      if (next) v.play().catch(() => {})
      else v.pause()
    }
  }

  // The sharper copy, when they are the same video: more pixels, else more
  // data a second of video.
  let better = null
  const fl = facts.left
  const fr = facts.right
  if (kind === 'same' && fl && fr && fl.width && fr.width) {
    const pl = fl.width * fl.height
    const pr = fr.width * fr.height
    if (pl > pr * 1.1) better = 'left'
    else if (pr > pl * 1.1) better = 'right'
    else if (fl.duration && fr.duration) {
      const rl = left.size / fl.duration
      const rr = right.size / fr.duration
      if (rl > rr * 1.25) better = 'left'
      else if (rr > rl * 1.25) better = 'right'
    }
  }

  async function keep (which) {
    setBusy(which)
    setError(null)
    try {
      await onKeep(which)
    } catch (err) {
      setError(err.message)
      setBusy(null)
    }
  }

  const side = (which, v, f) => (
    <div className={'compare__side' + (better === which ? ' is-better' : '')}>
      <p className="compare__where">
        {v.bucket ? <><span>{v.bucket}</span> › </> : <span className="compare__new">Not sorted yet</span>}
        {v.bucket ? null : ' · '}<strong title={v.name}>{v.name}</strong>
      </p>
      <div className="compare__stage" onClick={() => setSound((s) => (s === which ? null : which))} title={sound === which ? 'Click to mute' : 'Click to hear this one'}>
        <video
          ref={vids[which]}
          src={videoUrl(v.id)}
          muted={sound !== which}
          autoPlay
          loop
          playsInline
          onLoadedMetadata={(e) => {
            // Start each where the part they share begins.
            const t = which === 'left' ? Math.max(0, -offset) : Math.max(0, offset)
            if (t > 0 && t < e.currentTarget.duration) e.currentTarget.currentTime = t
          }}
        />
        <span className="compare__sound">{sound === which ? 'Sound on' : 'Muted'}</span>
      </div>
      <dl className="compare__facts">
        <div><dt>Picture</dt><dd>{f && f.width ? `${f.width} × ${f.height}` : '…'}</dd></div>
        <div><dt>File</dt><dd>{sizeOf(v.size)}</dd></div>
        <div><dt>Length</dt><dd>{f ? timeOf(f.duration) : '…'}</dd></div>
      </dl>
      {better === which ? <p className="compare__badge"><Check size={13} /> Sharper copy</p> : <p className="compare__badge compare__badge--none" />}
      <button className="pill pill--solid compare__keep" onClick={() => keep(which)} disabled={Boolean(busy)}>
        {busy === which ? 'Working…' : 'Keep this one'}
      </button>
      {which === 'left' && keepLeftNote ? <p className="compare__note">{keepLeftNote}</p> : null}
    </div>
  )

  return (
    <div className="sheetwrap" onClick={() => !busy && onClose()}>
      <div className="sheet compare" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Compare two videos">
        <div className="sheet__head">
          <h2 className="sheet__title">{matchLabel(kind, leftIsShorter)}</h2>
          <button className="ctl" onClick={onClose} disabled={Boolean(busy)} aria-label="Close (Esc)" title="Close (Esc)"><Close size={16} /></button>
        </div>
        <div className="compare__pair">
          {side('left', left, fl)}
          {side('right', right, fr)}
        </div>
        <p className="sheet__body compare__how">
          The one you do not keep goes to the {bin()}, where it can be restored. The app can be wrong:
          if these are different videos, keep both and they will not be offered again.
        </p>
        {error ? <p className="sheet__error">{error}</p> : null}
        <div className="sheet__actions compare__actions">
          <button className="pill" onClick={playPause}>{playing ? 'Pause both' : 'Play both'}</button>
          <button className="pill" onClick={together}>Line them up</button>
          <span className="compare__spacer" />
          <button className="pill" onClick={() => keep('both')} disabled={Boolean(busy)}>{busy === 'both' ? 'Working…' : 'Keep both'}</button>
        </div>
      </div>
    </div>
  )
}

/**
 * Look-alikes already in the buckets: every pair found so far, and how far the
 * check of the library has got. Opens a pair in Compare.
 */
export function LookalikesSheet ({ onCompare, onClose, refreshKey }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  useEffect(() => {
    let stale = false
    let timer = null
    const load = () => listLookalikes()
      .then((d) => {
        if (stale) return
        setData(d)
        setError(null)
        // Keep the count moving while the library is still being checked.
        if (d.done < d.total) timer = setTimeout(load, 3000)
      })
      .catch((err) => { if (!stale) setError(err.message) })
    load()
    return () => { stale = true; clearTimeout(timer) }
  }, [refreshKey])

  const checking = data && data.done < data.total
  const pct = data && data.total ? Math.round((data.done / data.total) * 100) : 0

  return (
    <div className="sheetwrap" onClick={onClose}>
      <div className="sheet lookalikes" onClick={(e) => e.stopPropagation()}>
        <div className="sheet__head">
          <h2 className="sheet__title">Look-alikes</h2>
          <button className="ctl" onClick={onClose} aria-label="Close (Esc)" title="Close (Esc)"><Close size={16} /></button>
        </div>
        <p className="sheet__body">
          Videos in your buckets that look like the same video saved twice (another
          quality, a watermark, black bars), or a cut taken from a longer one.
        </p>
        {error ? <p className="sheet__error">{error}</p> : null}
        {data && !data.tools ? <p className="sheet__error">FFmpeg is needed to look at the videos, and it is not installed.</p> : null}
        {data && data.tools ? (
          <div className="lookalikes__progress">
            {checking ? (
              <>
                <span>Looked at {data.done.toLocaleString()} of {data.total.toLocaleString()} videos. This carries on in the background, even with this closed.</span>
                <div className="phonebar__bar"><i style={{ width: pct + '%' }} /></div>
              </>
            ) : (
              <span>All {data.total.toLocaleString()} videos looked at.{data.long ? ` ${data.long} over ten minutes (episodes, films) are left out.` : ''}</span>
            )}
          </div>
        ) : null}
        {!data && !error ? <p className="sheet__body">Loading…</p> : null}
        {data && data.pairs.length === 0 && !checking ? <p className="lookalikes__none">None found.</p> : null}
        {data && data.pairs.length ? (
          <ul className="lookalikes__list">
            {data.pairs.map((p) => (
              <li key={p.a.id + '|' + p.b.id}>
                <button className="lookalikes__row" onClick={() => onCompare(p)}>
                  <span className="lookalikes__thumb"><Thumb src={thumbUrl(p.a.id)} className="lookalikes__img" /></span>
                  <span className="lookalikes__thumb"><Thumb src={thumbUrl(p.b.id)} className="lookalikes__img" /></span>
                  <span className="lookalikes__text">
                    <strong>{p.kind === 'same' ? 'Same video' : 'A cut of the other'}</strong>
                    <span title={p.a.bucket + ' › ' + p.a.name}>{p.a.bucket} › {p.a.name}</span>
                    <span title={p.b.bucket + ' › ' + p.b.name}>{p.b.bucket} › {p.b.name}</span>
                  </span>
                  <span className="lookalikes__go">Compare</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  )
}
