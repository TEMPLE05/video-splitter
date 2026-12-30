import { useEffect, useRef, useState } from 'react'
import { Watch } from './icons.jsx'

// How long the card stays after the pointer leaves (ms), and how long its
// closing motion takes, which it is kept on screen for.
const LINGER = 3000
const CLOSE_MS = 150

/**
 * A folder's first-weeks hint about viewing mode: one small glowing button
 * that opens a little card explaining it, with a looping picture of a clip
 * being clicked and growing to full screen, and a Try it button.
 *
 * Hovering opens it on a mouse; a tap or the keyboard does elsewhere. It
 * folds away a few seconds after the pointer leaves, or on Esc or a click
 * anywhere else.
 */
export default function WatchHint ({ onTry }) {
  const [open, setOpen] = useState(false)
  const [kept, setKept] = useState(false) // still on screen while it fades
  const wrap = useRef(null)
  const linger = useRef(null)

  const stay = () => clearTimeout(linger.current)
  const show = () => { stay(); setOpen(true) }
  const hide = () => { stay(); setOpen(false) }

  // Keep the card for its closing motion, then let it go.
  useEffect(() => {
    if (open) { setKept(true); return }
    const t = setTimeout(() => setKept(false), CLOSE_MS)
    return () => clearTimeout(t)
  }, [open])
  useEffect(() => () => clearTimeout(linger.current), [])

  // Esc and clicks elsewhere close it. Esc is caught first, so it closes the
  // card rather than leaving the folder.
  useEffect(() => {
    if (!open) return
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); hide() } }
    const onDown = (e) => { if (wrap.current && !wrap.current.contains(e.target)) hide() }
    window.addEventListener('keydown', onKey, true)
    document.addEventListener('pointerdown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      document.removeEventListener('pointerdown', onDown)
    }
  }, [open])

  const mounted = open || kept
  return (
    <div
      className="whint"
      ref={wrap}
      // Hover counts only for a mouse; a tap fires these too, and would open
      // then close the card in one go.
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') show() }}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse' && open) { stay(); linger.current = setTimeout(() => setOpen(false), LINGER) } }}
    >
      <button
        className="whint__btn"
        onClick={() => (open ? stay() : show())}
        onFocus={(e) => { if (e.target.matches(':focus-visible')) show() }}
        aria-label="How viewing mode works"
        title="How viewing mode works"
        aria-expanded={open}
      >
        <Watch size={18} />
      </button>
      {mounted ? (
        <div className={'whint__card' + (open ? '' : ' is-leaving')} role="dialog" aria-label="Viewing mode">
          {/* A folder of clips; one is clicked and grows to fill the screen. */}
          <div className="whint__mini" aria-hidden="true">
            <i /><i /><i /><i /><i /><i />
            <span className="whint__screen" />
            <span className="whint__tap" />
            <span className="whint__big" />
          </div>
          <p className="whint__text">
            Click any clip to watch the folder full screen. Arrow keys for the next clip, Esc to leave.
          </p>
          <button className="whint__try" onClick={() => { hide(); onTry() }}>Try it</button>
        </div>
      ) : null}
    </div>
  )
}
