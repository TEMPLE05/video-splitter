import { useEffect, useRef, useState } from 'react'
import SourcePicker from './SourcePicker.jsx'
import { Back, Captions, Check, Close, Folder, Lock, Replay, Scissors, VolumeOff, VolumeOn } from './icons.jsx'

const STEPS = ['Welcome', 'Videos']

/**
 * The set-up window: shown the first time the app opens, and again from the
 * ? menu. Two short steps, a welcome and where the videos are, then straight
 * into sorting. Everything else waits until it is needed: captions download
 * the first time Captions is pressed, the sorter says so if FFmpeg is
 * missing, and the desktop icon and Start with Windows are in the ? menu.
 */
export default function Setup ({ state, onState, onDone }) {
  const [step, setStep] = useState(0)
  // The picture and sound from the assets folder, if there are any.
  const [photo, setPhoto] = useState(true)
  const [sound, setSound] = useState(true)
  const [muted, setMuted] = useState(() => { try { return localStorage.getItem('vs.setupSound') === 'off' } catch { return false } })
  const soundRef = useRef(null)
  const [playing, setPlaying] = useState(false)

  // Once a videos folder is chosen the window can be closed at any step
  // (the X, or Escape); on the very first run there is nothing to go back to.
  const canClose = Boolean(state.sourceDir)
  useEffect(() => {
    if (!canClose) return
    const onKey = (e) => { if (e.key === 'Escape') onDone() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [canClose, onDone])

  // The sound plays as the window opens where the browser allows it (the
  // installed app does); elsewhere it waits for the first press.
  // It plays once, a little under full volume: it is loud as recorded.
  const played = useRef(false)
  function chime () {
    const a = soundRef.current
    if (!a || !sound || muted || !a.paused || played.current) return
    a.volume = 0.6
    a.play().then(() => { played.current = true }).catch(() => { /* needs a press first */ })
  }
  useEffect(() => { chime() }, [sound]) // eslint-disable-line react-hooks/exhaustive-deps

  // The speaker button: while the sound plays it stops it (and keeps it off
  // next time); once it has finished, or when it was off, it plays it again
  // from the start.
  function remember (off) {
    setMuted(off)
    try { localStorage.setItem('vs.setupSound', off ? 'off' : 'on') } catch { /* no storage */ }
  }
  function pressSound () {
    const a = soundRef.current
    if (!a) return
    if (playing) { a.pause(); remember(true); return }
    if (muted) remember(false)
    a.currentTime = 0
    a.volume = 0.6
    played.current = true
    a.play().catch(() => {})
  }

  const next = () => setStep((s) => Math.min(s + 1, STEPS.length - 1))
  const back = () => setStep((s) => Math.max(s - 1, 0))

  // The main button's job on this step.
  const action = step === 0
    ? { label: 'Get started', go: () => { chime(); next() } }
    : state.sourceDir
      ? { label: 'Keep this folder', go: onDone, plain: true }
      : null

  return (
    <div className="setup">
      <div className="setup__card">
        <aside className="setup__side">
          <div className="setup__art" />
          {photo ? <img className="setup__photo" src="/api/brand/picture" alt="" onError={() => setPhoto(false)} /> : null}
          <div className="setup__scrim" />
          {/* Goes with the picture in assets/setup.jpg; change it if the picture changes. */}
          {photo ? <small className="setup__credit">Photo of Lionel Messi. Video Splitter is not affiliated with or endorsed by him.</small> : null}
          {sound ? <audio ref={soundRef} src="/api/brand/sound" preload="auto" onError={() => setSound(false)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} /> : null}
          {sound ? (
            <button
              className={'ctl setup__sound' + (playing ? ' is-playing' : '')}
              onClick={pressSound}
              aria-label={playing ? 'Stop the sound' : muted ? 'Sound is off, play it' : 'Play the sound again'}
              title={playing ? 'Stop the sound' : muted ? 'Sound is off. Press to play it' : 'Play it again'}
            >
              {playing ? <VolumeOn size={16} /> : muted ? <VolumeOff size={16} /> : <Replay size={16} />}
            </button>
          ) : null}
          <div className="setup__brand">
            <img src="/icon-192.png" alt="" width="44" height="44" />
            <strong>Video Splitter</strong>
            <span>Every clip you saved, finally in order.<br />Sort the pile. Cut the good ones.</span>
          </div>
        </aside>

        <section className="setup__main">
          {canClose ? (
            <button className="ctl setup__close" onClick={onDone} aria-label="Close the set-up window" title="Close (Esc)">
              <Close size={18} />
            </button>
          ) : null}
          <ol className="setup__steps" aria-label="Set-up steps">
            {STEPS.map((s, i) => (
              <li key={s} className={i === step ? 'is-on' : i < step ? 'is-done' : ''}>
                <span className="setup__num">{i < step ? <Check size={11} /> : i + 1}</span>{s}
              </li>
            ))}
          </ol>

          <div className="setup__body">
            {step === 0 ? (
              <>
                <h1 className="setup__title">Welcome to Video Splitter</h1>
                <p className="setup__lead">
                  The clips pile up. Video Splitter puts them into folders you can find
                  them in, and gives you an editor for the ones worth sharing.
                </p>
                <ul className="setup__perks">
                  <li><Folder size={20} /><div><strong>Sort the pile</strong><span>Watch each clip and press a folder. One key per video.</span></div></li>
                  <li><Scissors size={20} /><div><strong>Cut the good ones</strong><span>Trim, split, change speed, add text, music, blur and transitions.</span></div></li>
                  <li><Captions size={20} /><div><strong>Caption them</strong><span>Written from the speech, and translated when you need it.</span></div></li>
                  <li><Lock size={20} /><div><strong>Kept on this computer</strong><span>Nothing is uploaded, and there is no account to make.</span></div></li>
                </ul>
                <p className="setup__hint">One step: choose where your videos are, and you are sorting.</p>
              </>
            ) : null}

            {step === 1 ? (
              <>
                <h1 className="setup__title">Choose your videos folder</h1>
                <p className="setup__lead">
                  Pick the folder your phone videos land in. The folders you sort into
                  are made inside it, and nothing ever leaves it.
                </p>
                <SourcePicker current={state.sourceDir} onPicked={(s) => { onState(s); onDone() }} onCancel={null} />
              </>
            ) : null}

          </div>

          <footer className="setup__foot">
            {step > 0 ? <button className="pill" onClick={back}><Back size={15} /> Back</button> : null}
            {action ? <button className={'pill' + (action.plain ? '' : ' pill--solid')} onClick={action.go} disabled={action.disabled} title={action.title}>{action.label}</button> : null}
          </footer>
        </section>
      </div>
    </div>
  )
}
