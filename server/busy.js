import fsp from 'node:fs/promises'
import path from 'node:path'

/**
 * Moving a video that something is reading. On Windows a file another
 * program has open (FFmpeg making a look-alike fingerprint or a thumbnail,
 * antivirus, search indexing) cannot be moved or renamed until it lets go.
 * So before a move the app first stops its own readers of that file, then
 * moves it, trying again for a few seconds if Windows still says it is busy.
 * A video just moved is also left alone by background work for a little
 * while, so a quick Undo never collides with it.
 */

const releasers = []
const recent = new Map() // normalised path -> when it was moved
const BUSY = new Set(['EBUSY', 'EPERM', 'EACCES'])
const TRIES = 12 // about three seconds in all
const GAP = 250
const QUIET = 10 * 1000

const norm = (abs) => path.resolve(abs).toLowerCase()
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Registers something that can stop reading a file when asked (returns a promise). */
export function onRelease (fn) {
  releasers.push(fn)
}

/** Asks everything reading `abs` in this app to stop, and waits until it has. */
export async function release (abs) {
  await Promise.all(releasers.map((fn) => Promise.resolve().then(() => fn(abs)).catch(() => {})))
}

/** Whether `abs` was moved here in the last few seconds. */
export function movedRecently (abs) {
  const at = recent.get(norm(abs))
  return Boolean(at && Date.now() - at < QUIET)
}

function justMoved (abs) {
  const now = Date.now()
  recent.set(norm(abs), now)
  if (recent.size > 200) for (const [k, t] of recent) if (now - t > QUIET) recent.delete(k)
}

/**
 * Moves `from` to `to` (which must be free). Stops the app's own readers
 * first and tries again while Windows says the file is busy. Throws an error
 * with a plain message and `busy: true` if it is still held after that.
 */
export async function moveSafely (from, to) {
  await release(from)
  for (let i = 1; ; i++) {
    try {
      await fsp.rename(from, to)
      break
    } catch (err) {
      if (err.code === 'EXDEV') {
        await fsp.copyFile(from, to)
        await fsp.unlink(from)
        break
      }
      if (!BUSY.has(err.code) || i >= TRIES) {
        if (BUSY.has(err.code)) {
          err.busy = true
          err.message = 'Windows is still using that video (another program is reading it), so it could not be moved yet. Try again in a moment.'
        }
        throw err
      }
      if (i === 3) await release(from)
      await wait(GAP)
    }
  }
  justMoved(to)
  justMoved(from)
}
