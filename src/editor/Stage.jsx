import { useEffect, useRef, useState } from 'react'

import { ASPECTS } from './frame.js'
import { drawText, layoutText } from './text.js'
import { blurRadius, isBlur, maskRect, maskUrl, spotAt } from './blur.js'
import { cssFilter, cssVignette } from './grade.js'
import { placeOf } from './frame.js'
import LayerStack from './LayerStack.jsx'
import { isLayer } from './layers.js'
import { videoUrl } from '../api.js'

export { ASPECTS }
const MIN_CROP = 0.06

const contain = (aspect, box) => {
  if (!box.w || !box.h) return { w: 0, h: 0 }
  return box.w / box.h > aspect ? { w: box.h * aspect, h: box.h } : { w: box.w, h: box.w / aspect }
}

/**
 * How a layer looks part way (m, 0 to 1) through a transition, as near as CSS
 * gets to what the export draws. `side` is 'out' or 'in'.
 */
function effect (type, m, side) {
  const out = side === 'out'
  switch (type) {
    case 'black': return { opacity: out ? Math.max(0, 1 - 2 * m) : Math.max(0, 2 * m - 1) }
    case 'white': return { opacity: out ? (m < 0.5 ? 1 : 0) : (m >= 0.5 ? 1 : 0) }
    case 'slide': return { transform: `translateX(${out ? -m * 100 : (1 - m) * 100}%)` }
    case 'wipe': return out ? {} : { clipPath: `inset(0 0 0 ${(1 - m) * 100}%)` }
    case 'zoom': return out ? { transform: `scale(${1 + m * 0.6})`, opacity: 1 - m } : { opacity: m }
    case 'circle': return out ? {} : { clipPath: `circle(${m * 75}% at 50% 50%)` }
    case 'blur': return out ? { filter: `blur(${m * 12}px)`, opacity: 1 - m } : { filter: `blur(${(1 - m) * 12}px)`, opacity: m }
    default: return out ? {} : { opacity: m }
  }
}

/**
 * The picture as the export will frame it.
 *
 * The frame has the canvas shape. Each picture source sits in its own layer:
 * the main clip in a window the shape of its crop, sized up and slid so only
 * the crop shows; another clip, or a still, fitted inside the frame. Around
 * them is either black or a blurred copy of what is showing, drawn into a
 * tiny canvas that the browser stretches and blurs, which costs next to
 * nothing per frame. During a transition two layers show at once, blended.
 *
 * In crop mode the whole uncropped frame shows, with the crop box over it.
 */
export default function Stage ({ info, clips, mainId, look, cropping, cropRatio, onCrop, pb, onClick, loading, texts, selectedTextId, onSelectText, onMoveText, blurTool, onDrawBlur, onMoveBlur, onVignette, onPlace, onMoveLayer, previewMuted, zoom = 1, safeArea }) {
  const boxRef = useRef(null)
  const bgRef = useRef(null)
  const dragRef = useRef(null)
  const [box, setBox] = useState({ w: 0, h: 0 })

  useEffect(() => {
    const el = boxRef.current
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const W0 = info?.width || 16
  const H0 = info?.height || 9
  const crop = cropping ? null : look.crop
  const vw = W0 * (crop ? crop.w : 1)
  const vh = H0 * (crop ? crop.h : 1)
  const canvasAspect = !cropping && ASPECTS[look.canvas]
  const aspect = canvasAspect || vw / vh
  const frame = contain(aspect, box)
  const picture = look.background === 'image' && look.bgImage ? look.bgImage : null
  const blur = look.background !== 'black' && !picture

  /** Where a source sits in the frame, and how its video is placed inside. */
  function placeFor (srcId) {
    if (!srcId || srcId === mainId) {
      const win = contain(vw / vh, frame)
      const s = vw ? win.w / vw : 0
      return {
        rect: win,
        inner: { width: W0 * s, height: H0 * s, left: -(crop ? crop.x : 0) * W0 * s, top: -(crop ? crop.y : 0) * H0 * s },
        crop
      }
    }
    const ci = clips?.[srcId]
    const rect = contain(ci && ci.width ? ci.width / ci.height : 16 / 9, frame)
    return { rect, inner: { width: rect.w, height: rect.h, left: 0, top: 0 }, crop: null }
  }

  /** Visibility and transition styling for one layer. */
  function layerLook (name) {
    const mx = pb.mix
    if (!mx) return name === pb.layer ? { opacity: 1, zIndex: 2 } : { opacity: 0, zIndex: 1 }
    if (name === mx.outLayer) return { opacity: 1, zIndex: 2, ...effect(mx.type, mx.m, 'out') }
    if (name === mx.inLayer) return { opacity: 1, zIndex: 3, ...effect(mx.type, mx.m, 'in') }
    return { opacity: 0, zIndex: 1 }
  }

  // Canvas Size and Position: the video bigger or smaller, and moved.
  const fit = cropping ? null : placeOf(look)
  const boxStyle = (rect, still) => (fit && !still ? {
    width: rect.w * fit.s,
    height: rect.h * fit.s,
    left: fit.x * frame.w - (rect.w * fit.s) / 2,
    top: fit.y * frame.h - (rect.h * fit.s) / 2
  } : {
    width: rect.w,
    height: rect.h,
    left: (frame.w - rect.w) / 2,
    top: (frame.h - rect.h) / 2
  })

  // The blurred fill copies whichever video is most on screen.
  const onScreen = pb.mix ? (pb.mix.m >= 0.5 ? pb.mix.inLayer : pb.mix.outLayer) : pb.layer
  const bgVideo = onScreen[0] === 'v' ? Number(onScreen[1]) : null
  const bgStill = onScreen === 'still2' ? pb.still2 : onScreen === 'still' ? pb.still : null
  const bgCrop = bgVideo !== null ? placeFor(pb.srcs[bgVideo]).crop : null
  useEffect(() => {
    if (!blur || bgVideo === null) return
    const c = bgRef.current
    if (!c) return
    const ctx = c.getContext('2d')
    c.width = 48
    c.height = Math.max(8, Math.round(48 / aspect))
    let raf = 0
    function draw () {
      const v = (bgVideo === 0 ? pb.aRef : pb.bRef).current
      if (v && v.readyState >= 2 && v.videoWidth) {
        const k0 = bgCrop
        const sx = (k0 ? k0.x : 0) * v.videoWidth
        const sy = (k0 ? k0.y : 0) * v.videoHeight
        const sw = (k0 ? k0.w : 1) * v.videoWidth
        const sh = (k0 ? k0.h : 1) * v.videoHeight
        const k = Math.max(c.width / sw, c.height / sh)
        ctx.drawImage(v, sx, sy, sw, sh, (c.width - sw * k) / 2, (c.height - sh * k) / 2, sw * k, sh * k)
      }
      raf = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(raf)
  }, [blur, bgVideo, aspect, bgCrop?.x, bgCrop?.y, bgCrop?.w, bgCrop?.h, pb.aRef, pb.bRef])

  /* ------------------------------------------------------ the crop box */

  const c = look.crop || { x: 0, y: 0, w: 1, h: 1 }
  // Width over height of the box in frame fractions, for a locked shape.
  const rn = cropRatio ? (cropRatio * H0) / W0 : null

  function startDrag (e, mode) {
    e.stopPropagation()
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { mode, x0: e.clientX, y0: e.clientY, c0: c }
  }

  function moveDrag (e) {
    const d = dragRef.current
    if (!d || !frame.w) return
    const dx = (e.clientX - d.x0) / frame.w
    const dy = (e.clientY - d.y0) / frame.h
    const c0 = d.c0
    const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi)
    let next
    if (d.mode === 'move') {
      next = { ...c0, x: clamp(c0.x + dx, 0, 1 - c0.w), y: clamp(c0.y + dy, 0, 1 - c0.h) }
    } else if (d.mode.length === 2) {
      // A corner: the opposite corner stays put.
      const sx = d.mode.includes('e') ? 1 : -1
      const sy = d.mode.includes('s') ? 1 : -1
      const ax = sx > 0 ? c0.x : c0.x + c0.w
      const ay = sy > 0 ? c0.y : c0.y + c0.h
      const maxW = sx > 0 ? 1 - ax : ax
      const maxH = sy > 0 ? 1 - ay : ay
      let w = clamp(c0.w + sx * dx, MIN_CROP, maxW)
      let h = rn ? w / rn : clamp(c0.h + sy * dy, MIN_CROP, maxH)
      if (rn && h > maxH) { h = maxH; w = h * rn }
      if (rn && h < MIN_CROP) { h = MIN_CROP; w = h * rn }
      next = { x: sx > 0 ? ax : ax - w, y: sy > 0 ? ay : ay - h, w, h }
    } else {
      next = { ...c0 }
      if (d.mode === 'n') { next.y = clamp(c0.y + dy, 0, c0.y + c0.h - MIN_CROP); next.h = c0.y + c0.h - next.y }
      if (d.mode === 's') next.h = clamp(c0.h + dy, MIN_CROP, 1 - c0.y)
      if (d.mode === 'w') { next.x = clamp(c0.x + dx, 0, c0.x + c0.w - MIN_CROP); next.w = c0.x + c0.w - next.x }
      if (d.mode === 'e') next.w = clamp(c0.w + dx, MIN_CROP, 1 - c0.x)
    }
    onCrop(next, 'move')
  }

  function endDrag () {
    if (!dragRef.current) return
    dragRef.current = null
    onCrop(null, 'end')
  }

  const handles = rn ? ['nw', 'ne', 'sw', 'se'] : ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
  const whiteFlash = pb.mix && pb.mix.type === 'white' ? 1 - Math.abs(2 * pb.mix.m - 1) : 0

  return (
    <div className="ed__stage" ref={boxRef} onClick={cropping ? undefined : onClick}>
      <div className="ed__frame" style={{ width: frame.w, height: frame.h }} data-layer={pb.layer} data-mix={pb.mix ? pb.mix.type + ':' + pb.mix.m.toFixed(2) : ''}>
        {/* The picture, with the Look tool's tone on it; blurs and texts go on top. */}
        <div className="ed__picture" style={{ filter: cropping ? '' : cssFilter(look.grade) }}>
        {picture && !cropping ? <img className="ed__bg ed__bg--pic" src={videoUrl(picture)} alt="" /> : null}
        {blur && bgVideo !== null ? <canvas ref={bgRef} className="ed__bg" /> : null}
        {blur && bgStill ? <img className="ed__bg ed__bg--img" src={videoUrl(bgStill)} alt="" /> : null}
        {[pb.aRef, pb.bRef].map((ref, k) => {
          const place = placeFor(pb.srcs[k])
          return (
            <div key={k} className="ed__layer" style={{ ...boxStyle(place.rect), ...layerLook('v' + k) }}>
              <video ref={ref} className="ed__video" style={{ ...(fit ? { width: place.inner.width * fit.s, height: place.inner.height * fit.s, left: place.inner.left * fit.s, top: place.inner.top * fit.s } : place.inner), ...(zoom > 1 && pb.layer === 'v' + k ? { transform: `scale(${zoom})` } : {}) }} preload="auto" playsInline muted />
            </div>
          )
        })}
        {pb.still ? (
          <div className="ed__layer" style={{ ...boxStyle(frame, true), left: 0, top: 0, ...layerLook('still') }}>
            <img className="ed__still" src={videoUrl(pb.still)} alt="" />
          </div>
        ) : null}
        {pb.still2 ? (
          <div className="ed__layer" style={{ ...boxStyle(frame, true), left: 0, top: 0, ...layerLook('still2') }}>
            <img className="ed__still" src={videoUrl(pb.still2)} alt="" />
          </div>
        ) : null}
        {whiteFlash > 0 ? <div className="ed__flash" style={{ opacity: whiteFlash }} /> : null}
        </div>
        {!cropping && cssVignette(look.grade) ? <div className="ed__vignette" style={{ background: cssVignette(look.grade) }} /> : null}
        {safeArea && !cropping ? <div className="ed__safe" title="Phone apps cover the parts outside this with their buttons and captions" /> : null}
        {!cropping ? <LayerStack texts={texts} t={pb.t} playing={pb.playing} width={frame.w} height={frame.h} muted={previewMuted} selectedId={selectedTextId} onMove={onMoveLayer} /> : null}
        {!cropping && onPlace ? <PlaceDrag place={placeOf(look) || { s: 1, x: 0.5, y: 0.5 }} onMove={onPlace} /> : null}
        {!cropping && onVignette && look.grade && look.grade.vignette ? (
          <VignetteSpot grade={look.grade} onMove={onVignette} />
        ) : null}
        {!cropping ? (texts || []).filter((x) => isBlur(x) && pb.t >= x.start - 1e-6 && pb.t < x.end).map((b) => {
          // The browser's own backdrop blur, cut to the drawn shape by a mask
          // stretched over wherever the area is at this moment.
          const r = maskRect(spotAt(b, pb.t))
          const url = `url(${maskUrl(b)})`
          const px = (blurRadius(b.strength) * frame.h).toFixed(1) + 'px'
          return (
            <div
              key={b.id}
              className="ed__blur"
              style={{
                left: r.x * 100 + '%', top: r.y * 100 + '%', width: r.w * 100 + '%', height: r.h * 100 + '%',
                backdropFilter: `blur(${px})`,
                WebkitBackdropFilter: `blur(${px})`,
                maskImage: url, WebkitMaskImage: url, maskSize: '100% 100%', WebkitMaskSize: '100% 100%'
              }}
            />
          )
        }) : null}
        {!cropping && texts && texts.some((x) => !isBlur(x) && !isLayer(x)) ? (
          <TextLayer
            texts={texts.filter((x) => !isBlur(x) && !isLayer(x))}
            t={pb.t}
            width={frame.w}
            height={frame.h}
            selectedId={selectedTextId}
            onSelect={onSelectText}
            onMove={onMoveText}
          />
        ) : null}

        {!cropping && blurTool ? (
          <BlurTool tool={blurTool} t={pb.t} width={frame.w} height={frame.h} blur={(texts || []).find((x) => x.id === selectedTextId && isBlur(x))} onDraw={onDrawBlur} onMove={onMoveBlur} />
        ) : null}
        {cropping ? (
          <div className="crop" onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}>
            <div
              className="crop__box"
              style={{ left: c.x * 100 + '%', top: c.y * 100 + '%', width: c.w * 100 + '%', height: c.h * 100 + '%' }}
              onPointerDown={(e) => startDrag(e, 'move')}
            >
              <span className="crop__grid" />
              {handles.map((h) => (
                <span key={h} className={'crop__h crop__h--' + h} onPointerDown={(e) => startDrag(e, h)} />
              ))}
            </div>
          </div>
        ) : null}
      </div>
      {loading ? <span className="ed__loading">Opening…</span> : null}
    </div>
  )
}

/** While Canvas is open, dragging the picture moves the video in the frame. */
function PlaceDrag ({ place, onMove }) {
  const drag = useRef(null)
  const at = (e) => {
    const d = drag.current
    const r = e.currentTarget.getBoundingClientRect()
    return { ...place, x: Math.min(Math.max(d.x + (e.clientX - d.cx) / r.width, 0), 1), y: Math.min(Math.max(d.y + (e.clientY - d.cy) / r.height, 0), 1) }
  }
  return (
    <div
      className="ed__placedrag"
      title="Drag to move the video in the frame"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: place.x, y: place.y, cx: e.clientX, cy: e.clientY } }}
      onPointerMove={(e) => { if (drag.current) onMove(at(e), false) }}
      onPointerUp={(e) => { if (drag.current) { onMove(at(e), true); drag.current = null } }}
      onPointerCancel={() => { drag.current = null }}
    />
  )
}

/** The middle of the vignette, to drag onto where the action is. */
function VignetteSpot ({ grade, onMove }) {
  const drag = useRef(false)
  const at = (e) => {
    const r = e.currentTarget.parentElement.getBoundingClientRect()
    return { vx: Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1), vy: Math.min(Math.max((e.clientY - r.top) / r.height, 0), 1) }
  }
  return (
    <span
      className="ed__vspot"
      style={{ left: grade.vx * 100 + '%', top: grade.vy * 100 + '%' }}
      title="Drag to move where the light is"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = true }}
      onPointerMove={(e) => { if (drag.current) onMove(at(e), false) }}
      onPointerUp={(e) => { if (drag.current) { drag.current = false; onMove(at(e), true) } }}
      onPointerCancel={() => { drag.current = false }}
    />
  )
}

/**
 * The texts showing at the playhead, drawn with the same code the export uses.
 * Click a text to select it and drag it to move it; a click anywhere else
 * falls through to the picture, which plays and pauses.
 */
export function TextLayer ({ texts, t, width, height, selectedId, onSelect, onMove }) {
  const ref = useRef(null)
  const dragRef = useRef(null)
  const clickedRef = useRef(false)
  const shown = texts.filter((x) => t >= x.start - 1e-6 && t < x.end)

  useEffect(() => {
    const c = ref.current
    if (!c || !width || !height) return
    const dpr = window.devicePixelRatio || 1
    if (c.width !== Math.round(width * dpr)) c.width = Math.round(width * dpr)
    if (c.height !== Math.round(height * dpr)) c.height = Math.round(height * dpr)
    const ctx = c.getContext('2d')
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, width, height)
    for (const x of shown) {
      const L = drawText(ctx, x, width, height, t - x.start)
      if (x.id === selectedId) {
        ctx.save()
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)'
        ctx.setLineDash([5, 4])
        ctx.lineWidth = 1.5
        ctx.strokeRect(L.box.x0, L.box.y0, L.box.x1 - L.box.x0, L.box.y1 - L.box.y0)
        ctx.restore()
      }
    }
  })

  function hit (e) {
    const r = ref.current.getBoundingClientRect()
    const x = e.clientX - r.left
    const y = e.clientY - r.top
    const ctx = ref.current.getContext('2d')
    // Topmost first, the one drawn last.
    for (let i = shown.length - 1; i >= 0; i--) {
      const { box } = layoutText(ctx, shown[i], width, height)
      if (x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1) return { item: shown[i], x, y }
    }
    return null
  }

  return (
    <canvas
      ref={ref}
      className="ed__texts"
      style={{ width, height }}
      onPointerDown={(e) => {
        const h = hit(e)
        clickedRef.current = Boolean(h)
        if (!h) return
        e.stopPropagation()
        e.currentTarget.setPointerCapture(e.pointerId)
        onSelect(h.item.id)
        dragRef.current = { id: h.item.id, x0: e.clientX, y0: e.clientY, fx: h.item.x, fy: h.item.y, moved: false }
      }}
      onPointerMove={(e) => {
        const d = dragRef.current
        if (!d) {
          e.currentTarget.style.cursor = hit(e) ? 'move' : 'pointer'
          return
        }
        const dx = (e.clientX - d.x0) / width
        const dy = (e.clientY - d.y0) / height
        if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 3) return
        d.moved = true
        let x = Math.min(Math.max(d.fx + dx, 0), 1)
        const y = Math.min(Math.max(d.fy + dy, 0), 1)
        // Snaps to the middle, where most text belongs.
        if (Math.abs(x - 0.5) < 0.015) x = 0.5
        onMove(d.id, x, y, 'move')
      }}
      onPointerUp={() => {
        const d = dragRef.current
        dragRef.current = null
        if (d && d.moved) onMove(d.id, null, null, 'end')
      }}
      onClick={(e) => { if (clickedRef.current) e.stopPropagation() }}
    />
  )
}

const BLUR_HANDLES = ['nw', 'ne', 'sw', 'se']
const MIN_BLUR = 0.02

/**
 * Drawing and moving blurs on the picture. While drawing, a pencil paints
 * over what to hide (or a box or an oval is dragged out); the selected blur
 * shows its area with handles, to move it and size it at this moment.
 */
function BlurTool ({ tool, t, width, height, blur, onDraw, onMove }) {
  const padRef = useRef(null)
  const drawRef = useRef(null)
  const dragRef = useRef(null)
  const [live, setLive] = useState(null)
  const drawing = tool.mode === 'draw'
  const showing = blur && t >= blur.start - 1e-6 && t < blur.end

  const at = (e) => {
    const r = padRef.current.getBoundingClientRect()
    return [Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1), Math.min(Math.max((e.clientY - r.top) / r.height, 0), 1)]
  }

  // The stroke or box being drawn, shown as a light wash until let go.
  useEffect(() => {
    const c = drawRef.current
    if (!c || !width) return
    c.width = Math.round(width)
    c.height = Math.round(height)
    const ctx = c.getContext('2d')
    ctx.clearRect(0, 0, c.width, c.height)
    if (!live) return
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)'
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)'
    if (live.pts) {
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.lineWidth = live.r * 2 * height
      ctx.beginPath()
      live.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * width, y * height) : ctx.moveTo(x * width, y * height)))
      if (live.pts.length === 1) ctx.lineTo(live.pts[0][0] * width + 0.1, live.pts[0][1] * height)
      ctx.stroke()
    } else {
      const x = Math.min(live.a[0], live.b[0]) * width
      const y = Math.min(live.a[1], live.b[1]) * height
      const w = Math.abs(live.b[0] - live.a[0]) * width
      const h = Math.abs(live.b[1] - live.a[1]) * height
      ctx.beginPath()
      if (tool.shape === 'oval') ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2)
      else ctx.rect(x, y, w, h)
      ctx.fill()
    }
  }, [live, width, height, tool.shape])

  function startMove (e, mode) {
    e.stopPropagation()
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { mode, x0: e.clientX, y0: e.clientY, b0: spotAt(blur, t) }
  }
  function move (e) {
    const d = dragRef.current
    if (!d || !width) return
    const dx = (e.clientX - d.x0) / width
    const dy = (e.clientY - d.y0) / height
    const b0 = d.b0
    const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi)
    let next
    if (d.mode === 'move') {
      next = { x: clamp(b0.x + dx, -b0.w / 2, 1 - b0.w / 2), y: clamp(b0.y + dy, -b0.h / 2, 1 - b0.h / 2), w: b0.w, h: b0.h }
    } else {
      const sx = d.mode.includes('e') ? 1 : -1
      const sy = d.mode.includes('s') ? 1 : -1
      const ax = sx > 0 ? b0.x : b0.x + b0.w
      const ay = sy > 0 ? b0.y : b0.y + b0.h
      const w = Math.max(MIN_BLUR, b0.w + sx * dx)
      const h = Math.max(MIN_BLUR, b0.h + sy * dy)
      next = { x: sx > 0 ? ax : ax - w, y: sy > 0 ? ay : ay - h, w, h }
    }
    onMove(blur.id, next, 'move')
  }
  function endMove () {
    if (!dragRef.current) return
    dragRef.current = null
    onMove(blur.id, null, 'end')
  }

  if (drawing) {
    return (
      <div
        ref={padRef}
        className={'blurpad blurpad--' + tool.shape}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => {
          e.stopPropagation()
          e.currentTarget.setPointerCapture(e.pointerId)
          const p = at(e)
          setLive(tool.shape === 'pencil' ? { r: tool.size, pts: [p] } : { a: p, b: p })
        }}
        onPointerMove={(e) => {
          if (!live) return
          const p = at(e)
          if (live.pts) {
            const last = live.pts[live.pts.length - 1]
            if (Math.hypot((p[0] - last[0]) * width, (p[1] - last[1]) * height) >= 3) setLive({ ...live, pts: [...live.pts, p] })
          } else setLive({ ...live, b: p })
        }}
        onPointerUp={() => {
          const d = live
          setLive(null)
          if (!d) return
          if (d.pts) { onDraw({ strokes: [{ r: d.r, pts: d.pts }] }); return }
          const box = { x: Math.min(d.a[0], d.b[0]), y: Math.min(d.a[1], d.b[1]), w: Math.abs(d.b[0] - d.a[0]), h: Math.abs(d.b[1] - d.a[1]) }
          // A click without a drag makes a box of a sensible size there.
          if (box.w < MIN_BLUR || box.h < MIN_BLUR) onDraw({ box: { x: Math.max(0, d.a[0] - 0.1), y: Math.max(0, d.a[1] - 0.05), w: 0.2, h: 0.1 } })
          else onDraw({ box })
        }}
      >
        <canvas ref={drawRef} className="blurpad__ink" />
      </div>
    )
  }
  if (!showing) return null
  const b = spotAt(blur, t)
  return (
    <div className="blurpad blurpad--edit" onPointerMove={move} onPointerUp={endMove} onPointerCancel={endMove}>
      <div
        className="blurbox"
        style={{ left: b.x * 100 + '%', top: b.y * 100 + '%', width: b.w * 100 + '%', height: b.h * 100 + '%' }}
        onPointerDown={(e) => startMove(e, 'move')}
        onClick={(e) => e.stopPropagation()}
        title="Drag to move the blur; drag a corner to size it"
      >
        {BLUR_HANDLES.map((h) => <span key={h} className={'crop__h crop__h--' + h} onPointerDown={(e) => startMove(e, h)} />)}
      </div>
    </div>
  )
}
