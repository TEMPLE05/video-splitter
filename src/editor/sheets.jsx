import { useEffect, useRef, useState } from 'react'
import { formatClock, isImage, speedFields } from './model.js'
import { frameSize } from './frame.js'
import { cleanGrade } from './grade.js'
import { blurMasks, blurRadius, isBlur } from './blur.js'
import { ANIMS, CAPTION_PRESETS, STYLES, animsOf, drawText, fontOf, textFrames } from './text.js'
import { CaptionLookButton, Choice } from './panels.jsx'
import { Captions, Download, Music } from '../icons.jsx'
import { SuccessCheck } from '../motion.jsx'
import {
  captionsStatus, deleteLook, exportJob, exportStart, exportStop, getState, installCaptions, listBucket, listLooks,
  listMedia, pullAudio, saveLook, thumbUrl, transcribe, uploadMedia
} from '../api.js'

export function useEscape (onClose, busy) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, busy])
}

/**
 * Picks a sound or a picture: one already in this bucket, or one from
 * anywhere on the computer, which is copied into the bucket so the edit (and
 * you) can find it again.
 */
export function MediaSheet ({ kind, bucket, onPick, onClose, forFill }) {
  const [files, setFiles] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [seconds, setSeconds] = useState('3')
  const inputRef = useRef(null)
  useEscape(onClose, busy)
  const audio = kind === 'audio'
  const secs = Number(seconds)
  const secsOk = audio || forFill || (secs >= 0.5 && secs <= 600)

  useEffect(() => {
    let cancelled = false
    listMedia(bucket.id, kind)
      .then((d) => { if (!cancelled) setFiles(d.files) })
      .catch((err) => { if (!cancelled) { setFiles([]); setError(err.message) } })
    return () => { cancelled = true }
  }, [bucket.id, kind])

  const pick = (m) => { if (secsOk) onPick(m, secs) }

  async function upload (file) {
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      pick(await uploadMedia(bucket.id, kind, file))
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div className="sheetwrap" onClick={() => !busy && onClose()}>
      <div className="sheet sheet--wide" onClick={(e) => e.stopPropagation()}>
        <h2 className="sheet__title">{audio ? 'Add sound' : forFill ? 'Picture fill' : 'Add a picture'}</h2>
        <p className="sheet__body">
          {audio
            ? 'It plays under the whole edit. The clip\'s own sound is turned off, so it replaces it; you can turn it back on to mix the two.'
            : forFill
              ? 'It fills the space around the video, cropped to the shape of the frame. Choose a canvas shape for there to be space to fill.'
              : 'It goes after the selected piece, or at the end, and shows for as long as you choose.'}
        </p>
        {!audio && !forFill ? (
          <label className="ed__secs">
            Show for
            <input className="ed__field ed__field--n" type="number" min="0.5" max="600" step="0.5" value={seconds} onChange={(e) => setSeconds(e.target.value)} />
            seconds
          </label>
        ) : null}

        <div className="medialist">
          {files === null ? <p className="sheet__body">Looking in “{bucket.name}”…</p> : null}
          {files && !files.length ? (
            <p className="sheet__body">
              No {audio ? 'sound files' : 'pictures'} in “{bucket.name}” yet.
              {audio ? ' Audio you pull out of a clip lands here too.' : ''}
            </p>
          ) : null}
          {(files || []).map((m) => (
            <button key={m.id} className="mediaitem" onClick={() => pick(m)} disabled={busy || !secsOk}>
              {audio ? <Music size={16} /> : <img className="mediaitem__thumb" src={thumbUrl(m.id)} alt="" loading="lazy" decoding="async" />}
              <span className="mediaitem__name">{m.name}</span>
              <span className="mediaitem__where">{m.folder ? m.folder + ' folder' : bucket.name}</span>
            </button>
          ))}
        </div>

        {error ? <p className="sheet__error">{error}</p> : null}
        <input
          ref={inputRef}
          type="file"
          accept={audio ? 'audio/*,.mp3,.m4a,.wav,.ogg,.opus,.flac,.aac' : 'image/*'}
          hidden
          onChange={(e) => upload(e.target.files?.[0])}
        />
        <div className="sheet__actions">
          <button className="pill" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="pill pill--solid" onClick={() => inputRef.current?.click()} disabled={busy || !secsOk}>
            {busy ? 'Copying it in…' : 'Choose from this computer…'}
          </button>
        </div>
      </div>
    </div>
  )
}

export function Written ({ result }) {
  const list = Array.isArray(result.written) ? result.written : [result.written]
  return (
    <div className="written">
      <p className="written__head">
        <SuccessCheck size={14} rise={14} color="var(--accent)" /> {list.length} file{list.length === 1 ? '' : 's'} saved
      </p>
      {/* The full path, because "it went somewhere" is not an answer. */}
      <p className="written__where" title={result.dir}>{result.dir}</p>
      <ul>
        {list.map((w) => (
          <li key={w.name}>
            {w.name}
            {w.subtitleFile ? <em className="written__early">the captions as a subtitle file</em> : null}
            {/* A fast cut can only start on a keyframe; say so rather than
                leave the extra seconds as a surprise. */}
            {w.startedAt !== undefined && w.asked - w.startedAt > 0.01 ? (
              <em className="written__early">
                starts at {formatClock(w.startedAt, true)}, {(w.asked - w.startedAt).toFixed(1)} s before your cut, on the nearest keyframe
              </em>
            ) : null}
          </li>
        ))}
      </ul>
      {result.subtitles > 0 ? <p className="written__note">Subtitles kept, timed to the edit.</p> : null}
    </div>
  )
}

/**
 * Each text drawn onto transparent full-size frames, with the same code the
 * preview uses, for the server to lay over the video. A still text is one
 * picture; an animated one is a short run of them. Chrome encodes PNGs off
 * the main thread, so several go at once.
 */
export async function textPictures (texts, info, look, total, onProgress) {
  const { W, H } = frameSize(info, look)
  const jobs = []
  for (const t of texts) {
    if (isBlur(t) || t.kind === 'layer' || !(t.start < total) || !String(t.text || '').trim()) continue
    for (const f of textFrames(t)) if (f.start < total) jobs.push({ t, f })
  }
  const out = new Array(jobs.length)
  let done = 0
  const one = async (i) => {
    const { t, f } = jobs[i]
    const c = document.createElement('canvas')
    c.width = W
    c.height = H
    drawText(c.getContext('2d'), t, W, H, f.time)
    const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/png'))
    const png = await new Promise((resolve) => {
      const r = new FileReader()
      r.onload = () => resolve(r.result)
      r.readAsDataURL(blob)
    })
    out[i] = { start: f.start, end: Math.min(f.end, total), png }
    onProgress(++done, jobs.length)
  }
  for (let i = 0; i < jobs.length; i += 8) {
    await Promise.all(jobs.slice(i, i + 8).map((_, k) => one(i + k)))
  }
  return out
}

const QUALITIES = {
  high: ['High', 'Best picture, bigger file. Takes longer.'],
  standard: ['Standard', 'Good picture, sensible size.'],
  small: ['Small', 'At most 1280 pixels tall, for sending on.']
}

const plural = (n, word) => (n ? `${n} ${word}${n === 1 ? '' : 's'}` : null)

const segmentsOf = (pieces, mainId) => pieces.map((p) => {
  const t = p.transition ? { transition: p.transition } : {}
  if (isImage(p)) return { kind: 'image', image: p.image, length: p.end - p.start, ...t }
  return { ...(p.src && p.src !== mainId ? { src: p.src } : {}), start: p.start, end: p.end, ...speedFields(p), ...t, ...(p.blend ? { blend: p.blend } : {}), ...(p.zoom ? { zoom: p.zoom } : {}) }
})

export function ExportSheet ({ video, bucket, pieces, total, hasAudio, soundOff, onSoundOff, sounds, look, texts, info, mode, onMode, onClose }) {
  const [fast, setFast] = useState(false)
  const [format, setFormat] = useState('mp4')
  const [quality, setQuality] = useState('standard')
  const [srt, setSrt] = useState(false)
  const [busy, setBusy] = useState(false)
  const [stage, setStage] = useState(null)
  const [progress, setProgress] = useState(0)
  const [jobId, setJobId] = useState(null)
  const [error, setError] = useState(null)
  const [result, setResult] = useState(null)
  const alive = useRef(true)
  useEffect(() => () => { alive.current = false }, [])
  useEscape(onClose, busy)

  const captions = (texts || []).filter((x) => x.caption)
  const gif = format === 'gif'
  const tooLongForGif = total > 60
  // A stream copy cannot crop, fill, add pictures or text, blend or mix in a song.
  const plain = !sounds.length && !look.crop && look.canvas === 'original' && !pieces.some((p) => isImage(p) || p.transition || (p.src && p.src !== video.id) || speedFields(p).speed) &&
    !(texts || []).length && !look.fadeIn && !look.fadeOut && !cleanGrade(look.grade) && quality === 'standard' && !gif

  async function go () {
    setBusy(true)
    setError(null)
    setResult(null)
    setProgress(0)
    try {
      const overlays = texts && texts.some((x) => !isBlur(x) && x.kind !== 'layer')
        ? await textPictures(texts, info, look, total, (n, of) => { setStage(`Preparing text ${n} of ${of}`); setProgress(n / of) })
        : []
      // Each blur as mask pictures of where it is, for FFmpeg to blur through.
      setStage('Preparing blurs')
      const { W, H } = frameSize(info, look)
      const blurs = (texts || []).filter((x) => isBlur(x) && x.start < total)
        .map((b) => ({ radius: blurRadius(b.strength), frames: blurMasks({ ...b, end: Math.min(b.end, total) }, W, H) }))
      setStage('Starting')
      setProgress(0)
      const { job } = await exportStart({
        overlays,
        blurs,
        ...(video.project ? { project: video.project.id } : { id: video.id }),
        segments: segmentsOf(pieces, video.id),
        layers: (texts || []).filter((x) => x.kind === 'layer' && x.start < total).map((l) => ({ src: l.src, image: l.image, style: l.style, start: l.start, end: Math.min(l.end, total), from: l.from || 0, x: l.x, y: l.y, w: l.w, round: l.round || 0, volume: l.volume || 0, aspect: l.aspect })),
        join: mode === 'join' || gif,
        stripAudio: soundOff,
        mode: mode === 'parts' && fast && plain ? 'fast' : 'accurate',
        sounds: sounds.map((x) => ({ id: x.media, at: x.at, from: x.from, len: x.len, volume: x.volume })),
        look,
        quality,
        format,
        srt: srt && !gif && captions.length > 0,
        captions: captions.map((c) => ({ start: c.start, end: c.end, text: c.text }))
      })
      setJobId(job)
      for (;;) {
        await new Promise((r) => setTimeout(r, 350))
        const j = await exportJob(job)
        if (!alive.current) return
        setStage(j.stage)
        setProgress(j.progress)
        if (j.state === 'done') { setResult(j.result); break }
        if (j.state !== 'running') throw new Error(j.error || 'The export did not finish')
      }
    } catch (err) {
      if (alive.current) setError(err.message)
    } finally {
      if (alive.current) {
        setBusy(false)
        setStage(null)
        setJobId(null)
      }
    }
  }

  const n = pieces.length
  const cuts = pieces.filter((p) => p.transition).length
  const extras = [
    look.crop ? 'cropped' : null,
    look.canvas !== 'original' ? `${look.canvas} with a ${look.background === 'black' ? 'black' : 'blurred'} fill` : null,
    sounds.length === 1 ? `the sound ${sounds[0].name}` : sounds.length > 1 ? `${sounds.length} sounds` : null,
    captions.length ? 'captions' : null,
    plural((texts || []).filter((x) => !x.caption && !isBlur(x) && x.kind !== 'layer').length, 'text'),
    plural((texts || []).filter((x) => x.kind === 'layer').length, 'overlay'),
    plural((texts || []).filter(isBlur).length, 'blur'),
    pieces.some((p) => speedFields(p).speed) ? 'speed changes' : null,
    cuts ? `${cuts} transition${cuts === 1 ? '' : 's'}` : null,
    look.fadeIn || look.fadeOut ? 'fades' : null,
    cleanGrade(look.grade) ? 'the look' : null
  ].filter(Boolean)

  return (
    <div className="sheetwrap" onClick={() => !busy && onClose()}>
      <div className="sheet sheet--wide" onClick={(e) => e.stopPropagation()}>
        <h2 className="sheet__title">Export</h2>

        <div className="choices" role="radiogroup" aria-label="What to export">
          <button
            className={'choice' + (mode === 'join' || gif ? ' is-on' : '')}
            role="radio"
            aria-checked={mode === 'join' || gif}
            onClick={() => onMode('join')}
            disabled={busy}
          >
            <strong>One video</strong>
            <span>{n === 1 ? 'The clip as trimmed' : `All ${n} pieces joined in order`}, {formatClock(total, true)} long</span>
          </button>
          <button
            className={'choice' + (mode === 'parts' && !gif ? ' is-on' : '')}
            role="radio"
            aria-checked={mode === 'parts' && !gif}
            onClick={() => { onMode('parts'); setFormat('mp4') }}
            disabled={busy}
          >
            <strong>Separate parts</strong>
            <span>{n} file{n === 1 ? '' : 's'}, one for each piece{cuts ? '; transitions only apply to one video' : ''}</span>
          </button>
        </div>

        <div className="ed__textrow sheet__row">
          <span className="ed__panel-label ed__nogrow">Format</span>
          <Choice on={!gif} onClick={() => setFormat('mp4')} disabled={busy}>Video (MP4)</Choice>
          <Choice
            on={gif}
            onClick={() => { setFormat('gif'); onMode('join') }}
            disabled={busy || tooLongForGif}
            title={tooLongForGif ? 'A GIF can be at most a minute long' : 'A small looping picture with no sound'}
          >
            GIF
          </Choice>
          {!gif ? (
            <>
              <span className="ed__panel-sep" />
              <span className="ed__panel-label ed__nogrow">Quality</span>
              {Object.entries(QUALITIES).map(([k, [label]]) => (
                <Choice key={k} on={quality === k} onClick={() => setQuality(k)} disabled={busy}>{label}</Choice>
              ))}
            </>
          ) : null}
        </div>
        <p className="sheet__body sheet__extras">
          {gif ? 'A looping picture, 480 pixels wide at most, 12 frames a second, no sound.' : QUALITIES[quality][1]}
        </p>

        {extras.length ? <p className="sheet__body sheet__extras">With: {extras.join(' · ')}</p> : null}
        {captions.length ? (
          <p className="sheet__body sheet__extras">
            Captions go out exactly as they are now. If a word is wrong, close this and click the caption to fix it first.
          </p>
        ) : null}

        {!gif ? (
          <label className="opt">
            <input type="checkbox" checked={soundOff} onChange={(e) => onSoundOff(e.target.checked)} disabled={busy || !hasAudio} />
            <span>
              Remove the clip's own sound
              <em>{!hasAudio ? 'This clip has no sound anyway.' : sounds.length ? 'Only the added sounds will play.' : 'A silent video, so you can add your own audio.'}</em>
            </span>
          </label>
        ) : null}
        {captions.length && !gif ? (
          <label className="opt">
            <input type="checkbox" checked={srt} onChange={(e) => setSrt(e.target.checked)} disabled={busy} />
            <span>
              Also save the captions as a subtitle file
              <em>An .srt file beside the video, for sites and players that show their own subtitles.</em>
            </span>
          </label>
        ) : null}
        {mode === 'parts' && plain ? (
          <label className="opt">
            <input type="checkbox" checked={fast} onChange={(e) => setFast(e.target.checked)} disabled={busy} />
            <span>
              Fast cut, no re-encode
              <em>Near instant, but each part can only start on a keyframe, so it may begin a few seconds early. You will be told exactly where.</em>
            </span>
          </label>
        ) : null}

        <p className="sheet__body sheet__where">
          Saved in the <strong>edits</strong> folder inside “{bucket.name}”. The original is not changed.
        </p>

        {busy ? (
          <div className="progress">
            <span className="progress__label">{stage || 'Exporting'}… {Math.round(progress * 100)}%</span>
            <span className="progress__bar"><span style={{ width: Math.max(2, progress * 100) + '%' }} /></span>
          </div>
        ) : null}
        {error ? <p className="sheet__error">{error}</p> : null}
        {result ? <Written result={result} /> : null}

        <div className="sheet__actions">
          {busy ? (
            <button className="pill pill--danger" onClick={() => jobId && exportStop(jobId)} disabled={!jobId}>Stop</button>
          ) : (
            <button className="pill" onClick={onClose}>{result ? 'Done' : 'Cancel'}</button>
          )}
          <button className="pill pill--solid" onClick={go} disabled={busy}>
            <Download size={16} />
            {busy ? 'Exporting…' : result ? 'Export again' : gif ? 'Export GIF' : mode === 'join' ? 'Export video' : `Export ${n} file${n === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * Picks another clip to add to the edit, from this bucket or any other. It
 * goes in after the selected piece, or at the end, whole; trim it like any
 * other piece.
 */
export function ClipSheet ({ bucket, mainId, onPick, onClose }) {
  const [buckets, setBuckets] = useState(null)
  const [from, setFrom] = useState(bucket.id)
  const [videos, setVideos] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  useEscape(onClose, busy)

  useEffect(() => {
    getState().then((s) => setBuckets(s.buckets)).catch(() => setBuckets([bucket]))
  }, [bucket])

  useEffect(() => {
    let cancelled = false
    setVideos(null)
    listBucket(from)
      .then((d) => { if (!cancelled) setVideos(d.videos.filter((v) => v.playable || v.preview)) })
      .catch((err) => { if (!cancelled) { setVideos([]); setError(err.message) } })
    return () => { cancelled = true }
  }, [from])

  async function pick (v) {
    setBusy(true)
    setError(null)
    try {
      await onPick(v)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div className="sheetwrap" onClick={() => !busy && onClose()}>
      <div className="sheet sheet--wide" onClick={(e) => e.stopPropagation()}>
        <h2 className="sheet__title">Add a clip</h2>
        <p className="sheet__body">
          It joins the edit after the selected piece, or at the end. Trim it, split it and move it like any other piece.
        </p>
        {buckets && buckets.length > 1 ? (
          <label className="ed__secs">
            From
            <select className="ed__select" value={from} onChange={(e) => setFrom(e.target.value)} disabled={busy}>
              {buckets.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
        ) : null}
        <div className="cliplist">
          {videos === null ? <p className="sheet__body">Looking…</p> : null}
          {videos && !videos.length ? <p className="sheet__body">No clips that can be previewed here.</p> : null}
          {(videos || []).map((v) => (
            <button key={v.id} className="clipitem" onClick={() => pick(v)} disabled={busy} title={v.name}>
              <img className="clipitem__thumb" src={thumbUrl(v.id)} alt="" loading="lazy" />
              <span className="clipitem__name">{v.id === mainId ? 'This clip again: ' : ''}{v.name}</span>
            </button>
          ))}
        </div>
        {error ? <p className="sheet__error">{error}</p> : null}
        <div className="sheet__actions">
          <button className="pill" onClick={onClose} disabled={busy}>{busy ? 'Adding…' : 'Cancel'}</button>
        </div>
      </div>
    </div>
  )
}

export function AudioSheet ({ video, bucket, onClose }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [result, setResult] = useState(null)
  useEscape(onClose, busy)

  async function grab (format) {
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      setResult(await pullAudio(video.id, format))
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="sheetwrap" onClick={() => !busy && onClose()}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <h2 className="sheet__title">Extract audio</h2>
        <p className="sheet__body">
          Saves the sound of the whole clip as its own file, in the <strong>audio</strong> folder
          inside “{bucket.name}”.
        </p>
        <div className="choices">
          <button className="choice" onClick={() => grab('copy')} disabled={busy}>
            <strong>Keep quality</strong>
            <span>Copied straight out, nothing lost</span>
          </button>
          <button className="choice" onClick={() => grab('mp3')} disabled={busy}>
            <strong>As mp3</strong>
            <span>Plays on anything</span>
          </button>
        </div>
        {busy ? <p className="sheet__body">Working…</p> : null}
        {error ? <p className="sheet__error">{error}</p> : null}
        {result ? <Written result={result} /> : null}
        <div className="sheet__actions">
          <button className="pill" onClick={onClose} disabled={busy}>{result ? 'Done' : 'Close'}</button>
        </div>
      </div>
    </div>
  )
}

/**
 * Captions from the speech in the edit, worked out on this computer. The
 * first time, it offers the one-off download of the program and its language
 * model; after that it just listens and returns timed words.
 */
export function CaptionsSheet ({ video, pieces, sounds = [], clipSound = true, existing, onWords, look, onLook, onRemove, onClose, auto }) {
  const [st, setSt] = useState(null)
  const [model, setModel] = useState('base')
  // Remembered between clips: the names you keep needing are the same ones.
  const [names, setNames] = useState(() => { try { return localStorage.getItem('vs.captionNames') || '' } catch { return '' } })
  const [translate, setTranslate] = useState(false)
  // What to listen to: the clips' own sound and the added sounds, such as a voice-over.
  const [listenClip, setListenClip] = useState(clipSound)
  const [listenSounds, setListenSounds] = useState(sounds.length > 0)
  const [phase, setPhase] = useState('idle')
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState(null)
  const alive = useRef(true)
  const startedAuto = useRef(false)
  useEscape(onClose, false)
  useEffect(() => {
    if (st && startedAuto.current && phase === 'idle') { startedAuto.current = false; go() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st])

  useEffect(() => {
    alive.current = true
    captionsStatus()
      .then((s) => {
        if (!alive.current) return
        setSt(s)
        if (s.models.small.ready && !s.models.base.ready) setModel('small')
        if (s.install && !s.install.error && !(s.program && s.models[s.install.model]?.ready)) {
          setModel(s.install.model)
          setPhase('installing')
          watchInstall(s.install.model)
        } else if (auto && s.program && (s.models.base.ready || s.models.small.ready)) {
          startedAuto.current = true
        }
      })
      .catch((err) => setError(err.message))
    return () => { alive.current = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const ready = st && st.program && st.models[model]?.ready

  async function watchInstall (key) {
    for (;;) {
      await wait(500)
      if (!alive.current) return false
      const s = await captionsStatus()
      setSt(s)
      if (s.install?.error) { setError(s.install.error); setPhase('idle'); return false }
      if (s.program && s.models[key].ready) return true
    }
  }

  async function go () {
    setError(null)
    try {
      if (!ready) {
        setPhase('installing')
        setSt(await installCaptions(model))
        if (!(await watchInstall(model))) return
      }
      setPhase('listening')
      setProgress(0)
      try { localStorage.setItem('vs.captionNames', names) } catch { /* private window */ }
      const payload = {
        ...(video.project ? { project: video.project.id } : { id: video.id }),
        sounds: listenSounds ? sounds.map((x) => ({ id: x.media, at: x.at, from: x.from, len: x.len, volume: x.volume })) : [],
        clipSound: listenClip,
        model,
        names,
        translate,
        segments: pieces.map((p) => (isImage(p) ? { kind: 'image', length: p.end - p.start } : { ...(p.src && p.src !== video.id ? { src: p.src } : {}), start: p.start, end: p.end, ...speedFields(p) }))
      }
      for (;;) {
        const r = await transcribe(payload)
        if (!alive.current) return
        if (r.state === 'done') { onWords(r.words, { clip: listenClip, sounds: listenSounds }); return }
        if (r.state === 'error') throw new Error(r.error)
        setProgress(r.progress || 0)
        await wait(400)
      }
    } catch (err) {
      if (alive.current) { setError(err.message); setPhase('idle') }
    }
  }

  const mb = (n) => Math.round(n / 1048576) + ' MB'
  const inst = st?.install
  const working = phase !== 'idle'

  return (
    <div className="sheetwrap" onClick={() => !working && onClose()}>
      <div className="sheet sheet--wide" onClick={(e) => e.stopPropagation()}>
        <h2 className="sheet__title">Auto captions</h2>
        <p className="sheet__body">
          Listens to the speech in your edit and writes it out, timed word by word. It all
          happens on this computer; nothing is uploaded.
        </p>
        <ul className="sheet__points">
          <li>
            <strong>They follow your edits.</strong> Change the speed, trim, split, move or
            delete pieces afterwards and the captions move with the footage.
          </li>
          <li>
            <strong>Check them before you export.</strong> Speech recognition gets names and
            unusual words wrong sometimes. Click any caption, on the picture or the timeline, to
            fix a word or change how it looks. Nothing is final until you export.
          </li>
          {existing ? <li>This replaces the {existing} captions already there. Undo brings them back.</li> : null}
        </ul>

        {st && !st.supported ? (
          <p className="sheet__error">Auto captions need whisper.cpp. Install it so that whisper-cli is on your PATH, then try again.</p>
        ) : null}

        {st && st.supported ? (
          <div className="choices">
            {Object.entries(st.models).map(([k, m]) => (
              <button
                key={k}
                className={'choice' + (model === k ? ' is-on' : '')}
                onClick={() => setModel(k)}
                disabled={working}
                aria-pressed={model === k}
              >
                <strong>{m.label}</strong>
                <span>
                  {k === 'base' ? 'Fast, good for clear speech. ' : 'Slower, copes better with music and accents. '}
                  {m.ready ? 'Ready.' : `One-time download, ${mb(m.size)}.`}
                </span>
              </button>
            ))}
          </div>
        ) : null}

        {st && st.supported ? (
          <>
            <label className="ed__field-row">
              <span>Names and words to spell right</span>
              <input
                className="ed__field ed__field--wide"
                value={names}
                onChange={(e) => setNames(e.target.value)}
                placeholder="Messi, Inter Miami, Ramadan"
                disabled={working}
                spellCheck={false}
              />
            </label>
            {sounds.length ? (
              <div className="ed__textrow sheet__row">
                <span className="ed__panel-label ed__nogrow">Listen to</span>
                <Choice on={listenClip} onClick={() => setListenClip((v) => !v)} disabled={working}>The clips' own sound</Choice>
                <Choice on={listenSounds} onClick={() => setListenSounds((v) => !v)} disabled={working}>Added sounds ({sounds.length})</Choice>
                <span className="ed__panel-hint">Leave songs out to caption only a voice-over.</span>
              </div>
            ) : null}
            {onLook ? (
              <div className="sheet__row caplooks">
                <span className="ed__panel-label">Look</span>
                <div className="caplooks__row">
                  {CAPTION_PRESETS.map((pr) => (
                    <CaptionLookButton key={pr.id} preset={pr} on={look && look.font === pr.look.font && look.style === pr.look.style && (look.animLoop || 'none') === pr.look.animLoop} onPick={onLook} />
                  ))}
                </div>
              </div>
            ) : null}
            <label className="opt">
              <input type="checkbox" checked={translate} onChange={(e) => setTranslate(e.target.checked)} disabled={working} />
              <span>
                Translate into English
                <em>For speech in another language: the captions come out in English instead.</em>
              </span>
            </label>
          </>
        ) : null}

        {phase === 'installing' && inst ? (
          <div className="progress">
            <span className="progress__label">
              {inst.phase === 'program' ? 'Downloading the program…' : inst.phase === 'model' ? 'Downloading the language model…' : 'Starting the download…'}
              {inst.total ? ` ${mb(inst.received)} of ${mb(inst.total)}` : ''}
            </span>
            <span className="progress__bar"><span style={{ width: (inst.total ? (100 * inst.received) / inst.total : 2) + '%' }} /></span>
          </div>
        ) : null}
        {phase === 'listening' ? (
          <div className="progress">
            <span className="progress__label">Listening… {Math.round(progress * 100)}%</span>
            <span className="progress__bar"><span style={{ width: Math.max(2, progress * 100) + '%' }} /></span>
          </div>
        ) : null}

        {error ? <p className="sheet__error">{error}</p> : null}

        <div className="sheet__actions">
          {existing && onRemove ? (
            <button className="pill sheet__lead" onClick={onRemove} disabled={working} title="Removes every caption, to start again. Ctrl+Z brings them back.">
              Remove all {existing} captions
            </button>
          ) : null}
          <button className="pill" onClick={onClose} disabled={working}>Cancel</button>
          <button className="pill pill--solid" onClick={go} disabled={!st || !st.supported || working}>
            <Captions size={16} />
            {working ? 'Working…' : ready ? 'Make captions' : 'Download and make captions'}
          </button>
        </div>
      </div>
    </div>
  )
}

/** A short description of what a saved look changes. */
export function describeLook (L) {
  const parts = []
  if (L.crop) parts.push('crop ' + Math.round((L.crop.w * (L.cropAspect || 1) / L.crop.h) * 100) / 100 + ':1')
  if (L.canvas && L.canvas !== 'original') parts.push(`${L.canvas} with a ${L.background === 'black' ? 'black' : 'blurred'} fill`)
  else if (L.canvas === 'original') parts.push('original shape')
  if (L.canvas && L.canvas !== 'original' && L.background === 'image') parts[parts.length - 1] = `${L.canvas} with a picture fill`
  if (L.caption) {
    const moves = Object.values(animsOf(L.caption)).filter((a) => a !== 'none').map((a) => (ANIMS[a] || a).toLowerCase())
    parts.push(`captions in ${fontOf(L.caption.font).label}, ${STYLES[L.caption.style] || L.caption.style}${moves.length ? ', ' + moves.join(' and ') : ''}`)
  }
  if (L.fadeIn || L.fadeOut) parts.push(`fade ${L.fadeIn ? 'in ' + L.fadeIn + ' s' : ''}${L.fadeIn && L.fadeOut ? ', ' : ''}${L.fadeOut ? 'out ' + L.fadeOut + ' s' : ''}`)
  if (L.grade && cleanGrade(L.grade)) parts.push('a look' + (L.grade.vignette ? ' with shaded edges' : ''))
  if (L.autoCaptions) parts.push('makes captions')
  return parts.join(' · ') || 'nothing yet'
}

/**
 * Saved looks: put a saved crop, shape, caption style and fades on this clip
 * in one go, or save how this edit looks under a name.
 */
export function LooksSheet ({ current, onApply, onClose }) {
  const [looks, setLooks] = useState(null)
  const [name, setName] = useState('')
  // Read straight from the box on save, so the last key typed always counts.
  const nameRef = useRef(null)
  const has = {
    crop: Boolean(current.crop),
    canvas: current.canvas !== 'original',
    caption: Boolean(current.caption),
    fades: Boolean(current.fadeIn || current.fadeOut),
    grade: Boolean(cleanGrade(current.grade))
  }
  const [pick, setPick] = useState({ ...has, autoCaptions: Boolean(current.caption) })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  useEscape(onClose, busy)

  useEffect(() => {
    listLooks().then((d) => setLooks(d.looks)).catch((err) => { setLooks([]); setError(err.message) })
  }, [])

  async function save () {
    setBusy(true)
    setError(null)
    try {
      const body = { name: nameRef.current ? nameRef.current.value : name }
      if (pick.crop && has.crop) Object.assign(body, { crop: current.crop, cropAspect: current.cropAspect })
      if (pick.canvas) Object.assign(body, { canvas: current.canvas, background: current.background, bgImage: current.bgImage })
      if (pick.caption && has.caption) body.caption = current.caption
      if (pick.fades && has.fades) Object.assign(body, { fadeIn: current.fadeIn || 0, fadeOut: current.fadeOut || 0 })
      if (pick.grade && has.grade) body.grade = current.grade
      body.autoCaptions = Boolean(pick.autoCaptions)
      const d = await saveLook(body)
      setLooks(d.looks)
      setName('')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function remove (id) {
    try {
      setLooks((await deleteLook(id)).looks)
    } catch (err) {
      setError(err.message)
    }
  }

  const box = (key, label, sub, enabled = true) => (
    <label className={'opt' + (enabled ? '' : ' opt--off')}>
      <input type="checkbox" checked={Boolean(pick[key]) && enabled} disabled={!enabled || busy} onChange={(e) => setPick((p) => ({ ...p, [key]: e.target.checked }))} />
      <span>{label}<em>{sub}</em></span>
    </label>
  )

  return (
    <div className="sheetwrap" onClick={() => !busy && onClose()}>
      <div className="sheet sheet--wide" onClick={(e) => e.stopPropagation()}>
        <h2 className="sheet__title">Templates</h2>
        <p className="sheet__body">
          A template is a saved crop, shape and fill, caption style and fades. Put one on a clip
          and it all happens at once; it can also make the captions for you. Undo takes it off again.
        </p>

        <div className="tplsave">
          <label className="tplsave__label" htmlFor="tpl-name">Save this clip as a template</label>
          <div className="tplsave__row">
            <input
              id="tpl-name"
              ref={nameRef}
              className="tplsave__name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Give it a name, like TikTok vertical"
              disabled={busy}
              autoFocus
              onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) save() }}
            />
            <button className="pill pill--solid" onClick={save} disabled={busy || !name.trim()}>Save template</button>
          </div>
          {box('crop', 'The crop', has.crop ? 'Adapts to clips of a different shape: same output shape, same centre.' : 'This clip is not cropped.', has.crop)}
          {box('canvas', 'The shape and fill', has.canvas ? `${current.canvas} with ${current.background === 'black' ? 'a black' : current.background === 'image' ? 'a picture' : 'a blurred'} fill` : 'Keep each clip in its own shape.')}
          {box('caption', 'The caption style', has.caption ? 'Font, style, colour, size, place and animation of the captions.' : 'Make captions and style one first to include this.', has.caption)}
          {box('fades', 'The fades', has.fades ? `In ${current.fadeIn || 0} s, out ${current.fadeOut || 0} s` : 'No fades set on this clip.', has.fades)}
          {box('grade', 'The look', has.grade ? 'How dark or bright, how moody, and the shaded edges.' : 'No look set on this clip (the Look tool).', has.grade)}
          {box('autoCaptions', 'Make captions automatically', 'When the template is used, captions are made straight away, in the saved style.')}
        </div>

        <h3 className="sheet__sub">Your templates</h3>
        <div className="looklist">
          {looks === null ? <p className="sheet__body">Loading…</p> : null}
          {looks && !looks.length ? <p className="sheet__body">None saved yet. Set up a clip the way you like it, then name it above.</p> : null}
          {(looks || []).map((L) => (
            <div key={L.id} className="lookitem">
              <div className="lookitem__text">
                <strong>{L.name}</strong>
                <span>{describeLook(L)}</span>
              </div>
              <button className="ed__ghost ed__ghost--bad" onClick={() => remove(L.id)} disabled={busy} aria-label={'Remove ' + L.name}>Remove</button>
              <button className="ed__go" onClick={() => onApply(L)} disabled={busy}>Use</button>
            </div>
          ))}
        </div>

        {error ? <p className="sheet__error">{error}</p> : null}
        <div className="sheet__actions">
          <button className="pill" onClick={onClose} disabled={busy}>Close</button>
        </div>
      </div>
    </div>
  )
}
