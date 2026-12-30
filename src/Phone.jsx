import { useEffect, useState } from 'react'
import { Check, Close, Phone as PhoneIcon } from './icons.jsx'
import { answerPhone, dismissPhone, forgetPhone, lookForPhones, setPhone, stopPhone } from './api.js'

const sizeOf = (b) => b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e6 ? Math.round(b / 1e6) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB'
const videos = (n) => n + (n === 1 ? ' video' : ' videos')

/**
 * Everything about receiving from a phone that shows on screen, whatever
 * screen you are on: the question when a phone wants to send, the progress
 * while it does, a note when it is done, and the panel that switches it on.
 * The server pushes its status as it changes (server/localsend.js).
 */
export default function PhoneLayer ({ phone, onPhone, panel, onPanel }) {
  return (
    <>
      {panel ? <PhonePanel phone={phone} onPhone={onPhone} onClose={() => onPanel(false)} /> : null}
      {phone && phone.request ? <PhoneRequest key={phone.request.id} request={phone.request} onPhone={onPhone} /> : null}
      {phone && phone.receiving ? <PhoneProgress receiving={phone.receiving} onPhone={onPhone} /> : <PhoneResult last={phone && phone.last} notice={phone && phone.notice} onPhone={onPhone} />}
    </>
  )
}

/** Switching receiving on, and how to send from the phone. */
function PhonePanel ({ phone, onPhone, onClose }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function run (fn) {
    setBusy(true)
    setError(null)
    try { onPhone(await fn()) } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  const on = Boolean(phone && phone.on)
  return (
    <div className="sheetwrap" onClick={onClose}>
      <div className="sheet phone" onClick={(e) => e.stopPropagation()}>
        <div className="sheet__head">
          <h2 className="sheet__title">Send from your phone</h2>
          <button className="ctl" onClick={onClose} aria-label="Close"><Close size={16} /></button>
        </div>

        <div className="phone__switch">
          <div>
            <strong>Receive with LocalSend</strong>
            <span>Over your Wi-Fi, encrypted. Nothing goes through the internet.</span>
          </div>
          <label className="switch">
            <input type="checkbox" checked={on} disabled={busy || !phone || phone.starting} onChange={(e) => run(() => setPhone(e.target.checked))} aria-label="Receive with LocalSend" />
            <i />
          </label>
        </div>

        {phone && phone.problem ? <p className="sheet__error">{phone.problem}</p> : null}
        {error ? <p className="sheet__error">{error}</p> : null}

        {on ? (
          <>
            <ol className="phone__steps">
              <li>Open <strong>LocalSend</strong> on your phone and pick the videos to send.</li>
              <li>Choose <strong>{phone.alias}</strong> from the list of devices.</li>
              <li>Press <strong>Accept</strong> here. They go into your videos folder, ready to sort.</li>
            </ol>
            <p className="phone__seen">
              {phone.nearby.length
                ? <>Seen on your Wi-Fi: <strong>{phone.nearby.map((d) => d.alias).join(', ')}</strong></>
                : 'No phone seen yet. Open LocalSend on the phone, on the same Wi-Fi.'}
              {' '}<button className="phone__link" onClick={() => run(lookForPhones)} disabled={busy}>Look again</button>
            </p>
            {phone.trusted.length ? (
              <div className="phone__trusted">
                <span>Accepted without asking:</span>
                {phone.trusted.map((t) => (
                  <span className="phone__chip" key={t.fingerprint}>
                    {t.alias}
                    <button onClick={() => run(() => forgetPhone(t.fingerprint))} aria-label={'Ask again for ' + t.alias} title="Ask every time again"><Close size={12} /></button>
                  </span>
                ))}
              </div>
            ) : null}
            <p className="phone__note">
              The first time, Windows may ask whether to let Node.js use your networks. Choose
              <strong> Allow</strong> for private networks, or phones cannot reach this PC.
            </p>
          </>
        ) : (
          <p className="phone__note">
            Needs the free LocalSend app on your phone (App Store or Google Play) and both
            devices on the same Wi-Fi. Only videos are taken, and nothing arrives until you accept it.
          </p>
        )}
      </div>
    </div>
  )
}

/** A phone wants to send: accept or decline. */
function PhoneRequest ({ request, onPhone }) {
  const [always, setAlways] = useState(false)
  const [busy, setBusy] = useState(false)
  async function answer (accept) {
    setBusy(true)
    try { onPhone(await answerPhone(request.id, accept, accept && always)) } catch { /* the phone gave up meanwhile */ }
  }
  return (
    <div className="sheetwrap">
      <div className="sheet phone phone--ask" role="alertdialog" aria-label="A phone wants to send videos">
        <div className="phone__from"><PhoneIcon size={22} /></div>
        <h2 className="sheet__title">{request.from} wants to send {request.here ? `${request.count} new ${request.count === 1 ? 'video' : 'videos'}` : videos(request.count)}</h2>
        <p className="sheet__body">
          {sizeOf(request.bytes)}, into your videos folder.
          {request.here ? ` ${request.here} ${request.here === 1 ? 'is' : 'are'} already on this PC and will be skipped, so ${request.count} ${request.count === 1 ? 'is' : 'are'} new.` : ''}
          {request.skipped ? ` ${request.skipped} other ${request.skipped === 1 ? 'file is not a video' : 'files are not videos'} and will be left out.` : ''}
        </p>
        <ul className="phone__names">
          {request.names.map((n) => <li key={n}>{n}</li>)}
          {request.count > request.names.length ? <li className="phone__more">and {request.count - request.names.length} more</li> : null}
        </ul>
        {request.canTrust ? (
          <label className="phone__always">
            <input type="checkbox" checked={always} onChange={(e) => setAlways(e.target.checked)} />
            Always accept from this phone
          </label>
        ) : null}
        <div className="sheet__actions">
          <button className="pill" onClick={() => answer(false)} disabled={busy}>Decline</button>
          <button className="pill pill--solid" onClick={() => answer(true)} disabled={busy} autoFocus>Accept</button>
        </div>
      </div>
    </div>
  )
}

/** While videos come in. */
function PhoneProgress ({ receiving, onPhone }) {
  const pct = receiving.bytes ? Math.min(100, Math.round((receiving.received / receiving.bytes) * 100)) : 0
  const arrived = receiving.done
  // Small or full card: remembered for the session, so it stays as you left it.
  const [small, setSmall] = useState(() => { try { return sessionStorage.getItem('phone-small') === '1' } catch { return false } })
  const [asking, setAsking] = useState(false)
  function shrink (v) {
    setSmall(v)
    try { sessionStorage.setItem('phone-small', v ? '1' : '0') } catch { /* private window */ }
  }

  if (small) {
    const r = 15
    const c = 2 * Math.PI * r
    return (
      <button className="phonedot" onClick={() => shrink(false)} aria-label={`Receiving from ${receiving.from}, ${pct}%. Show details`} title={`Receiving from ${receiving.from}: ${pct}%`}>
        <svg viewBox="0 0 36 36" aria-hidden="true">
          <circle cx="18" cy="18" r={r} className="phonedot__track" />
          <circle cx="18" cy="18" r={r} className="phonedot__ring" strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} />
        </svg>
        <span>{pct}</span>
      </button>
    )
  }

  return (
    <div className="phonebar phonebar--col" role="status">
      <div className="phonebar__row">
        <PhoneIcon size={16} />
        <div className="phonebar__text">
          <span>Receiving from <strong>{receiving.from}</strong></span>
          <span>{arrived} of {videos(receiving.count)} · {sizeOf(receiving.received)} of {sizeOf(receiving.bytes)}</span>
          <div className="phonebar__bar"><i style={{ width: pct + '%' }} /></div>
        </div>
        <button className="ctl" onClick={() => shrink(true)} aria-label="Minimise" title="Minimise, keeps receiving"><Minus size={15} /></button>
      </div>
      {asking ? (
        <div className="phonebar__ask">
          <span>Stop receiving? Videos already here stay, and are skipped if you send again.</span>
          <div>
            <button className="pill" onClick={() => setAsking(false)} autoFocus>Keep going</button>
            <button className="pill pill--solid" onClick={() => stopPhone().then(onPhone).catch(() => {})}>Stop</button>
          </div>
        </div>
      ) : (
        <button className="phonebar__stop" onClick={() => setAsking(true)}>Stop receiving</button>
      )}
    </div>
  )
}

/** A minus sign, for minimising. */
function Minus ({ size = 16 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14" /></svg>
}

const ENDED = new Set(['finished', 'cancelled', 'stalled'])
const NOTICE_MS = 7000

/** The non-video files a phone sent were left there. */
const keepOthers = (n) => n ? `The ${n} other ${n === 1 ? 'file was' : 'files were'} not taken, so keep ${n === 1 ? 'it' : 'them'}.` : ''

/**
 * Notes after a transfer. How it ended stays until you close it (closing it
 * tells the server, so it stays closed after a reload or in another window).
 * Why a phone was turned away shows for a few seconds, below that note.
 */
function PhoneResult ({ last, notice, onPhone }) {
  const [closed, setClosed] = useState(null) // closed here, before the server says so
  const [gone, setGone] = useState(null) // the notice whose time is up
  const noticeId = notice && notice.id
  useEffect(() => {
    if (!noticeId) return undefined
    const t = setTimeout(() => setGone(noticeId), Math.max(0, NOTICE_MS - (Date.now() - notice.at)))
    return () => clearTimeout(t)
  }, [noticeId]) // eslint-disable-line react-hooks/exhaustive-deps

  const ended = last && ENDED.has(last.kind) && last.id !== closed ? last : null
  const fresh = notice && notice.id !== gone && Date.now() - notice.at < NOTICE_MS ? notice : null
  if (!ended && !fresh) return null

  function close () {
    setClosed(ended.id)
    if (ended.id) dismissPhone(ended.id).then(onPhone).catch(() => {})
  }

  return (
    <div className="phonestack">
      {ended ? <EndedNote note={ended} onClose={close} /> : null}
      {fresh ? <NoticeNote note={fresh} /> : null}
    </div>
  )
}

/** How a transfer ended, and what is safe to delete from the phone. */
function EndedNote ({ note, onClose }) {
  const { kind, from, done = 0, failed = 0, skipped = 0, here = 0 } = note
  const missing = note.missing || []
  const before = here ? <span>{here} {here === 1 ? 'was' : 'were'} already here, so not sent again.</span> : null
  const close = <button className="ctl" onClick={onClose} aria-label="Close"><Close size={15} /></button>
  if (kind === 'finished' && !failed) {
    return (
      <div className="phonebar phonebar--safe" role="status">
        <Check size={16} />
        <div className="phonebar__text">
          <span><strong>{videos(done)}</strong> arrived from {from} and {done === 1 ? 'is' : 'are'} saved on this PC.</span>
          {before}
          <span>You can delete {done === 1 ? 'it' : 'them'} from your phone now. {keepOthers(skipped)}</span>
        </div>
        {close}
      </div>
    )
  }
  const lead = kind === 'finished' ? '' : kind === 'stalled' ? 'The phone stopped sending. ' : 'Stopped. '
  const more = failed - missing.length
  return (
    <div className="phonebar phonebar--safe phonebar--warn" role="status">
      <div className="phonebar__text">
        <span>{lead}<strong>{videos(done)}</strong> arrived{failed ? `, ${failed} did not` : ''}.</span>
        {failed ? (
          <span>
            Keep {failed === 1 ? 'this one' : 'these'} on your phone and send {failed === 1 ? 'it' : 'them'} again
            {missing.length ? `: ${missing.join(', ')}${more > 0 ? ` and ${more} more` : ''}` : ''}.
          </span>
        ) : null}
        {before}
        {done ? <span>The {done === 1 ? 'one that arrived is' : 'ones that arrived are'} safe to delete from the phone.</span> : null}
        {skipped ? <span>{keepOthers(skipped)}</span> : null}
      </div>
      {close}
    </div>
  )
}

/** Why a phone was turned away. */
function NoticeNote ({ note }) {
  const { kind, from } = note
  let text
  if (kind === 'no-videos') text = <span>{from} sent no videos, so nothing was taken</span>
  else if (kind === 'all-here') text = <span>All {videos(note.count)} from {from} {note.count === 1 ? 'is' : 'are'} already on this PC</span>
  else if (kind === 'no-room') text = <span>Not enough space on the disk for {sizeOf(note.bytes)} from {from}</span>
  else if (kind === 'no-folder') text = <span>Choose a videos folder first, then send again</span>
  else return null
  return <div className="phonebar phonebar--done" role="status">{text}</div>
}
