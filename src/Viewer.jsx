import { useEffect, useRef, useState } from 'react'
import Player from './Player.jsx'
import { ChevronLeft, ChevronRight, Close, More, Scissors } from './icons.jsx'
import { videoUrl } from './api.js'

// How long the Close / Edit pair stays open before folding back (ms).
const FOLD_AFTER = 3000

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
  const [open, setOpen] = useState(false) // the round button opened into two
  const [round, setRound] = useState(0) // restarts the timer line on a reopen
  const playerRef = useRef(null)

  const count = videos.length
  const video = videos[Math.min(at, count - 1)]

  // Past either end it wraps round, so the folder keeps playing.
  function step (by) {
    if (count <= 1) { playerRef.current?.restart(); return }
    setAt((i) => (i + by + count) % count)
  }

  // The pair folds back by itself if neither is pressed.
  useEffect(() => {
    if (!open) return
    const t = setTimeout(() => setOpen(false), FOLD_AFTER)
    return () => clearTimeout(t)
  }, [open, round])

  function unfold () {
    setOpen(true)
    setRound((n) => n + 1)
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
      if (e.key === 'Escape') onClose()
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
        onEnd={() => step(1)}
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

      {/* One round button that opens into Close and Edit. */}
      <div className={'viewer__menu' + (open ? ' is-open' : '') + (hide ? ' is-hidden' : '')}>
        <button className="viewer__pill viewer__pill--close" onClick={onClose} tabIndex={open ? 0 : -1} title="Back to the folder (Esc)">
          <Close size={16} /> Close
        </button>
        <button className="viewer__pill viewer__pill--edit" onClick={() => onEdit(video)} tabIndex={open ? 0 : -1}>
          <Scissors size={16} /> Edit this clip
        </button>
        <button className="viewer__dot" onClick={unfold} tabIndex={open ? -1 : 0} title="Close or edit" aria-label="Close or edit">
          <More size={20} />
        </button>
        {open ? <span className="viewer__timer" key={round}><i /></span> : null}
      </div>
    </div>
  )
}
