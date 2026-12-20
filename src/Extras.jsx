import { useEffect, useState } from 'react'
import { Check, Download, Film, Replay } from './icons.jsx'
import { getShortcut, setShortcut } from './api.js'

export const WINGET = 'winget install Gyan.FFmpeg'

/** Copies the FFmpeg install command; `copied` is true for a moment after. */
export function useCopyWinget () {
  const [copied, setCopied] = useState(false)
  const copy = () => navigator.clipboard?.writeText(WINGET).then(() => {
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  })
  return [copied, copy]
}

/**
 * This computer's extras, in the ? menu: whether FFmpeg is here, the desktop
 * icon, and starting with Windows. They used to be the set-up window's last
 * step; nobody needs them before sorting their first clip.
 */
export default function Extras ({ tools }) {
  const [links, setLinks] = useState({})
  const [error, setError] = useState(null)
  const [copied, copy] = useCopyWinget()

  useEffect(() => {
    for (const kind of ['startup', 'desktop-icon']) {
      getShortcut(kind).catch(() => ({ stale: true, supported: false, on: false })).then((v) => setLinks((l) => ({ ...l, [kind]: v })))
    }
  }, [])

  async function toggle (kind, on) {
    setError(null)
    try {
      const v = await setShortcut(kind, on)
      setLinks((l) => ({ ...l, [kind]: v }))
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <div className="setup__rows extras">
      <div className="setup__row">
        <Film size={20} />
        <div>
          <strong>FFmpeg {tools
            ? <b className="setup__badge"><Check size={13} /> Found</b>
            : <b className="setup__badge setup__badge--no">Not found</b>}
          </strong>
          <span>{tools
            ? 'Plays, cuts and exports your videos. Already installed.'
            : <>Needed for previews, look-alikes and editing. Install it from a terminal with <code>{WINGET}</code>, then restart the app.</>}
          </span>
        </div>
        {!tools ? <button className="pill pill--sm" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button> : null}
      </div>
      {[
        { kind: 'desktop-icon', icon: <Download size={20} />, title: 'Desktop icon', text: 'One click starts Video Splitter and opens it in its own window.' },
        { kind: 'startup', icon: <Replay size={20} />, title: 'Start with Windows', text: 'Starts quietly in the background when you sign in, so the app opens instantly.' }
      ].map(({ kind, icon, title, text }) => {
        const v = links[kind]
        return (
          <div className="setup__row" key={kind}>
            {icon}
            <div>
              <strong>{title}</strong>
              <span>{v && v.stale
                ? 'Restart Video Splitter to use this: the running server is older than this page.'
                : v && !v.supported ? 'Only on Windows.' : text}</span>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={Boolean(v && v.on)}
                disabled={!v || !v.supported}
                onChange={(e) => toggle(kind, e.target.checked)}
                aria-label={title}
              />
              <i />
            </label>
          </div>
        )
      })}
      {error ? <p className="setup__error">{error}</p> : null}
    </div>
  )
}
