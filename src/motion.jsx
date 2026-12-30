import { useEffect, useLayoutEffect, useRef, useState } from 'react'

/*
 * Small motion pieces. The looks are in motion.css; this is only the little
 * bit of state they need (what changed, what is still leaving).
 */

/**
 * Keeps something on screen while its leaving animation plays. Returns
 * whether it should still be rendered, and whether it is on its way out.
 */
export function usePresence (show, ms) {
  const [mounted, setMounted] = useState(Boolean(show))
  useEffect(() => {
    if (show) { setMounted(true); return undefined }
    const t = setTimeout(() => setMounted(false), ms)
    return () => clearTimeout(t)
  }, [show, ms])
  return [Boolean(show) || mounted, !show]
}

/* One digit slot. When its character changes, the old one floats away for a
   moment while the new one rises in. */
function Digit ({ ch, i, fresh }) {
  const [shown, setShown] = useState({ ch, old: null, n: 0 })
  if (shown.ch !== ch) setShown({ ch, old: shown.ch, n: shown.n + 1 })
  useEffect(() => {
    if (shown.old === null) return undefined
    const t = setTimeout(() => setShown((s) => ({ ...s, old: null })), 200)
    return () => clearTimeout(t)
  }, [shown.n, shown.old])
  return (
    <span className="npop__d" style={{ '--i': i }}>
      {shown.old !== null ? <span className="npop__old" aria-hidden="true">{shown.old}</span> : null}
      <span key={shown.n} className={shown.n > 0 || fresh ? 'npop__new' : undefined}>{shown.ch}</span>
    </span>
  )
}

/**
 * A number that pops: only the digits that changed swap, the rightmost
 * first. The first time it shows, nothing moves.
 */
export function NumberPop ({ value, className }) {
  const text = String(value)
  const chars = [...text]
  // A digit that appears later (99 to 100) pops in; the first ones do not.
  const firstShow = useRef(true)
  useEffect(() => { firstShow.current = false }, [])
  return (
    <span className={'npop' + (className ? ' ' + className : '')}>
      <span className="npop__sr">{text}</span>
      <span className="npop__digits" aria-hidden="true">
        {chars.map((ch, k) => {
          const fromRight = chars.length - 1 - k
          // Keyed from the right, so 99 to 100 keeps the last two digits' slots.
          return <Digit key={fromRight} ch={ch} i={fromRight} fresh={!firstShow.current} />
        })}
      </span>
    </span>
  )
}

/**
 * A small dot, or a count, on the top-right corner of a button. The button
 * needs position: relative. Give it a count for a number, none for a dot.
 */
export function Badge ({ show, count, tone }) {
  const [mounted, leaving] = usePresence(show, 180)
  // Keep the last count while it leaves, so it does not blank mid-fade.
  const last = useRef(count)
  if (show) last.current = count
  if (!mounted) return null
  const n = show ? count : last.current
  const hasCount = n !== undefined && n !== null
  return (
    <span className={'mbadge' + (hasCount ? ' mbadge--count' : '') + (tone === 'bad' ? ' mbadge--bad' : '') + (leaving ? ' is-leaving' : '')} aria-hidden={hasCount ? undefined : 'true'}>
      <span className="mbadge__dot">{hasCount ? n : null}</span>
    </span>
  )
}

/**
 * A menu or panel that grows from the corner it hangs off and fades on the
 * way out. origin is 'top-right', 'top-left', 'bottom-right' or
 * 'bottom-left'. It is placed against its parent (position: relative); with
 * inline it stays in the page flow instead, for panels that sit in a column.
 */
export function Dropdown ({ open, origin = 'top-left', inline, className, children, ...rest }) {
  const [mounted, leaving] = usePresence(open, 150)
  if (!mounted) return null
  const origins = { 'top-right': 'top right', 'top-left': 'top left', 'bottom-right': 'bottom right', 'bottom-left': 'bottom left' }
  return (
    <div
      className={'mmenu' + (inline ? '' : ' mmenu--float') + (leaving ? ' is-leaving' : '') + (className ? ' ' + className : '')}
      data-origin={origin}
      style={{ transformOrigin: origins[origin] || 'top left' }}
      {...rest}
    >
      {children}
    </div>
  )
}

/**
 * A tick that rises in with a small overshoot and then draws itself. rise is
 * how far below it starts, in pixels; keep it small for a small tick.
 */
export function SuccessCheck ({ size = 16, rise = 40, color = '#81c995' }) {
  return (
    <svg className="mcheck" width={size} height={size} viewBox="0 0 16 16" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ '--rise': rise + 'px' }} aria-hidden="true">
      <path d="M3 8.5 6.5 12 13 4.5" />
    </svg>
  )
}

/**
 * For a message that can change while it stays on screen. Pass what the
 * message says; whenever it changes the element nudges sideways once. (A
 * message that simply appears already does, from the stylesheet.)
 */
export function useShake (message) {
  const ref = useRef(null)
  const seen = useRef(message)
  useEffect(() => {
    const el = ref.current
    if (!el || !message || seen.current === message) { seen.current = message; return }
    seen.current = message
    el.classList.remove('m-shake')
    void el.offsetWidth
    el.classList.add('m-shake')
  }, [message])
  return ref
}

/**
 * A row of tabs with one pill behind the active one. Put the returned ref on
 * the row, give the row the class "mtabs", and mark the active tab with
 * aria-selected="true". The pill slides between tabs, and snaps (no
 * animation) the first time and when the row is resized.
 */
export function useSlidingPill (active) {
  const ref = useRef(null)
  const place = (snap) => {
    const row = ref.current
    if (!row) return
    const on = row.querySelector('[aria-selected="true"]')
    if (snap) row.classList.add('is-snap')
    if (on) {
      row.style.setProperty('--pill-x', on.offsetLeft + 'px')
      row.style.setProperty('--pill-y', on.offsetTop + 'px')
      row.style.setProperty('--pill-w', on.offsetWidth + 'px')
      row.style.setProperty('--pill-h', on.offsetHeight + 'px')
    } else {
      row.style.setProperty('--pill-w', '0px')
    }
    if (snap) {
      void row.offsetWidth
      requestAnimationFrame(() => row.classList.remove('is-snap'))
    }
  }
  const first = useRef(true)
  useLayoutEffect(() => {
    place(first.current)
    first.current = false
  }, [active])
  useEffect(() => {
    const row = ref.current
    if (!row || typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(() => place(true))
    ro.observe(row)
    return () => ro.disconnect()
  }, [])
  return ref
}

/**
 * A tab row with the sliding pill built in. tabs is [[key, label], ...];
 * anything inside it as children comes after the tabs (buttons, a spacer).
 * className and tabClass pick the look the page already has for its tabs.
 */
export function SlidingTabs ({ tabs, value, onChange, className, tabClass, children }) {
  const ref = useSlidingPill(value)
  return (
    <div className={'mtabs ' + (className || '')} role="tablist" ref={ref}>
      {tabs.map(([k, label]) => (
        <button key={k} role="tab" aria-selected={value === k} className={(tabClass ? tabClass + ' ' : '') + (value === k ? ' is-on' : '')} onClick={() => onChange(k)}>{label}</button>
      ))}
      {children}
    </div>
  )
}

/**
 * A grey placeholder that pulses, until the real thing is ready; then the
 * placeholder fades out and the content fades in, in the same place. If the
 * content is already there when this first shows, there is no animation.
 * className goes on both layers, so a grid or a list keeps its layout.
 */
export function Reveal ({ ready, skeleton, className, children }) {
  const started = useRef(ready)
  const [mounted, leaving] = usePresence(!ready, 400)
  if (started.current && ready) return <div className={className}>{children}</div>
  return (
    <div className="mreveal">
      {mounted ? <div className={'mreveal__skel' + (className ? ' ' + className : '') + (leaving ? ' is-leaving' : '')} aria-hidden="true">{skeleton}</div> : null}
      {ready ? <div className={'mreveal__in is-new' + (className ? ' ' + className : '')}>{children}</div> : null}
    </div>
  )
}

/** A pulsing grey block. Size it with a class or style. */
export function Skeleton ({ tile, row, style }) {
  return <span className={'mskel' + (tile ? ' mskel--tile' : '') + (row ? ' mskel--row' : '')} style={style} />
}
