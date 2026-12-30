import { NumberPop } from './motion.jsx'
import { useEffect, useRef, useState } from 'react'
import Player from './Player.jsx'
import { Back, Check, Close, Download, Folder, Grid, Help, Phone, Plus, Skip, Undo } from './icons.jsx'
import ConfirmRemove from './ConfirmRemove.jsx'
import Compare from './Compare.jsx'
import Extras, { WINGET, useCopyWinget } from './Extras.jsx'
import { assign, checkLookalikes, createBucket, findDupes, findExtras, keepBoth, trashClips, undo, videoUrl } from './api.js'

// How long a clip is on screen before its look-alike check starts (ms).
const LOOK_AFTER = 700

// Same natural order the server uses, with one shared collator rather than
// localeCompare's options form, which rebuilds one per comparison.
const byName = new Intl.Collator(undefined, { numeric: true }).compare

// Puts an item back in the order the server sorts by, so a restored video, or
// one whose move failed, lands where it was rather than at the end.
function insertSorted (list, item) {
  if (list.some((x) => x.id === item.id)) return list
  const next = [...list, item]
  next.sort((a, b) => byName(a.name, b.name))
  return next
}

const SHORTCUTS = [
  ['1 – 9', 'File into that bucket'],
  ['F', 'Find any bucket by typing its name, then Enter to file'],
  ['Space', 'Play / pause'],
  ['← →', 'Seek 5 seconds'],
  ['M', 'Sound on / off'],
  ['R', 'Restart the clip'],
  ['S', 'Skip, keep it in the queue'],
  ['B', 'Back to the video before'],
  ['U', 'Undo the last file'],
  ['L', 'Open the library to edit'],
  ['?', 'This panel']
]

export default function Sorter ({ state, onState, arrivals, onChangeFolder, onLibrary, onSetup, phoneOn, onPhone }) {
  const [cursor, setCursor] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [toast, setToast] = useState(null)
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState('')
  const [helpOpen, setHelpOpen] = useState(false)
  const [wingetCopied, copyWinget] = useCopyWinget()
  const [idle, setIdle] = useState(false)
  const [removing, setRemoving] = useState(null)
  const playerRef = useRef(null)
  const inFlight = useRef(new Set())
  const draftRef = useRef(null)
  // Typing part of a bucket's name reaches any of them, not just the first nine.
  const [finding, setFinding] = useState(false)
  const [query, setQuery] = useState('')
  const [pick, setPick] = useState(0)

  // The video on screen, as of the last time it was drawn.
  const shown = useRef(null)

  // New videos landed in the folder. They are slotted into the queue by name,
  // which can shift the one on screen, so the cursor follows it. This is done
  // while drawing, so the player never gets handed a different video (and
  // restarts) even for a moment.
  const [seenArrival, setSeenArrival] = useState(arrivals ? arrivals.seq : 0)
  if (arrivals && arrivals.seq && arrivals.seq !== seenArrival) {
    setSeenArrival(arrivals.seq)
    const at = shown.current ? state.queue.findIndex((q) => q.id === shown.current) : -1
    if (at >= 0 && at !== cursor) setCursor(at)
  }

  const queue = state.queue
  const atEnd = cursor >= queue.length
  const current = atEnd ? null : queue[cursor]

  const q = query.trim().toLowerCase()
  const matches = !finding ? state.buckets : state.buckets
    .filter((b) => b.name.toLowerCase().includes(q))
    .sort((a, b) => (b.name.toLowerCase().startsWith(q) ? 1 : 0) - (a.name.toLowerCase().startsWith(q) ? 1 : 0))
  const chosen = finding && matches.length ? matches[Math.min(pick, matches.length - 1)] : null

  function closeFind () {
    setFinding(false)
    setQuery('')
    setPick(0)
  }

  const sorted = state.buckets.reduce((sum, b) => sum + b.count, 0)
  const total = sorted + queue.length
  const percent = total > 0 ? (sorted / total) * 100 : 0

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 3600)
    return () => clearTimeout(t)
  }, [toast])

  // Whether the video on screen is already in a bucket, or waiting to be
  // sorted twice, under any name. Moving on drops the question, and the
  // server stops looking, so skipping quickly never leaves a queue of
  // answers for clips already gone ahead of the one on screen.
  //
  // The next two clips are asked about ahead of time, so when you move on the
  // note is already known and shows with the clip. A known answer shows at
  // once and is asked again quietly, since filing can change it (the "(2)" of
  // a clip just filed is then already in that bucket, not waiting).
  const [dupes, setDupes] = useState({ id: null, matches: [], waiting: [], sameName: [] })
  const [nudge, setNudge] = useState(0)
  const known = useRef(new Map()) // id -> answer
  const asking = useRef(new Map()) // id -> AbortController, for look-aheads
  const keep = (id, r) => {
    const a = { id, matches: r.matches || [], waiting: r.waiting || [], sameName: r.sameName || [], sure: r.sure !== false }
    known.current.set(id, a)
    if (known.current.size > 200) known.current.delete(known.current.keys().next().value)
    return a
  }
  useEffect(() => {
    if (!current) return
    let stale = false
    const id = current.id
    const had = known.current.get(id)
    if (had) setDupes(had)
    const ctl = new AbortController()
    findDupes(id, ctl.signal)
      .then((r) => { if (!stale) setDupes(keep(id, r)) })
      .catch(() => { if (!stale && !had) setDupes({ id, matches: [], waiting: [], sameName: [] }) })
    // Look ahead at the next two; drop look-aheads no longer wanted.
    const ahead = queue.slice(cursor + 1, cursor + 3).map((q) => q.id)
    for (const [aid, c] of asking.current) if (!ahead.includes(aid)) { c.abort(); asking.current.delete(aid) }
    for (const aid of ahead) {
      if (asking.current.has(aid)) continue
      const c = new AbortController()
      asking.current.set(aid, c)
      findDupes(aid, c.signal).then((r) => keep(aid, r)).catch(() => {}).finally(() => { if (asking.current.get(aid) === c) asking.current.delete(aid) })
    }
    return () => { stale = true; ctl.abort() }
  }, [current && current.id, queue.length]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { for (const c of asking.current.values()) c.abort() }, [])
  const twins = current && dupes.id === current.id ? dupes.matches : []
  // A copy in a bucket wins; a copy only waiting in the pile is said second.
  const pileTwins = current && dupes.id === current.id && !twins.length ? dupes.waiting : []
  // Of two waiting copies only the "(2)" one offers to go, so both never do.
  const pileExtra = pileTwins.some((w) => w.thisIsExtra)
  const twinIn = new Set(twins.map((m) => m.bucketId))

  // Whether it looks like a video already in a bucket: another copy (lower
  // quality, a watermark, black bars) or a cut of a longer one. Unlike an
  // exact copy this is a guess, so it only says so and offers to compare.
  const [alike, setAlike] = useState({ id: null, matches: [] })
  const [comparing, setComparing] = useState(null)
  // This one reads the video's frames, which is real work, so it sits back:
  // it starts only once the copy check has answered with nothing (an exact
  // copy is certain and comes first), and then only after the clip has been
  // on screen for a moment, so filing quickly never leaves a trail of checks.
  // A video of the same name at another size is likely another copy, so then
  // it starts at once. Moving on cancels it, and the server stops too.
  const copyAnswered = Boolean(current && dupes.id === current.id)
  const copyFound = copyAnswered && (dupes.matches.length > 0 || dupes.waiting.length > 0)
  const namedElsewhere = copyAnswered && dupes.sameName.length > 0
  useEffect(() => {
    if (!current || !state.tools || !copyAnswered || copyFound) return
    let stale = false
    const id = current.id
    const ctl = new AbortController()
    const timer = setTimeout(() => {
      checkLookalikes(id, ctl.signal)
        .then((r) => { if (!stale) setAlike({ id, matches: r.matches || [], me: r.me }) })
        .catch(() => { if (!stale) setAlike({ id, matches: [] }) })
    }, namedElsewhere ? 0 : LOOK_AFTER)
    return () => { stale = true; clearTimeout(timer); ctl.abort() }
  }, [current && current.id, copyAnswered, copyFound, namedElsewhere]) // eslint-disable-line react-hooks/exhaustive-deps
  // Both checks answer at their own pace. An exact copy shows as soon as it is
  // found (it is certain, and wins over a look-alike); otherwise nothing shows
  // until both have answered, so only one note ever appears.
  const bothChecked = current && dupes.id === current.id &&
    (dupes.matches.length > 0 || dupes.waiting.length > 0 || alike.id === current.id || !state.tools)
  const twinIds = new Set(twins.map((m) => m.id))
  const alikes = bothChecked && !twins.length && !pileTwins.length ? alike.matches.filter((m) => !twinIds.has(m.id)) : []

  // Waiting videos that are exact copies of one already kept (a phone sending
  // everything again). Worked out in the background by the server; a small
  // banner offers to recycle the extra copies, and only when pressed.
  const [extras, setExtras] = useState([])
  const [cleaning, setCleaning] = useState(false)
  const [cleaned, setCleaned] = useState(null)
  useEffect(() => {
    let stale = false
    let timer = setTimeout(function ask () {
      findExtras()
        .then((r) => {
          if (stale) return
          if (r.ready) setExtras(r.extras)
          else timer = setTimeout(ask, 2500)
        })
        .catch(() => {})
    }, 1500)
    return () => { stale = true; clearTimeout(timer) }
  }, [queue.length])
  useEffect(() => {
    if (cleaned === null) return
    const t = setTimeout(() => setCleaned(null), 5000)
    return () => clearTimeout(t)
  }, [cleaned])

  async function recycleExtras () {
    if (cleaning) return
    setCleaning(true)
    setError(null)
    try {
      // Asked again first, freshly, so only what is a copy right now goes.
      let list = null
      for (let tries = 0; tries < 3 && !list; tries++) {
        const r = await findExtras({ fresh: tries === 0, wait: true })
        if (r.ready) list = r.extras
      }
      if (!list) throw new Error('Still checking for copies; try again in a moment')
      const gone = new Set()
      for (let i = 0; i < list.length; i += 400) {
        const r = await trashClips(list.slice(i, i + 400).map((x) => x.id))
        for (const name of r.trashed) gone.add(name)
      }
      // The video on screen stays on screen if it was not one of them.
      const left = queue.filter((q) => !gone.has(q.name))
      const at = current ? left.findIndex((q) => q.id === current.id) : -1
      onState((s) => ({ ...s, queue: s.queue.filter((q) => !gone.has(q.name)) }))
      setCursor(at >= 0 ? at : Math.min(cursor, Math.max(0, left.length - 1)))
      setExtras([])
      setCleaned(gone.size)
      if (gone.size < list.length) setError('Windows would not move ' + (list.length - gone.size) + ' of them to the Recycle Bin')
    } catch (err) {
      setError(err.message)
    } finally {
      setCleaning(false)
    }
  }

  /** What Compare's buttons do here: the new video on the left, the bucket's on the right. */
  async function keepFromCompare (which) {
    const match = comparing
    const item = current
    if (which === 'both') {
      await keepBoth(item.id, match.id)
      setAlike((a) => ({ ...a, matches: a.matches.filter((m) => m.id !== match.id) }))
    } else if (which === 'right') {
      const r = await trashClips([item.id])
      if (!r.trashed.length) throw new Error('Windows would not move it to the Recycle Bin')
      onState((s) => ({ ...s, queue: s.queue.filter((q) => q.id !== item.id) }))
      setToast({ recycled: item.name })
    } else {
      // Keep the new one: the old copy goes, and this one takes its place.
      const r = await trashClips([match.id])
      if (!r.trashed.length) throw new Error('Windows would not move ' + match.name + ' to the Recycle Bin')
      const bucket = state.buckets.find((b) => b.id === match.bucketId)
      setComparing(null)
      setDupes((d) => ({ ...d, matches: d.matches.filter((m) => m.id !== match.id) }))
      if (bucket) await fileInto(bucket, { replacing: true })
      return
    }
    setComparing(null)
  }

  async function recycleCopy () {
    if (!current) return
    const item = current
    try {
      // A copy found by name and size is checked by content before it goes.
      if (dupes.id === item.id && !dupes.sure) {
        const r = await findDupes(item.id, undefined, { sure: true })
        const real = (r.matches || []).length || (r.waiting || []).some((w) => w.thisIsExtra)
        if (!real) {
          setDupes(keep(item.id, r))
          throw new Error('On a closer look this is not an exact copy, so it was kept')
        }
      }
      const r = await trashClips([item.id])
      if (!r.trashed.length) throw new Error('Windows would not move it to the Recycle Bin')
      onState((s) => ({ ...s, queue: s.queue.filter((q) => q.id !== item.id) }))
      setToast({ recycled: item.name })
    } catch (err) {
      setError(err.message)
    }
  }

  // The note that new videos arrived.
  useEffect(() => {
    if (!arrivals || !arrivals.seq) return
    setToast({ arrived: arrivals.n, name: arrivals.first })
  }, [arrivals && arrivals.seq]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { shown.current = current ? current.id : null })

  useEffect(() => {
    if (adding && draftRef.current) draftRef.current.focus()
  }, [adding])

  // Chrome fades out when the pointer rests, the way a photo viewer does, so
  // the video is the only thing on screen while it plays.
  useEffect(() => {
    let timer
    function wake () {
      setIdle(false)
      clearTimeout(timer)
      timer = setTimeout(() => setIdle(true), 2800)
    }
    wake()
    window.addEventListener('mousemove', wake)
    window.addEventListener('keydown', wake)
    window.addEventListener('click', wake)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('mousemove', wake)
      window.removeEventListener('keydown', wake)
      window.removeEventListener('click', wake)
    }
  }, [])

  async function run (fn) {
    if (busy) return null
    setBusy(true)
    setError(null)
    try {
      return await fn()
    } catch (err) {
      setError(err.message)
      return null
    } finally {
      setBusy(false)
    }
  }

  /**
   * Files the current video without waiting for the disk.
   *
   * The queue entry disappears and the bucket count goes up the moment you
   * click, then the server's real count replaces the guess when it arrives.
   * Waiting for the round trip made filing feel broken on a big folder: the
   * count sat still for half a second and further clicks were swallowed.
   */
  async function fileInto (bucket, { replacing } = {}) {
    if (!current || inFlight.current.has(current.id)) return
    // Already in that bucket: it stays where it is and the note says so
    // (unless the copy there was just sent to the Recycle Bin to make way).
    if (twinIn.has(bucket.id) && !replacing) { setNudge((n) => n + 1); return }
    const item = current
    inFlight.current.add(item.id)

    onState((s) => ({
      ...s,
      queue: s.queue.filter((q) => q.id !== item.id),
      buckets: s.buckets.map((b) => (b.id === bucket.id ? { ...b, count: b.count + 1 } : b)),
      canUndo: true
    }))
    setToast({ name: item.name, bucket: bucket.name })
    setError(null)

    try {
      const res = await assign(item.id, bucket.id)
      onState((s) => ({
        ...s,
        buckets: s.buckets.map((b) => (b.id === res.bucket.id ? res.bucket : b)),
        canUndo: res.canUndo
      }))
    } catch (err) {
      // Put it back exactly where it was, so a failed move never loses a video.
      onState((s) => ({
        ...s,
        queue: insertSorted(s.queue, item),
        buckets: s.buckets.map((b) =>
          (b.id === bucket.id ? { ...b, count: Math.max(0, b.count - 1) } : b))
      }))
      setToast(null)
      setError(err.message)
    } finally {
      inFlight.current.delete(item.id)
    }
  }

  async function undoLast () {
    if (!state.canUndo) return
    setError(null)
    try {
      const res = await undo()
      const rebuilt = insertSorted(queue, res.restored)
      onState((s) => ({
        ...s,
        queue: insertSorted(s.queue, res.restored),
        buckets: res.bucket
          ? s.buckets.map((b) => (b.id === res.bucket.id ? res.bucket : b))
          : s.buckets,
        canUndo: res.canUndo
      }))
      setToast(null)
      const at = rebuilt.findIndex((q) => q.id === res.restored.id)
      if (at >= 0) setCursor(at)
    } catch (err) {
      setError(err.message)
    }
  }

  async function addBucket (event) {
    event.preventDefault()
    const name = draft.trim()
    if (!name) return
    await run(async () => {
      onState(await createBucket(name))
      setDraft('')
      setAdding(false)
    })
  }

  // An empty bucket goes straight away; anything with contents asks first,
  // because the videos inside have to be moved back to the queue.
  function dropBucket (bucket) {
    setRemoving(bucket)
  }

  // One keydown listener for the whole screen. Filing is the primary action,
  // so the number row is bound closest to the fingers.
  useEffect(() => {
    function onKey (event) {
      if (comparing) return
      const tag = event.target.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || event.target.isContentEditable) {
        if (event.key === 'Escape') {
          setAdding(false)
          setDraft('')
        }
        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return

      if (event.key === '?') {
        setHelpOpen((v) => !v)
        return
      }
      if (event.key === 'Escape') {
        setHelpOpen(false)
        return
      }

      if (event.code >= 'Digit1' && event.code <= 'Digit9') {
        const bucket = state.buckets[Number(event.code.slice(5)) - 1]
        if (bucket && current) {
          event.preventDefault()
          fileInto(bucket)
        }
        return
      }

      if (event.code === 'KeyF' || event.key === '/') {
        event.preventDefault()
        setFinding(true)
        return
      }

      switch (event.code) {
        case 'Space':
          event.preventDefault()
          playerRef.current && playerRef.current.togglePlay()
          break
        case 'ArrowLeft':
          event.preventDefault()
          playerRef.current && playerRef.current.seek(-5)
          break
        case 'ArrowRight':
          event.preventDefault()
          playerRef.current && playerRef.current.seek(5)
          break
        case 'KeyM':
          playerRef.current && playerRef.current.toggleMute()
          break
        case 'KeyR':
          playerRef.current && playerRef.current.restart()
          break
        case 'KeyS':
          if (!atEnd) setCursor((c) => c + 1)
          break
        case 'KeyB':
          setCursor((c) => Math.max(0, c - 1))
          break
        case 'KeyL':
          onLibrary()
          break
        case 'KeyU':
          if (state.canUndo) undoLast()
          break
        default:
          break
      }
    }

    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const hide = idle && !helpOpen && !adding && !removing

  return (
    <div className="sorter">
      {current ? (
        <Player
          ref={playerRef}
          item={current}
          src={videoUrl(current.id)}
          idle={hide}
        />
      ) : (
        <div className="finished">
          <div className="finished__mark">
            {queue.length === 0 ? <Check size={30} /> : <Skip size={30} />}
          </div>
          <h2 className="finished__title">
            {queue.length === 0 ? 'Inbox empty' : 'End of the queue'}
          </h2>
          <p className="finished__note">
            {queue.length === 0
              ? 'Every video in this folder has been filed.'
              : queue.length + ' skipped and still waiting.'}
          </p>
          {queue.length > 0 ? (
            <button className="pill pill--solid" onClick={() => setCursor(0)}>
              Go through them again
            </button>
          ) : (
            <button className="pill pill--solid" onClick={onChangeFolder}>
              Pick another folder
            </button>
          )}
        </div>
      )}

      <div className="rail" aria-hidden="true">
        <div className="rail__fill" style={{ width: percent + '%' }} />
      </div>

      <header className={'topchrome' + (hide ? ' is-hidden' : '')}>
        <div className="topchrome__left">
          {current ? (
            <>
              <span className="filename" title={current.name}>{current.name}</span>
              {/* Clickable as well as keyed, since a key-only way back is easy
                  to never discover. */}
              <span className="stepper">
                <button
                  className="stepper__btn"
                  onClick={() => setCursor((c) => Math.max(0, c - 1))}
                  disabled={cursor === 0}
                  title="Back to the video before (B)"
                  aria-label="Previous video"
                >
                  <Back size={14} />
                </button>
                <span className="filemeta">{cursor + 1} of {queue.length}</span>
                <button
                  className="stepper__btn"
                  onClick={() => setCursor((c) => c + 1)}
                  disabled={cursor >= queue.length - 1}
                  title="Skip for now (S)"
                  aria-label="Next video"
                >
                  <Skip size={14} />
                </button>
              </span>
            </>
          ) : null}
        </div>
        <div className="topchrome__right">
          <span className="left-count">
            <strong><NumberPop value={sorted} /></strong> sorted<span className="dot">·</span>
            <strong><NumberPop value={queue.length} /></strong> left
          </span>
          <button className="ctl" onClick={undoLast} disabled={!state.canUndo || busy}
            title="Undo the last file (U)" aria-label="Undo">
            <Undo size={18} />
          </button>
          <button className="ctl" onClick={onLibrary}
            title="Open the library to edit sorted clips (L)" aria-label="Library">
            <Grid size={18} />
          </button>
          {onPhone ? (
            <button className={'ctl' + (phoneOn ? ' is-live' : '')} onClick={onPhone}
              title={phoneOn ? 'Receiving from your phone is on' : 'Send from your phone'} aria-label="Send from your phone">
              <Phone size={18} />
            </button>
          ) : null}
          <button className="ctl" onClick={() => setHelpOpen(true)}
            title="Keyboard shortcuts (?)" aria-label="Shortcuts">
            <Help size={18} />
          </button>
          <button className="ctl" onClick={onChangeFolder}
            title={state.sourceDir} aria-label="Change folder">
            <Folder size={18} />
          </button>
        </div>
      </header>

      {!state.tools ? (
        <div className="toolnote" role="status">
          <span>FFmpeg is not installed, so previews, look-alikes and editing will not work. Install it with <code>{WINGET}</code>, then restart Video Splitter.</span>
          <button className="pill pill--sm" onClick={copyWinget}>{wingetCopied ? 'Copied' : 'Copy'}</button>
        </div>
      ) : null}

      <div className={'dock' + (hide ? ' is-dim' : '')}>
        {state.buckets.length === 0 && !adding ? (
          <p className="dock__hint">Make a bucket to start filing</p>
        ) : null}

        {finding ? (
          <div className="finder">
            <input
              className="finder__input"
              autoFocus
              value={query}
              onChange={(e) => { setQuery(e.target.value); setPick(0) }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') { e.preventDefault(); closeFind() }
                if (e.key === 'ArrowDown' || e.key === 'ArrowRight' || e.key === 'Tab') { e.preventDefault(); setPick((p) => (matches.length ? (p + 1) % matches.length : 0)) }
                if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); setPick((p) => (matches.length ? (p - 1 + matches.length) % matches.length : 0)) }
                if (e.key === 'Enter' && chosen && current) { e.preventDefault(); fileInto(chosen); closeFind() }
              }}
              onBlur={() => { if (!query.trim()) closeFind() }}
              placeholder="File into… type a bucket name"
              aria-label="Find a bucket"
              spellCheck={false}
            />
            <span className="finder__hint">{matches.length ? 'Enter files it · arrows choose · Esc closes' : 'No bucket by that name'}</span>
          </div>
        ) : null}

        {matches.map((bucket) => {
          const i = state.buckets.indexOf(bucket)
          return (
          <div className={'bubblewrap' + (chosen && chosen.id === bucket.id ? ' is-chosen' : '') + (twinIn.has(bucket.id) ? ' is-twin' : '')} key={bucket.id}>
            <button
              className="bubble"
              onClick={() => fileInto(bucket)}
              disabled={!current}
              title={twinIn.has(bucket.id) ? 'This video is already in ' + bucket.name : 'File into ' + bucket.name}
            >
              {i < 9 ? <span className="bubble__key">{i + 1}</span> : null}
              <span className="bubble__name">{bucket.name}</span>
              <span className="bubble__count">{bucket.count}</span>
            </button>
            <button
              className="bubble__drop"
              onClick={() => dropBucket(bucket)}
              title="Remove from this bar. The folder and its videos stay on disk."
              aria-label={'Remove bucket ' + bucket.name}
            >
              <Close size={12} />
            </button>
          </div>
          )
        })}

        {!finding && state.buckets.length > 9 ? (
          <div className="bubblewrap">
            <button className="bubble bubble--find" onClick={() => setFinding(true)} title="Find a bucket by name (F)">
              <span className="bubble__key">F</span> Find
            </button>
          </div>
        ) : null}

        {/* Every bubble sits in a wrapper: the hover look is the wrapper's. */}
        <div className="bubblewrap">
          {adding ? (
            <form className="bubble bubble--form" onSubmit={addBucket}>
              <input
                ref={draftRef}
                className="bubble__input"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={() => { if (!draft.trim()) setAdding(false) }}
                placeholder="Bucket name"
                aria-label="New bucket name"
              />
              <button className="bubble__go" type="submit" disabled={!draft.trim() || busy}
                aria-label="Create bucket">
                <Check size={14} />
              </button>
            </form>
          ) : (
            <button className="bubble bubble--add" onClick={() => setAdding(true)}
              title="New bucket">
              <Plus size={16} />
            </button>
          )}
        </div>
      </div>

      {error ? (
        <div className="alert" role="alert">
          <span>{error}</span>
          <button onClick={() => setError(null)} aria-label="Dismiss"><Close size={14} /></button>
        </div>
      ) : null}

      {bothChecked && twins.length ? (
        <div className={'dupe' + (nudge ? ' is-nudged' : '')} key={nudge} role="status">
          <span>
            Already in <strong>{twins[0].bucket}</strong>
            {twins[0].name !== current.name ? <> as <em>{twins[0].name}</em></> : null}
            {twins.length > 1 ? <> and {twins.length - 1} more</> : null}
          </span>
          <button className="dupe__btn" onClick={() => setCursor((c) => c + 1)} disabled={cursor >= queue.length - 1}>Skip <kbd>S</kbd></button>
          <button className="dupe__btn dupe__btn--bin" onClick={recycleCopy}>Recycle this copy</button>
        </div>
      ) : bothChecked && pileTwins.length ? (
        <div className="dupe dupe--waiting" role="status">
          <span>
            Also waiting to be sorted as <em>{pileTwins[0].name}</em>
            {pileTwins.length > 1 ? <> and {pileTwins.length - 1} more</> : null}
          </span>
          <button className="dupe__btn" onClick={() => setCursor((c) => c + 1)} disabled={cursor >= queue.length - 1}>Skip <kbd>S</kbd></button>
          {pileExtra ? <button className="dupe__btn dupe__btn--bin" onClick={recycleCopy}>Recycle this copy</button> : null}
        </div>
      ) : alikes.length ? (
        <div className="dupe dupe--alike" role="status">
          <span>
            {alikes[0].kind === 'same'
              ? <>Looks like <em>{alikes[0].name}</em> in <strong>{alikes[0].bucket}</strong></>
              : alikes[0].thisIsShorter
                ? <>Looks like a cut from <em>{alikes[0].name}</em> in <strong>{alikes[0].bucket}</strong></>
                : <><em>{alikes[0].name}</em> in <strong>{alikes[0].bucket}</strong> looks like a cut from this</>}
            {alikes.length > 1 ? <> and {alikes.length - 1} more</> : null}
          </span>
          <button className="dupe__btn" onClick={() => setComparing(alikes[0])}>Compare</button>
          <button className="dupe__btn" onClick={() => setCursor((c) => c + 1)} disabled={cursor >= queue.length - 1}>Skip <kbd>S</kbd></button>
        </div>
      ) : null}

      {cleaned !== null ? (
        <div className={'cleanup' + (bothChecked && (twins.length || pileTwins.length || alikes.length) ? ' is-low' : '')} role="status">
          <span>Recycled {cleaned} {cleaned === 1 ? 'copy' : 'copies'}. They are in the Recycle Bin.</span>
        </div>
      ) : extras.length ? (
        <div className={'cleanup' + (bothChecked && (twins.length || pileTwins.length || alikes.length) ? ' is-low' : '')} role="status">
          <span>
            {extras.length === 1
              ? '1 waiting video is an exact copy of a video you already have'
              : extras.length + ' waiting videos are exact copies of videos you already have'}
          </span>
          <button className="dupe__btn dupe__btn--bin" onClick={recycleExtras} disabled={cleaning}>
            {cleaning ? 'Recycling…' : 'Recycle the extra copies'}
          </button>
        </div>
      ) : null}

      {comparing && current ? (
        <Compare
          left={{ id: current.id, name: current.name, bucket: null, size: alike.me ? alike.me.size : 0 }}
          right={comparing}
          kind={comparing.kind}
          offset={comparing.offset}
          leftIsShorter={comparing.thisIsShorter}
          keepLeftNote={'Keeping the new one sends the other to the Recycle Bin and files this one into ' + comparing.bucket + '.'}
          onKeep={keepFromCompare}
          onClose={() => setComparing(null)}
        />
      ) : null}

      {toast && toast.recycled ? (
        <div className="toast" role="status">
          <Check size={15} />
          <span>This copy went to the <strong>Recycle Bin</strong></span>
        </div>
      ) : toast && toast.arrived ? (
        <div className="toast toast--arrived" role="status">
          <Download size={15} />
          <span>{toast.arrived === 1
            ? <><strong>1 new video</strong> arrived</>
            : <><strong>{toast.arrived} new videos</strong> arrived</>}</span>
        </div>
      ) : toast ? (
        <div className="toast" role="status">
          <Check size={15} />
          <span>Filed into <strong>{toast.bucket}</strong></span>
          <button className="toast__undo" onClick={undoLast}>Undo</button>
        </div>
      ) : null}

      {removing ? (
        <ConfirmRemove
          bucket={removing}
          onCancel={() => setRemoving(null)}
          onDone={(next) => {
            // Stay on the video you were watching. Removing a bucket can push
            // its contents back into the queue and shift every index, so the
            // position is found again by id rather than kept as a number.
            const watching = current?.id
            onState(next)
            setRemoving(null)
            const at = watching ? next.queue.findIndex((q) => q.id === watching) : -1
            setCursor(at >= 0 ? at : Math.min(cursor, Math.max(next.queue.length - 1, 0)))
          }}
        />
      ) : null}

      {helpOpen ? (
        <div className="sheetwrap" onClick={() => setHelpOpen(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet__head">
              <h2 className="sheet__title">Shortcuts</h2>
              <button className="ctl" onClick={() => setHelpOpen(false)} aria-label="Close">
                <Close size={16} />
              </button>
            </div>
            <dl className="sheet__list">
              {SHORTCUTS.map(([key, what]) => (
                <div key={key}>
                  <dt><kbd>{key}</kbd></dt>
                  <dd>{what}</dd>
                </div>
              ))}
            </dl>
            <p className="sheet__about">
              Video Splitter is open source. Ideas, bugs, or want to build on it together?{' '}
              <a href="https://github.com/TEMPLE05/video-splitter" target="_blank" rel="noreferrer">github.com/TEMPLE05/video-splitter</a>
            </p>
            <h3 className="sheet__sub">On this computer</h3>
            <Extras tools={state.tools} />
            {onSetup ? (
              <p className="sheet__about sheet__again">
                <button type="button" onClick={() => { setHelpOpen(false); onSetup() }}>Set-up window</button>
              </p>
            ) : null}
            <p className="sheet__foot" title={state.sourceDir}>{state.sourceDir}</p>
          </div>
        </div>
      ) : null}
    </div>
  )
}
