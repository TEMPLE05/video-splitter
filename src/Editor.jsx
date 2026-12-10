import {
  intoAt, locate, newId, slicePiece, sourceAt, speedFields
} from './editor/model.js'
import { follow, pinCaption } from './editor/follow.js'
import { useEffect, useRef, useState } from 'react'
import Timeline from './editor/Timeline.jsx'
import Stage, { ASPECTS } from './editor/Stage.jsx'
import { CAPTION_LOOK, animsOf, captionChunks, layoutText, newText, rescaleWords, retimeWords } from './editor/text.js'
import { frameSize, placeOf } from './editor/frame.js'
import { loadFonts } from './editor/fonts.js'

/** The look of one caption, to copy onto others or save in a look. */
const captionStyleOf = (c) => ({ x: c.x, y: c.y, size: c.size, font: c.font, style: c.style, color: c.color, ...animsOf(c), hl: c.hl })
import { BlurPanel, Choice, LayerPanel, LookPanel, PartsSplit, PropRow, QuietPanel, SoundPanel, SpeedPanel, TextPanel, Tool, TransitionPanel, TypedSplit, ZoomPanel } from './editor/panels.jsx'
import { cutQuiet } from './editor/quiet.js'
import { cleanGrade } from './editor/grade.js'
import { isLayer, newLayer } from './editor/layers.js'
import { addStrokes, fitStrokes, isBlur, markSpot, newBlur, placeAt, removeSpot, spotAt } from './editor/blur.js'
import { AudioSheet, CaptionsSheet, ClipSheet, ExportSheet, LooksSheet, MediaSheet } from './editor/sheets.jsx'
import usePlayback from './editor/usePlayback.js'
import Thumb from './Thumb.jsx'
import { GRADES } from './editor/grade.js'
import {
  formatClock, imagePiece, initial, insertAfter, isImage, lengthOf, offsets as offsetsOf, parseClock, removePiece, speedsOf, splitAt,
  splitEvenly, total as totalOf, transitionWindows, trimPiece
} from './editor/model.js'
import { Aspect, Back, Captions, Crop, Download, Grid, Minus, Music, Pause, Photo, Play, Plus, Redo, Scissors, Film, Pencil, Speed, TextIcon, Timer, Transition, Trash, Undo, VolumeOff, VolumeOn, Tone, Preset, Eye, EyeOff, Expand, Close } from './icons.jsx'
import { OLD_SERVER, getStrip, getWave, listBucket, loadEdit, prepareVoice, probeVideo, saveEdit, saveProject, thumbUrl, uploadMedia, videoUrl } from './api.js'
import { lanesOf } from './editor/Timeline.jsx'

/** The first lane with room for something from a to b, as CapCut picks one. */
function freeLane (items, startOf, endOf, a, b, from = 0, except = null) {
  const rows = lanesOf(items, startOf, endOf).rows
  for (let lane = from; ; lane++) {
    const clash = items.some((x) => x.id !== except && rows.get(x.id) === lane && startOf(x) < b - 1e-6 && endOf(x) > a + 1e-6)
    if (!clash) return lane
  }
}
const textLane = (texts, a, b, from, except) => freeLane(texts, (t) => t.start, (t) => t.end, a, b, from, except)
const soundLane = (sounds, a, b, from, except) => freeLane(sounds, (x) => x.at, (x) => x.at + x.len, a, b, from, except)
/** Every item given its lane for good, so lanes stay put as things move. */
const withLanes = (items, startOf, endOf) => {
  const rows = lanesOf(items, startOf, endOf).rows
  return items.map((x) => (Number.isInteger(x.lane) ? x : { ...x, lane: rows.get(x.id) }))
}

const MIN_PIECE = 0.1
const MAX_PPS = 400
const HISTORY = 100
const PLAIN_LOOK = { crop: null, canvas: 'original', background: 'blur' }

// The tool groups in the left rail, and which group each tool's panel is in.
const TOOL_GROUPS = [
  { id: 'edit', label: 'Edit', hint: 'Split, trim, speed, transitions, more clips', icon: <Scissors size={20} /> },
  { id: 'audio', label: 'Audio', hint: 'Sounds, the clip sound, pulling audio out', icon: <Music size={20} /> },
  { id: 'text', label: 'Text', hint: 'Text, captions, templates', icon: <TextIcon size={20} /> },
  { id: 'overlay', label: 'Overlay', hint: 'B-roll over a cut, picture in picture, a logo', icon: <Film size={20} /> },
  { id: 'look', label: 'Look', hint: 'The picture\'s look, blurs', icon: <Tone size={20} /> },
  { id: 'frame', label: 'Frame', hint: 'Crop, canvas shape and size', icon: <Aspect size={20} /> }
]
const PANEL_GROUP = { at: 'edit', parts: 'edit', speed: 'edit', transition: 'edit', zoom: 'edit', quiet: 'edit', sound: 'audio', text: 'text', look: 'look', blur: 'look', crop: 'frame', canvas: 'frame' }
const SHAPES = ['9:16', '1:1', '4:5', '16:9']

/** A fingerprint of the cuts, to tell when captions were made for other cuts. */
const cutsOf = (pieces) => pieces.map((p) => (isImage(p) ? 'i' + (p.end - p.start).toFixed(2) : (p.src || '') + p.start.toFixed(2) + '-' + p.end.toFixed(2) + speedMark(p))).join('|')
// Only a changed speed adds to the fingerprint, so older edits stay as they were.
const speedMark = (p) => {
  const [a, b] = speedsOf(p)
  const shape = Array.isArray(p.curve) ? '~' + p.curve.map((q) => q.u + ':' + q.v).join(',') : ''
  return a === 1 && b === 1 && !shape ? '' : '@' + a + '-' + b + shape + (p.pitch === 'shift' ? 'p' : '')
}

const freshEdit = (duration) => ({ pieces: initial(duration), sounds: [], look: PLAIN_LOOK, texts: [] })

/**
 * Edits saved when only one song could be added kept it as `music`, timed by
 * an offset; it becomes the first of the sounds, playing over the same part.
 */
function soundsOf (e, total) {
  if (Array.isArray(e.sounds)) return e.sounds
  const m = e.music
  if (!m) return []
  const at = Math.max(0, -m.offset)
  const from = Math.max(0, m.offset)
  const len = Math.max(0.2, Math.min((m.duration || Infinity) - from, total - at))
  return [{ id: newId(), media: m.id, name: m.name, duration: m.duration, at, from, len, volume: m.volume ?? 1 }]
}

/** True when an edit is still the untouched clip, so there is nothing to keep. */
function isPristine (e, duration) {
  const p = e.pieces
  return p.length === 1 && !isImage(p[0]) && !p[0].src && p[0].start < 1e-3 && Math.abs(p[0].end - duration) < 1e-3 && !speedMark(p[0]) &&
    !(e.sounds && e.sounds.length) && !e.music && !(e.texts && e.texts.length) && !e.look.crop && e.look.canvas === 'original' &&
    !e.look.fadeIn && !e.look.fadeOut && !cleanGrade(e.look.grade)
}

/** A saved edit made safe to open: pieces kept inside the clip as it is now. */
function restoreEdit (saved, duration) {
  const e = saved && saved.edit
  if (!e || !Array.isArray(e.pieces)) return null
  const pieces = e.pieces
    .map((p) => (isImage(p) || p.src ? p : { ...p, start: Math.max(0, p.start), end: Math.min(duration, p.end) }))
    .filter((p) => p.end - p.start >= 0.05)
  if (!pieces.length) return null
  const sounds = soundsOf(e, totalOf(pieces))
  return { ...freshEdit(duration), ...e, pieces, sounds, music: undefined, look: { ...PLAIN_LOOK, ...(e.look || {}) }, texts: e.texts || [] }
}

/**
 * A saved crop put on a clip of another shape: the same output shape and the
 * same centre, as tall as it was (or as wide, if that no longer fits).
 */
function adaptCrop (crop, fromAspect, toAspect) {
  if (!fromAspect || Math.abs(fromAspect - toAspect) < 0.02) return crop
  const ratio = (crop.w * fromAspect) / crop.h
  let h = crop.h
  let w = (h * ratio) / toAspect
  if (w > 1) { w = 1; h = toAspect / ratio }
  if (h > 1) { h = 1; w = ratio / toAspect }
  const cx = crop.x + crop.w / 2
  const cy = crop.y + crop.h / 2
  return { x: Math.min(Math.max(cx - w / 2, 0), 1 - w), y: Math.min(Math.max(cy - h / 2, 0), 1 - h), w, h }
}

function decodePeaks (b64) {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** The largest crop of a given width:height, centred in the frame. */
function centredCrop (ratio, W, H) {
  const rn = (ratio * H) / W
  let w = 1
  let h = 1 / rn
  if (h > 1) { h = 1; w = rn }
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h }
}

/**
 * The editor, laid out like CapCut on a phone: the picture on top, the
 * timeline under it with the playhead fixed in the middle, the tools along the
 * bottom.
 *
 * The edit is a list of pieces (stretches of the clip, or pictures), an
 * optional song laid under them, and the look of the frame: a crop, a canvas
 * shape and what fills around the video. All of it is undoable.
 */
export default function Editor ({ video: clip, project, bucket, onBack }) {
  // A project has no clip of its own. Inside the editor it is treated as a
  // clip with nothing in it: every piece names its own picture or clip.
  const video = project ? { id: 'project:' + project.id, name: project.name, project } : clip
  const [info, setInfo] = useState(null)
  const [loadError, setLoadError] = useState(null)

  // Undo history over the whole edit. The drafts hold a drag in progress so
  // it becomes one undo step when it ends, not hundreds.
  const [hist, setHist] = useState(null)
  const [draft, setDraft] = useState(null)
  const [lookDraft, setLookDraft] = useState(null)
  const [soundDraft, setSoundDraft] = useState(null)
  const [selectedSoundId, setSelectedSoundId] = useState(null)
  const lookDraftRef = useRef(null)
  const [selectedId, setSelectedId] = useState(null)
  const [selectedTextId, setSelectedTextId] = useState(null)
  const [textDraft, setTextDraft] = useState(null)
  // Only a text just added takes the keyboard; one brought back by redo must not.
  const [freshTextId, setFreshTextId] = useState(null)
  // How the next blur is drawn, and whether the pencil adds to the chosen one.
  const [blurDraw, setBlurDraw] = useState({ shape: 'pencil', size: 0.04, more: false })

  // Every clip the edit uses: its details, and its frames and sound for the timeline.
  const [clips, setClips] = useState({})
  const [sources, setSources] = useState({})
  const sourcing = useRef(new Set())
  const [selectedJoin, setSelectedJoin] = useState(null)
  const [soundWaves, setSoundWaves] = useState({})
  const imagesRef = useRef({})
  const [, setImagesLoaded] = useState(0)

  const [width, setWidth] = useState(0)
  const [zoom, setZoom] = useState(null)
  const [previewMuted, setPreviewMuted] = useState(false)
  const [soundOff, setSoundOff] = useState(false)
  const [outMode, setOutMode] = useState('join')
  const [panel, setPanel] = useState(null)
  // The tool group shown in the side panel when no tool's controls are open.
  const [group, setGroup] = useState('edit')
  // The inspector (right): its tab, and a setting just jumped to, lit briefly.
  const [inspTab, setInspTab] = useState('video')
  const [hot, setHot] = useState(null)
  const [moving, setMoving] = useState(false) // dragging the picture to move the video
  const [safeArea, setSafeArea] = useState(false)
  const [textsHidden, setTextsHidden] = useState(false)
  const [libClips, setLibClips] = useState(null)
  const [saveState, setSaveState] = useState('saved')
  const [cropRatio, setCropRatio] = useState(null)
  const [sheet, setSheet] = useState(null)
  const [note, setNote] = useState(null)
  const [savedAt, setSavedAt] = useState(null)
  const [, setFontsReady] = useState(0)
  const noteTimer = useRef(0)
  const trimBase = useRef(null)

  const edit = hist?.present
  const pieces = draft ?? edit?.pieces ?? []
  const look = lookDraft ?? edit?.look ?? PLAIN_LOOK
  const sounds = soundDraft ?? edit?.sounds ?? []
  const selectedSound = sounds.find((x) => x.id === selectedSoundId) || null
  const texts = textDraft ?? edit?.texts ?? []
  const selectedText = texts.find((x) => x.id === selectedTextId) || null
  const total = totalOf(pieces)
  const fps = info?.fps || 30
  const frame = 1 / fps
  const duration = info?.duration || 0

  const durationOf = (p) => (isImage(p) ? Infinity : clips[p.src || video.id]?.duration ?? Infinity)

  // Pieces with the Voice pitch dial turned: their sound is made by the server
  // the way the export makes it, and the preview plays that instead (a browser
  // cannot change pitch cleanly on its own). It comes in short chunks, the one
  // at the playhead first, so playing can start almost at once while the rest
  // is made; each chunk is made with a little spare footage either side and
  // trimmed, so the joins are clean. Where a chunk is not ready yet, the clip's
  // own sound plays.
  const VOICE_CHUNK = 8 // seconds of footage
  const VOICE_FIRST = 3
  const VOICE_PAD = 0.6
  const [voices, setVoices] = useState({}) // request key -> { url } | { busy } | { error }
  const headRef = useRef(0)
  const voiceChunks = []
  pieces.forEach((p, i) => {
    if (isImage(p) || !p.tone) return
    const dur = durationOf(p)
    // A short first chunk, so the start can play almost at once.
    for (let s0 = p.start; s0 < p.end - 1e-3; s0 += s0 === p.start ? VOICE_FIRST : VOICE_CHUNK) {
      const s1 = Math.min(p.end, s0 + (s0 === p.start ? VOICE_FIRST : VOICE_CHUNK))
      const lo = Math.max(0, s0 - VOICE_PAD)
      const hi = Math.min(Number.isFinite(dur) ? dur : s1 + VOICE_PAD, s1 + VOICE_PAD)
      const req = {
        id: p.src || video.id,
        start: lo,
        end: hi,
        ...speedFields(slicePiece(p, lo, hi)),
        trimStart: lo < s0 ? lengthOf(slicePiece(p, lo, s0)) : 0,
        keep: lengthOf(slicePiece(p, s0, s1))
      }
      voiceChunks.push({ key: JSON.stringify(req), req, piece: p, index: i, s0, s1 })
    }
  })
  const chunkKeys = voiceChunks.map((c) => c.key).join('|')
  useEffect(() => {
    let stale = false
    const timer = setTimeout(() => {
      // Nearest the playhead first, what comes after it before what came before.
      const offs = offsetsOf(pieces)
      const T = headRef.current
      const todo = voiceChunks
        .filter((c) => !voices[c.key])
        .map((c) => {
          const at = offs[c.index] + intoAt(c.piece, c.s0)
          const end = at + lengthOf(slicePiece(c.piece, c.s0, c.s1))
          return { c, d: T >= at && T < end ? -1 : at >= T ? at - T : 1000 + (T - at) }
        })
        .sort((x, y) => x.d - y.d)
        .map((x) => x.c)
      const next = () => {
        if (stale) return
        const c = todo.shift()
        if (!c) return
        setVoices((m) => (m[c.key] ? m : { ...m, [c.key]: { busy: true } }))
        prepareVoice(c.req)
          .then((r) => setVoices((m) => ({ ...m, [c.key]: { url: r.url } })))
          .catch((err) => setVoices((m) => ({ ...m, [c.key]: { error: err.message } })))
          .finally(next)
      }
      // Two at a time.
      next()
      next()
    }, 400)
    return () => { stale = true; clearTimeout(timer) }
  }, [chunkKeys]) // eslint-disable-line react-hooks/exhaustive-deps
  const voiceOffs = offsetsOf(pieces)
  const voiceTracks = []
  const voiced = new Map()
  for (const c of voiceChunks) {
    const v = voices[c.key]
    if (!v || !v.url) continue
    voiceTracks.push({ id: 'voice:' + c.piece.id + ':' + c.s0.toFixed(3), url: v.url, at: voiceOffs[c.index] + intoAt(c.piece, c.s0), from: 0, len: c.req.keep, volume: soundOff ? 0 : 1 })
    if (!voiced.has(c.piece.id)) voiced.set(c.piece.id, [])
    voiced.get(c.piece.id).push([c.s0, c.s1])
  }
  const voiceLeft = voiceChunks.filter((c) => { const v = voices[c.key]; return !v || v.busy }).length
  const voiceBusy = voiceLeft > 0
  const voiceError = voiceChunks.map((c) => voices[c.key]).find((v) => v && v.error)

  const pb = usePlayback(pieces, edit?.pieces, fps, {
    videoMuted: previewMuted || soundOff,
    musicMuted: previewMuted,
    sounds: [...sounds.map((x) => ({ id: x.id, url: videoUrl(x.media), at: x.at, from: x.from, len: x.len, volume: x.volume })), ...voiceTracks],
    voiced,
    mainId: video.id,
    durationOf
  })
  headRef.current = pb.t

  /** Fetches a clip's frame strip and waveform once, for its pieces on the timeline. */
  function loadSource (id) {
    if (sourcing.current.has(id)) return
    sourcing.current.add(id)
    const put = (patch) => setSources((m) => ({ ...m, [id]: { ...m[id], ...patch } }))
    // These decode the whole file the first time, which takes a second or
    // two on an episode, so the editor opens without them.
    getStrip(id)
      .then((st) => {
        put({ strip: st })
        if (st.none) return
        const img = new Image()
        img.onload = () => put({ img })
        img.src = st.image
      })
      .catch(() => put({ strip: { none: true } }))
    getWave(id)
      .then((w) => put({ rate: w.rate, peaks: w.hasAudio && w.peaks ? decodePeaks(w.peaks) : null }))
      .catch(() => put({ rate: 50, peaks: null }))
  }

  // Pieces from other clips need those clips' details and timeline media.
  useEffect(() => {
    for (const p of pieces) {
      if (!p.src || p.src === video.id) continue
      loadSource(p.src)
      if (clips[p.src] || sourcing.current.has('probe:' + p.src)) continue
      sourcing.current.add('probe:' + p.src)
      probeVideo(p.src).then((d) => setClips((m) => ({ ...m, [p.src]: d }))).catch(() => {})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pieces])

  useEffect(() => {
    let cancelled = false
    if (project) {
      const d = { width: project.width, height: project.height, fps: 30, duration: 0, hasVideo: true, hasAudio: false, project: true }
      setInfo(d)
      ;(async () => {
        let present = project.edit ? restoreEdit({ edit: project.edit }, 0) : null
        if (!present) {
          // A new project: the pictures and clips chosen for it, in order.
          const start = []
          for (const m of project.initial || []) {
            if (m.kind === 'image') start.push(imagePiece(m, m.seconds || 3))
            else {
              const pi = await probeVideo(m.id).catch(() => null)
              if (pi && pi.duration > 0) {
                setClips((x) => ({ ...x, [m.id]: pi }))
                start.push({ id: newId(), src: m.id, start: 0, end: pi.duration })
              }
            }
          }
          if (!start.length) throw new Error('Nothing to start the project with. Add a picture or a clip.')
          present = { ...freshEdit(0), pieces: start }
        } else if (project.extra?.soundOff) setSoundOff(true)
        if (cancelled) return
        setHist({ past: [], present, future: [] })
        if (project.edit) { setSavedAt(project.savedAt); flash('Picked up where you left off.') }
      })().catch((err) => { if (!cancelled) setLoadError(err.message) })
      loadFonts().then(() => { if (!cancelled) setFontsReady((n) => n + 1) })
      return () => { cancelled = true; clearTimeout(noteTimer.current) }
    }
    probeVideo(video.id)
      .then((d) => {
        if (cancelled) return
        if (!d.hasVideo) throw new Error('This file has no picture to edit.')
        if (!(d.duration > 0)) throw new Error('Could not read how long this clip is.')
        setInfo(d)
        setClips((m) => ({ ...m, [video.id]: d }))
        // Picks up where you left off, if this clip was edited before.
        return loadEdit(video.id).catch(() => null).then((saved) => {
          if (cancelled) return
          const back = restoreEdit(saved, d.duration)
          setHist({ past: [], present: back || freshEdit(d.duration), future: [] })
          if (back) {
            if (saved.extra?.soundOff) setSoundOff(true)
            if (saved.extra?.outMode) setOutMode(saved.extra.outMode)
            setSavedAt(saved.savedAt)
            flash(saved.sizeChanged
              ? 'Picked up your saved edit, but this file has changed since, so check the cuts.'
              : 'Picked up where you left off. Start over clears it, and Undo brings it back.')
          }
        })
      })
      .catch((err) => { if (!cancelled) setLoadError(err.message) })

    loadSource(video.id)
    // Imported fonts, so texts using them draw right away.
    loadFonts().then(() => { if (!cancelled) setFontsReady((n) => n + 1) })

    return () => { cancelled = true; clearTimeout(noteTimer.current) }
  }, [video.id])

  // Each sound file's waveform, once, for its bars on the timeline.
  const mediaIds = [...new Set(sounds.map((x) => x.media))].join('|')
  useEffect(() => {
    for (const id of mediaIds ? mediaIds.split('|') : []) {
      if (soundWaves[id] || sourcing.current.has('wave:' + id)) continue
      sourcing.current.add('wave:' + id)
      getWave(id)
        .then((w) => setSoundWaves((m) => ({ ...m, [id]: { rate: w.rate, peaks: w.peaks ? decodePeaks(w.peaks) : null } })))
        .catch(() => {})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaIds])

  // Pictures in the edit, loaded once each for the timeline tiles.
  useEffect(() => {
    for (const p of pieces) {
      if (!isImage(p) || imagesRef.current[p.image]) continue
      const img = new Image()
      img.onload = () => setImagesLoaded((n) => n + 1)
      img.src = videoUrl(p.image)
      imagesRef.current[p.image] = img
    }
  }, [pieces])

  const pendingSave = useRef(null)
  useEffect(() => {
    if (!hist || !info) return
    const pristine = !project && isPristine(hist.present, info.duration)
    if (pristine && !savedAt) return
    const job = { edit: hist.present, extra: { soundOff, outMode } }
    pendingSave.current = job
    setSaveState('saving')
    const timer = setTimeout(() => {
      pendingSave.current = null
      const save = project ? saveProject(project.id, job.edit, job.extra) : saveEdit(video.id, job.edit, job.extra)
      save.then((r) => { setSavedAt(r.savedAt); setSaveState('saved') }).catch(() => setSaveState('error'))
    }, 600)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hist?.present, soundOff, outMode, info])

  useEffect(() => () => {
    const job = pendingSave.current
    if (job) {
      // keepalive lets the save finish even as the editor closes.
      fetch(project ? '/api/projects/' + encodeURIComponent(project.id) : '/api/edit/' + encodeURIComponent(video.id), {
        method: 'PUT', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(job)
      }).catch(() => {})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function startOver () {
    pb.pause()
    commitEdit(freshEdit(duration))
    setSelectedId(null)
    setSelectedTextId(null)
    setPanel(null)
    flash('Started over with the whole clip. Undo brings your edit back.')
  }

  function flash (text) {
    setNote(text)
    clearTimeout(noteTimer.current)
    noteTimer.current = setTimeout(() => setNote(null), 4500)
  }

  /* ------------------------------------------------------------ history */

  // A key folds a run of small changes (typing, a slider) into one undo step.
  function commitEdit (patch, key) {
    setHist((h) => {
      const at = Date.now()
      // Captions follow the video: a change of speed, cuts or sounds moves them too.
      const present = follow({ ...h.present, ...patch }, h.present, video.id)
      if (key && h.key === key && at - h.at < 1500) return { ...h, present, at }
      return { past: [...h.past, h.present].slice(-HISTORY), present, future: [], key, at }
    })
  }

  function commit (next) {
    if (!next) return false
    commitEdit({ pieces: next })
    return true
  }

  function undo () {
    if (!hist?.past.length) return
    setHist((h) => ({ past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] }))
  }

  function redo () {
    if (!hist?.future.length) return
    setHist((h) => ({ past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) }))
  }

  /* -------------------------------------------------------------- zoom */

  // Fully zoomed out, the whole clip fits in the right half, starting at the
  // playhead, as it does when CapCut opens one. Measured against the clip, not
  // the edit, so trimming never rescales the timeline under the pointer.
  const span = duration || Math.max(total, 5)
  const fitPps = width && span ? Math.min(MAX_PPS, (width * 0.45) / span) : 1
  const pps = Math.min(Math.max(zoom ?? fitPps, fitPps), MAX_PPS)
  const zoomBy = (f) => setZoom(Math.min(Math.max(pps * f, fitPps), MAX_PPS))

  /* ----------------------------------------------------------- editing */

  const clampT = (T) => Math.min(Math.max(T, 0), total)
  const selected = pieces.find((p) => p.id === selectedId) || null
  const selectedIndex = selected ? pieces.indexOf(selected) : -1

  function split () {
    // The live position, not the last rendered one: while playing, the
    // rendered time trails the picture by up to a frame of the UI loop.
    const T = pb.now()
    pb.pause(T)
    const next = splitAt(pieces, T, MIN_PIECE)
    if (!next) {
      flash('Too close to a cut or an end to split here')
      return
    }
    commit(next)
    setSelectedId(null)
  }

  function deleteSelected () {
    if (!selected) {
      flash('Tap a piece on the timeline first, then delete it')
      return
    }
    const next = removePiece(pieces, selected.id)
    if (!next) {
      flash('The last piece cannot be deleted')
      return
    }
    commit(next)
    setSelectedId(null)
  }

  /** Moves a piece to another place in the edit; the playhead goes with it. */
  function reorder (id, to) {
    const from = pieces.findIndex((p) => p.id === id)
    if (from < 0) return
    const rest = pieces.filter((p) => p.id !== id)
    const at = Math.min(Math.max(to, 0), rest.length)
    if (at === from) return
    const next = [...rest.slice(0, at), pieces[from], ...rest.slice(at)]
    commit(next)
    setSelectedId(id)
    pb.seek(offsetsOf(next)[at], next)
    flash(`Moved to position ${at + 1} of ${next.length}`)
  }

  function onTrim ({ id, edge, to, phase }) {
    if (phase === 'start') {
      pb.pause()
      trimBase.current = { list: pieces, t: pb.now() }
      setSelectedId(id)
      return
    }
    const base = trimBase.current
    if (!base) return
    const next = trimPiece(base.list, id, edge, to, durationOf, MIN_PIECE)
    const before = base.list.find((p) => p.id === id)
    const after = next.find((p) => p.id === id)

    if (phase === 'move') {
      setDraft(next)
      // Pulling the left edge keeps the frames where they are and moves the
      // edge, so the handle stays under the pointer. Everything after a right
      // edge ripples along live.
      if (edge === 'start') pb.setTime(base.t - (lengthOf(before) - lengthOf(after)))
      if (!isImage(after)) pb.peek(after, edge === 'start' ? after.start : Math.max(after.start, after.end - frame))
      return
    }

    trimBase.current = null
    setDraft(null)
    if (phase === 'cancel' || (after.start === before.start && after.end === before.end)) {
      pb.seek(base.t, base.list)
      return
    }
    if (edge === 'start') pb.setTime(base.t - (lengthOf(before) - lengthOf(after)))
    commit(next)
  }

  function splitAtTyped (text) {
    const T = parseClock(text)
    if (T === null) return 'Type a time like 1:15, or just seconds'
    if (T <= 0 || T >= total) return 'Pick a time between 00:00 and ' + formatClock(total, true)
    const next = splitAt(pieces, T, MIN_PIECE)
    if (!next) return 'There is already a cut right there'
    pb.seek(T)
    commit(next)
    setSelectedId(null)
    flash('Split at ' + formatClock(T, true))
    return null
  }

  function splitIntoParts (n) {
    if (!Number.isInteger(n) || n < 2 || n > 100) return 'Choose between 2 and 100 parts'
    const next = splitEvenly(pieces, n, duration, MIN_PIECE)
    if (!next) return 'Those parts would be too short'
    commit(next)
    setSelectedId(null)
    setOutMode('parts')
    flash(`Cut into ${n} equal parts. Export will save ${n} separate files.`)
    return null
  }

  /* ------------------------------------------------------------- look */

  function setLook (patch) {
    commitEdit({ look: { ...look, ...patch } })
  }

  /* ------------------------------------------------------ quiet parts */

  const [quietGap, setQuietGap] = useState(0.6)
  const waveFor = (p) => (isImage(p) ? null : sources[p.src || video.id] || null)
  const quietFound = panel === 'quiet' ? (pieces.every((p) => isImage(p) || waveFor(p)?.peaks !== undefined) ? cutQuiet(pieces, waveFor, quietGap) : null) : null
  function cutQuietParts () {
    const r = cutQuiet(pieces, waveFor, quietGap)
    if (!r.count) return
    pb.pause()
    commit(r.pieces)
    setSelectedId(null)
    flash(`Cut ${r.count} ${r.count === 1 ? 'pause' : 'pauses'} (${r.seconds.toFixed(1)} s). Ctrl+Z puts them back.`)
  }

  /* --------------------------------------------------------- inspector */

  /** A setting in the inspector: switch to its tab and light it up for a moment. */
  function focusSetting (tab, row) {
    setPanel(null)
    setInspTab(tab)
    setHot(row || null)
    clearTimeout(hotTimer.current)
    hotTimer.current = setTimeout(() => setHot(null), 1400)
  }
  const hotTimer = useRef(null)

  // Punch in works on the chosen piece, or the only one.
  const zoomTarget = selected && !isImage(selected) ? selected : (pieces.filter((p) => !isImage(p)).length === 1 ? pieces.find((p) => !isImage(p)) : null)
  const setZoomOf = (z, key) => zoomTarget && commitEdit({ pieces: pieces.map((p) => (p.id === zoomTarget.id ? { ...p, zoom: z > 1.001 ? z : undefined } : p)) }, key)
  function zoomAlternate () {
    let k = 0
    commitEdit({ pieces: pieces.map((p) => (isImage(p) ? p : { ...p, zoom: (k++ % 2) ? 1.15 : undefined })) })
    flash('Every other piece is now zoomed in a little')
  }

  /** Closes whatever tool is open in the side panel, back to the inspector. */
  function closeSide () {
    if (panel === 'text') selectText(null)
    else if (panel === 'sound') selectSound(null)
    else { setPanel(null); setSelectedJoin(null) }
  }
  // Worked out when drawn: the selections it reads are set further down.
  const sideTitle = () => panel === 'text'
    ? (selectedBlur ? 'Blur' : selectedLayer ? 'Overlay' : selectedText && selectedText.caption ? 'Caption' : 'Text')
    : ({ at: 'Split at a time', parts: 'Into parts', crop: 'Crop', canvas: 'Canvas', blur: 'Blur', transition: 'Transitions and fades', zoom: 'Punch in', quiet: 'Cut pauses', speed: 'Speed', look: 'Look', sound: 'Sound' }[panel] || '')

  // The clips of this bucket, for the library on the left.
  useEffect(() => {
    let stale = false
    listBucket(bucket.id).then((d) => { if (!stale) setLibClips(d.videos || []) }).catch(() => { if (!stale) setLibClips([]) })
    return () => { stale = true }
  }, [bucket.id])

  // Files dropped anywhere on the page: never replace the app in the tab.
  // Pictures and sounds are added to the edit; anything else is explained.
  useEffect(() => {
    const over = (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault() }
    const drop = (e) => {
      if (!e.dataTransfer || !e.dataTransfer.files.length) return
      e.preventDefault()
      const f = e.dataTransfer.files[0]
      const kind = /^image\//.test(f.type) ? 'image' : /^audio\//.test(f.type) ? 'audio' : null
      if (!kind) { flash('Drop a picture or a sound here. Videos go in your videos folder, and appear under Clips on the left.'); return }
      flash(`Adding ${f.name}…`)
      uploadMedia(bucket.id, kind, f)
        .then((m) => (kind === 'image' ? addPicture(m, 3) : addSong(m)))
        .catch((err) => flash(err.message))
    }
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => { window.removeEventListener('dragover', over); window.removeEventListener('drop', drop) }
  }) // eslint-disable-line react-hooks/exhaustive-deps

  // A frame-accurate clock, hours:minutes:seconds:frames.
  const fpsN = Math.max(1, Math.round(fps))
  const timecode = (sec) => {
    const f = Math.max(0, Math.floor(sec * fpsN + 1e-6))
    const whole = Math.floor(f / fpsN)
    return [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60].map((n) => String(n).padStart(2, '0')).join(':') + ':' + String(f % fpsN).padStart(2, '0')
  }

  /* ----------------------------------------------------------- overlays */

  const [layerPick, setLayerPick] = useState(null) // { style, cut } while choosing what to lay over
  const selectedLayer = selectedText && isLayer(selectedText) ? selectedText : null

  /** Lays a clip or a picture over the picture: where depends on the kind of overlay. */
  async function addLayer (media) {
    const pick = layerPick || { style: 'cover' }
    const T = pb.now()
    let start
    let end
    if (pick.style === 'logo') { start = 0; end = total } else if (pick.cut != null) {
      start = Math.max(0, pick.cut - 0.8); end = Math.min(total, pick.cut + 0.8)
    } else {
      const most = pick.style === 'pip' ? 5 : 2
      start = Math.min(T, Math.max(0, total - 0.5)); end = Math.min(total, start + Math.min(most, media.duration || most))
    }
    const item = newLayer(media, pick.style, start, end)
    const fixed = withLanes(texts, (t) => t.start, (t) => t.end)
    item.lane = textLane(fixed, item.start, item.end)
    commitEdit({ texts: [...fixed, item] })
    setSheet(null)
    setLayerPick(null)
    selectText(item.id)
    flash(pick.style === 'cover' ? 'Laid over the picture. Drag its bar\'s ends on the timeline to change how long it covers.' : pick.style === 'logo' ? 'Logo added for the whole video. Drag it on the picture to move it.' : 'Added in a corner. Drag it on the picture to move it.')
  }

  async function addLayerClip (v) {
    const d = clips[v.id] || await probeVideo(v.id)
    if (!d.hasVideo) throw new Error('That clip has no picture')
    setClips((m) => ({ ...m, [v.id]: d }))
    await addLayer({ id: v.id, name: v.name, image: false, aspect: d.width && d.height ? d.width / d.height : 16 / 9, duration: d.duration })
  }

  function addLayerImage (m) {
    const img = new Image()
    img.onload = () => addLayer({ id: m.id, name: m.name, image: true, aspect: img.naturalWidth / img.naturalHeight || 1 })
    img.onerror = () => addLayer({ id: m.id, name: m.name, image: true, aspect: 1 })
    img.src = videoUrl(m.id)
  }

  function changeLayer (patch, key) {
    if (!selectedLayer) return
    commitEdit({ texts: (edit.texts || []).map((x) => (x.id === selectedLayer.id ? { ...x, ...patch } : x)) }, key)
  }

  function moveLayer (id, patch, done) {
    if (done) return
    commitEdit({ texts: (edit.texts || []).map((x) => (x.id === id ? { ...x, ...patch } : x)) }, 'layer:move:' + id)
  }

  /** Canvas Size and Position: the video bigger, smaller or moved in the frame. */
  function setPlace (patch, key) {
    const was = placeOf(look) || { s: 1, x: 0.5, y: 0.5 }
    commitEdit({ look: { ...look, place: { ...was, ...patch } } }, key)
  }
  // The size at which the video fills the whole frame, nothing of the fill showing.
  const fillScale = (() => {
    if (!info) return 1
    const c = look.crop
    const va = (info.width * (c ? c.w : 1)) / (info.height * (c ? c.h : 1))
    const fa = ASPECTS[look.canvas] || va
    return Math.min(3, Math.max(va / fa, fa / va))
  })()

  /** The Look tool: the picture's tone and vignette. */
  function setGrade (grade, key) {
    commitEdit({ look: { ...look, grade } }, key)
  }

  function onCrop (next, phase) {
    if (phase === 'move') {
      const d = { ...(edit?.look || PLAIN_LOOK), crop: next }
      lookDraftRef.current = d
      setLookDraft(d)
      return
    }
    const d = lookDraftRef.current
    lookDraftRef.current = null
    setLookDraft(null)
    if (d) commitEdit({ look: d })
  }

  function pickRatio (shape) {
    const ratio = shape ? ASPECTS[shape] : null
    setCropRatio(ratio)
    if (ratio) setLook({ crop: centredCrop(ratio, info.width, info.height) })
  }

  /* ------------------------------------------------------------ sound */

  /**
   * Adds a sound at the playhead, playing for as long as it lasts or until
   * the edit ends. The first sound over the whole edit is taken as a
   * soundtrack and turns the clip's own sound off; shorter ones (an effect,
   * a voice line) play alongside it.
   */
  async function addSong (media) {
    setSheet(null)
    pb.pause()
    let length = 0
    try {
      length = (await probeVideo(media.id)).duration || 0
    } catch { /* plays anyway; it just runs to the end of the edit */ }
    const after = afterSound.current ? (edit.sounds || []).find((x) => x.id === afterSound.current) : null
    afterSound.current = null
    let at = after ? after.at + after.len : pb.now()
    if (at > total - 0.5) at = after ? Math.max(0, total - 0.5) : 0
    const len = Math.max(0.2, Math.min(length || total, total - at))
    const fixed = withLanes(edit.sounds || [], (x) => x.at, (x) => x.at + x.len)
    const lane = soundLane(fixed, at, at + len, after ? (after.lane ?? 0) : 0)
    const snd = { id: newId(), media: media.id, name: media.name, duration: length, at, from: 0, len, volume: 1, lane }
    commitEdit({ sounds: [...fixed, snd] })
    selectSound(snd.id)
    const whole = at < 0.5 && len >= total * 0.9
    if (whole && !(edit.sounds || []).length && info?.hasAudio && !soundOff) {
      setSoundOff(true)
      flash(`Added ${media.name} under the whole edit. The clip's own sound is now off; turn Clip sound back on to hear both.`)
    } else {
      flash(`Added ${media.name} at ${formatClock(at, true)}. Drag its green bar to move it, or its ends to trim it.`)
    }
  }

  function selectSound (id) {
    setSelectedSoundId(id)
    if (id) { setSelectedId(null); setSelectedTextId(null); setPanel('sound') } else if (panel === 'sound') setPanel(null)
  }

  function updateSound (id, patch, key) {
    commitEdit({ sounds: (edit.sounds || []).map((x) => (x.id === id ? { ...x, ...patch } : x)) }, key)
  }

  // Set when "Sound after this one" opens the picker.
  const afterSound = useRef(null)

  /** A new line under this text, appearing a moment after it, in the same style. */
  function textBelow (item) {
    const ctx = document.createElement('canvas').getContext('2d')
    const { W, H } = frameSize(info, look)
    const box = layoutText(ctx, item, W, H).box
    const start = Math.min(item.start + 1, Math.max(item.start, item.end - 0.5))
    const end = Math.min(total, Math.max(item.end, start + 1.5))
    const next = { ...item, id: newId(), text: 'Next line', start, end, words: undefined, caption: undefined }
    const tall = (box.y1 - box.y0) / H
    next.y = Math.min(0.94, item.y + tall + 0.01)
    const fixed = withLanes(edit.texts || [], (t) => t.start, (t) => t.end)
    next.lane = textLane(fixed, start, end, 0)
    commitEdit({ texts: [...fixed, next] })
    setFreshTextId(next.id)
    selectText(next.id)
    flash('Added a line under it, appearing a second later. Change its words, and its times on the Animation tab.')
  }

  /** A copy of this text, in the same place and style, right after it. */
  function duplicateText (item) {
    const len = item.end - item.start
    let start = item.end
    if (start > total - 0.2) start = item.start
    const end = Math.min(total, start + len)
    const fixed = withLanes(edit.texts || [], (t) => t.start, (t) => t.end)
    const copy = { ...item, id: newId(), start, end, words: item.words ? rescaleWords(item.words, item, { start, end }) : undefined, lane: undefined }
    copy.lane = textLane(fixed, start, end, item.lane ?? 0)
    commitEdit({ texts: [...fixed, copy] })
    selectText(copy.id)
    pb.seek(start)
    flash('Copied it to play right after. Change the words to make it the next one.')
  }

  // Sound bars: moved or trimmed on the timeline.
  const soundBase = useRef(null)
  function onSound ({ id, at, from, len, lane, phase }) {
    if (phase === 'start') { pb.pause(); soundBase.current = edit.sounds || []; return }
    if (phase === 'click') { selectSound(id === selectedSoundId ? null : id); soundBase.current = null; return }
    const base = soundBase.current
    if (!base) return
    const fixedBase = withLanes(base, (x) => x.at, (x) => x.at + x.len)
    const next = fixedBase.map((x) => {
      if (x.id !== id) return x
      const a = Math.min(at, Math.max(0, total - 0.2))
      const moved = { ...x, at: a, from, len: Math.min(len, Math.max(0.2, total - a)) }
      if (lane !== undefined && lane !== x.lane && soundLane(fixedBase, moved.at, moved.at + moved.len, lane, id) === lane) moved.lane = lane
      return moved
    })
    if (phase === 'move') { setSoundDraft(next); return }
    soundBase.current = null
    setSoundDraft(null)
    if (phase === 'end') { commitEdit({ sounds: next }); selectSound(id) }
  }

  /* ---------------------------------------------------------- pictures */

  function addPicture (media, seconds) {
    setSheet(null)
    const piece = imagePiece(media, seconds)
    const next = insertAfter(pieces, piece, selectedId || pieces[pieces.length - 1]?.id)
    commit(next)
    setSelectedId(piece.id)
    const at = offsetsOf(next)[next.indexOf(piece)]
    pb.seek(at, next)
    flash(`Added ${media.name} for ${seconds} s. Drag its white handles to change how long it shows.`)
  }

  /* -------------------------------------------------------------- text */

  const selectPiece = (id) => { setSelectedId(id); if (id) { setSelectedTextId(null); setSelectedSoundId(null); if (panel === 'sound') setPanel(null); setNote(null) } }
  const selectText = (id) => {
    const item = id && (edit?.texts || []).find((x) => x.id === id)
    if (item && isBlur(item)) {
      const T = pb.now()
      if (T < item.start || T >= item.end) pb.seek(item.start)
    }
    setBlurDraw((d) => (d.more ? { ...d, more: false } : d))
    setSelectedTextId(id)
    if (id) { setSelectedId(null); setSelectedSoundId(null); setNote(null); setPanel('text') } else if (panel === 'text') setPanel(null)
  }

  function addText () {
    if (!hist) return
    pb.pause()
    const T = pb.now()
    const len = Math.min(3, total)
    const start = Math.max(0, Math.min(T, total - len))
    const item = newText(start, start + len)
    const showing = texts.filter((x) => !x.caption && !isBlur(x) && !isLayer(x) && x.start < item.end && x.end > item.start)
    if (showing.length && info) {
      const { W, H } = frameSize(info, look)
      const ctx = document.createElement('canvas').getContext('2d')
      const bottom = Math.max(...showing.map((x) => layoutText(ctx, x, W, H).box.y1)) / H
      const tall = (layoutText(ctx, item, W, H).box.y1 - layoutText(ctx, item, W, H).box.y0) / H
      const below = bottom + 0.02 + tall / 2
      const top = Math.min(...showing.map((x) => layoutText(ctx, x, W, H).box.y0)) / H
      item.y = below + tall / 2 < 0.96 ? below : Math.max(0.05, top - 0.02 - tall / 2)
    }
    const fixed = withLanes(texts, (t) => t.start, (t) => t.end)
    item.lane = textLane(fixed, item.start, item.end)
    commitEdit({ texts: [...fixed, item] })
    setFreshTextId(item.id)
    if (T < start || T >= start + len) pb.seek(start)
    selectText(item.id)
  }

  function updateText (id, patch, key) {
    commitEdit({
      texts: (edit.texts || []).map((x) => {
        if (x.id !== id) return x
        const next = { ...x, ...patch }
        // Edited words keep their heard timings where they still line up.
        if (patch.text !== undefined && x.words) next.words = retimeWords(x.words, patch.text, x.start, x.end)
        if ((patch.start !== undefined || patch.end !== undefined) && x.words) next.words = rescaleWords(x.words, x, next)
        // Animations chosen the new way replace the old single setting.
        if (patch.animIn !== undefined || patch.animOut !== undefined || patch.animLoop !== undefined) {
          Object.assign(next, { ...animsOf(x), ...patch, anim: undefined })
        }
        return next
      })
    }, key)
  }

  function deleteText (id) {
    commitEdit({ texts: (edit.texts || []).filter((x) => x.id !== id) })
    selectText(null)
  }

  // Timeline bars: slide or stretch when it shows.
  const textBase = useRef(null)
  function onText ({ id, start, end, lane, phase }) {
    if (phase === 'start') { pb.pause(); textBase.current = edit.texts; return }
    if (phase === 'click') { selectText(id === selectedTextId ? null : id); textBase.current = null; return }
    const base = textBase.current
    if (!base) return
    const fit = (x) => {
      const len = x.end - x.start
      let a = Math.min(start, Math.max(0, total - Math.min(len, total)))
      let b = Math.min(end, total)
      if (b - a < 0.2) { a = Math.max(0, b - 0.2); b = a + 0.2 }
      return { ...x, start: a, end: b, words: rescaleWords(x.words, x, { start: a, end: b }) }
    }
    const fixedBase = withLanes(base, (t) => t.start, (t) => t.end)
    const next = fixedBase.map((x) => {
      if (x.id !== id) return x
      const moved = fit(x)
      if (lane !== undefined && lane !== x.lane) {
        const room = textLane(fixedBase, moved.start, moved.end, lane, id) === lane
        if (room) moved.lane = lane
      }
      return moved
    })
    if (phase === 'move') { setTextDraft(next); return }
    textBase.current = null
    setTextDraft(null)
    if (phase === 'end') { commitEdit({ texts: next }); selectText(id) }
  }

  // Dragging a text on the picture.
  const moveRef = useRef(null)
  function onMoveText (id, x, y, phase) {
    if (phase === 'move') {
      const next = (moveRef.current ?? edit.texts).map((t) => (t.id === id ? { ...t, x, y } : t))
      moveRef.current = next
      setTextDraft(next)
      return
    }
    const done = moveRef.current
    moveRef.current = null
    setTextDraft(null)
    if (done) commitEdit({ texts: done })
  }

  /* -------------------------------------------------------------- blur */

  const selectedBlur = selectedText && isBlur(selectedText) ? selectedText : null
  const frameAspect = () => {
    const { W, H } = frameSize(info, look)
    return W / H
  }

  function startBlur () {
    if (!hist) return
    pb.pause()
    selectText(null)
    setBlurDraw((d) => ({ ...d, more: false }))
    setPanel('blur')
  }

  /** A finished stroke or box on the picture: a new blur, or more of the chosen one. */
  function onDrawBlur ({ strokes, box }) {
    const T = pb.now()
    if (selectedBlur && blurDraw.more && strokes) {
      const next = addStrokes(selectedBlur, T, strokes, frameAspect())
      commitEdit({ texts: (edit.texts || []).map((x) => (x.id === next.id ? next : x)) })
      return
    }
    const start = Math.max(0, Math.min(T, total - 0.2))
    const end = total
    let item
    if (strokes) {
      const fit = fitStrokes(strokes, frameAspect())
      item = newBlur(start, end, 'pencil', fit.box, fit.strokes)
    } else {
      item = newBlur(start, end, blurDraw.shape, box)
    }
    const fixed = withLanes(edit.texts || [], (t) => t.start, (t) => t.end)
    item.lane = textLane(fixed, item.start, item.end)
    commitEdit({ texts: [...fixed, item] })
    selectText(item.id)
    flash('Blurred from here to the end. Drag its ends on the timeline to change when it shows.')
  }

  // Dragging a blur on the picture, at the playhead's moment.
  const blurMoveRef = useRef(null)
  function onMoveBlur (id, box, phase) {
    if (phase === 'move') {
      const T = pb.now()
      const next = (edit.texts || []).map((x) => (x.id === id ? placeAt(x, T, box) : x))
      blurMoveRef.current = next
      setTextDraft(next)
      return
    }
    const done = blurMoveRef.current
    blurMoveRef.current = null
    setTextDraft(null)
    if (done) commitEdit({ texts: done })
  }

  function markBlurSpot () {
    if (!selectedBlur) return
    const T = pb.now()
    const next = markSpot(selectedBlur, T - selectedBlur.start, spotAt(selectedBlur, T))
    commitEdit({ texts: (edit.texts || []).map((x) => (x.id === next.id ? next : x)) })
    flash('Spot marked. Play to where the thing has moved, pause, and drag the blur onto it: another spot is marked there.')
  }

  function unmarkBlurSpot (i) {
    if (!selectedBlur) return
    const next = removeSpot(selectedBlur, i)
    commitEdit({ texts: (edit.texts || []).map((x) => (x.id === next.id ? next : x)) })
  }

  // The stage's blur tool: drawing a new one, painting more, or moving the chosen one.
  const blurTool = panel === 'blur'
    ? { mode: 'draw', shape: blurDraw.shape, size: blurDraw.size }
    : selectedBlur && panel === 'text'
      ? (blurDraw.more ? { mode: 'draw', shape: 'pencil', size: blurDraw.size } : { mode: 'edit' })
      : null

  /** Every caption gone at once, to start them again; one step to undo. */
  function removeCaptions () {
    const n = (edit.texts || []).filter((x) => x.caption).length
    commitEdit({ texts: (edit.texts || []).filter((x) => !x.caption), offCaptions: [], captionsFor: undefined })
    selectText(null)
    flash(`Removed ${n} ${n === 1 ? 'caption' : 'captions'}. Ctrl+Z brings them back.`)
  }

  /** A ready-made look on every caption, and on captions made later. */
  function captionLookAll (preset) {
    const look = { ...(edit.captionLook || {}), ...preset.look }
    commitEdit({ texts: (edit.texts || []).map((x) => (x.caption ? { ...x, ...preset.look } : x)), captionLook: look })
    flash(`Captions now use ${preset.name}`)
  }

  /** The style of one caption, copied to every caption. */
  function styleAllCaptions (from) {
    const look = captionStyleOf(from)
    commitEdit({ texts: edit.texts.map((x) => (x.caption ? { ...x, ...look } : x)), captionLook: look })
    flash('Every caption now looks and moves like this one')
  }

  function setCaptions (words, listen) {
    const chunks = captionChunks(words).filter((c) => c.start < total)
    const keep = (edit.texts || []).filter((x) => !x.caption)
    // A caption style already chosen carries over to the new captions.
    const was = (edit.texts || []).find((x) => x.caption)
    const style = edit.captionLook ? edit.captionLook : was
      ? captionStyleOf(was)
      : CAPTION_LOOK
    // Each word is pinned to where it was heard, so the captions follow later edits.
    const from = listen && listen.sounds ? (listen.clip ? 'auto' : 'sounds') : 'clip'
    const made = chunks.map((c) => pinCaption({ id: newId(), caption: true, text: c.text, start: c.start, end: Math.min(c.end, total), words: c.words, ...CAPTION_LOOK, ...style }, pieces, sounds, video.id, from))
    commitEdit({ texts: [...keep, ...made], offCaptions: [], captionsFor: cutsOf(pieces) })
    setSheet(null)
    selectText(null)
    flash(made.length
      ? `Added ${made.length} captions. Check them before you export: click any caption to fix a word.`
      : 'No speech was found in this edit')
  }

  /* ------------------------------------------------------- transitions */

  function setTransition (k, type, d, key) {
    const next = pieces.map((p, i) => (i === k ? { ...p, transition: type ? { type, d } : null } : p))
    commitEdit({ pieces: next }, key)
  }

  function transitionEverywhere (type, d) {
    commitEdit({ pieces: pieces.map((p, i) => (i === 0 ? p : { ...p, transition: { type, d } })) })
    flash(`Every cut now has a ${type} transition`)
  }

  /* ------------------------------------------------------------- speed */

  // Whether the side panel shows a tool's controls (otherwise the group's tools).
  const sideBusy = Boolean(panel) && !(panel === 'text' && !selectedText && !selectedBlur) && !(panel === 'sound' && !selectedSound)
  // Opening a tool's controls shows its group in the rail.
  useEffect(() => {
    const g = panel === 'text' && selectedLayer ? 'overlay' : PANEL_GROUP[panel]
    if (g && g !== group) setGroup(g)
  }, [panel, selectedTextId]) // eslint-disable-line react-hooks/exhaustive-deps

  // The piece the speed panel works on: the selected one, or the only one.
  const speedPiece = selected || (pieces.length === 1 ? pieces[0] : null)
  const tidyPiece = (p) => {
    const q = { ...p }
    for (const k of ['speed', 'speedEnd', 'curve', 'ease', 'pitch', 'tone', 'smooth']) if (q[k] === undefined) delete q[k]
    return q
  }

  function setSpeed (patch, key) {
    if (!speedPiece) return
    pb.pause()
    commitEdit({ pieces: pieces.map((p) => (p.id === speedPiece.id ? tidyPiece({ ...p, ...patch }) : p)) }, key)
  }

  // Where the playhead is in the speed piece's footage (0 to 1), for the curve.
  const speedAtPlayhead = (() => {
    const i = speedPiece ? pieces.indexOf(speedPiece) : -1
    if (i < 0) return null
    const into = pb.t - offsetsOf(pieces)[i]
    if (into < 0 || into > lengthOf(speedPiece)) return null
    return (sourceAt(speedPiece, into) - speedPiece.start) / (speedPiece.end - speedPiece.start)
  })()

  function speedEverywhere () {
    if (!speedPiece) return
    const { speed, speedEnd, curve, ease, pitch, tone, smooth } = speedPiece
    commitEdit({ pieces: pieces.map((p) => (isImage(p) ? p : tidyPiece({ ...p, speed, speedEnd, curve, ease, pitch, tone, smooth }))) })
    flash('Every clip piece now plays at this speed')
  }

  /* ------------------------------------------------------------- clips */

  /** Adds another clip, whole, after the selected piece or at the end. */
  async function addClip (v) {
    const d = clips[v.id] || await probeVideo(v.id)
    if (!d.hasVideo || !(d.duration > 0)) throw new Error('That clip has no picture to add')
    setClips((m) => ({ ...m, [v.id]: d }))
    const piece = { id: newId(), ...(v.id === video.id ? {} : { src: v.id }), start: 0, end: d.duration }
    const next = insertAfter(pieces, piece, selectedId || pieces[pieces.length - 1]?.id)
    commit(next)
    setSheet(null)
    setSelectedId(piece.id)
    pb.seek(offsetsOf(next)[next.indexOf(piece)], next)
    flash(`Added ${v.name}. Trim it with its white handles, or drag it to move it.`)
  }

  /* ------------------------------------------------------------- looks */

  // What a new look would save from this edit.
  const firstCaption = texts.find((x) => x.caption)
  const lookNow = {
    ...look,
    cropAspect: info ? info.width / info.height : 1,
    caption: edit?.captionLook || (firstCaption
      ? captionStyleOf(firstCaption)
      : null)
  }

  function applyLook (L) {
    pb.pause()
    const next = { ...look }
    if (L.crop) next.crop = adaptCrop(L.crop, L.cropAspect, info.width / info.height)
    if (L.canvas !== undefined) {
      next.canvas = L.canvas
      next.background = L.background || 'blur'
      if (L.background === 'image') next.bgImage = L.bgImage
    }
    if (L.fadeIn !== undefined || L.fadeOut !== undefined) { next.fadeIn = L.fadeIn || 0; next.fadeOut = L.fadeOut || 0 }
    if (L.grade !== undefined) next.grade = cleanGrade(L.grade) || undefined
    const patch = { look: next }
    if (L.caption) {
      const style = { ...L.caption, ...animsOf(L.caption) }
      delete style.anim
      patch.captionLook = style
      patch.texts = (edit.texts || []).map((x) => (x.caption ? { ...x, ...style, anim: undefined } : x))
    }
    commitEdit(patch)
    flash(`Used the template “${L.name}”. Undo takes it off.`)
    setSheet(L.autoCaptions && info.hasAudio ? 'captions-auto' : null)
  }

  /* -------------------------------------------------------------- keys */

  useEffect(() => {
    function onKey (e) {
      if (sheet) return
      const tag = e.target.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target.isContentEditable) return
      // Leaving works at any moment, including while the clip is still
      // opening or after it failed to.
      if (!hist) {
        if (e.code === 'Escape') onBack()
        return
      }
      const ctrl = e.ctrlKey || e.metaKey

      if (ctrl && e.code === 'KeyZ') { e.preventDefault(); e.shiftKey ? redo() : undo(); return }
      if (ctrl && e.code === 'KeyY') { e.preventDefault(); redo(); return }
      if (ctrl && e.code === 'KeyB') { e.preventDefault(); split(); return }
      // Alt + arrows move the selected piece one place earlier or later.
      if (e.altKey && selected && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) {
        e.preventDefault()
        reorder(selected.id, selectedIndex + (e.code === 'ArrowLeft' ? -1 : 1))
        return
      }
      if (ctrl || e.altKey) return

      switch (e.code) {
        case 'Space': e.preventDefault(); pb.toggle(); break
        case 'KeyS': e.preventDefault(); split(); break
        case 'Delete':
        case 'Backspace':
          e.preventDefault()
          if (selectedTextId) deleteText(selectedTextId)
          else if (selectedSoundId) { commitEdit({ sounds: (edit.sounds || []).filter((x) => x.id !== selectedSoundId) }); selectSound(null) }
          else deleteSelected()
          break
        case 'ArrowLeft': e.preventDefault(); pb.seek(clampT(pb.now() - (e.shiftKey ? 1 : frame))); break
        case 'ArrowRight': e.preventDefault(); pb.seek(clampT(pb.now() + (e.shiftKey ? 1 : frame))); break
        case 'Home': e.preventDefault(); pb.seek(0); break
        case 'End': e.preventDefault(); pb.seek(total); break
        case 'Equal':
        case 'NumpadAdd': zoomBy(1.5); break
        case 'Minus':
        case 'NumpadSubtract': zoomBy(1 / 1.5); break
        case 'KeyM': setPreviewMuted((m) => !m); break
        case 'KeyD':
          if (selectedText) { e.preventDefault(); duplicateText(selectedText) }
          break
        case 'Escape':
          if (panel === 'text') selectText(null)
          else if (panel) setPanel(null)
          else if (selectedTextId) selectText(null)
          else if (selectedId) setSelectedId(null)
          else onBack()
          break
        default: break
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  /* ------------------------------------------------------------ render */

  if (loadError) {
    return (
      <div className="editor">
        <header className="libbar">
          <div className="libbar__left">
            <button className="ctl" onClick={onBack} aria-label="Back"><Back size={18} /></button>
            <h1 className="libbar__title">{video.name}</h1>
          </div>
        </header>
        <p className="libnote libnote--error ed__error">{loadError}</p>
      </div>
    )
  }

  const captioned = texts.some((x) => x.caption)
  const staleCaptions = captioned && edit?.captionsFor && !draft && cutsOf(pieces) !== edit.captionsFor && texts.some((x) => x.caption && !x.pins)

  // What has sound: the clips in the edit, and anything added over them.
  const clipsHaveSound = Boolean(info && (info.hasAudio || pieces.some((p) => p.src && clips[p.src]?.hasAudio)))
  const anySound = clipsHaveSound || sounds.length > 0

  const outputs = outMode === 'join' ? 1 : pieces.length
  const outLabel = outMode === 'join' ? '1 video' : `${outputs} file${outputs === 1 ? '' : 's'}`
  const togglePanel = (name) => setPanel((p) => (p === name ? null : name))

  let status = ''
  if (note) status = note
  else if (selectedText) status = `${selectedText.caption ? 'Caption' : 'Text'} · ${formatClock(selectedText.start, true)} to ${formatClock(selectedText.end, true)} · drag it on the picture to move it`
  else if (selected && isImage(selected)) status = `Picture · shows for ${formatClock(selected.end - selected.start, true)} · drag the white handles to change`
  else if (selected) status = `Piece ${selectedIndex + 1} of ${pieces.length} · ${formatClock(lengthOf(selected), true)} · drag the white handles to trim${pieces.length > 1 ? ', or drag the piece to move it' : ''}`
  else if (pieces.length > 1) status = `${pieces.length} pieces`

  return (
    <div className="editor" data-pieces={pieces.length} data-texts={texts.length}>

      <header className="ed3__top">
        <div className="ed3__title">
          <button className="ctl" onClick={onBack} title="Back to library (Esc)" aria-label="Back">
            <Back size={18} />
          </button>
          <div className="ed3__name">
            <span className="ed3__line"><b title={video.name}>{video.name}</b><span className="ed3__crumb">{bucket.name}</span></span>
            <span className={'ed3__state is-' + saveState} title={savedAt ? 'Last saved ' + new Date(savedAt).toLocaleString() : ''}>
              {saveState === 'saving' ? 'Saving…' : saveState === 'error' ? 'Not saved: is Video Splitter still running?' : 'Saved'}
            </span>
          </div>
        </div>
        <div className="ed3__shapes" role="group" aria-label="Shape of the video">
          {['original', ...SHAPES].map((sh) => (
            <button key={sh} className={'ed3__shape' + (look.canvas === sh ? ' is-on' : '')} onClick={() => setLook({ canvas: sh })} disabled={!hist}>
              {sh === 'original' ? 'Original' : sh}
            </button>
          ))}
        </div>
        <div className="ed3__actions">
          {hist && info && !project && !isPristine(hist.present, info.duration) ? (
            <button className="ed__startover" onClick={startOver} title="Back to the whole clip, untouched (Undo brings your edit back)">Start over</button>
          ) : null}
          <button className="ctl" onClick={undo} disabled={!hist?.past.length} title="Undo (Ctrl+Z)" aria-label="Undo">
            <Undo size={18} />
          </button>
          <button className="ctl" onClick={redo} disabled={!hist?.future.length} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">
            <Redo size={18} />
          </button>
          <button className="pill pill--solid ed__export" onClick={() => { pb.pause(); setSheet('export') }} disabled={!hist}>
            <Download size={16} /> Export <span className="ed__export-n">{outLabel}</span>
          </button>
        </div>
      </header>

      <div className="ed2__body">
        <nav className="ed2__rail" aria-label="Tool groups">
          {TOOL_GROUPS.map((g) => (
            <button key={g.id} className={'ed2__group' + (group === g.id ? ' is-on' : '')} onClick={() => { setGroup(g.id); setPanel(null) }} title={g.hint}>
              {g.icon}<span>{g.label}</span>
            </button>
          ))}
        </nav>
        <section className="ed3__lib" aria-label="Tools">
          <p className="ed3__libhead"><span>{TOOL_GROUPS.find((g) => g.id === group)?.label}</span></p>

              {group === 'edit' ? (
                <div className="ed2__tools">
                <Tool icon={<Scissors />} label="Split" desc="At the playhead (S)" hint="S" onClick={split} disabled={!hist} />
                <Tool icon={<Trash />} label="Delete" desc="The chosen piece" hint="Del" onClick={deleteSelected} disabled={!selected || pieces.length < 2} />
                <Tool icon={<Timer />} label="Split at…" desc="At a typed time" onClick={() => togglePanel('at')} on={panel === 'at'} disabled={!hist} />
                <Tool icon={<Grid />} label="Into parts" desc="Equal pieces" onClick={() => togglePanel('parts')} on={panel === 'parts'} disabled={!hist || Boolean(project)} title={project ? 'Cuts one clip into equal parts; not for projects' : 'Into parts'} />
                <Tool
                  icon={<Speed />}
                  label="Speed" desc="Steady, curve, voice"
                  onClick={() => { pb.pause(); focusSetting('speed') }}
                  on={panel === 'speed' || pieces.some((p) => speedMark(p))}
                  disabled={!hist}
                  title="Slow motion, fast forward, or slow then fast"
                />
                <Tool
                  icon={<Transition />}
                  label="Transitions" desc="At cuts, fades"
                  onClick={() => { pb.pause(); setSelectedJoin(null); togglePanel('transition') }}
                  on={panel === 'transition' || pieces.some((p) => p.transition) || Boolean(look.fadeIn || look.fadeOut)}
                  disabled={!hist}
                />
                <Tool icon={<Film />} label="Add clip" desc="Another clip" onClick={() => { pb.pause(); setSheet('clip-pick') }} disabled={!hist} />
                <Tool icon={<Photo />} label="Add picture" desc="A still for a while" onClick={() => { pb.pause(); setSheet('image-pick') }} disabled={!hist} />
                <Tool icon={<Plus />} label="Punch in" desc="Zoom a piece" onClick={() => { pb.pause(); focusSetting('video', 'punch') }} on={panel === 'zoom' || pieces.some((p) => p.zoom)} disabled={!hist} title="Zoom in a little on a piece, so a jump cut looks meant" />
                <Tool icon={<Minus />} label="Cut pauses" desc="From the sound" onClick={() => { pb.pause(); togglePanel('quiet') }} on={panel === 'quiet'} disabled={!hist || !clipsHaveSound} title="Cut out the pauses when someone is talking" />
                </div>
              ) : null}
              {group === 'audio' ? (
                <div className="ed2__tools">
                <Tool
                  icon={<Music />}
                  label="Add sound" desc="Song or voice-over"
                  onClick={() => { pb.pause(); setSheet('audio-pick') }}
                  on={panel === 'sound' || sounds.length > 0}
                  disabled={!hist}
                />
                <Tool
                  icon={soundOff ? <VolumeOff /> : <VolumeOn />}
                  label={soundOff ? 'Clip sound off' : 'Clip sound'} desc="The clips' own sound"
                  onClick={() => setSoundOff((s) => !s)}
                  on={soundOff}
                  disabled={!info || !clipsHaveSound}
                  title={info && !clipsHaveSound ? 'The clips here have no sound' : 'Turn the clips\' own sound off, for the preview and the export'}
                />
                {!project ? <Tool icon={<Download />} label="Extract audio" desc="Save the sound" onClick={() => { pb.pause(); setSheet('audio') }} disabled={!info || !info.hasAudio} /> : null}
                </div>
              ) : null}
              {group === 'text' ? (
                <div className="ed2__tools">
                <Tool icon={<TextIcon />} label="Text" desc="A line of text" onClick={addText} disabled={!hist} />
                <Tool
                  icon={<Captions />}
                  label="Captions" desc="From the speech"
                  onClick={() => { pb.pause(); setSheet('captions') }}
                  on={texts.some((x) => x.caption)}
                  disabled={!info || !(info.hasAudio || anySound)}
                  title={info && !(info.hasAudio || anySound) ? 'Nothing in this edit has sound to caption yet' : 'Auto captions from the speech, voice-overs included'}
                />
                <Tool icon={<Preset />} label="Templates" desc="Saved looks" onClick={() => { pb.pause(); setSheet('looks') }} disabled={!hist} />
                </div>
              ) : null}
              {group === 'overlay' ? (
            <div className="ed2__tools">
              <Tool icon={<Film />} label="Cover with a clip" desc="B-roll over a cut" onClick={() => { pb.pause(); setLayerPick({ style: 'cover' }); setSheet('layer-clip') }} disabled={!hist} title="Lays a clip over the whole picture for a moment; the sound underneath carries on" />
              <Tool icon={<Film />} label="Picture in picture" desc="A clip in a corner" onClick={() => { pb.pause(); setLayerPick({ style: 'pip' }); setSheet('layer-clip') }} disabled={!hist} title="A smaller clip in a corner, with rounded corners" />
              <Tool icon={<Photo />} label="Logo" desc="For the whole video" onClick={() => { pb.pause(); setLayerPick({ style: 'logo' }); setSheet('layer-image') }} disabled={!hist} title="A picture in a corner for the whole video" />
              <Tool icon={<Grid />} label="Split screen" desc="Top or bottom half" onClick={() => { pb.pause(); setLayerPick({ style: 'split' }); setSheet('layer-clip') }} disabled={!hist} title="Another clip in the top or bottom half of the frame" />
            </div>
          ) : null}
          {group === 'look' ? (
                <div className="ed2__tools">
                <Tool icon={<Tone />} label="Look" desc="Darker, moody, edges" onClick={() => focusSetting('video', 'look')} on={panel === 'look' || Boolean(cleanGrade(look.grade))} disabled={!hist} title="Darker, moody, shaded edges" />
                <Tool
                  icon={<Pencil />}
                  label="Blur" desc="Hide part of the picture"
                  onClick={startBlur}
                  on={panel === 'blur' || Boolean(selectedBlur)}
                  disabled={!hist}
                  title="Blur out part of the picture: a face, a name, a number plate"
                />
                </div>
              ) : null}
              {group === 'frame' ? (
                <div className="ed2__tools">
                <Tool icon={<Crop />} label="Crop" desc="Cut the edges off" onClick={() => { pb.pause(); togglePanel('crop') }} on={panel === 'crop' || Boolean(look.crop)} disabled={!hist || Boolean(project)} title={project ? 'Crop is for a clip of your own; a project uses Canvas for its shape' : 'Crop'} />
                <Tool icon={<Aspect />} label="Canvas" desc="Shape, size, fill" onClick={() => togglePanel('canvas')} on={panel === 'canvas' || look.canvas !== 'original'} disabled={!hist} />
                </div>
              ) : null}
            
          <p className="ed3__libhead"><span>Clips in {bucket.name}</span><span>Click to add</span></p>
          <div className="ed3__clips">
            {libClips === null ? <p className="ed3__note">Loading…</p> : libClips.length === 0 ? <p className="ed3__note">No other clips here.</p> : libClips.slice(0, 60).map((v) => (
              <button key={v.id} className="ed3__clip" onClick={() => { pb.pause(); addClip(v).catch((err) => flash(err.message)) }} title={'Add ' + v.name + ' after the chosen piece'} disabled={!hist}>
                <Thumb src={thumbUrl(v.id)} className="ed3__clipimg" />
                <span className="ed3__clipname">{v.name}</span>
              </button>
            ))}
          </div>
        </section>
        <div className="ed2__main">
          <div className="ed3__vhead">
            <label className="ed3__check" title="Where phone apps cover the picture with their buttons and captions">
              <input type="checkbox" checked={safeArea} onChange={(e) => setSafeArea(e.target.checked)} /> Safe area
            </label>
            {info ? <span className="ed3__res">Preview · {frameSize(info, look).W} × {frameSize(info, look).H}</span> : null}
          </div>
        <Stage
          safeArea={safeArea}
            onVignette={panel === 'look' || (!sideBusy && inspTab === 'video') ? (spot, done) => setGrade({ ...(look.grade || {}), ...spot }, 'look:spot') : undefined}
          onPlace={panel === 'canvas' || (moving && !sideBusy) ? (place) => setPlace(place, 'place:xy') : undefined}
          onMoveLayer={moveLayer}
          zoom={(() => { const at = locate(pieces, pb.t); const p = at && pieces[at.index]; return p && !isImage(p) ? p.zoom || 1 : 1 })()}
          previewMuted={previewMuted}
          info={info}
          look={look}
          cropping={panel === 'crop'}
          cropRatio={cropRatio}
          onCrop={onCrop}
          pb={pb}
          clips={clips}
          mainId={video.id}
          onClick={() => hist && pb.toggle()}
          loading={!hist}
          texts={textsHidden ? texts.filter((x) => isBlur(x)) : texts}
          selectedTextId={selectedTextId}
          onSelectText={selectText}
          onMoveText={onMoveText}
          blurTool={blurTool}
          onDrawBlur={onDrawBlur}
          onMoveBlur={onMoveBlur}
        />
        {/* The added song plays from here, kept in step by the playback engine. */}
        {sounds.map((x) => (
          <audio key={x.id} ref={(el) => pb.registerAudio(x.id, el)} src={videoUrl(x.media)} preload="auto" />
        ))}
        {/* Pieces with their voice raised or lowered play their prepared sound. */}
        {voiceTracks.map((x) => (
          <audio key={x.id + x.url} ref={(el) => pb.registerAudio(x.id, el)} src={x.url} preload="auto" />
        ))}

        <div className="ed__transport ed3__transport">
          <div className="ed3__tleft">
            <span className="ed3__tc">{timecode(pb.t)}</span>
            <span className="ed3__tctotal">/ {timecode(total)}</span>
            {voiceBusy ? <span className="ed__busy" role="status">Preparing the voice… {voiceChunks.length > 1 ? `${voiceChunks.length - voiceLeft} of ${voiceChunks.length}` : ''}</span> : voiceError ? <span className="ed__busy is-bad" role="status" title={voiceError.error}>{voiceError.error === OLD_SERVER ? 'Restart Video Splitter (Stop Video Splitter, then the desktop icon) to hear the voice dial' : 'The voice could not be prepared'}</span> : null}
            <span className="ed__status" aria-live="polite">{status}</span>
          </div>
          <button className="ed3__play" onClick={pb.toggle} disabled={!hist} aria-label={pb.playing ? 'Pause' : 'Play'} title="Play or pause (Space)">
            {pb.playing ? <Pause size={22} /> : <Play size={22} />}
          </button>
          <div className="ed__transport-right">
            <button className="ctl" onClick={() => setPreviewMuted((m) => !m)} title="Mute the preview (M)" aria-label={previewMuted ? 'Unmute preview' : 'Mute preview'}>
              {previewMuted ? <VolumeOff size={18} /> : <VolumeOn size={18} />}
            </button>
            <button className="ctl" onClick={() => { const f = document.querySelector('.ed__frame'); if (f && f.requestFullscreen) f.requestFullscreen().catch(() => {}) }} title="Full screen (Esc to leave)" aria-label="Full screen">
              <Expand size={18} />
            </button>
          </div>
        </div>

        </div>
        {/* The chosen tool's controls, or the tools of the chosen group. */}
        <aside className="ed2__side">
          {sideBusy ? (
            <div className="insp__panelhead">
              <button className="ctl" onClick={closeSide} title="Back" aria-label="Back"><Back size={16} /></button>
              <span>{sideTitle()}</span>
              <button className="ctl" onClick={closeSide} title="Close (Esc)" aria-label="Close"><Close size={16} /></button>
            </div>
          ) : (
            <div className="insp">
              <div className="insp__tabs" role="tablist">
                {[['video', 'Video'], ['speed', 'Speed'], ['audio', 'Audio']].map(([k, l]) => (
                  <button key={k} role="tab" aria-selected={inspTab === k} className={'insp__tab' + (inspTab === k ? ' is-on' : '')} onClick={() => setInspTab(k)}>{l}</button>
                ))}
              </div>
              {inspTab === 'video' ? (() => {
                const pl = placeOf(look) || { s: 1, x: 0.5, y: 0.5 }
                const g = { bright: 0, mood: 0, vignette: 0, vx: 0.5, vy: 0.5, ...(look.grade || {}) }
                const preset = GRADES.find((x) => ['bright', 'mood', 'vignette'].every((k) => Math.abs((x.grade[k] || 0) - g[k]) < 0.001))
                const z = zoomTarget ? zoomTarget.zoom || 1 : 1
                return (
                  <>
                    <section className={'insp__sec' + (hot === 'transform' ? ' is-hot' : '')}>
                      <header className="insp__head"><span>Transform</span><button className="insp__reset" onClick={() => setLook({ place: undefined })} disabled={!placeOf(look)}>Reset</button></header>
                      <PropRow label="Size" min={50} max={300} step={5} value={Math.round(pl.s * 100)} shown={Math.round(pl.s * 100) + '%'} onChange={(v) => setPlace({ s: v / 100 }, 'place:s')} onReset={() => setPlace({ s: 1 })} />
                      <PropRow label="Position X" min={-50} max={50} value={Math.round((pl.x - 0.5) * 100)} onChange={(v) => setPlace({ x: 0.5 + v / 100 }, 'place:x')} onReset={() => setPlace({ x: 0.5 })} />
                      <PropRow label="Position Y" min={-50} max={50} value={Math.round((pl.y - 0.5) * 100)} onChange={(v) => setPlace({ y: 0.5 + v / 100 }, 'place:y')} onReset={() => setPlace({ y: 0.5 })} />
                      <PropRow label="Punch in" min={100} max={130} step={5} value={Math.round(z * 100)} shown={Math.round(z * 100) + '%'} disabled={!zoomTarget} hot={hot === 'punch'} title={zoomTarget ? 'Zooms the chosen piece in a little' : 'Choose a piece on the timeline first'} onChange={(v) => setZoomOf(v / 100, 'zoom:' + (zoomTarget ? zoomTarget.id : ''))} onReset={() => setZoomOf(1)} />
                      {!zoomTarget && hot === 'punch' ? <p className="insp__hint">Choose a piece on the timeline first, then set how far to punch in.</p> : null}
                      <div className="insp__row">
                        <Choice on={Boolean(placeOf(look)) && Math.abs(pl.s - fillScale) < 0.02} onClick={() => setPlace({ s: fillScale, x: 0.5, y: 0.5 })} title="The video edge to edge in the frame">Fill the frame</Choice>
                        <Choice on={moving} onClick={() => setMoving((m) => !m)} title="Drag the picture to move the video in the frame">Move on the picture</Choice>
                        {pieces.filter((p) => !isImage(p)).length > 1 ? <button className="textbtn" onClick={zoomAlternate}>Punch in every other piece</button> : null}
                      </div>
                    </section>
                    <section className={'insp__sec' + (hot === 'look' ? ' is-hot' : '')}>
                      <header className="insp__head">
                        <span>Look</span>
                        <select className="insp__select" value={preset ? preset.id : ''} onChange={(e) => { const x = GRADES.find((q) => q.id === e.target.value); if (x) setGrade({ ...x.grade, vx: g.vx, vy: g.vy }) }} aria-label="Ready-made looks">
                          {!preset ? <option value="">Custom</option> : null}
                          {GRADES.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                        </select>
                      </header>
                      <PropRow label="Brightness" min={-100} max={100} step={5} value={Math.round(g.bright * 100)} onChange={(v) => setGrade({ ...g, bright: v / 100 }, 'look:bright')} onReset={() => setGrade({ ...g, bright: 0 })} />
                      <PropRow label="Moody" min={0} max={100} step={5} value={Math.round(g.mood * 100)} onChange={(v) => setGrade({ ...g, mood: v / 100 }, 'look:mood')} onReset={() => setGrade({ ...g, mood: 0 })} />
                      <PropRow label="Vignette" min={0} max={100} step={5} value={Math.round(g.vignette * 100)} onChange={(v) => setGrade({ ...g, vignette: v / 100 }, 'look:vignette')} onReset={() => setGrade({ ...g, vignette: 0 })} />
                      {g.vignette ? <p className="insp__hint">Drag the ring on the picture to move the light.</p> : null}
                    </section>
                    <section className="insp__sec">
                      <header className="insp__head"><span>Fill</span></header>
                      <div className="insp__row">
                        <Choice on={look.background !== 'black' && look.background !== 'image'} onClick={() => setLook({ background: 'blur' })}>Blur</Choice>
                        <Choice on={look.background === 'black'} onClick={() => setLook({ background: 'black' })}>Black</Choice>
                        <Choice on={look.background === 'image'} onClick={() => (look.bgImage && look.background !== 'image' ? setLook({ background: 'image' }) : (pb.pause(), setSheet('fill-pick')))}>{look.background === 'image' ? 'Picture' : 'Picture…'}</Choice>
                      </div>
                    </section>
                  </>
                )
              })() : null}
              {inspTab === 'speed' ? (
                <SpeedPanel
              piece={speedPiece}
              count={pieces.filter((p) => !isImage(p)).length}
              at={speedAtPlayhead}
              onSeekTo={(u) => {
                const i = pieces.indexOf(speedPiece)
                if (i < 0) return
                pb.pause()
                pb.seek(offsetsOf(pieces)[i] + intoAt(speedPiece, speedPiece.start + u * (speedPiece.end - speedPiece.start)))
              }}
              onChange={setSpeed}
              onAll={speedEverywhere}
              onClose={() => setPanel(null)}
                />
              ) : null}
              {inspTab === 'audio' ? (
                <section className="insp__sec">
                  <header className="insp__head"><span>The clips' own sound</span></header>
                  <div className="insp__row">
                    <Choice on={!soundOff} onClick={() => setSoundOff(false)} disabled={!clipsHaveSound}>On</Choice>
                    <Choice on={soundOff} onClick={() => setSoundOff(true)} disabled={!clipsHaveSound}>Off</Choice>
                  </div>
                  <header className="insp__head"><span>Added sounds</span><button className="insp__reset" onClick={() => { pb.pause(); setSheet('audio-pick') }}>Add</button></header>
                  {sounds.length ? sounds.map((x) => (
                    <button key={x.id} className="insp__item" onClick={() => selectSound(x.id)}>
                      <span>{x.name || 'Sound'}</span><span className="insp__dim">{formatClock(x.at, true)} · {Math.round((x.volume ?? 1) * 100)}%</span>
                    </button>
                  )) : <p className="insp__hint">None yet. Add a song or a voice-over, or drop a sound file onto the page.</p>}
                  {!project ? <div className="insp__row"><button className="ed__ghost" onClick={() => { pb.pause(); setSheet('audio') }} disabled={!info || !info.hasAudio}>Extract the clip's audio…</button></div> : null}
                </section>
              ) : null}
            </div>
          )}
          {panel === 'at' ? (
            <TypedSplit total={total} onSubmit={splitAtTyped} onClose={() => setPanel(null)} />
          ) : null}
          {panel === 'parts' ? (
            <PartsSplit
              replacing={pieces.length > 1}
              total={pieces.length > 1 ? duration : total}
              onSubmit={splitIntoParts}
              onClose={() => setPanel(null)}
            />
          ) : null}
          {panel === 'crop' ? (
            <div className="ed__panel">
              <span className="ed__panel-label">Crop</span>
              <Choice on={!cropRatio} onClick={() => pickRatio(null)}>Free</Choice>
              {SHAPES.map((s) => (
                <Choice key={s} on={cropRatio === ASPECTS[s]} onClick={() => pickRatio(s)}>{s}</Choice>
              ))}
              <span className="ed__panel-hint">Drag the box or its edges. Pull the top and bottom in to crop the height.</span>
              <button className="ed__ghost" onClick={() => { setCropRatio(null); setLook({ crop: null }) }} disabled={!look.crop}>Reset</button>
              <button className="ed__go" onClick={() => setPanel(null)}>Done</button>
            </div>
          ) : null}
          {panel === 'canvas' ? (
            <div className="ed__panel">
              <span className="ed__panel-label">Shape</span>
              <Choice on={look.canvas === 'original'} onClick={() => setLook({ canvas: 'original' })}>Original</Choice>
              {SHAPES.map((s) => (
                <Choice key={s} on={look.canvas === s} onClick={() => setLook({ canvas: s })}>{s}</Choice>
              ))}
              <span className="ed__panel-sep" />
              <span className="ed__panel-label">Fill</span>
              <Choice on={look.background !== 'black' && look.background !== 'image'} onClick={() => setLook({ background: 'blur' })}>Blur</Choice>
              <Choice on={look.background === 'black'} onClick={() => setLook({ background: 'black' })}>Black</Choice>
              <Choice
                on={look.background === 'image'}
                onClick={() => (look.bgImage && look.background !== 'image' ? setLook({ background: 'image' }) : (pb.pause(), setSheet('fill-pick')))}
                title="A picture of your own behind the video"
              >
                {look.background === 'image' ? 'Picture' : 'Picture…'}
              </Choice>
              {look.background === 'image' ? <button className="textbtn" onClick={() => setSheet('fill-pick')}>Change picture</button> : null}
              <span className="ed__panel-label">Size and position</span>
              <label className="ed__panel-hint ed__vol ed__nogrow" title="How big the video is in the frame">
                Smaller
                <input type="range" min="50" max="300" step="5" value={Math.round((placeOf(look) || { s: 1 }).s * 100)} onChange={(e) => setPlace({ s: Number(e.target.value) / 100 }, 'place:s')} aria-label="Video size" />
                Bigger
              </label>
              <Choice on={Boolean(placeOf(look)) && Math.abs(placeOf(look).s - fillScale) < 0.02} onClick={() => setPlace({ s: fillScale, x: 0.5, y: 0.5 })} title="Makes the video fill the frame edge to edge; the sides it cannot fit are cut off">Fill the frame</Choice>
              <Choice on={!placeOf(look)} onClick={() => setLook({ place: undefined })} title="The whole video, fitted in the middle">Fit</Choice>
              <p className="ed__panel-hint">Drag the picture to move the video in the frame.</p>
              <button className="ed__go" onClick={() => setPanel(null)}>Done</button>
            </div>
          ) : null}
          {panel === 'blur' ? (
            <BlurPanel draw={blurDraw} onDraw={(p) => setBlurDraw((d) => ({ ...d, ...p }))} onClose={() => setPanel(null)} />
          ) : null}
          {panel === 'text' && selectedBlur ? (
            <BlurPanel
              key={selectedBlur.id}
              blur={selectedBlur}
              draw={blurDraw}
              onDraw={(p) => setBlurDraw((d) => ({ ...d, ...p }))}
              total={total}
              t={pb.t}
              onChange={(patch, key) => updateText(selectedBlur.id, patch, key)}
              onMark={markBlurSpot}
              onUnmark={unmarkBlurSpot}
              onGo={(T) => pb.seek(T)}
              onDuplicate={() => duplicateText(selectedBlur)}
              onDelete={() => deleteText(selectedBlur.id)}
              onClose={() => selectText(null)}
            />
          ) : null}
          {panel === 'text' && selectedLayer ? (
            <LayerPanel
              key={selectedLayer.id}
              layer={selectedLayer}
              total={total}
              onChange={changeLayer}
              onDelete={() => { commitEdit({ texts: (edit.texts || []).filter((x) => x.id !== selectedLayer.id) }); selectText(null); flash('Removed that overlay') }}
              onClose={() => selectText(null)}
            />
          ) : null}
          {panel === 'text' && selectedText && !selectedBlur && !selectedLayer ? (
            <TextPanel
              key={selectedText.id}
              item={selectedText}
              fresh={freshTextId === selectedText.id}
              onUndo={undo}
              onRedo={redo}
              captions={texts.filter((x) => x.caption).length}
              onChange={(patch, key) => updateText(selectedText.id, patch, key)}
              total={total}
              onBelow={() => textBelow(selectedText)}
              onDuplicate={() => duplicateText(selectedText)}
              onStyleAll={() => styleAllCaptions(selectedText)}
              onCaptionLook={captionLookAll}
              onRemoveCaptions={removeCaptions}
              onDelete={() => deleteText(selectedText.id)}
              onClose={() => selectText(null)}
            />
          ) : null}
          {panel === 'transition' ? (
            <TransitionPanel
              join={selectedJoin && selectedJoin < pieces.length ? selectedJoin : null}
              piece={selectedJoin ? pieces[selectedJoin] : null}
              count={pieces.length}
              look={look}
              playable={Boolean(selectedJoin && transitionWindows(pieces, durationOf)[selectedJoin])}
              onSet={(type, d, key) => setTransition(selectedJoin, type, d, key)}
              onAll={transitionEverywhere}
              onFades={(patch) => setLook(patch)}
              onBlend={(b) => commitEdit({ pieces: pieces.map((p, i) => (i === selectedJoin ? { ...p, blend: b || undefined } : p)) })}
              onCover={() => { pb.pause(); setLayerPick({ style: 'cover', cut: offsetsOf(pieces)[selectedJoin] }); setSheet('layer-clip') }}
              onClose={() => { setPanel(null); setSelectedJoin(null) }}
            />
          ) : null}
          {panel === 'zoom' ? (
            <ZoomPanel
              piece={selected || (pieces.length === 1 ? pieces[0] : null)}
              count={pieces.filter((p) => !isImage(p)).length}
              onZoom={(z) => { const target = selected || pieces[0]; commitEdit({ pieces: pieces.map((p) => (p.id === target.id ? { ...p, zoom: z === 1 ? undefined : z } : p)) }) }}
              onAlternate={() => { let k = 0; commitEdit({ pieces: pieces.map((p) => (isImage(p) ? p : { ...p, zoom: (k++ % 2) ? 1.15 : undefined })) }); flash('Every other piece is now zoomed in a little') }}
              onClose={() => setPanel(null)}
            />
          ) : null}
          {panel === 'quiet' ? (
            <QuietPanel
              found={quietFound}
              gap={quietGap}
              onGap={setQuietGap}
              onCut={cutQuietParts}
              onClose={() => setPanel(null)}
            />
          ) : null}
          {panel === 'speed' ? (
            <SpeedPanel
              piece={speedPiece}
              count={pieces.filter((p) => !isImage(p)).length}
              at={speedAtPlayhead}
              onSeekTo={(u) => {
                const i = pieces.indexOf(speedPiece)
                if (i < 0) return
                pb.pause()
                pb.seek(offsetsOf(pieces)[i] + intoAt(speedPiece, speedPiece.start + u * (speedPiece.end - speedPiece.start)))
              }}
              onChange={setSpeed}
              onAll={speedEverywhere}
              onClose={() => setPanel(null)}
            />
          ) : null}
          {panel === 'look' ? (
            <LookPanel grade={look.grade} onChange={setGrade} onClose={() => setPanel(null)} />
          ) : null}
          {panel === 'sound' && selectedSound ? (
            <SoundPanel
              key={selectedSound.id}
              sound={selectedSound}
              total={total}
              clipSound={!soundOff}
              canClipSound={Boolean(info?.hasAudio)}
              onClipSound={(on) => setSoundOff(!on)}
              onChange={(patch, key) => updateSound(selectedSound.id, patch, key)}
              onAnother={() => { afterSound.current = null; setSheet('audio-pick') }}
              onAfter={() => { afterSound.current = selectedSound.id; setSheet('audio-pick') }}
              onRemove={() => { commitEdit({ sounds: (edit.sounds || []).filter((x) => x.id !== selectedSound.id) }); selectSound(null); flash('Removed that sound') }}
              onClose={() => selectSound(null)}
            />
          ) : null}

        </aside>
      </div>

      <div className="ed3__tl">
      <div className="ed3__tlbar">
        <button className="ed3__tlbtn" onClick={split} disabled={!hist} title="Split at the playhead (S)"><Scissors size={16} /> Split</button>
        <button className="ed3__tlbtn" onClick={deleteSelected} disabled={!selected || pieces.length < 2} title="Delete the chosen piece (Del)"><Trash size={16} /> Delete</button>
        <span className="ed3__tlzoom">
          <button className="ctl" onClick={() => zoomBy(1 / 1.5)} disabled={pps <= fitPps + 1e-9} title="Zoom out (−)" aria-label="Zoom out"><Minus size={16} /></button>
          <input
            type="range"
            min="0"
            max="1000"
            value={Math.round((Math.log(pps / fitPps) / Math.log(MAX_PPS / fitPps || 2)) * 1000) || 0}
            onChange={(e) => zoomBy((fitPps * (MAX_PPS / fitPps) ** (Number(e.target.value) / 1000)) / pps)}
            aria-label="Timeline zoom"
          />
          <button className="ctl" onClick={() => zoomBy(1.5)} disabled={pps >= MAX_PPS} title="Zoom in (+)" aria-label="Zoom in"><Plus size={16} /></button>
        </span>
      </div>
      <Timeline
        onToggleClipSound={clipsHaveSound ? () => setSoundOff((x) => !x) : undefined}
        textsHidden={textsHidden}
        onToggleTexts={() => setTextsHidden((h) => !h)}
        pieces={pieces}
        t={pb.t}
        pps={pps}
        media={(p) => (isImage(p) ? {} : sources[p.src || video.id] || {})}
        selectedJoin={panel === 'transition' ? selectedJoin : null}
        onJoin={(k) => { pb.pause(); setSelectedJoin(k); setSelectedId(null); setPanel('transition') }}
        images={imagesRef.current}
        soundOff={soundOff}
        sounds={sounds}
        soundWaves={soundWaves}
        selectedSoundId={selectedSoundId}
        selectedId={selectedId}
        onWidth={setWidth}
        onSeek={(T) => pb.seek(clampT(T))}
        onSelect={selectPiece}
        texts={texts}
        selectedTextId={selectedTextId}
        onText={onText}
        onAddText={addText}
        onTrim={onTrim}
        onReorder={reorder}
        onZoom={zoomBy}
        onSound={onSound}
        onAddMusic={() => { pb.pause(); setSheet('audio-pick') }}
      />
      </div>

      {staleCaptions ? (
        <div className="ed__notice" role="status">
          <span>
            Your cuts changed after the captions were made, so some captions may now show at the wrong moment.
          </span>
          <button className="ed__ghost" onClick={() => commitEdit({ captionsFor: cutsOf(pieces) })}>Keep them</button>
          <button className="ed__go" onClick={() => { pb.pause(); setSheet('captions') }}>Make captions again</button>
        </div>
      ) : null}


      {sheet === 'export' ? (
        <ExportSheet
          video={video}
          bucket={bucket}
          pieces={pieces}
          total={total}
          hasAudio={clipsHaveSound}
          soundOff={soundOff}
          onSoundOff={setSoundOff}
          sounds={edit.sounds || []}
          look={edit.look}
          texts={edit.texts}
          info={info}
          mode={outMode}
          onMode={setOutMode}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === 'looks' ? <LooksSheet current={lookNow} onApply={applyLook} onClose={() => setSheet(null)} /> : null}
      {sheet === 'captions' || sheet === 'captions-auto' ? (
        <CaptionsSheet
          auto={sheet === 'captions-auto'}
          video={video}
          pieces={pieces}
          sounds={sounds}
          clipSound={!soundOff && clipsHaveSound}
          existing={texts.filter((x) => x.caption).length}
          onWords={setCaptions}
          look={edit.captionLook}
          onLook={captionLookAll}
          onRemove={() => { removeCaptions(); setSheet(null) }}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === 'clip-pick' ? <ClipSheet bucket={bucket} mainId={video.id} onPick={addClip} onClose={() => setSheet(null)} /> : null}
      {sheet === 'audio' ? <AudioSheet video={video} bucket={bucket} onClose={() => setSheet(null)} /> : null}
      {sheet === 'audio-pick' ? <MediaSheet kind="audio" bucket={bucket} onPick={addSong} onClose={() => setSheet(null)} /> : null}
      {sheet === 'fill-pick' ? (
        <MediaSheet
          kind="image"
          bucket={bucket}
          forFill
          onPick={(m) => { setSheet(null); setLook({ background: 'image', bgImage: m.id }); flash(`${m.name} now fills the space around the video`) }}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === 'image-pick' ? <MediaSheet kind="image" bucket={bucket} onPick={addPicture} onClose={() => setSheet(null)} /> : null}
      {sheet === 'layer-clip' ? <ClipSheet bucket={bucket} mainId={video.id} onPick={addLayerClip} onClose={() => { setSheet(null); setLayerPick(null) }} /> : null}
      {sheet === 'layer-image' ? <MediaSheet kind="image" bucket={bucket} forFill onPick={addLayerImage} onClose={() => { setSheet(null); setLayerPick(null) }} /> : null}
    </div>
  )
}
