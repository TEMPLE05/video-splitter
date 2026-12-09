/**
 * Overlays: a clip or a picture laid over the video for a stretch of the
 * edit, under texts and captions. They live with the texts (kind 'layer'),
 * so they share the timeline lanes, dragging, trimming and undo.
 *
 *   style 'cover'  fills the whole frame: B-roll over a jump cut, while the
 *                  sound underneath carries on
 *   style 'pip'    a smaller box (picture in picture), rounded corners
 *   style 'logo'   a small picture, usually for the whole video
 *
 * x, y is the middle of the box (0 to 1 across and down the frame), w its
 * width as a share of the frame's width; the height follows the media's
 * shape. `from` is where in a clip it starts playing; `volume` its sound
 * (0, silent, by default, so the voice underneath is heard).
 */
import { newId } from './model.js'

export const isLayer = (x) => Boolean(x && x.kind === 'layer')

export const LAYER_STYLES = {
  cover: { label: 'Cover', x: 0.5, y: 0.5, w: 1, round: 0 },
  pip: { label: 'Picture in picture', x: 0.76, y: 0.78, w: 0.38, round: 0.12 },
  logo: { label: 'Logo', x: 0.14, y: 0.92, w: 0.2, round: 0 },
  split: { label: 'Split screen', x: 0.5, y: 0.75, w: 1, round: 0 }
}

/** A new overlay of `media` ({ id, name, image, aspect }) from `start` to `end`. */
export function newLayer (media, style, start, end) {
  const s = LAYER_STYLES[style] || LAYER_STYLES.cover
  return {
    id: newId(),
    kind: 'layer',
    style,
    src: media.id,
    image: Boolean(media.image),
    name: media.name,
    text: media.name,
    aspect: media.aspect || 16 / 9,
    start,
    end,
    from: 0,
    x: s.x,
    y: s.y,
    w: s.w,
    round: s.round,
    volume: 0
  }
}

/**
 * The overlay's box in a W x H frame, in pixels: { x, y, w, h }, and whether
 * the media fills it edge to edge (cover) or exactly fits it.
 */
export function layerBox (l, W, H) {
  if (l.style === 'cover') return { x: 0, y: 0, w: W, h: H, cover: true }
  // Split screen: the top or the bottom half, filled edge to edge.
  if (l.style === 'split') return { x: 0, y: (l.y ?? 0.75) < 0.5 ? 0 : H / 2, w: W, h: H / 2, cover: true }
  const w = Math.max(8, (l.w || 0.3) * W)
  const h = w / (l.aspect || 16 / 9)
  return { x: (l.x ?? 0.5) * W - w / 2, y: (l.y ?? 0.5) * H - h / 2, w, h, cover: false }
}

/** Corner radius in pixels for a box. */
export const layerRadius = (l, box) => (l.round || 0) * Math.min(box.w, box.h)
