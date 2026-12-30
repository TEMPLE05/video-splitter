import { useEffect, useRef, useState } from 'react'
import Player from './Player.jsx'
import { ChevronLeft, ChevronRight, PlayNext, RepeatOne, Scissors } from './icons.jsx'
import { videoUrl } from './api.js'

// How long the scissors and the auto-advance switch stay apart when left
// alone before joining back into the scissors (ms).
const JOIN_AFTER = 3000

// Whether a clip ending moves on to the next one. Remembered between visits.
const NEXT_KEY = 'vs.viewNext'
function loadAutoNext () {
  try { return localStorage.getItem(NEXT_KEY) !== 'off' } catch { return true }
}

/**
 * Viewing mode: a library folder played the way the sorter plays, full screen,
 * one clip after another. Just for watching, so there is no filing or moving
 * here; the sorter is for that.
 *
 * It sits over the folder rather than replacing it, so Esc lands you back at
 * the same scroll position without anything having to remember it.
 *
 * Clips the browser cannot play get their playable copy made by the Player,
 * the same as in the sorter.
 */
export default function Viewer ({ videos, start, folder, onClose, onEdit }) {
  const [at, setAt] = useState(start)
  const [idle, setIdle] = useState(false)
  const [open, setOpen] = useState(false) // the scissors split into two
  const [round, setRound] = useState(0) // any touch restarts the join timer
  const [autoNext, setAutoNext] = useState(loadAutoNext)
  const playerRef = useRef(null)

  const count = videos.length
  const video = videos[Math.min(at, count - 1)]

  // Past either end it wraps round, so the folder keeps playing.
  function step (by) {
    if (count <= 1) { playerRef.current?.restart(); return }
    setAt((i) => (i + by + count) % count)
  }

  // The pair joins back by itself after a while left alone.
  useEffect(() => {
    if (!open) return
    const t = setTimeout(() => setOpen(false), JOIN_AFTER)
    return () => clearTimeout(t)
  }, [open, round])

  function split () {
    setOpen(true)
    setRound((n) => n + 1)
  }

  function flipAutoNext () {
    const next = !autoNext
    setAutoNext(next)
    try { localStorage.setItem(NEXT_KEY, next ? 'on' : 'off') } catch { /* private window */ }
    split()
  }

  // Chrome fades out when the pointer rests, as in the sorter.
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

  // Caught before the library's own keys, so Esc leaves viewing mode rather
  // than the folder.
  useEffect(() => {
    function onKey (e) {
      const keys = { Escape: 1, ArrowLeft: 1, ArrowRight: 1, ' ': 1, m: 1, M: 1, r: 1, R: 1 }
      if (!keys[e.key] || e.ctrlKey || e.metaKey || e.altKey) return
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') onClose(video)
      else if (e.key === 'ArrowRight') step(1)
      else if (e.key === 'ArrowLeft') step(-1)
      else if (e.key === ' ') playerRef.current?.togglePlay()
      else if (e.key === 'm' || e.key === 'M') playerRef.current?.toggleMute()
      else playerRef.current?.restart()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  if (!video) return null
  const hide = idle && !open

  return (
    <div className="viewer" role="dialog" aria-label={'Watching ' + folder}>
      <Player
        ref={playerRef}
        item={video}
        src={videoUrl(video.id)}
        idle={hide}
        // Off, the clip loops, as in the sorter.
        onEnd={autoNext ? () => step(1) : undefined}
        note="Or move on with the arrows."
      />

      <header className={'viewer__top' + (hide ? ' is-hidden' : '')}>
        <span className="filename" title={video.name}>{video.name}</span>
        <span className="filemeta">{at + 1} of {count} · {folder}</span>
      </header>

      {count > 1 ? (
        <>
          <button className={'viewer__side viewer__side--l' + (hide ? ' is-hidden' : '')} onClick={() => step(-1)} title="The clip before (←)" aria-label="The clip before">
            <ChevronLeft size={22} />
          </button>
          <button className={'viewer__side viewer__side--r' + (hide ? ' is-hidden' : '')} onClick={() => step(1)} title="The next clip (→)" aria-label="The next clip">
            <ChevronRight size={22} />
          </button>
        </>
      ) : null}

      {/* One small scissors. Pressed, hovered or focused, the auto-advance
          switch slides out beside it, and then the scissors edits. */}
      <div
        className={'viewer__menu' + (open ? ' is-open' : '') + (hide ? ' is-hidden' : '')}
        // Hover splits it only for a mouse, and focus only from the keyboard:
        // a tap counts as both, and would split and edit in one go.
        onPointerEnter={(e) => { if (e.pointerType === 'mouse') split() }}
        onPointerMove={(e) => { if (open && e.pointerType === 'mouse') setRound((n) => n + 1) }}
        onPointerLeave={(e) => { if (e.pointerType === 'mouse') setOpen(false) }}
        onFocus={(e) => { if (e.target.matches(':focus-visible')) split() }}
        onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}
      >
        <button
          className="viewer__btn viewer__next"
          onClick={flipAutoNext}
          tabIndex={open ? 0 : -1}
          aria-pressed={autoNext}
          aria-label="Play the next clip automatically"
          title={autoNext
            ? 'Next clip plays by itself when this one ends. Click to repeat this clip instead'
            : 'This clip repeats. Click to play the next clip by itself when one ends'}
        >
          <span className="viewer__icons">
            <span className={autoNext ? '' : 'is-off'}><PlayNext size={18} /></span>
            <span className={autoNext ? 'is-off' : ''}><RepeatOne size={18} /></span>
          </span>
        </button>
        <button
          className="viewer__btn viewer__cut"
          onClick={() => (open ? onEdit(video) : split())}
          aria-label="Edit this clip"
          title="Edit this clip"
        >
          <Scissors size={16} />
        </button>
      </div>
    </div>
  )
}
