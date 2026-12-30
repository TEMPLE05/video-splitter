import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import ConfirmRemove from './ConfirmRemove.jsx'
import Compare, { LookalikesSheet } from './Compare.jsx'
import Thumb from './Thumb.jsx'
import Viewer from './Viewer.jsx'
import { ConfirmDeleteProject, NewProjectCard, NewProjectSheet, ProjectCard } from './Projects.jsx'
import { Back, Check, Close, Folder, More, Music, Play, Scissors, Trash } from './icons.jsx'
import {
  getProject, getState, keepBoth, listBucket, listProjects, moveClips, pullBucketAudio, thumbUrl, tidyInfo, tidyRun, tidyUndo, trashClips, videoUrl
} from './api.js'

function formatSize (bytes) {
  if (!bytes) return ''
  const mb = bytes / (1024 * 1024)
  if (mb < 1) return Math.round(bytes / 1024) + ' KB'
  if (mb < 1024) return mb.toFixed(1) + ' MB'
  return (mb / 1024).toFixed(2) + ' GB'
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

// The Watch button in a folder's header is there to be found, not to stay:
// it shows for two weeks from the first time you see it, then goes for good.
const WATCH_KEY = 'vs.watchFirstSeen'
const WATCH_DAYS = 14
function watchButtonDue () {
  try {
    let first = Number(localStorage.getItem(WATCH_KEY))
    if (!first) {
      first = Date.now()
      localStorage.setItem(WATCH_KEY, String(first))
    }
    return Date.now() - first < WATCH_DAYS * 24 * 60 * 60 * 1000
  } catch {
    return false // no storage, so no way to ever hide it again
  }
}

/**
 * One clip in a folder.
 *
 * Shows a still JPEG from the server rather than a <video>. A video per card
 * meant a folder of 187 clips started 187 downloads at once, and with only six
 * connections allowed per server every other click waited behind them. The
 * image is lazy, so only cards on screen ask for one at all.
 *
 * Hovering still plays a preview, but only one video exists at a time, and
 * only after the pointer settles, so sweeping across the grid starts nothing.
 *
 * A click opens it in viewing mode; the scissors that show on hover open it
 * in the editor instead.
 *
 * The round tick in the corner selects it; so does Ctrl-click, and Shift-click
 * selects a run. Once anything is selected, a plain click selects too.
 */
function Card ({ video, onOpen, onEdit, selected, selecting, onSelect, quiet, landed }) {
  const [preview, setPreview] = useState(false)
  const timer = useRef(null)

  const settle = () => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setPreview(true), 280)
  }
  const leave = () => {
    clearTimeout(timer.current)
    setPreview(false)
  }
  useEffect(() => () => clearTimeout(timer.current), [])

  return (
    <div data-clip={video.id} className={'cardbox cardbox--clip' + (selected ? ' is-selected' : '') + (selecting ? ' is-selecting' : '') + (landed ? ' is-landed' : '')}>
      <button
        className="card"
        onClick={(e) => {
          if (selecting || e.ctrlKey || e.metaKey || e.shiftKey) onSelect(e)
          else onOpen()
        }}
        onMouseEnter={settle}
        onMouseLeave={leave}
        title={selecting ? 'Select ' + video.name : 'Watch ' + video.name}
      >
        <span className="card__frame">
          <Thumb
            className="card__img"
            src={thumbUrl(video.id)}
            fallback={<span className="card__noplay">{video.ext}</span>}
          />
          {preview && (video.playable || video.preview) && !selecting && !quiet ? (
            <video
              className="card__video"
              src={videoUrl(video.id)}
              autoPlay
              muted
              loop
              playsInline
            />
          ) : null}
          {/* Clips you have started editing, so you can find them again. */}
          {video.edited ? <span className="card__edited">Edited</span> : null}
          {/* A span, since a button cannot sit inside the card's button. */}
          {!selecting ? (
            <span
              className="card__cut"
              role="button"
              title={'Edit ' + video.name}
              aria-label={'Edit ' + video.name}
              onClick={(e) => { e.stopPropagation(); onEdit() }}
            >
              <Scissors size={15} />
            </span>
          ) : null}
        </span>
        <span className="card__name" title={video.name}>{video.name}</span>
        <span className="card__meta">{formatSize(video.size)}</span>
      </button>
      <button
        className="card__check"
        role="checkbox"
        aria-checked={selected}
        aria-label={(selected ? 'Unselect ' : 'Select ') + video.name}
        onClick={(e) => { e.stopPropagation(); onSelect(e) }}
      >
        {selected ? <Check size={14} /> : null}
      </button>
    </div>
  )
}

/** A folder tile on the library's front page, with its first clip as a cover. */
function FolderTile ({ bucket, onOpen, onRemove }) {
  const glyph = <span className="folder__glyph"><Folder size={36} /></span>
  return (
    <div className="folder">
      <button className="folder__open" onClick={onOpen} title={'Open ' + bucket.name}>
        <span className="folder__cover">
          {glyph}
          {bucket.cover ? (
            <Thumb className="folder__img" src={thumbUrl(bucket.cover)} fallback={null} />
          ) : null}
        </span>
        <span className="folder__name" title={bucket.name}>{bucket.name}</span>
        <span className="folder__meta">{plural(bucket.count, 'clip')}</span>
      </button>
      <button
        className="folder__drop"
        onClick={onRemove}
        title={'Remove ' + bucket.name}
        aria-label={'Remove bucket ' + bucket.name}
      >
        <Close size={12} />
      </button>
    </div>
  )
}

// How long something takes to fade away before it is removed (ms). Matches
// the closing motion in styles.css.
const CLOSE_MS = 150

/**
 * Keeps something on screen a moment after it is closed, so it can fade out
 * rather than vanish. `leaving` is true during that moment.
 */
function usePresence (shown) {
  const [kept, setKept] = useState(shown)
  useEffect(() => {
    if (shown) { setKept(true); return }
    const t = setTimeout(() => setKept(false), CLOSE_MS)
    return () => clearTimeout(t)
  }, [shown])
  return { mounted: shown || kept, leaving: !shown && kept }
}

function useEscape (onClose, busy) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !busy) { e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose, busy])
}

/**
 * Saves the sound of every clip in the folder as its own audio file, in the
 * folder's audio subfolder, for listening without the picture (prayers,
 * talks, songs). Clips already done are skipped, so it is safe to run again
 * after adding more.
 */
function PullAudioSheet ({ bucket, count, onCancel }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [done, setDone] = useState(null)
  useEscape(onCancel, busy)

  async function go (format) {
    setBusy(true)
    setError(null)
    try {
      setDone(await pullBucketAudio(bucket.id, format))
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="sheetwrap" onClick={() => !busy && onCancel()}>
      <div className="sheet sheet--wide" onClick={(e) => e.stopPropagation()}>
        <h2 className="sheet__title">Pull the audio from all {plural(count, 'clip')}</h2>
        {!done ? (
          <>
            <p className="sheet__body">
              Saves each clip's sound as its own audio file, in an <strong>audio</strong> folder
              inside “{bucket.name}”, so you can listen in any music player without the picture.
              The clips themselves are not changed. Clips already done are skipped.
            </p>
            <div className="choices">
              <button className="choice" onClick={() => go('mp3')} disabled={busy}>
                <strong>MP3</strong>
                <span>Plays on any phone, car or app. Best for a listening playlist.</span>
              </button>
              <button className="choice" onClick={() => go('copy')} disabled={busy}>
                <strong>Keep quality</strong>
                <span>Copied straight out, nothing lost, nearly instant. Some players will not open it.</span>
              </button>
            </div>
            {busy ? <p className="sheet__body">Working through the clips… this can take a minute.</p> : null}
          </>
        ) : (
          <div className="written">
            <p className="written__head">
              <Check size={14} /> {done.done} pulled
              {done.already > 0 ? ', ' + done.already + ' already there' : ''}
              {done.silent > 0 ? ', ' + done.silent + ' had no sound' : ''}
              {done.failed > 0 ? ', ' + done.failed + ' failed' : ''}
            </p>
            <p className="written__where" title={done.dir}>{done.dir}</p>
          </div>
        )}
        {error ? <p className="sheet__error">{error}</p> : null}
        <div className="sheet__actions">
          <button className="pill" onClick={onCancel} disabled={busy}>{done ? 'Done' : 'Cancel'}</button>
        </div>
      </div>
    </div>
  )
}

/** Asks before anything goes to the Recycle Bin, and names what will. */
function ConfirmTrash ({ clips, onDone, onCancel }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  useEscape(onCancel, busy)
  const bin = navigator.platform.toLowerCase().startsWith('mac') ? 'Trash' : 'Recycle Bin'

  async function go () {
    setBusy(true)
    setError(null)
    try {
      const r = await trashClips(clips.map((c) => c.id))
      if (r.failed.length) {
        setError(`${plural(r.failed.length, 'clip')} could not be moved, perhaps because it is open somewhere else: ${r.failed.join(', ')}`)
        setBusy(false)
        onDone(r, true)
        return
      }
      onDone(r)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  const shown = clips.slice(0, 5)
  return (
    <div className="sheetwrap" onClick={() => !busy && onCancel()}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <h2 className="sheet__title">Move {plural(clips.length, 'clip')} to the {bin}?</h2>
        <ul className="sheet__names">
          {shown.map((c) => <li key={c.id}>{c.name}</li>)}
          {clips.length > shown.length ? <li>and {clips.length - shown.length} more</li> : null}
        </ul>
        <p className="sheet__body">
          {clips.length === 1 ? 'It' : 'They'} can be restored from the {bin} if you change your mind.
          Anything already exported, and any audio you pulled out, stays where it is.
        </p>
        {error ? <p className="sheet__error">{error}</p> : null}
        <div className="sheet__actions">
          <button className="pill" onClick={onCancel} disabled={busy}>Cancel</button>
          <button className="pill pill--danger" onClick={go} disabled={busy}>
            <Trash size={16} /> {busy ? 'Moving…' : 'Move to ' + bin}
          </button>
        </div>
      </div>
    </div>
  )
}

/** Moves clips to another bucket, or back to the main folder to be sorted again. */
function MoveSheet ({ clips, buckets, here, onDone, onCancel, leaving }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  useEscape(onCancel, busy || leaving)

  async function go (bucketId, label) {
    setBusy(true)
    setError(null)
    try {
      const r = await moveClips(clips.map((c) => c.id), bucketId)
      onDone(r, label)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div className={'sheetwrap pop-wrap' + (leaving ? ' is-leaving' : '')} onClick={() => !busy && !leaving && onCancel()}>
      <div className={'sheet sheet--wide pop' + (leaving ? ' is-leaving' : '')} onClick={(e) => e.stopPropagation()}>
        <h2 className="sheet__title">Move {plural(clips.length, 'clip')} to…</h2>
        <div className="movelist">
          {buckets.filter((b) => b.id !== here).map((b) => (
            <button key={b.id} className="moveitem" onClick={() => go(b.id, b.name)} disabled={busy}>
              <Folder size={16} /> <span>{b.name}</span> <em>{plural(b.count, 'clip')}</em>
            </button>
          ))}
        </div>
        <button className="moveitem moveitem--queue" onClick={() => go(null, 'the sorting queue')} disabled={busy}>
          <Back size={16} /> <span>Back to the sorting queue</span> <em>to be sorted again</em>
        </button>
        <p className="sheet__body sheet__extras">Their saved edits go with them. A name already taken there gets a number added.</p>
        {error ? <p className="sheet__error">{error}</p> : null}
        <div className="sheet__actions">
          <button className="pill" onClick={onCancel} disabled={busy}>{busy ? 'Moving…' : 'Cancel'}</button>
        </div>
      </div>
    </div>
  )
}

/** Gathers the pictures, documents and other non-video files in the main folder into one place. */
function TidySheet ({ info, onDone, onCancel }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [result, setResult] = useState(null)
  useEscape(onCancel, busy)

  async function go () {
    setBusy(true)
    setError(null)
    try {
      setResult(await tidyRun())
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function undo () {
    setBusy(true)
    try {
      const r = await tidyUndo()
      setResult(null)
      onDone(`Put ${plural(r.back, 'file')} back where ${r.back === 1 ? 'it was' : 'they were'}`)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  const kinds = Object.entries(info.kinds)
  return (
    <div className="sheetwrap" onClick={() => !busy && onCancel()}>
      <div className="sheet sheet--wide" onClick={(e) => e.stopPropagation()}>
        <h2 className="sheet__title">Tidy up the main folder</h2>
        {!result ? (
          <>
            <p className="sheet__body">
              Your main folder has {plural(info.count, 'file')} that {info.count === 1 ? 'is not a video' : 'are not videos'}.
              They can go into one folder called <strong>{info.folder}</strong>, sorted by kind. Nothing is deleted,
              and you can put them back.
            </p>
            <ul className="tidylist">
              {kinds.map(([k, v]) => (
                <li key={k}>
                  <strong>{k}</strong> <span>{v.count} · {formatSize(v.size)}</span>
                  <em>{v.examples.join(', ')}{v.count > v.examples.length ? '…' : ''}</em>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="sheet__body">
            Moved {plural(result.moved, 'file')} into <strong>{result.folder}</strong> inside your main folder.
          </p>
        )}
        {error ? <p className="sheet__error">{error}</p> : null}
        <div className="sheet__actions">
          {result ? (
            <>
              <button className="pill" onClick={undo} disabled={busy || !result.canUndo}>Put them back</button>
              <button className="pill pill--solid" onClick={() => onDone(null)} disabled={busy}>Done</button>
            </>
          ) : (
            <>
              <button className="pill" onClick={onCancel} disabled={busy}>Cancel</button>
              <button className="pill pill--solid" onClick={go} disabled={busy}>{busy ? 'Moving…' : `Move them into ${info.folder}`}</button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * The library, laid out like File Explorer: a grid of folders, and clicking one
 * opens it on its own screen.
 *
 * Where you were, which folder and how far down, lives in App rather than here,
 * so coming back from the editor lands you where you left instead of on the
 * first folder in the list.
 */
export default function Library ({ state, onState, onOpen, onOpenProject, onBack, place, onPlace }) {
  const exists = (id) => state.buckets.some((b) => b.id === id)
  const [openId, setOpenId] = useState(place?.bucketId && exists(place.bucketId) ? place.bucketId : null)

  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [removing, setRemoving] = useState(null)
  const [selected, setSelected] = useState(() => new Set())
  const [sheet, setSheet] = useState(null)
  const [notice, setNotice] = useState(null)
  const [tidy, setTidy] = useState(null)
  const [projects, setProjects] = useState([])
  const [dropProject, setDropProject] = useState(null)
  const [selectMode, setSelectMode] = useState(false)
  const [menu, setMenu] = useState(false)
  const [pair, setPair] = useState(null) // a look-alike pair open in Compare
  const [alikeRound, setAlikeRound] = useState(0)
  const [viewing, setViewing] = useState(null) // the clip viewing mode opened at
  const [landed, setLanded] = useState(null) // the clip viewing mode was left on
  const [watchDue, setWatchDue] = useState(false)
  const lastPick = useRef(null)

  const scroller = useRef(null)
  const scrollNow = useRef(0)
  const pendingScroll = useRef(place?.bucketId === openId ? place?.scroll || 0 : 0)

  const open = state.buckets.find((b) => b.id === openId) || null
  const videos = data ? data.videos : []
  const picked = videos.filter((v) => selected.has(v.id))
  const selecting = selectMode || picked.length > 0

  // The selection bar, the ⋯ menu and the Move list fade out before they go.
  // What they showed is kept, so nothing changes under them as they fade.
  const selBar = usePresence(selecting)
  const moreMenu = usePresence(menu)
  const moveList = usePresence(sheet === 'move')
  const shownCount = useRef(0)
  const moving = useRef([])
  if (selecting) shownCount.current = picked.length
  if (sheet === 'move') moving.current = picked
  const clearSelection = () => { setSelected(new Set()); setSelectMode(false) }

  function goInto (id) {
    pendingScroll.current = 0
    setError(null)
    setSelected(new Set())
    setNotice(null)
    setOpenId(id)
    onPlace({ bucketId: id, scroll: 0 })
  }

  function goUp () {
    pendingScroll.current = 0
    setError(null)
    setData(null)
    setSelected(new Set())
    setNotice(null)
    setOpenId(null)
    onPlace({ bucketId: null, scroll: 0 })
  }

  function openClip (video) {
    // Remember exactly where you were, to land back here afterwards.
    onPlace({ bucketId: openId, scroll: scrollNow.current })
    onOpen(video, data.bucket)
  }

  /** Ctrl toggles one; Shift selects everything between the last pick and this. */
  function toggle (video, e) {
    const i = videos.findIndex((v) => v.id === video.id)
    // Read before the update runs; by then lastPick already points here.
    const from = lastPick.current
    setSelected((cur) => {
      const next = new Set(cur)
      if (e && e.shiftKey && from !== null) {
        const [a, b] = [from, i].sort((x, y) => x - y)
        for (let k = a; k <= b; k++) next.add(videos[k].id)
      } else if (next.has(video.id)) next.delete(video.id)
      else next.add(video.id)
      return next
    })
    lastPick.current = i
  }

  async function openProject (p) {
    onPlace({ bucketId: null, scroll: 0 })
    try {
      const rec = await getProject(p.id)
      onOpenProject(rec, state.buckets.find((b) => b.id === rec.bucketId) || { id: rec.bucketId, name: rec.bucketName })
    } catch (err) {
      setNotice(err.message)
    }
  }

  // Projects live on the front page, above the folders.
  useEffect(() => {
    if (openId) return
    let cancelled = false
    listProjects().then((d) => { if (!cancelled) setProjects(d.projects) }).catch(() => {})
    return () => { cancelled = true }
  }, [openId])

  async function refresh () {
    const [d, s] = await Promise.all([listBucket(openId).catch(() => null), getState().catch(() => null)])
    if (d) setData(d)
    if (s) onState(s)
  }


  useEffect(() => {
    if (!openId) {
      setData(null)
      return
    }
    let cancelled = false
    setLoading(true)
    listBucket(openId)
      .then((d) => { if (!cancelled) { setData(d); setError(null) } })
      .catch((err) => { if (!cancelled) setError(err.message) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [openId])

  // How many non-video files sit in the main folder, for the tidy-up offer.
  useEffect(() => {
    if (openId) return
    tidyInfo().then(setTidy).catch(() => setTidy(null))
  }, [openId, state.sourceDir])

  // Leaving viewing mode lands on the clip you were last watching, which may
  // be well down the folder: it is scrolled to the middle and ringed for a
  // moment so the eye finds it.
  useEffect(() => {
    if (!landed || !scroller.current) return
    const card = scroller.current.querySelector('[data-clip="' + CSS.escape(landed) + '"]')
    if (card) {
      card.scrollIntoView({ block: 'center', inline: 'nearest' })
      scrollNow.current = scroller.current.scrollTop
    }
    const t = setTimeout(() => setLanded(null), 1200)
    return () => clearTimeout(t)
  }, [landed])

  // Seen once a folder with clips in it is on screen, not before.
  const hasClips = Boolean(data && data.videos.length)
  useEffect(() => {
    if (hasClips) setWatchDue(watchButtonDue())
  }, [hasClips])

  // Put the scroll position back once the cards it refers to exist.
  useLayoutEffect(() => {
    if (!data || !scroller.current) return
    if (pendingScroll.current) {
      scroller.current.scrollTop = pendingScroll.current
      pendingScroll.current = 0
    }
  }, [data])

  useEffect(() => {
    function onKey (event) {
      if (removing || sheet || dropProject || viewing !== null) return
      if (menu && event.key === 'Escape') { setMenu(false); return }
      const tag = event.target.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      if (openId && (event.ctrlKey || event.metaKey) && event.code === 'KeyA') {
        event.preventDefault()
        setSelected(new Set(videos.map((v) => v.id)))
        return
      }
      if (event.key === 'Delete' && picked.length) {
        event.preventDefault()
        setSheet('trash')
        return
      }
      // Backspace goes up a level, as it does in File Explorer; Esc first
      // lets go of a selection.
      if (event.key === 'Escape' || event.key === 'Backspace') {
        event.preventDefault()
        if (selecting) clearSelection()
        else if (openId) goUp()
        else if (event.key === 'Escape') onBack()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const removal = removing ? (
    <ConfirmRemove
      bucket={removing}
      onCancel={() => setRemoving(null)}
      onDone={(next) => {
        onState(next)
        if (removing.id === openId) goUp()
        if (place?.bucketId === removing.id) onPlace({ bucketId: null, scroll: 0 })
        setRemoving(null)
      }}
    />
  ) : null

  // ------------------------------------------------------------ folder view
  if (open) {
    // While viewing mode is open the folder behind it is out of reach, so Tab
    // moves between its own buttons. React 18 passes inert on as a string.
    const behind = viewing !== null ? '' : undefined
    return (
      <div className="library">
        <header className="libbar" inert={behind}>
          {selBar.mounted ? (
            <div className={'libbar__left pop pop--left' + (selBar.leaving ? ' is-leaving' : '')}>
              <button className="ctl" onClick={clearSelection} disabled={selBar.leaving} title="Stop selecting (Esc)" aria-label="Stop selecting">
                <Close size={18} />
              </button>
              <h1 className="libbar__title">{shownCount.current ? `${shownCount.current} selected` : 'Select clips'}</h1>
            </div>
          ) : (
            <div className="libbar__left">
              <button className="ctl" onClick={goUp} title="Up to all folders (Esc)" aria-label="Up to all folders">
                <Back size={18} />
              </button>
              <nav className="crumbtrail" aria-label="Location">
                <button className="crumbtrail__link" onClick={goUp}>Library</button>
                <span className="crumbtrail__sep">›</span>
                <h1 className="libbar__title" title={open.name}>{open.name}</h1>
              </nav>
            </div>
          )}
          {data && selBar.mounted ? (
            <div className={'libbar__right selbar pop pop--right' + (selBar.leaving ? ' is-leaving' : '')}>
              <button className="textbtn" onClick={() => setSelected(new Set(videos.map((v) => v.id)))} disabled={selBar.leaving || picked.length === videos.length}>Select all</button>
              {/* Editing is one clip at a time, so Edit shows only for one. */}
              {picked.length === 1 ? (
                <button className="ctl" onClick={() => openClip(picked[0])} title={'Edit ' + picked[0].name} aria-label="Edit"><Scissors size={18} /></button>
              ) : null}
              <button className="ctl" onClick={() => setSheet('move')} disabled={!picked.length} title="Move to another bucket" aria-label="Move to…"><Folder size={18} /></button>
              <button className="ctl ctl--bad" onClick={() => setSheet('trash')} disabled={!picked.length} title="Move to the Recycle Bin (Delete)" aria-label="Delete"><Trash size={18} /></button>
            </div>
          ) : data ? (
            <div className="libbar__right">
              <span className="libbar__count">
                <strong>{data.videos.length}</strong> {data.videos.length === 1 ? 'clip' : 'clips'}
                {data.edits > 0 ? <><span className="dot">·</span><strong>{data.edits}</strong> exported</> : null}
                {data.audio > 0 ? <><span className="dot">·</span><strong>{data.audio}</strong> audio</> : null}
              </span>
              {watchDue && data.videos.length > 0 ? (
                <button className="watchbtn" onClick={() => setViewing(0)} title="Watch this folder full screen, one clip after another">
                  <Play size={16} /> Watch
                </button>
              ) : null}
              {data.videos.length > 0 ? (
                <div className="menuwrap">
                  <button className="ctl" onClick={() => setMenu((m) => !m)} title="More" aria-label="More" aria-expanded={menu}>
                    <More size={18} />
                  </button>
                  {moreMenu.mounted ? (
                    <>
                      {menu ? <div className="menu__scrim" onClick={() => setMenu(false)} /> : null}
                      <div className={'menu pop pop--menu' + (moreMenu.leaving ? ' is-leaving' : '')} role="menu">
                        <button role="menuitem" onClick={() => { setMenu(false); setSelectMode(true) }}>
                          <Check size={16} /> Select clips
                        </button>
                        <button role="menuitem" onClick={() => { setMenu(false); setSheet('pull') }}>
                          <Music size={16} /> Pull all audio…
                        </button>
                      </div>
                    </>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </header>

        {notice ? (
          <div className="grabbed">
            <div className="grabbed__text"><p className="grabbed__head"><Check size={14} /> {notice}</p></div>
            <button className="grabbed__close" onClick={() => setNotice(null)} aria-label="Dismiss"><Close size={13} /></button>
          </div>
        ) : null}


        <div
          className={'grid' + (selecting ? ' is-selecting' : '')}
          inert={behind}
          ref={scroller}
          onScroll={(e) => { scrollNow.current = e.currentTarget.scrollTop }}
        >
          {loading && !data ? <p className="libnote">Loading…</p> : null}
          {error ? <p className="libnote libnote--error">{error}</p> : null}
          {data && data.videos.length === 0 ? <p className="libnote">This folder is empty.</p> : null}
          {data ? data.videos.map((v, i) => (
            <Card
              key={v.id}
              video={v}
              onOpen={() => setViewing(i)}
              onEdit={() => openClip(v)}
              quiet={viewing !== null}
              landed={landed === v.id}
              selected={selected.has(v.id)}
              selecting={selecting}
              onSelect={(e) => toggle(v, e)}
            />
          )) : null}
        </div>

        {viewing !== null && videos.length ? (
          <Viewer
            videos={videos}
            start={Math.min(viewing, videos.length - 1)}
            folder={open.name}
            onClose={(last) => { setViewing(null); setLanded(last.id) }}
            onEdit={openClip}
          />
        ) : null}
        {sheet === 'trash' ? (
          <ConfirmTrash
            clips={picked}
            onCancel={() => setSheet(null)}
            onDone={async (r, partly) => {
              if (!partly) setSheet(null)
              clearSelection()
              setNotice(`Moved ${plural(r.trashed.length, 'clip')} to the Recycle Bin`)
              await refresh()
            }}
          />
        ) : null}
        {sheet === 'pull' ? (
          <PullAudioSheet
            bucket={open}
            count={videos.length}
            onCancel={async () => { setSheet(null); await refresh() }}
          />
        ) : null}
        {moveList.mounted ? (
          <MoveSheet
            leaving={moveList.leaving}
            clips={moving.current}
            buckets={state.buckets}
            here={openId}
            onCancel={() => setSheet(null)}
            onDone={async (r, label) => {
              setSheet(null)
              clearSelection()
              setNotice(`Moved ${plural(r.moved.length, 'clip')} to ${label}${r.failed.length ? `; ${r.failed.length} could not be moved` : ''}`)
              await refresh()
            }}
          />
        ) : null}
        {removal}
      </div>
    )
  }

  // ------------------------------------------------------ all-folders view
  return (
    <div className="library">
      <header className="libbar">
        <div className="libbar__left">
          <button className="ctl" onClick={onBack} title="Back to sorting (Esc)" aria-label="Back to sorting">
            <Back size={18} />
          </button>
          <h1 className="libbar__title">Library</h1>
        </div>
        <div className="libbar__right">
          {state.buckets.length > 0 && state.tools ? (
            <button className="pill pill--sm" onClick={() => setSheet('lookalikes')} title="Videos saved twice in different ways, or cut from a longer one">
              Look-alikes
            </button>
          ) : null}
          {tidy && tidy.count > 0 ? (
            <button className="pill pill--sm" onClick={() => setSheet('tidy')} title="Gather the files that are not videos into one folder">
              Tidy up {plural(tidy.count, 'other file')}
            </button>
          ) : null}
          <span className="libbar__count">
            <strong>{state.buckets.length}</strong> {state.buckets.length === 1 ? 'folder' : 'folders'}
          </span>
        </div>
      </header>

      {notice ? (
        <div className="grabbed">
          <div className="grabbed__text"><p className="grabbed__head"><Check size={14} /> {notice}</p></div>
          <button className="grabbed__close" onClick={() => setNotice(null)} aria-label="Dismiss"><Close size={13} /></button>
        </div>
      ) : null}

      {state.buckets.length === 0 ? (
        <div className="libempty">
          <p>No buckets yet. Sort some videos first and they will show up here.</p>
          <button className="pill pill--solid" onClick={onBack}>Back to sorting</button>
        </div>
      ) : (
        <div className="grid grid--folders">
          <h2 className="gridhead">Projects</h2>
          <NewProjectCard onClick={() => setSheet('newproject')} />
          {projects.map((p) => (
            <ProjectCard key={p.id} project={p} onOpen={() => openProject(p)} onDelete={() => setDropProject(p)} />
          ))}
          <h2 className="gridhead">Folders</h2>
          {state.buckets.map((b) => (
            <FolderTile
              key={b.id}
              bucket={b}
              onOpen={() => goInto(b.id)}
              onRemove={() => setRemoving(b)}
            />
          ))}
        </div>
      )}

      {dropProject ? (
        <ConfirmDeleteProject
          project={dropProject}
          onCancel={() => setDropProject(null)}
          onDone={() => { setProjects((ps) => ps.filter((x) => x.id !== dropProject.id)); setDropProject(null); setNotice('Deleted the project') }}
        />
      ) : null}
      {sheet === 'newproject' ? (
        <NewProjectSheet
          buckets={state.buckets}
          bucketId={null}
          onCancel={() => setSheet(null)}
          onCreated={(rec, b) => { setSheet(null); onPlace({ bucketId: b.id, scroll: 0 }); onOpenProject(rec, b) }}
        />
      ) : null}
      {sheet === 'lookalikes' && !pair ? (
        <LookalikesSheet refreshKey={alikeRound} onCompare={setPair} onClose={() => setSheet(null)} />
      ) : null}
      {pair ? (
        <Compare
          left={pair.a}
          right={pair.b}
          kind={pair.kind}
          offset={pair.offset}
          leftIsShorter={pair.shorter === 'a'}
          onClose={() => setPair(null)}
          onKeep={async (which) => {
            if (which === 'both') {
              await keepBoth(pair.a.id, pair.b.id)
            } else {
              const drop = which === 'left' ? pair.b : pair.a
              const r = await trashClips([drop.id])
              if (!r.trashed.length) throw new Error('Windows would not move ' + drop.name + ' to the Recycle Bin')
              setNotice(`Moved ${drop.name} to the Recycle Bin`)
              getState().then(onState).catch(() => {})
            }
            setPair(null)
            setAlikeRound((n) => n + 1)
          }}
        />
      ) : null}
      {sheet === 'tidy' && tidy ? (
        <TidySheet
          info={tidy}
          onCancel={() => setSheet(null)}
          onDone={(msg) => {
            setSheet(null)
            if (msg) setNotice(msg)
            tidyInfo().then(setTidy).catch(() => {})
          }}
        />
      ) : null}
      {removal}
    </div>
  )
}
