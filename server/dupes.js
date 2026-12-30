import crypto from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'

/**
 * Duplicates: the same video already sitting in a bucket, or waiting in the
 * main folder twice, whatever it is called (a "(2)" or "copy" from
 * downloading it twice). Two files are the same video when their contents
 * are identical.
 *
 * Identical files are the same size, so the app keeps a list of every video
 * in the buckets and the main folder by size, and only files of exactly the
 * size of the one being checked are read to fingerprint them. Most checks
 * therefore read nothing. The list is brought up to date by looking at each
 * folder's modified time (a file arriving, leaving or being renamed changes
 * it) at most once a second, and straight away after the app moves a file.
 * Fingerprints are kept, keyed on path, size and modified time.
 */

const LOOK_EVERY = 1000 // ms between looks at the folders' modified times
const yieldNow = () => new Promise((resolve) => setImmediate(resolve))
const stopped = () => Object.assign(new Error('Stopped: no longer needed'), { name: 'AbortError' })

/**
 * How much a name looks like the extra copy: 0 for a plain name, 1 for one
 * ending " (2)", " - Copy" and the like, which is what saving twice makes.
 */
export function extraRank (name) {
  const base = path.basename(name, path.extname(name))
  return /(\s*\(\d+\)|[\s_-]+copy(\s*\(?\d+\)?)?)$/i.test(base) ? 1 : 0
}

/** The name without what saving twice adds (" (2)", " - Copy"), lower case. */
export function plainName (name) {
  const ext = path.extname(name)
  const base = path.basename(name, ext).replace(/(\s*\(\d+\)|[\s_-]+copy(\s*\(?\d+\)?)?)$/i, '')
  return (base + ext).toLowerCase()
}

/** Of two identical waiting videos, whether `a` is the one to let go (the other is kept). */
export function isExtra (a, b) {
  const ra = extraRank(a)
  const rb = extraRank(b)
  if (ra !== rb) return ra > rb
  return a.length !== b.length ? a.length > b.length : a > b
}

export function mountDupes (app, { wrap, httpError, resolveInSource, decodeId, encodeId, getConfig, VIDEO_EXT }) {
  const prints = new Map()

  async function fingerprint (abs, st) {
    const key = abs + '|' + st.size + '|' + st.mtimeMs
    const known = prints.get(key)
    if (known) return known
    const made = new Promise((resolve, reject) => {
      const h = crypto.createHash('sha1')
      fs.createReadStream(abs).on('data', (d) => h.update(d)).on('error', reject).on('end', () => resolve(h.digest('hex')))
    })
    prints.set(key, made)
    if (prints.size > 5000) prints.delete(prints.keys().next().value)
    try { return await made } catch (err) { prints.delete(key); throw err }
  }

  /* ------------------------------------------------------------ the list */

  // One entry per folder (each bucket, and the main folder itself, where
  // videos wait to be sorted): its modified time and its videos' sizes.
  const folders = new Map() // abs dir -> { mtimeMs, files: Map<name, { size, mtimeMs }> }
  let lookedAt = 0
  let looking = null
  let version = 0 // goes up whenever any folder's videos change

  function places () {
    const config = getConfig()
    const out = []
    if (!config.sourceDir) return out
    try { out.push({ dir: resolveInSource('.'), bucket: null }) } catch { /* no folder */ }
    for (const bucket of config.buckets) {
      try { out.push({ dir: resolveInSource(bucket.name), bucket }) } catch { /* bad name */ }
    }
    return out
  }

  async function readFolder (dir, old) {
    const entries = await fsp.readdir(dir, { withFileTypes: true })
    const files = new Map()
    const fresh = []
    for (const e of entries) {
      if (!e.isFile() || !VIDEO_EXT.has(path.extname(e.name).toLowerCase())) continue
      // Only new names are looked at; the rest are known already.
      const had = old && old.files.get(e.name)
      if (had) files.set(e.name, had)
      else fresh.push(e.name)
    }
    // New ones a few dozen at a time: the first look after a start takes a
    // fraction of a second even on a big folder.
    for (let i = 0; i < fresh.length; i += 48) {
      await Promise.all(fresh.slice(i, i + 48).map(async (name) => {
        try {
          const st = await fsp.stat(path.join(dir, name))
          files.set(name, { size: st.size, mtimeMs: st.mtimeMs })
        } catch { /* gone again */ }
      }))
    }
    return files
  }

  /** Brings the list up to date; cheap when nothing changed. */
  function refresh (force) {
    if (!force && Date.now() - lookedAt < LOOK_EVERY) return looking || Promise.resolve()
    if (looking) return looking
    looking = (async () => {
      const seen = new Set()
      for (const { dir } of places()) {
        seen.add(dir)
        let st
        try { st = await fsp.stat(dir) } catch { if (folders.delete(dir)) version++; continue }
        const old = folders.get(dir)
        if (old && old.mtimeMs === st.mtimeMs && !old.stale) continue
        try {
          folders.set(dir, { mtimeMs: st.mtimeMs, files: await readFolder(dir, old) })
          version++
        } catch { if (folders.delete(dir)) version++ }
      }
      for (const dir of [...folders.keys()]) if (!seen.has(dir)) { folders.delete(dir); version++ }
      lookedAt = Date.now()
    })().finally(() => { looking = null })
    return looking
  }

  /** The app moved, filed or recycled something: look again before the next answer. */
  function changed () {
    lookedAt = 0
    for (const f of folders.values()) f.stale = true
  }

  /** Every video in the list of exactly this size, with where it is. */
  function sameSize (size) {
    const out = []
    for (const { dir, bucket } of places()) {
      const f = folders.get(dir)
      if (!f) continue
      for (const [name, info] of f.files) {
        if (info.size === size) out.push({ abs: path.join(dir, name), name, bucket })
      }
    }
    return out
  }

  const describe = (c) => c.bucket
    ? { bucketId: c.bucket.id, bucket: c.bucket.name, name: c.name, id: encodeId(c.bucket.name + '/' + c.name) }
    : { name: c.name, id: encodeId(c.name) }

  /** Every video of this plain name but another size (another copy, re-encoded). */
  function sameName (plain, size) {
    const out = []
    for (const { dir, bucket } of places()) {
      const f = folders.get(dir)
      if (!f) continue
      for (const [name, info] of f.files) {
        if (info.size !== size && plainName(name) === plain) out.push({ abs: path.join(dir, name), name, bucket })
      }
    }
    return out
  }

  /**
   * The quick answer, from the list alone, reading no file: videos with the
   * same name (once a "(2)" is ignored) and exactly the same size. That is
   * what a phone sending a video twice, or saving it twice, makes, so it is
   * shown at once; the contents are compared in the background, and before
   * anything is recycled.
   */
  function byName (abs, size) {
    const plain = plainName(path.basename(abs))
    const inBuckets = []
    const waiting = []
    for (const c of sameSize(size)) {
      if (c.abs === abs || plainName(c.name) !== plain) continue
      if (c.bucket) inBuckets.push(c)
      else waiting.push(c)
    }
    return { inBuckets, waiting, plain }
  }

  /**
   * Every video identical to the file at `abs` (itself excluded): those in
   * buckets, and those waiting in the main folder. Stops early, throwing,
   * when `signal` says nobody wants the answer any more.
   */
  async function findAll (abs, signal) {
    await refresh()
    const st = await fsp.stat(abs)
    const inBuckets = []
    const waiting = []
    let mine = null
    for (const c of sameSize(st.size)) {
      if (signal && signal.aborted) throw stopped()
      if (c.abs === abs) continue
      // The list can be a moment old: the file itself has the last word.
      let ost
      try { ost = await fsp.stat(c.abs) } catch { continue }
      if (ost.size !== st.size) continue
      mine = mine || await fingerprint(abs, st)
      if (signal && signal.aborted) throw stopped()
      if (await fingerprint(c.abs, ost) !== mine) continue
      if (c.bucket) inBuckets.push(describe(c))
      else waiting.push(describe(c))
    }
    return { inBuckets, waiting }
  }

  /** Every bucket video identical to the file at `abs` (itself excluded). */
  async function find (abs) {
    return (await findAll(abs)).inBuckets
  }

  // Answers from the list first: a copy by name and size is said at once,
  // with no file read. Only when there is none are same-size files read to
  // compare (rare: two different videos seldom share a size to the byte).
  // ?sure=1 always compares contents (used just before recycling).
  app.get('/api/dupes/:id', wrap(async (req, res) => {
    const rel = decodeId(req.params.id)
    const abs = resolveInSource(rel)
    let st
    try { st = await fsp.stat(abs) } catch { throw httpError(404, 'That video is no longer there') }
    // The sorter drops the question when it moves on; then the work stops too.
    const ctl = new AbortController()
    res.on('close', () => { if (!res.writableEnded) ctl.abort() })
    // Never wait on a full look at the folders when there is a list already.
    if (folders.size) refresh().catch(() => {}); else await refresh()
    const mine = path.basename(abs)
    const inPile = path.dirname(abs) === resolveInSource('.')
    const quick = byName(abs, st.size)
    let found
    let sure = true
    if (req.query.sure !== '1' && (quick.inBuckets.length || quick.waiting.length)) {
      found = { inBuckets: quick.inBuckets.map(describe), waiting: quick.waiting.map(describe) }
      sure = false
      // Compare them in the background, so recycling later is instant.
      fingerprint(abs, st).catch(() => {})
      for (const c of [...quick.inBuckets, ...quick.waiting]) fsp.stat(c.abs).then((o) => fingerprint(c.abs, o)).catch(() => {})
    } else {
      try { found = await findAll(abs, ctl.signal) } catch (err) { if (ctl.signal.aborted) return; throw err }
    }
    // A copy also waiting to be sorted: only one of the two offers itself to
    // the Recycle Bin, the "(2)" one, so the pair never both go.
    const waiting = found.waiting.map((w) => ({ ...w, thisIsExtra: !inPile || isExtra(mine, w.name) }))
    // The same name at another size: likely another copy, so the look-alike
    // check is worth starting at once.
    const named = found.inBuckets.length || waiting.length ? [] : sameName(quick.plain, st.size).map(describe)
    res.json({ matches: found.inBuckets, waiting, sure, sameName: named })
  }))

  /* ----------------------------------------------------- the clean-up */

  // Waiting videos that are exact copies of another video, worked out in the
  // background. Only videos sharing a size with another are read at all.
  let extras = null // { version, list: [{ id, name, of }] }
  let working = null

  async function workOutExtras () {
    await refresh()
    const at = version
    const pile = resolveInSource('.')
    const bySize = new Map()
    for (const { dir, bucket } of places()) {
      const f = folders.get(dir)
      if (!f) continue
      for (const [name, info] of f.files) {
        const c = { abs: path.join(dir, name), name, bucket, size: info.size }
        if (!bySize.has(info.size)) bySize.set(info.size, [])
        bySize.get(info.size).push(c)
      }
    }
    const list = []
    for (const group of bySize.values()) {
      if (group.length < 2 || !group.some((c) => !c.bucket && path.dirname(c.abs) === pile)) continue
      const byPrint = new Map()
      for (const c of group) {
        let st
        try { st = await fsp.stat(c.abs) } catch { continue }
        if (st.size !== c.size) continue
        let p
        try { p = await fingerprint(c.abs, st) } catch { continue }
        if (!byPrint.has(p)) byPrint.set(p, [])
        byPrint.get(p).push(c)
        await yieldNow()
      }
      for (const same of byPrint.values()) {
        if (same.length < 2) continue
        // One copy stays: one in a bucket if there is one, else the plain name.
        const keep = same.find((c) => c.bucket) ||
          same.reduce((best, c) => (isExtra(best.name, c.name) ? c : best))
        for (const c of same) {
          if (c === keep || c.bucket) continue
          list.push({ id: encodeId(c.name), name: c.name, of: keep.bucket ? keep.bucket.name + '/' + keep.name : keep.name })
        }
      }
    }
    list.sort((a, b) => a.name.localeCompare(b.name))
    extras = { version: at, list }
  }

  // The waiting videos that are exact copies of one already kept, to send to
  // the Recycle Bin in one go. Answers straight away; while it is still being
  // worked out the answer says so, and asking again later gets it.
  app.get('/api/dupes-extras', wrap(async (req, res) => {
    if (!getConfig().sourceDir) { res.json({ ready: true, extras: [] }); return }
    if (req.query.fresh === '1') changed()
    await refresh()
    if (extras && extras.version === version) { res.json({ ready: true, extras: extras.list }); return }
    if (!working) working = workOutExtras().catch(() => {}).finally(() => { working = null })
    if (req.query.wait === '1') {
      await working
      if (extras && extras.version === version) { res.json({ ready: true, extras: extras.list }); return }
    }
    res.json({ ready: false })
  }))

  return { find, changed }
}
