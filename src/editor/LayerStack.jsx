import { useEffect, useRef } from 'react'
import { videoUrl } from '../api.js'
import { isLayer, layerBox, layerRadius } from './layers.js'

/**
 * The overlays showing at the playhead, over the picture and under blurs and
 * texts, as the export lays them. A chosen overlay can be dragged to move it.
 */
export default function LayerStack ({ texts, t, playing, width, height, muted, selectedId, onMove }) {
  const shown = (texts || []).filter((x) => isLayer(x) && t >= x.start - 1e-6 && t < x.end)
  if (!shown.length) return null
  return (
    <div className="layers">
      {shown.map((l) => (
        <Layer key={l.id} l={l} t={t} playing={playing} W={width} H={height} muted={muted} chosen={l.id === selectedId} onMove={onMove} />
      ))}
    </div>
  )
}

function Layer ({ l, t, playing, W, H, muted, chosen, onMove }) {
  const box = layerBox(l, W, H)
  const ref = useRef(null)
  const drag = useRef(null)

  // A clip plays in step with the edit: where it should be at this moment.
  useEffect(() => {
    const v = ref.current
    if (!v || l.image) return
    const want = (l.from || 0) + (t - l.start)
    if (Math.abs(v.currentTime - want) > (playing ? 0.3 : 0.04)) v.currentTime = Math.max(0, want)
    if (playing && v.paused) v.play().catch(() => {})
    if (!playing && !v.paused) v.pause()
    v.muted = muted || !(l.volume > 0)
    v.volume = Math.min(1, Math.max(0, l.volume || 0))
  })

  const style = {
    left: box.x,
    top: box.y,
    width: box.w,
    height: box.h,
    borderRadius: layerRadius(l, box)
  }
  const moving = chosen && onMove && l.style !== 'cover'
  return (
    <div
      className={'layer' + (chosen ? ' is-chosen' : '') + (moving ? ' is-movable' : '')}
      style={style}
      onClick={moving ? (e) => e.stopPropagation() : undefined}
      onPointerDown={moving ? (e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: l.x, y: l.y, cx: e.clientX, cy: e.clientY } } : undefined}
      onPointerMove={moving ? (e) => {
        const d = drag.current
        if (!d) return
        onMove(l.id, { x: Math.min(Math.max(d.x + (e.clientX - d.cx) / W, 0), 1), y: Math.min(Math.max(d.y + (e.clientY - d.cy) / H, 0), 1) }, false)
      } : undefined}
      onPointerUp={moving ? () => { drag.current = null; onMove(l.id, {}, true) } : undefined}
    >
      {l.image
        ? <img src={videoUrl(l.src)} alt="" style={{ objectFit: box.cover ? 'cover' : 'fill' }} />
        : <video ref={ref} src={videoUrl(l.src)} muted playsInline preload="auto" style={{ objectFit: box.cover ? 'cover' : 'fill' }} />}
    </div>
  )
}
