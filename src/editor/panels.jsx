import { useEffect, useRef, useState } from 'react'
import { SPEED_MAX, SPEED_MIN, TRANSITIONS, curveOf, formatClock, isImage, lengthOf, parseClock, speedsOf } from './model.js'
import { CURVES, clampSpeed, easeKnots, lengthWith, placedKnots, speedAt, tidyKnots, timeTo } from './curve.js'
import { GRADES, PLAIN_GRADE } from './grade.js'
import { LAYER_STYLES } from './layers.js'
import { CAPTION_PRESETS, COLORS, CUSTOM_FONTS, FONTS, IN_ANIMS, LOOP_ANIMS, OUT_ANIMS, SIZE_MAX, SIZE_MIN, STYLES, animsOf } from './text.js'
import { loadFont } from './fonts.js'
import { uploadFont } from '../api.js'
import { BLUR_SHAPES } from './blur.js'

export function Tool ({ icon, label, hint, desc, on, title, ...rest }) {
  return (
    <button className={'tool' + (on ? ' is-on' : '')} title={title || (hint ? `${label} (${hint})` : label)} {...rest}>
      <span className="tool__icon">{icon}</span>
      <span className="tool__label">{label}</span>
      {desc ? <span className="tool__desc">{desc}</span> : null}
    </button>
  )
}

/**
 * One setting in the inspector, the way After Effects lists them: its name,
 * a slider, the value, and a button putting it back.
 */
export function PropRow ({ label, min, max, step = 1, value, shown, onChange, onReset, disabled, hot, title }) {
  return (
    <div className={'prop' + (hot ? ' is-hot' : '') + (disabled ? ' is-off' : '')} title={title}>
      <span className="prop__label">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} disabled={disabled} aria-label={label} />
      <span className="prop__value">{shown ?? value}</span>
      <button className="prop__reset" onClick={onReset} disabled={disabled} title={'Put ' + label.toLowerCase() + ' back'} aria-label={'Reset ' + label}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 5V1L7 6l5 5V7a6 6 0 11-6 6H4a8 8 0 108-8z" /></svg>
      </button>
    </div>
  )
}

/** A ready-made caption look as a button with a little picture of it. */
export function CaptionLookButton ({ preset, on, onPick }) {
  const box = preset.look.style === 'box'
  const lit = preset.look.animLoop === 'karaoke'
  return (
    <button className={'caplook' + (on ? ' is-on' : '')} onClick={() => onPick(preset)} title={preset.hint}>
      <span className={'caplook__pic' + (box ? ' is-box' : '') + (preset.id === 'bold' ? ' is-bold' : '')}>
        <span className="caplook__line">the <span className={lit ? 'is-lit' : ''}>word</span> said</span>
      </span>
      <span className="caplook__name">{preset.name}</span>
    </button>
  )
}

export function Choice ({ on, children, ...rest }) {
  return <button className={'chip' + (on ? ' is-on' : '')} aria-pressed={Boolean(on)} {...rest}>{children}</button>
}

export function TypedSplit ({ total, onSubmit, onClose }) {
  const [text, setText] = useState('')
  const [error, setError] = useState(null)
  return (
    <form
      className="ed__panel"
      onSubmit={(e) => {
        e.preventDefault()
        const problem = onSubmit(text)
        setError(problem)
        if (!problem) setText('')
      }}
    >
      <label className="ed__panel-label" htmlFor="split-at">Split at</label>
      <input
        id="split-at"
        className="ed__field"
        value={text}
        onChange={(e) => { setText(e.target.value); setError(null) }}
        onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}
        placeholder="1:15"
        autoFocus
        spellCheck={false}
      />
      <span className="ed__panel-hint">on the timeline, 00:00 to {formatClock(total, true)}</span>
      <button className="ed__go" type="submit" disabled={!text.trim()}>Split</button>
      {error ? <span className="ed__panel-error">{error}</span> : null}
    </form>
  )
}

export function PartsSplit ({ replacing, total, onSubmit, onClose }) {
  const [n, setN] = useState('5')
  const [error, setError] = useState(null)
  const count = Math.round(Number(n))
  const each = count >= 2 ? total / count : 0
  return (
    <form
      className="ed__panel"
      onSubmit={(e) => {
        e.preventDefault()
        const problem = onSubmit(count)
        setError(problem)
        if (!problem) onClose()
      }}
    >
      <label className="ed__panel-label" htmlFor="split-n">Cut into</label>
      <input
        id="split-n"
        className="ed__field ed__field--n"
        type="number"
        min="2"
        max="100"
        value={n}
        onChange={(e) => { setN(e.target.value); setError(null) }}
        onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}
        autoFocus
      />
      <span className="ed__panel-label">equal parts</span>
      <span className="ed__panel-hint">
        {each ? `about ${formatClock(each, true)} each, saved as separate files` : ''}
        {replacing ? '. Replaces your current cuts; Undo brings them back' : ''}
      </span>
      <button className="ed__go" type="submit" disabled={!(count >= 2)}>Cut</button>
      {error ? <span className="ed__panel-error">{error}</span> : null}
    </form>
  )
}

/**
 * One added sound: how loud, when it starts on the timeline, and where in the
 * sound file it starts. Its length is set by dragging the ends of its bar.
 */
export function SoundPanel ({ sound, total, clipSound, canClipSound, onClipSound, onChange, onAnother, onAfter, onRemove, onClose }) {
  const pct = Math.round(sound.volume * 100)
  const room = (sound.duration || Infinity)
  return (
    <div className="ed__panel ed__panel--text">
      <div className="ed__textrow">
        <span className="ed__panel-label ed__song" title={sound.name}>{sound.name}</span>
        <label className="ed__panel-hint ed__vol ed__nogrow">
          Volume
          <input
            type="range"
            min="0"
            max="100"
            value={pct}
            onChange={(e) => onChange({ volume: Number(e.target.value) / 100 }, 'vol:' + sound.id)}
            aria-label="Sound volume"
          />
          <span className="ed__vol-n">{pct}%</span>
        </label>
        <span className="ed__grow" />
        <button className="ed__ghost" onClick={onAfter} title="The next sound starts when this one ends">+ Sound after this</button>
        <button className="ed__ghost" onClick={onAnother} title="Another sound at the playhead">+ Sound here</button>
        <button className="ed__ghost ed__ghost--bad" onClick={onRemove}>Remove</button>
        <button className="ed__go" onClick={onClose}>Done</button>
      </div>
      <div className="ed__textrow">
        <span className="ed__panel-hint ed__nogrow">Starts at</span>
        <TimeBox label="Starts at" value={sound.at} onCommit={(v) => onChange({ at: Math.min(Math.max(v, 0), Math.max(0, total - 0.2)) })} />
        <span className="ed__panel-hint ed__nogrow">on the timeline, playing from</span>
        <TimeBox label="Plays from" value={sound.from} onCommit={(v) => onChange({ from: Math.min(Math.max(v, 0), Math.max(0, room - 0.2)) })} />
        <span className="ed__panel-hint ed__nogrow">into the sound, for {formatClock(sound.len, true)}</span>
        <span className="ed__grow" />
        {canClipSound ? (
          <Choice on={clipSound} onClick={() => onClipSound(!clipSound)}>{clipSound ? 'Clip sound on' : 'Clip sound off'}</Choice>
        ) : null}
      </div>
    </div>
  )
}

/** A time typed as 1:15.50 or seconds; commits on Enter or leaving the box. */
function TimeBox ({ value, onCommit, label }) {
  const [draft, setDraft] = useState(null)
  const commit = () => {
    if (draft === null) return
    const v = parseClock(draft)
    setDraft(null)
    if (v !== null) onCommit(v)
  }
  return (
    <input
      className="ed__field ed__field--time"
      value={draft ?? formatClock(value, true)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); e.currentTarget.blur() } }}
      aria-label={label}
      spellCheck={false}
    />
  )
}

export function TextPanel ({ item, fresh, captions, total, onChange, onStyleAll, onCaptionLook, onRemoveCaptions, onDelete, onClose, onUndo, onRedo, onBelow, onDuplicate }) {
  const [tab, setTab] = useState('font')
  const [, setFontsChanged] = useState(0)
  const [fontError, setFontError] = useState(null)
  const fontInput = useRef(null)
  const anims = animsOf(item)
  const loops = Object.entries(LOOP_ANIMS).filter(([k]) => k !== 'karaoke' || (item.words && item.words.length))
  const setAnim = (patch) => onChange({ ...anims, ...patch })

  async function importFont (file) {
    if (!file) return
    setFontError(null)
    try {
      const { added } = await uploadFont(file)
      const family = await loadFont(added)
      if (!family) throw new Error('The browser could not read that font')
      setFontsChanged((n) => n + 1)
      onChange({ font: 'font:' + family })
    } catch (err) {
      setFontError(err.message)
    }
  }

  const fontChoices = [...Object.entries(FONTS), ...Object.entries(CUSTOM_FONTS)]
  return (
    <div className="ed__panel ed__panel--text">
      <div className="ed__textrow ed__textrow--top">
        <textarea
          className="ed__textin"
          value={item.text}
          rows={Math.min(3, Math.max(1, item.text.split('\n').length))}
          onChange={(e) => onChange({ text: e.target.value }, 'text:' + item.id)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') { e.preventDefault(); onClose() }
            // The edit's own undo, so the words and everything else stay in step.
            const ctrl = e.ctrlKey || e.metaKey
            if (ctrl && e.code === 'KeyZ') { e.preventDefault(); e.shiftKey ? onRedo() : onUndo() }
            if (ctrl && e.code === 'KeyY') { e.preventDefault(); onRedo() }
          }}
          autoFocus={fresh}
          onFocus={(e) => { if (fresh && item.text === 'Your text') e.target.select() }}
          aria-label="Text"
          spellCheck
        />
        <label className="ed__panel-hint ed__vol ed__nogrow">
          Size
          <input
            type="range"
            min={SIZE_MIN * 1000}
            max={SIZE_MAX * 1000}
            value={Math.round(item.size * 1000)}
            onChange={(e) => onChange({ size: Number(e.target.value) / 1000 }, 'size:' + item.id)}
            aria-label="Text size"
          />
        </label>
        <button className="ed__ghost" onClick={onBelow} title="A new line under this one, appearing a second after it">+ Text below</button>
        <button className="ed__ghost" onClick={onDuplicate} title="A copy right after this one, same place and style (D)">Duplicate</button>
        <button className="ed__ghost ed__ghost--bad" onClick={onDelete}>Delete</button>
        <button className="ed__go" onClick={onClose}>Done</button>
      </div>
      <div className="ed__tabs" role="tablist">
        {[...(item.caption && onCaptionLook ? [['ready', 'Ready-made']] : []), ['font', 'Font'], ['style', 'Style'], ['anim', 'Animation'], ['colour', 'Colour']].map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={'ed__tab' + (tab === k ? ' is-on' : '')} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
        <span className="ed__grow" />
        {item.caption && captions > 1 ? <button className="textbtn" onClick={onStyleAll}>Use this look for all {captions} captions</button> : null}
        {item.caption && onRemoveCaptions ? <button className="textbtn textbtn--bad" onClick={onRemoveCaptions} title="Removes every caption, to start again. Ctrl+Z brings them back.">Remove all captions</button> : null}
      </div>
      {tab === 'ready' && item.caption && onCaptionLook ? (
        <div className="ed__textrow">
          {CAPTION_PRESETS.map((pr) => (
            <CaptionLookButton key={pr.id} preset={pr} on={item.font === pr.look.font && item.style === pr.look.style && (item.animLoop || 'none') === pr.look.animLoop} onPick={onCaptionLook} />
          ))}
          <span className="ed__panel-hint ed__grow">Changes every caption; Ctrl+Z puts them back.</span>
        </div>
      ) : null}
      {tab === 'font' ? (
        <div className="ed__textrow">
          {fontChoices.map(([k, f]) => (
            <Choice
              key={k}
              on={item.font === k}
              // Hand lettering looks hand-drawn when it moves a little, so it
              // brings its wobble along unless something else already moves it.
              onClick={() => onChange(k === 'hand' && anims.animLoop === 'none' ? { font: k, ...anims, animLoop: 'wobble' } : { font: k })}
            >
              <span style={{ font: f.css(13) }}>{f.label}</span>
            </Choice>
          ))}
          <button className="ed__ghost" onClick={() => fontInput.current?.click()} title="Use a font file from this computer: .ttf, .otf, .woff or .woff2">+ Import font…</button>
          <input ref={fontInput} type="file" accept=".ttf,.otf,.woff,.woff2" hidden onChange={(e) => { importFont(e.target.files?.[0]); e.target.value = '' }} />
          {fontError ? <span className="ed__panel-error">{fontError}</span> : null}
        </div>
      ) : null}
      {tab === 'style' ? (
        <div className="ed__textrow">
          {Object.entries(STYLES).map(([k, label]) => (
            <Choice key={k} on={item.style === k} onClick={() => onChange({ style: k })}>{label}</Choice>
          ))}
        </div>
      ) : null}
      {tab === 'anim' ? (
        <div className="ed__animgrid">
          <span className="ed__animlabel">On screen</span>
          <div className="ed__textrow">
            <TimeBox label="Shows from" value={item.start} onCommit={(v) => onChange({ start: Math.min(Math.max(v, 0), item.end - 0.2) })} />
            <span className="ed__panel-hint ed__nogrow">to</span>
            <TimeBox label="Shows until" value={item.end} onCommit={(v) => onChange({ end: Math.max(Math.min(v, total), item.start + 0.2) })} />
            <span className="ed__panel-hint">{formatClock(item.end - item.start, true)} long</span>
          </div>
          <span className="ed__animlabel">In</span>
          <div className="ed__textrow">
            {Object.entries(IN_ANIMS).map(([k, label]) => (
              <Choice key={k} on={anims.animIn === k} onClick={() => setAnim({ animIn: k })}>{label}</Choice>
            ))}
          </div>
          <span className="ed__animlabel">Out</span>
          <div className="ed__textrow">
            {Object.entries(OUT_ANIMS).map(([k, label]) => (
              <Choice key={k} on={anims.animOut === k} onClick={() => setAnim({ animOut: k })}>{label}</Choice>
            ))}
          </div>
          <span className="ed__animlabel">While showing</span>
          <div className="ed__textrow">
            {loops.map(([k, label]) => (
              <Choice key={k} on={anims.animLoop === k} onClick={() => setAnim({ animLoop: k })}>{label}</Choice>
            ))}
          </div>
        </div>
      ) : null}
      {tab === 'colour' ? (
        <div className="ed__textrow">
          {COLORS.map((c) => (
            <button
              key={c}
              className={'swatch' + (item.color === c ? ' is-on' : '')}
              style={{ background: c }}
              onClick={() => onChange({ color: c })}
              aria-label={'Colour ' + c}
              title={item.style === 'pill' || item.style === 'marker' ? 'Background colour' : 'Text colour'}
            />
          ))}
          {anims.animLoop === 'karaoke' ? (
            <>
              <span className="ed__panel-sep" />
              <span className="ed__panel-hint ed__nogrow">Spoken word</span>
              {COLORS.filter((c) => c !== item.color).slice(0, 6).map((c) => (
                <button
                  key={'hl' + c}
                  className={'swatch swatch--sm' + ((item.hl || '#ffe14d') === c ? ' is-on' : '')}
                  style={{ background: c }}
                  onClick={() => onChange({ hl: c })}
                  aria-label={'Highlight colour ' + c}
                />
              ))}
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

const FADE_STEPS = [0, 0.5, 1, 2]

/**
 * Transitions between pieces, and fading the whole video in and out. A cut is
 * chosen by clicking its small square on the timeline.
 */
/** Punch in: a piece zoomed in a little, the trick that makes jump cuts look meant. */
export function ZoomPanel ({ piece, count, onZoom, onAlternate, onClose }) {
  const z = piece && !isImage(piece) ? piece.zoom || 1 : null
  return (
    <div className="ed__panel ed__panel--text">
      <div className="ed__textrow">
        <span className="ed__panel-label ed__nogrow">Punch in</span>
        {z === null ? <p className="ed__panel-hint">Tap a piece of video on the timeline first.</p> : [1, 1.1, 1.2, 1.3].map((v) => (
          <Choice key={v} on={Math.abs(z - v) < 0.01} onClick={() => onZoom(v)}>{v === 1 ? 'Off' : Math.round(v * 100) + '%'}</Choice>
        ))}
      </div>
      <p className="ed__panel-hint">Zooming in a little on every other piece makes a jump between two takes look meant.</p>
      <div className="ed__textrow">
        {count > 1 ? <button className="ed__ghost" onClick={onAlternate}>Every other piece</button> : null}
        <span className="ed__grow" />
        <button className="ed__go" onClick={onClose}>Done</button>
      </div>
    </div>
  )
}

/** Cut the quiet parts: pauses longer than a chosen length, cut out. */
export function QuietPanel ({ found, gap, onGap, onCut, onClose }) {
  return (
    <div className="ed__panel ed__panel--text">
      <div className="ed__textrow">
        <span className="ed__panel-label ed__nogrow">Cut the quiet parts</span>
      </div>
      <div className="ed__textrow">
        <span className="ed__panel-hint ed__nogrow">Pauses longer than</span>
        {[0.4, 0.6, 1, 1.5].map((g) => (
          <Choice key={g} on={gap === g} onClick={() => onGap(g)}>{g} s</Choice>
        ))}
      </div>
      <p className="ed__panel-hint">
        {found === null ? 'Looking at the sound…' : found.count ? `Found ${found.count} ${found.count === 1 ? 'pause' : 'pauses'}, ${found.seconds.toFixed(1)} s in all. A little is kept either side so no word is clipped; captions move with the cuts; Ctrl+Z puts it all back.` : 'No pauses that long were found.'}
      </p>
      <div className="ed__textrow">
        <button className="ed__go" onClick={onCut} disabled={!found || !found.count}>Cut them</button>
        <span className="ed__grow" />
        <button className="ed__ghost" onClick={onClose}>Done</button>
      </div>
    </div>
  )
}

export function TransitionPanel ({ join, piece, count, look, playable, onSet, onAll, onFades, onBlend, onCover, onClose }) {
  const t = piece?.transition || null
  const d = t ? t.d : 0.6
  return (
    <div className="ed__panel ed__panel--text">
      {join ? (
        <div className="ed__textrow">
          <span className="ed__panel-label ed__nogrow">Cut {join} of {count - 1}</span>
          <Choice on={!t} onClick={() => onSet(null, d)}>None</Choice>
          {Object.entries(TRANSITIONS).map(([k, label]) => (
            <Choice key={k} on={t?.type === k} onClick={() => onSet(k, d)}>{label}</Choice>
          ))}
        </div>
      ) : (
        <p className="ed__panel-hint">Click a small square between two pieces on the timeline to add a transition at that cut.</p>
      )}
      {join && t ? (
        <div className="ed__textrow">
          <label className="ed__panel-hint ed__vol ed__nogrow">
            Length
            <input
              type="range"
              min="200"
              max="2000"
              step="100"
              value={Math.round(d * 1000)}
              onChange={(e) => onSet(t.type, Number(e.target.value) / 1000, 'len:' + join)}
              aria-label="Transition length"
            />
            <span className="ed__vol-n">{d.toFixed(1)} s</span>
          </label>
          {count > 2 ? <button className="ed__ghost" onClick={() => onAll(t.type, d)}>Use on every cut</button> : null}
        </div>
      ) : null}
      {join && !t && onBlend ? (
        <div className="ed__textrow">
          <span className="ed__panel-label ed__nogrow">Sound across the cut</span>
          {[0, 0.15, 0.3, 0.5].map((b) => (
            <Choice key={b} on={(piece?.blend || 0) === b} onClick={() => onBlend(b)} title={b ? 'The voice before the cut carries on for a moment, fading out, while the one after fades in, so the jump in the sound disappears' : 'A plain cut (still with a tiny fade, so it never clicks)'}>
              {b ? `Blend ${b} s` : 'Plain'}
            </Choice>
          ))}
          <p className="ed__panel-hint">Overlapping the sound hides the jump at a cut; lay a clip over the cut too and nobody sees it either. You hear the blend in the export.</p>
          {onCover ? <button className="ed__ghost" onClick={onCover} title="Lays a clip over the picture for a moment either side of this cut, while the sound carries on underneath">Cover this cut with a clip…</button> : null}
        </div>
      ) : null}
      {join && t && !playable ? (
        <p className="ed__panel-error">
          This cut has no spare footage on either side: both pieces run to the very end of their clips there.
          Trim a little off one of them and the transition will play.
        </p>
      ) : null}
      <div className="ed__textrow">
        <span className="ed__panel-label ed__nogrow">Fade in</span>
        {FADE_STEPS.map((v) => (
          <Choice key={'i' + v} on={(look.fadeIn || 0) === v} onClick={() => onFades({ fadeIn: v })}>{v ? v + ' s' : 'Off'}</Choice>
        ))}
        <span className="ed__panel-sep" />
        <span className="ed__panel-label ed__nogrow">Fade out</span>
        {FADE_STEPS.map((v) => (
          <Choice key={'o' + v} on={(look.fadeOut || 0) === v} onClick={() => onFades({ fadeOut: v })}>{v ? v + ' s' : 'Off'}</Choice>
        ))}
        <span className="ed__grow" />
        <button className="ed__go" onClick={onClose}>Done</button>
      </div>
    </div>
  )
}

const showSpeed = (v) => (v < 1 ? v.toFixed(2) : v.toFixed(1)) + '×'


/**
 * Speed of one piece: steady, or a curve (dots along the piece, each at its
 * own speed, the speed gliding between them). Underneath, the voice: a dial
 * that raises or lowers it at any speed, and whether it also follows the
 * speed (faster sounds higher, like a chipmunk). Smooth slow motion makes up
 * in-between frames so slow parts do not stutter.
 */
export function SpeedPanel ({ piece, count, at, onSeekTo, onChange, onAll, onClose }) {
  const [picked, setPicked] = useState(null) // index of the chosen dot
  const [pieceId, setPieceId] = useState(piece && piece.id)
  const [fitText, setFitText] = useState('') // Make it last … s
  const [fitNote, setFitNote] = useState(null)
  if (piece && piece.id !== pieceId) { setPieceId(piece.id); setPicked(null) }
  if (!piece || isImage(piece)) {
    return (
      <div className="ed__panel ed__panel--text">
        <div className="ed__textrow">
          <p className="ed__panel-hint ed__grow">
            {piece ? 'A picture has no speed: drag its white handles to show it for longer or shorter.' : 'Tap a piece on the timeline to change its speed.'}
          </p>
          <button className="ed__go" onClick={onClose}>Done</button>
        </div>
      </div>
    )
  }
  const knots = curveOf(piece)
  const curved = Boolean(piece.curve || piece.speedEnd != null)
  const [a] = speedsOf(piece)
  const footage = piece.end - piece.start
  const key = 'speed:' + piece.id
  const slow = knots ? Math.min(...knots.map((q) => q.v)) < 1 : false
  const changed = Boolean(knots) || piece.pitch || piece.smooth || piece.tone

  /** A new set of dots for the piece, saved as a curve. */
  const setKnots = (k, step) => onChange({ curve: tidyKnots(k), speed: undefined, speedEnd: undefined }, step)
  // The dots where they were put; with Smooth on, the line between them eases.
  const shown = placedKnots(piece) || [{ u: 0, v: 1 }, { u: 1, v: 1 }]
  const line = piece.ease && knots && knots.length > shown.length ? knots : null

  /** The whole curve sped up or slowed down evenly so the piece plays for `target` seconds. */
  function fitTo (target) {
    const scaled = (f) => shown.map((q) => ({ u: q.u, v: clampSpeed(q.v * f) }))
    const len = (f) => lengthWith(footage, piece.ease ? easeKnots(scaled(f)) : scaled(f))
    let lo = -2.5
    let hi = 2.5
    for (let i = 0; i < 50; i++) {
      const mid = (lo + hi) / 2
      if (len(10 ** mid) > target) lo = mid; else hi = mid
    }
    const k = scaled(10 ** ((lo + hi) / 2))
    setKnots(k)
    return lengthWith(footage, piece.ease ? easeKnots(k) : k)
  }


  function addPoint () {
    const k = shown.slice()
    let u = at != null && at > 0.01 && at < 0.99 && k.every((q) => Math.abs(q.u - at) >= 0.02) ? at : null
    if (u == null) {
      // The middle of the widest gap between dots.
      let best = 0
      for (let i = 1; i < k.length - 1; i++) if (k[i + 1].u - k[i].u > k[best + 1].u - k[best].u) best = i
      u = (k[best].u + k[best + 1].u) / 2
    }
    k.push({ u, v: speedAt(k, u) })
    k.sort((x, y) => x.u - y.u)
    setKnots(k)
    setPicked(k.findIndex((q) => q.u === u))
  }

  function deletePoint () {
    if (picked == null || picked === 0 || picked === shown.length - 1) return
    setKnots(shown.filter((_, i) => i !== picked))
    setPicked(null)
  }

  const canDelete = curved && picked != null && picked > 0 && picked < shown.length - 1
  const length = <>Plays for <strong>{formatClock(lengthOf(piece), true)}</strong>{knots ? <> (filmed {formatClock(footage, true)})</> : null}</>
  return (
    <div className="ed__panel ed__panel--text ed__panel--speed">
      <div className="ed__textrow">
        <span className="ed__panel-label ed__nogrow">Speed</span>
        <Choice on={!curved} onClick={() => curved && onChange({ curve: undefined, speedEnd: undefined, speed: a === 1 ? undefined : a })} title="One speed for the whole piece">Steady</Choice>
        <Choice
          on={curved}
          onClick={() => !curved && setKnots([0, 0.25, 0.5, 0.75, 1].map((u) => ({ u, v: a })))}
          title="Dots along the piece, each at its own speed; the speed glides from one to the next"
        >
          Curve
        </Choice>
        {curved ? (
          <>
            <span className="ed__panel-sep" />
            <button className="ed__ghost" onClick={addPoint} title="Adds a dot where the playhead is (or double-click the graph)">+ Add dot</button>
            <button className="ed__ghost" onClick={deletePoint} disabled={!canDelete} title={canDelete ? 'Removes the chosen dot' : 'Click a dot between the two ends first'}>− Delete dot</button>
            <Choice on={Boolean(piece.ease)} onClick={() => onChange({ ease: piece.ease ? undefined : true })} title="The speed eases in and out of each dot instead of turning a sharp corner, for a more natural slow motion">Smooth</Choice>
            <span className="ed__panel-hint ed__grow">{length}</span>
          </>
        ) : (
          <>
            <SpeedDial value={a} onChange={(v) => onChange({ speed: v === 1 ? undefined : v }, key)} />
            <span className="ed__panel-hint ed__grow">{length}</span>
          </>
        )}
        {changed
          ? <button className="ed__ghost" onClick={() => { setPicked(null); onChange({ speed: undefined, speedEnd: undefined, curve: undefined, pitch: undefined, tone: undefined, smooth: undefined }) }} title="Back to the speed and voice it was filmed with">Reset</button>
          : null}
        <button className="ed__go" onClick={onClose}>Done</button>
      </div>
      {curved ? (
        <div className="curvebox">
          <CurveGraph
            knots={shown}
            line={line}
            at={at}
            picked={picked}
            onPick={setPicked}
            onDelete={deletePoint}
            whenOf={(u) => timeTo(footage, knots || shown, u)}
            onChange={(k, drag) => setKnots(k, key + ':drag' + drag)}
            onSeek={onSeekTo}
            onAdd={(u) => {
              const k = [...shown, { u, v: speedAt(shown, u) }].sort((x, y) => x.u - y.u)
              setKnots(k)
              setPicked(k.findIndex((q) => q.u === u))
            }}
          />
          <div className="curvebox__presets" aria-label="Ready-made curves">
            {CURVES.map((c) => (
              <button key={c.id} className="curvebox__preset" onClick={() => { setPicked(null); setKnots(c.knots) }} title={c.name + ': start from this, then drag the dots'}>
                <CurveIcon knots={c.knots} />
                <span>{c.name}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {curved ? (
        <div className="ed__textrow">
          <form
            className="curvefit"
            onSubmit={(e) => {
              e.preventDefault()
              const want = parseClock(fitText)
              if (!(want > 0)) { setFitNote('Type a length, like 6 or 0:06.5'); return }
              const got = fitTo(want)
              setFitNote(Math.abs(got - want) > 0.05 ? `As close as the speeds allow: ${formatClock(got, true)} (0.1× to 10×)` : null)
            }}
          >
            <span className="ed__panel-hint ed__nogrow">Make it last</span>
            <input className="ed__field curvefit__in" value={fitText} onChange={(e) => { setFitText(e.target.value); setFitNote(null) }} placeholder={lengthOf(piece).toFixed(1)} aria-label="Length to fit the curve to, in seconds" onKeyDown={(e) => e.stopPropagation()} />
            <span className="ed__panel-hint ed__nogrow">s</span>
            <button className="ed__ghost" type="submit" title="Speeds the whole curve up or down evenly, keeping its shape, so the piece lasts this long; handy to land on a beat">Fit</button>
          </form>
          <button className="ed__ghost" onClick={() => { setPicked(null); setKnots(shown.map((q) => ({ u: 1 - q.u, v: q.v })).reverse()) }} title="The curve the other way round: what was slow at the start is slow at the end">Reverse</button>
          {fitNote ? <p className="ed__panel-hint">{fitNote}</p> : null}
        </div>
      ) : null}
      <div className="ed__textrow">
        <span className="ed__panel-label ed__nogrow">Voice</span>
        <PitchDial value={piece.tone || 0} onChange={(t) => onChange({ tone: t || undefined }, key + ':tone')} />
        <Choice
          on={piece.pitch === 'shift'}
          onClick={() => onChange({ pitch: piece.pitch === 'shift' ? undefined : 'shift' })}
          title="Faster sounds higher and slower sounds deeper, like a chipmunk; on top of the dial"
        >
          Follow the speed
        </Choice>
        {slow ? (
          <Choice
            on={Boolean(piece.smooth)}
            onClick={() => onChange({ smooth: piece.smooth ? undefined : true })}
            title="Makes up in-between frames on export so slow parts glide instead of stutter. Exporting takes much longer, and the preview does not show it."
          >
            Smooth slow motion
          </Choice>
        ) : null}
        <span className="ed__grow" />
        {count > 1 ? <button className="ed__ghost" onClick={onAll} title="Copies this speed and voice to every clip piece">Use on every piece</button> : null}
      </div>
    </div>
  )
}

/**
 * A dial: a knob turned by dragging (up or right turns it up), scrolling or
 * the arrow keys; double-click puts it back to the middle. `pos` is where it
 * points, -1 (fully left) to 1 (fully right), 0 at the top; `onTurn` gets how
 * far a drag has gone (in the same units) from where it started.
 */
function Dial ({ pos, label, words, on, low, onTurn, onStep, onReset, title }) {
  const drag = useRef(null)
  const angle = Math.min(Math.max(pos, -1), 1) * 135
  return (
    <span className="dial">
      <svg
        className="dial__knob"
        width="34"
        height="34"
        viewBox="-17 -17 34 34"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuetext={words}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, pos } }}
        onPointerMove={(e) => {
          const d = drag.current
          if (!d) return
          onTurn(d.pos + ((e.clientX - d.x) - (e.clientY - d.y)) / 120)
        }}
        onPointerUp={() => { drag.current = null }}
        onPointerCancel={() => { drag.current = null }}
        onDoubleClick={onReset}
        onWheel={(e) => { e.preventDefault(); onStep(e.deltaY < 0 ? 1 : -1) }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); onStep(1) }
          if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); onStep(-1) }
          if (e.key === '0') { e.stopPropagation(); onReset() }
        }}
      >
        <title>{title}</title>
        <path className="dial__track" d={arc(-135, 135)} />
        {Math.abs(angle) > 0.5 ? <path className={'dial__fill' + (low ? ' is-low' : '')} d={angle > 0 ? arc(0, angle) : arc(angle, 0)} /> : null}
        <circle className="dial__body" r="10" />
        <line className="dial__mark" x1="0" y1="0" x2={Math.sin((angle * Math.PI) / 180) * 8} y2={-Math.cos((angle * Math.PI) / 180) * 8} />
      </svg>
      <span className={'dial__value' + (on ? ' is-on' : '')}>{words}</span>
    </span>
  )
}

/** What the voice dial says: natural, or how far higher or deeper. */
const toneWords = (t) => (!t ? 'Natural' : `${t > 0 ? '+' : '−'}${Math.abs(t)} ${t > 0 ? 'higher' : 'deeper'}`)

/** The Voice pitch dial: a full octave (12 steps) deeper to the left, higher to the right. */
function PitchDial ({ value, onChange }) {
  const set = (v) => onChange(Math.min(Math.max(Math.round(v * 2) / 2, -12), 12))
  return (
    <Dial
      label="Voice pitch"
      pos={value / 12}
      words={toneWords(value)}
      on={Boolean(value)}
      low={value < 0}
      onTurn={(pos) => set(pos * 12)}
      onStep={(dir) => set(value + dir * 0.5)}
      onReset={() => onChange(0)}
      title="Drag up for a higher voice, down for deeper. Double-click for natural."
    />
  )
}

// Speeds the speed dial clicks through with the arrow keys and the wheel.
const SPEED_STEPS = [0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.75, 0.9, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]

/** What the speed dial says. */
const speedWords = (v) => (v === 1 ? '1× Normal' : `${showSpeed(v)} ${v > 1 ? 'faster' : 'slower'}`)

/**
 * The speed dial: normal at the top, up to 10x to the right, down to 0.1x to
 * the left, on the same even (log) scale as the graph, so 0.5x and 2x sit the
 * same distance either side. Close to normal it snaps to normal.
 */
function SpeedDial ({ value, onChange }) {
  const fromPos = (pos) => {
    const v = 10 ** Math.min(Math.max(pos, -1), 1)
    if (Math.abs(Math.log10(v)) < 0.03) return 1
    return Number(v.toFixed(v < 1 ? 2 : 1))
  }
  const step = (dir) => {
    const i = SPEED_STEPS.findIndex((x) => x >= value - 1e-6)
    const at = i < 0 ? SPEED_STEPS.length - 1 : i
    const next = dir > 0 ? SPEED_STEPS.find((x) => x > value + 1e-6) : [...SPEED_STEPS].reverse().find((x) => x < value - 1e-6)
    onChange(next ?? SPEED_STEPS[at])
  }
  return (
    <Dial
      label="Speed"
      pos={Math.log10(value)}
      words={speedWords(value)}
      on={value !== 1}
      low={value < 1}
      onTurn={(pos) => onChange(fromPos(pos))}
      onStep={step}
      onReset={() => onChange(1)}
      title="Drag up to speed up, down to slow down. Double-click for normal speed."
    />
  )
}

/** An arc around the dial from one angle to another (degrees, 0 at the top). */
function arc (from, to) {
  const r = 14
  const pt = (deg) => [Math.sin((deg * Math.PI) / 180) * r, -Math.cos((deg * Math.PI) / 180) * r]
  const [x0, y0] = pt(from)
  const [x1, y1] = pt(to)
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`
}

/** A tiny picture of a ready-made curve. */
function CurveIcon ({ knots }) {
  const W = 40
  const H = 22
  const y = (v) => 2 + (1 - (Math.log10(v) + 1) / 2) * (H - 4)
  const pts = []
  for (let i = 0; i <= 24; i++) {
    const u = i / 24
    pts.push(`${(2 + u * (W - 4)).toFixed(1)},${y(speedAt(knots, u)).toFixed(1)}`)
  }
  return (
    <svg className="curvebox__icon" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <line x1="2" x2={W - 2} y1={y(1)} y2={y(1)} />
      <polyline points={pts.join(' ')} />
    </svg>
  )
}

// The graph's speed axis is a log scale, like the slider: normal in the
// middle, 10x at the top, 0.1x at the bottom. Close to 1x a dot snaps to 1x.
const GRAPH_H = 128
const GRAPH_PAD = 14
const GRAPH_LEFT = 42 // room for the speed labels
const yOf = (v, h) => GRAPH_PAD + (1 - (Math.log10(v) + 1) / 2) * (h - GRAPH_PAD * 2)
const vOf = (y, h) => {
  const v = 10 ** ((1 - (y - GRAPH_PAD) / (h - GRAPH_PAD * 2)) * 2 - 1)
  const c = Math.min(Math.max(v, SPEED_MIN), SPEED_MAX)
  return Math.abs(Math.log10(c)) < 0.025 ? 1 : c
}

/**
 * The curve: the piece from its start (left) to its end (right), the speed
 * from slower (bottom) to faster (top). Drag a dot up or down to change its
 * speed, sideways to move it; the two ends stay at the ends. Click the graph
 * to move the playhead there; double-click to add a dot.
 */
function CurveGraph ({ knots, line, at, picked, onPick, onChange, onSeek, onAdd, onDelete, whenOf }) {
  const box = useRef(null)
  const [w, setW] = useState(600)
  const [dragging, setDragging] = useState(false)
  const drag = useRef(null)
  const drags = useRef(0)
  useEffect(() => {
    const el = box.current
    if (!el) return undefined
    const ro = new ResizeObserver(() => setW(el.clientWidth || 600))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const h = GRAPH_H
  const x0 = GRAPH_LEFT
  const x1 = w - GRAPH_PAD
  const xOf = (u) => x0 + u * (x1 - x0)
  const uOf = (x) => Math.min(Math.max((x - x0) / (x1 - x0), 0), 1)

  // The line, drawn finely because even changes in speed bend on a log axis.
  const pts = []
  const through = line || knots
  if (line) for (const q of line) pts.push(`${xOf(q.u).toFixed(1)},${yOf(q.v, h).toFixed(1)}`)
  for (let i = 1; !line && i < through.length; i++) {
    const p = knots[i - 1]
    const q = knots[i]
    for (let s = 0; s <= 8; s++) {
      const u = p.u + ((q.u - p.u) * s) / 8
      pts.push(`${xOf(u).toFixed(1)},${yOf(p.v + ((q.v - p.v) * s) / 8, h).toFixed(1)}`)
    }
  }

  const local = (e) => {
    const r = box.current.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  function down (e, i) {
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    onPick(i)
    drags.current++
    drag.current = { i, n: drags.current }
    setDragging(true)
  }

  function move (e) {
    const d = drag.current
    if (!d) return
    const { x, y } = local(e)
    const k = knots.map((q) => ({ ...q }))
    const last = k.length - 1
    k[d.i].v = vOf(y, h)
    // The ends stay at the ends; a middle dot stays between its neighbours.
    if (d.i > 0 && d.i < last) k[d.i].u = Math.min(Math.max(uOf(x), k[d.i - 1].u + 0.01), k[d.i + 1].u - 0.01)
    onChange(k, d.n)
  }

  const up = () => { drag.current = null; setDragging(false) }
  const chosen = picked != null ? knots[picked] : null

  // Arrow keys nudge the chosen dot: up and down its speed, left and right
  // its moment; Delete removes it. The editor's own keys are kept out.
  function key (e) {
    if (picked == null || !knots[picked]) return
    const k = knots.map((q) => ({ ...q }))
    const q = k[picked]
    const last = k.length - 1
    const fine = e.shiftKey ? 1.01 : 1.05
    if (e.key === 'ArrowUp') q.v = Math.min(SPEED_MAX, q.v * fine)
    else if (e.key === 'ArrowDown') q.v = Math.max(SPEED_MIN, q.v / fine)
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && picked > 0 && picked < last) {
      const step = (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 0.002 : 0.01)
      q.u = Math.min(Math.max(q.u + step, k[picked - 1].u + 0.01), k[picked + 1].u - 0.01)
    } else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); if (onDelete) onDelete(); return } else return
    e.preventDefault()
    e.stopPropagation()
    if (Math.abs(Math.log10(q.v)) < 0.012) q.v = 1
    onChange(k, 'keys')
  }

  return (
    <div className="curve" ref={box}>
      <svg
        width={w}
        height={h}
        tabIndex={0}
        onKeyDown={key}
        aria-label="Speed curve: click a dot, then the arrow keys nudge it"
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onPointerDown={(e) => { onPick(null); if (onSeek) onSeek(uOf(local(e).x)) }}
        onDoubleClick={(e) => {
          const u = uOf(local(e).x)
          if (u > 0.01 && u < 0.99 && knots.every((q) => Math.abs(q.u - u) >= 0.02)) onAdd(u)
        }}
      >
        {[10, 2, 1, 0.5, 0.1].map((v) => (
          <g key={v}>
            <line className={'curve__guide' + (v === 1 ? ' is-one' : v === 10 || v === 0.1 ? ' is-edge' : '')} x1={x0} x2={x1} y1={yOf(v, h)} y2={yOf(v, h)} />
            <text className="curve__label" x={x0 - 8} y={yOf(v, h) + 4}>{v}×</text>
          </g>
        ))}
        <text className="curve__word" x={x1 - 4} y={GRAPH_PAD + 12} textAnchor="end">Faster</text>
        <text className="curve__word" x={x0 + 40} y={yOf(1, h) - 5}>Normal</text>
        <text className="curve__word" x={x1 - 4} y={h - GRAPH_PAD - 4} textAnchor="end">Slower</text>
        <text className="curve__word" x={x0 + 4} y={h - 3}>start</text>
        {w > 520 ? <text className="curve__word" x={(x0 + x1) / 2} y={h - 3} textAnchor="middle">drag a dot up to speed up, down to slow down</text> : null}
        <polyline className="curve__line" points={pts.join(' ')} />
        {at != null && at >= 0 && at <= 1 ? <line className="curve__head" x1={xOf(at)} x2={xOf(at)} y1={4} y2={h - 4} /> : null}
        {knots.map((q, i) => (
          <circle
            key={i}
            className={'curve__point' + (picked === i ? ' is-picked' : '')}
            cx={xOf(q.u)}
            cy={yOf(q.v, h)}
            r={picked === i ? 8 : 7}
            onPointerDown={(e) => down(e, i)}
          />
        ))}
        {chosen ? (
          // The chosen dot's speed, beside it, above or below so it stays in view.
          <text
            className={'curve__speed' + (dragging ? ' is-live' : '')}
            x={Math.min(Math.max(xOf(chosen.u), x0 + 20), x1 - 20)}
            y={yOf(chosen.v, h) < 30 ? yOf(chosen.v, h) + 24 : yOf(chosen.v, h) - 14}
            textAnchor="middle"
          >
            {showSpeed(chosen.v)}{whenOf ? ` · ${whenOf(chosen.u).toFixed(1)} s` : ''}
          </text>
        ) : null}
      </svg>
    </div>
  )
}

/**
 * The Look tool: the picture darker or brighter, moody (less colour, more
 * contrast), and its edges shaded (a vignette) to draw the eye to the middle,
 * whose centre is dragged on the picture. Ready-made looks to start from.
 */
export function LookPanel ({ grade, onChange, onClose }) {
  const g = { ...PLAIN_GRADE, ...(grade || {}) }
  const set = (patch, key) => onChange({ ...g, ...patch }, key)
  const same = (x) => ['bright', 'mood', 'vignette'].every((k) => Math.abs((x[k] || 0) - g[k]) < 0.001)
  const slider = (label, k, min, ends, hint) => (
    <label className="ed__panel-hint ed__vol ed__nogrow" title={hint}>
      <span className="look__end">{ends[0]}</span>
      <input type="range" min={min * 100} max="100" step="5" value={Math.round(g[k] * 100)} onChange={(e) => set({ [k]: Number(e.target.value) / 100 }, 'look:' + k)} aria-label={label} />
      <span className="look__end">{ends[1]}</span>
    </label>
  )
  return (
    <div className="ed__panel ed__panel--text">
      <div className="ed__textrow">
        <span className="ed__panel-label ed__nogrow">Look</span>
        {GRADES.map((x) => (
          <Choice key={x.id} on={same(x.grade)} onClick={() => set({ ...x.grade, vx: g.vx, vy: g.vy })}>{x.name}</Choice>
        ))}
        <span className="ed__grow" />
        <button className="ed__go" onClick={onClose}>Done</button>
      </div>
      <div className="ed__textrow">
        {slider('Darker or brighter', 'bright', -1, ['Darker', 'Brighter'], 'Darker to the left, brighter to the right; the middle is as filmed')}
        <span className="ed__panel-sep" />
        {slider('Moody', 'mood', 0, ['As filmed', 'Moody'], 'Less colour and more contrast, for the dark, moody look')}
        <span className="ed__panel-sep" />
        {slider('Vignette', 'vignette', 0, ['Edges', 'Shaded'], 'Shades the four edges so the eye goes to the middle')}
      </div>
      <div className="ed__textrow">
        <span className="ed__panel-hint ed__grow">
          {g.vignette ? 'Drag the ring on the picture to move where the light is, onto the player.' : 'Texts and captions are never darkened.'} The export looks the same.
        </span>
      </div>
    </div>
  )
}

/**
 * An overlay: how it sits (cover the frame, picture in picture, logo), its
 * size and corners, its sound, and how long it shows.
 */
export function LayerPanel ({ layer, total, onChange, onDelete, onClose }) {
  const set = (patch, key) => onChange(patch, key)
  const styleOf = (style) => {
    const s = LAYER_STYLES[style]
    return { style, x: s.x, y: s.y, w: s.w, round: s.round }
  }
  return (
    <div className="ed__panel ed__panel--text">
      <div className="ed__textrow">
        <span className="ed__panel-label ed__nogrow">Overlay</span>
        <span className="ed__panel-hint ed__grow" title={layer.name}>{layer.image ? 'Picture' : 'Clip'}: {layer.name}</span>
      </div>
      <div className="ed__textrow">
        {Object.entries(LAYER_STYLES).map(([k, s]) => (
          <Choice key={k} on={layer.style === k} onClick={() => set(styleOf(k))}>{s.label}</Choice>
        ))}
      </div>
      {layer.style === 'split' ? (
        <div className="ed__textrow">
          <Choice on={(layer.y ?? 0.75) < 0.5} onClick={() => set({ y: 0.25 })}>Top half</Choice>
          <Choice on={(layer.y ?? 0.75) >= 0.5} onClick={() => set({ y: 0.75 })}>Bottom half</Choice>
          <p className="ed__panel-hint">The video shows in the other half; move it there with Frame, Canvas (drag the picture).</p>
        </div>
      ) : layer.style !== 'cover' ? (
        <div className="ed__textrow">
          <label className="ed__panel-hint ed__vol ed__nogrow">
            Size
            <input type="range" min="8" max="100" step="1" value={Math.round((layer.w || 0.3) * 100)} onChange={(e) => set({ w: Number(e.target.value) / 100 }, 'layer:w')} aria-label="Overlay size" />
          </label>
          <label className="ed__panel-hint ed__vol ed__nogrow">
            Corners
            <input type="range" min="0" max="50" step="1" value={Math.round((layer.round || 0) * 100)} onChange={(e) => set({ round: Number(e.target.value) / 100 }, 'layer:round')} aria-label="Rounded corners" />
          </label>
          <p className="ed__panel-hint">Drag it on the picture to move it.</p>
        </div>
      ) : (
        <p className="ed__panel-hint">Covers the whole picture while it shows; the sound underneath carries on, so a jump in the picture is hidden.</p>
      )}
      {!layer.image ? (
        <div className="ed__textrow">
          <label className="ed__panel-hint ed__vol ed__nogrow" title="The overlay clip's own sound; off by default so the voice underneath is heard">
            Its sound
            <input type="range" min="0" max="100" step="5" value={Math.round((layer.volume || 0) * 100)} onChange={(e) => set({ volume: Number(e.target.value) / 100 }, 'layer:vol')} aria-label="Overlay sound" />
            <span className="ed__vol-n">{layer.volume ? Math.round(layer.volume * 100) + '%' : 'Off'}</span>
          </label>
        </div>
      ) : null}
      <div className="ed__textrow">
        <span className="ed__panel-hint">Shows {formatClock(layer.start, true)} to {formatClock(layer.end, true)}; drag its bar's ends on the timeline to change.</span>
        <button className="ed__ghost" onClick={() => set({ start: 0, end: total })}>Whole video</button>
      </div>
      <div className="ed__textrow">
        <button className="ed__ghost ed__ghost--bad" onClick={onDelete}>Remove</button>
        <span className="ed__grow" />
        <button className="ed__go" onClick={onClose}>Done</button>
      </div>
    </div>
  )
}

const BRUSH_MIN = 0.01
const BRUSH_MAX = 0.12

function BrushSize ({ value, onChange }) {
  return (
    <label className="ed__panel-hint ed__vol ed__nogrow">
      Pencil size
      <input
        type="range"
        min={BRUSH_MIN * 1000}
        max={BRUSH_MAX * 1000}
        step="5"
        value={Math.round(value * 1000)}
        onChange={(e) => onChange(Number(e.target.value) / 1000)}
        aria-label="Pencil size"
      />
    </label>
  )
}

/**
 * Blurring part of the picture. With nothing chosen it is the drawing tool:
 * paint over what to hide, or drag a box or an oval. With a blur chosen it
 * sets how strong it is, when it shows, and the spots it glides between
 * when the thing it hides moves.
 */
export function BlurPanel ({ blur, draw, onDraw, total, t, onChange, onMark, onUnmark, onGo, onDelete, onDuplicate, onClose }) {
  if (!blur) {
    return (
      <div className="ed__panel ed__panel--text">
        <div className="ed__textrow">
          <span className="ed__panel-label ed__nogrow">Blur</span>
          {Object.entries(BLUR_SHAPES).map(([k, label]) => (
            <Choice key={k} on={draw.shape === k} onClick={() => onDraw({ shape: k })}>{label}</Choice>
          ))}
          {draw.shape === 'pencil' ? <BrushSize value={draw.size} onChange={(size) => onDraw({ size })} /> : null}
          <span className="ed__grow" />
          <button className="ed__go" onClick={onClose}>Cancel</button>
        </div>
        <p className="ed__panel-hint">
          {draw.shape === 'pencil'
            ? 'Paint over what you want hidden on the picture. Let go and it is blurred from here to the end; drag its ends on the timeline to change that.'
            : 'Drag a ' + (draw.shape === 'oval' ? 'circle' : 'box') + ' over what you want hidden on the picture.'}
        </p>
      </div>
    )
  }
  const moving = Boolean(blur.moving)
  const inside = t >= blur.start - 1e-6 && t < blur.end
  return (
    <div className="ed__panel ed__panel--text">
      <div className="ed__textrow">
        <span className="ed__panel-label ed__nogrow">Blur</span>
        <label className="ed__panel-hint ed__vol ed__nogrow">
          Strength
          <input
            type="range"
            min="0"
            max="100"
            step="1"
            value={Math.round((blur.strength ?? 0.5) * 100)}
            onChange={(e) => onChange({ strength: Number(e.target.value) / 100 }, 'blur-strength:' + blur.id)}
            aria-label="Blur strength"
          />
        </label>
        {blur.shape === 'pencil' ? (
          <>
            <Choice on={draw.more} onClick={() => onDraw({ more: !draw.more })} title="Paint over more of the picture to hide it too">Paint more</Choice>
            {draw.more ? <BrushSize value={draw.size} onChange={(size) => onDraw({ size })} /> : null}
          </>
        ) : (
          ['box', 'oval'].map((k) => <Choice key={k} on={blur.shape === k} onClick={() => onChange({ shape: k })}>{BLUR_SHAPES[k]}</Choice>)
        )}
        <span className="ed__grow" />
        <button className="ed__ghost" onClick={onDuplicate}>Duplicate</button>
        <button className="ed__ghost" onClick={onDelete}>Delete</button>
        <button className="ed__go" onClick={onClose}>Done</button>
      </div>
      <div className="ed__textrow">
        <TimeBox label="Shows from" value={blur.start} onCommit={(v) => onChange({ start: Math.min(Math.max(v, 0), blur.end - 0.2) })} />
        <span className="ed__panel-hint ed__nogrow">to</span>
        <TimeBox label="Shows until" value={blur.end} onCommit={(v) => onChange({ end: Math.max(Math.min(v, total), blur.start + 0.2) })} />
        <span className="ed__panel-sep" />
        <span className="ed__panel-label ed__nogrow">{moving ? 'Glides between' : 'Stays in place'}</span>
        {moving ? blur.spots.map((s, i) => (
          <span key={i} className="chip chip--spot">
            <button className="chip__go" onClick={() => onGo(blur.start + s.t)} title="Go to this spot">{formatClock(blur.start + s.t, true)}</button>
            <button className="chip__x" onClick={() => onUnmark(i)} aria-label={'Remove the spot at ' + formatClock(blur.start + s.t, true)}>×</button>
          </span>
        )) : null}
        <button className="ed__ghost" onClick={onMark} disabled={!inside} title={inside ? 'Mark where the blur is at this moment' : 'Move the playhead over the blur first'}>+ Mark a spot here</button>
      </div>
      <p className="ed__panel-hint">
        {!inside
          ? 'The playhead is outside this blur; move it over the blur to see and move it.'
          : moving
            ? 'Play to where the thing has moved, pause, and drag the blur onto it: a spot is marked there and the blur glides between spots.'
            : 'Drag the blur on the picture to move it, or a corner to size it. If the thing moves, mark a spot here, then play on and drag the blur to follow it.'}
      </p>
    </div>
  )
}
