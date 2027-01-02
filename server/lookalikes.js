import { spawn } from 'node:child_process'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { movedRecently, onRelease } from './busy.js'

/**
 * Look-alikes: the same video saved twice in a way that makes the files
 * differ (a lower quality download, another site's watermark, black bars, a
 * second more at the start), and short cuts taken out of a longer video.
 * Exact copies are server/dupes.js; this catches what that cannot.
 *
 * Each video gets a fingerprint once: five tiny grey snapshots a second, each
 * boiled down to 64 bits that describe its broad shapes (a "perceptual hash":
 * the low frequencies of the picture, each above or below their middle).
 * Quality, size and small overlays barely change those bits. Black bars are
 * trimmed off each snapshot first, so a video with bars still matches the
 * same video without them.
 *
 * Two videos match when many snapshots of one line up with snapshots of the
 * other at one steady time offset. Most of both lined up: the same video.
 * Most of the shorter one lined up, little of the longer: a cut of it.
 *
 * Videos over ten minutes (episodes, films) are left out: they would take
 * hours to fingerprint, and every clip taken from a film would match it.
 *
 * Settings were tuned on real phone videos: copies with a watermark, black
 * bars, low quality and a trimmed start all matched, and no two of 2,211
 * pairs of unrelated videos did.
 */

const SIDE = 128 // snapshots are SIDE x SIDE grey pixels before hashing
const FPS = 5 // snapshots a second; fast footage needs them close together
export const LONGEST = 10 * 60 // seconds; longer videos are left out
const NEAR = 18 // two snapshots this many bits apart (of 64) or fewer show the same picture
const SAME = 0.6 // share of each video that must line up to call them the same
const PART = 0.7 // share of the shorter one that must line up to call it a cut
const BIN = 0.5 // seconds; offsets are counted in steps this size
const SLACK = 1.25 // seconds either side of the offset a snapshot may land
const SAMPLES = 40 // snapshots of the shorter video used to find the offset
const MOMENTS = 4 // clearly different pictures a match must include

/* ------------------------------------------------------------- snapshots */

/** Trims black or flat bars off the edges of a SIDE x SIDE grey frame. */
function contentBox (px) {
  const flat = (vals) => {
    let sum = 0
    let sq = 0
    for (const v of vals) { sum += v; sq += v * v }
    const mean = sum / vals.length
    return mean < 24 || sq / vals.length - mean * mean < 16
  }
  const row = (y, x0, x1) => { const out = []; for (let x = x0; x < x1; x++) out.push(px[y * SIDE + x]); return out }
  const col = (x, y0, y1) => { const out = []; for (let y = y0; y < y1; y++) out.push(px[y * SIDE + x]); return out }
  let top = 0
  let bottom = SIDE
  let left = 0
  let right = SIDE
  const MIN = SIDE / 8
  while (bottom - top > MIN && flat(row(top, left, right))) top++
  while (bottom - top > MIN && flat(row(bottom - 1, left, right))) bottom--
  while (right - left > MIN && flat(col(left, top, bottom))) left++
  while (right - left > MIN && flat(col(right - 1, top, bottom))) right--
  return { top, bottom, left, right }
}

/** A 64-bit perceptual hash of one frame, as two 32-bit halves, or null for a blank frame. */
export function hashFrame (px) {
  const { top, bottom, left, right } = contentBox(px)
  // Resample the content (bars trimmed) to N x N by averaging, bilinear-ish.
  const N = 32
  const img = new Float64Array(N * N)
  const w = right - left
  const h = bottom - top
  for (let gy = 0; gy < N; gy++) {
    const y0 = top + (gy * h) / N
    const y1 = top + ((gy + 1) * h) / N
    for (let gx = 0; gx < N; gx++) {
      const x0 = left + (gx * w) / N
      const x1 = left + ((gx + 1) * w) / N
      let sum = 0
      let cnt = 0
      for (let y = Math.floor(y0); y < Math.max(Math.ceil(y1), Math.floor(y0) + 1); y++) {
        for (let x = Math.floor(x0); x < Math.max(Math.ceil(x1), Math.floor(x0) + 1); x++) { sum += px[y * SIDE + x]; cnt++ }
      }
      img[gy * N + gx] = sum / cnt
    }
  }
  // The low frequencies of the picture (its broad shapes), by a cosine
  // transform: rows first, then the 8 lowest of each column.
  const rows = new Float64Array(N * 8)
  for (let y = 0; y < N; y++) {
    for (let u = 0; u < 8; u++) {
      let s = 0
      for (let x = 0; x < N; x++) s += img[y * N + x] * COS[u * N + x]
      rows[y * 8 + u] = s
    }
  }
  const coef = new Float64Array(64)
  for (let v = 0; v < 8; v++) {
    for (let u = 0; u < 8; u++) {
      let s = 0
      for (let y = 0; y < N; y++) s += rows[y * 8 + u] * COS[v * N + y]
      coef[v * 8 + u] = s
    }
  }
  // A frame with almost nothing in it (a fade, a black screen) says nothing.
  let energy = 0
  for (let i = 1; i < 64; i++) energy += Math.abs(coef[i])
  if (energy / 63 < 40) return null
  // Each bit: is this frequency above the middle of them all? (DC left out.)
  const sorted = Array.from(coef.subarray(1)).sort((a, b) => a - b)
  const median = sorted[31]
  let hi = 0
  let lo = 0
  for (let i = 0; i < 64; i++) {
    const bit = (i === 0 ? coef[1] : coef[i]) > median ? 1 : 0
    if (i < 32) hi = (hi | (bit << i)) >>> 0
    else lo = (lo | (bit << (i - 32))) >>> 0
  }
  return [hi, lo]
}

const COS = (() => {
  const N = 32
  const t = new Float64Array(8 * N)
  for (let u = 0; u < 8; u++) for (let x = 0; x < N; x++) t[u * N + x] = Math.cos(((2 * x + 1) * u * Math.PI) / (2 * N))
  return t
})()


function popcount (n) {
  n -= (n >>> 1) & 0x55555555
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333)
  return (((n + (n >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24
}

function run (cmd, args, onData, background, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) { reject(stopped()); return }
    const p = spawn(cmd, args, { windowsHide: true })
    // Nobody wants the answer any more (the sorter moved on): stop at once.
    const stop = () => { try { p.kill() } catch { /* already gone */ } }
    if (signal) signal.addEventListener('abort', stop, { once: true })
    // Background fingerprinting should never make the PC feel slow. (Not the
    // lowest level: on Windows that only runs when the PC is otherwise idle.)
    if (background) try { os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* not allowed */ }
    let err = ''
    p.stdout.on('data', onData)
    p.stderr.on('data', (d) => { err = (err + d).slice(-2000) })
    p.on('error', reject)
    p.on('close', (code) => {
      if (signal) signal.removeEventListener('abort', stop)
      if (signal && signal.aborted) reject(stopped())
      else if (code === 0) resolve()
      else reject(new Error(err.trim().split('\n').pop() || 'FFmpeg failed'))
    })
  })
}

const stopped = () => Object.assign(new Error('Stopped: no longer needed'), { name: 'AbortError' })

export async function durationOf (abs, signal) {
  let out = ''
  await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', abs], (d) => { out += d }, false, signal)
  return Number(out.trim()) || 0
}

/**
 * A video's fingerprint: { duration, t, hi, lo } with one entry per snapshot
 * that has something in it (fades and black screens are left out). A video
 * over LONGEST comes back with no snapshots and `long: true`.
 */
export async function fingerprintFile (abs, background = false, signal) {
  const duration = await durationOf(abs, signal).catch((err) => { if (signal && signal.aborted) throw err; return 0 })
  if (duration > LONGEST) return { duration, long: true, t: new Float32Array(0), hi: new Uint32Array(0), lo: new Uint32Array(0) }
  // Skipping the deblocking filter and frames nothing else depends on makes
  // decoding several times faster, and the tiny snapshots look the same.
  const args = ['-v', 'error', '-skip_loop_filter', 'all', '-skip_frame', 'noref', '-i', abs,
    '-an', '-sn', '-dn', '-map', '0:v:0', '-vf', `fps=${FPS},scale=${SIDE}:${SIDE}:flags=area,format=gray`, '-f', 'rawvideo', '-']
  const size = SIDE * SIDE
  const t = []
  const hi = []
  const lo = []
  let buf = Buffer.alloc(0)
  let n = 0
  await run('ffmpeg', args, (d) => {
    buf = buf.length ? Buffer.concat([buf, d]) : d
    while (buf.length >= size) {
      const h = hashFrame(buf.subarray(0, size))
      if (h) { t.push(n / FPS); hi.push(h[0]); lo.push(h[1]) }
      n++
      buf = buf.subarray(size)
    }
  }, background, signal)
  return { duration: duration || n / FPS, t: Float32Array.from(t), hi: Uint32Array.from(hi), lo: Uint32Array.from(lo) }
}

/* -------------------------------------------------------------- matching */

/** How many of X's snapshots have a near twin in Y at X's time + shift. */
function lined (X, Y, shift, hits) {
  let hit = 0
  let start = 0
  for (let i = 0; i < X.t.length; i++) {
    const want = X.t[i] + shift
    while (start < Y.t.length && Y.t[start] < want - SLACK) start++
    for (let j = start; j < Y.t.length && Y.t[j] <= want + SLACK; j++) {
      if (popcount(X.hi[i] ^ Y.hi[j]) + popcount(X.lo[i] ^ Y.lo[j]) <= NEAR) { hit++; if (hits) hits.push(i); break }
    }
  }
  return hit
}

/**
 * How many clearly different pictures there are among the snapshots that
 * lined up. A clip that is one steady picture (dark, or mostly black bars)
 * lines up with any stretch of a long video laid out alike, so a match has
 * to rest on several different moments, not on one picture repeated.
 */
function variety (X, idx) {
  const seen = []
  for (const i of idx) {
    if (seen.every((k) => popcount(X.hi[i] ^ X.hi[k]) + popcount(X.lo[i] ^ X.lo[k]) > NEAR + 6)) {
      seen.push(i)
      if (seen.length >= MOMENTS) break
    }
  }
  return seen.length
}

/**
 * How well two fingerprints line up. Returns null, or
 * { kind: 'same' | 'part', shorter: 'a' | 'b', offset, cover: [a, b] }:
 * 'same' when most of both line up, 'part' when most of the shorter one is
 * inside the longer. A moment x seconds into a is at x + offset in b.
 */
export function compare (a, b) {
  const nA = a.t.length
  const nB = b.t.length
  if (nA < 4 || nB < 4) return null
  // A handful of the shorter video's snapshots vote for the time offset at
  // which they match the other one; a real match piles its votes on one.
  const aShort = nA <= nB
  const S = aShort ? a : b
  const L = aShort ? b : a
  const nS = S.t.length
  const nL = L.t.length
  const step = Math.max(1, Math.floor(nS / SAMPLES))
  const votes = new Map()
  for (let i = 0; i < nS; i += step) {
    const h = S.hi[i]
    const l = S.lo[i]
    const ts = S.t[i]
    for (let j = 0; j < nL; j++) {
      if (popcount(h ^ L.hi[j]) + popcount(l ^ L.lo[j]) > NEAR) continue
      const bin = Math.round((L.t[j] - ts) / BIN)
      votes.set(bin, (votes.get(bin) || 0) + 1)
    }
  }
  let best = null
  let bestVotes = 0
  for (const [bin, v] of votes) {
    const around = v + (votes.get(bin - 1) || 0) + (votes.get(bin + 1) || 0)
    if (around > bestVotes) { bestVotes = around; best = bin }
  }
  if (best === null || bestVotes < 4) return null
  const shiftSL = best * BIN // add to S's times to land in L
  const hitIdx = []
  const hitS = lined(S, L, shiftSL, hitIdx)
  const hitL = lined(L, S, -shiftSL)
  const coverS = hitS / nS
  const coverL = hitL / nL
  const cover = aShort ? [coverS, coverL] : [coverL, coverS]
  const result = { shorter: aShort ? 'a' : 'b', offset: aShort ? shiftSL : -shiftSL, cover: cover.map((c) => Math.round(c * 100) / 100) }
  if (variety(S, hitIdx) < MOMENTS) return null
  if (coverS >= SAME && coverL >= SAME) return { kind: 'same', ...result }
  // A cut of a longer video: most of the shorter one, and a few seconds of it at least.
  if (coverS >= PART && hitS >= 3 * FPS) return { kind: 'part', ...result }
  return null
}

/* ------------------------------------------------------------ the store */

/** Fingerprints kept on disk, one small file per video. */
export function fingerprintStore (dir) {
  const keyOf = (abs, st) => path.basename(abs).replace(/[^\w.-]/g, '_').slice(0, 80) + '-' + st.size + '-' + Math.round(st.mtimeMs)
  const fileOf = (key) => path.join(dir, key + '.json')
  const pack = (fp) => JSON.stringify({ v: 1, duration: fp.duration, long: Boolean(fp.long), t: Array.from(fp.t, (x) => Math.round(x * FPS)), hi: Array.from(fp.hi), lo: Array.from(fp.lo) })
  const unpack = (o) => ({ duration: o.duration, long: o.long, t: Float32Array.from(o.t, (x) => x / FPS), hi: Uint32Array.from(o.hi), lo: Uint32Array.from(o.lo) })
  return {
    keyOf,
    async read (key) {
      try { const o = JSON.parse(await fsp.readFile(fileOf(key), 'utf8')); return o.v === 1 ? unpack(o) : null } catch { return null }
    },
    async write (key, fp) {
      await fsp.mkdir(dir, { recursive: true })
      const tmp = fileOf(key) + '.' + process.pid + '.tmp'
      await fsp.writeFile(tmp, pack(fp))
      await fsp.rename(tmp, fileOf(key))
    }
  }
}

/* ------------------------------------------------------------ in the app */

const pause = () => new Promise((resolve) => setImmediate(resolve))
const pairKey = (k1, k2) => (k1 < k2 ? k1 + '|' + k2 : k2 + '|' + k1)

/**
 * The routes. Every video in the buckets is fingerprinted in the background,
 * one at a time and at low priority, and compared with all the others as it
 * is done; what was found is kept on disk, so it is only ever done once per
 * video. The sorter asks about the video on screen, which is fingerprinted
 * straight away.
 */
export function mountLookalikes (app, { CACHE_DIR, wrap, httpError, resolveInSource, decodeId, encodeId, getConfig, saveConfig, VIDEO_EXT, haveTools }) {
  const DIR = path.join(CACHE_DIR, 'lookalikes')
  const store = fingerprintStore(DIR)
  const MATCHES = path.join(DIR, 'matches.json')

  // Two keys per video. A fingerprint is filed under the video's name, size
  // and modified time (`print`), so a copy moved into a bucket keeps its
  // fingerprint. The library and the matches go by where the file is
  // (`key`), so the same name in two folders is still two videos.
  const placeOf = (abs, st) => abs + '|' + st.size + '|' + Math.round(st.mtimeMs)
  const prints = new Map() // print key -> fingerprint, for every video looked at
  let library = new Map() // key -> { key, print, id, name, bucket, bucketId, size, abs }
  let failed = new Set() // keys FFmpeg could not read
  // Every pair among `compared` has been checked; `found` holds the matches.
  let compared = new Set()
  let found = new Map() // pairKey -> { k1, k2, kind, shorter: key, offset (from k1 to k2), cover }
  let older = null // matches saved before they went by place, keyed by print key
  let loaded = false
  let recheck = false // matches from before the variety rule, to check again
  let running = null
  let scannedAt = 0

  async function load () {
    if (loaded) return
    loaded = true
    try {
      const o = JSON.parse(await fsp.readFile(MATCHES, 'utf8'))
      if (o.v === 3) {
        compared = new Set(o.compared)
        found = new Map(o.found.map((m) => [pairKey(m.k1, m.k2), m]))
        failed = new Set(o.failed || [])
      } else if (o.v === 1 || o.v === 2) {
        // Saved by print key: moved over to place keys after the first look
        // at the folders, so nothing already checked is checked again.
        recheck = o.v === 1
        older = o
      }
    } catch { /* first time */ }
  }

  let saving = null
  function save () {
    if (saving) return
    saving = setTimeout(async () => {
      saving = null
      try {
        await fsp.mkdir(DIR, { recursive: true })
        const tmp = MATCHES + '.' + process.pid + '.tmp'
        await fsp.writeFile(tmp, JSON.stringify({ v: 3, compared: [...compared], found: [...found.values()], failed: [...failed] }))
        await fsp.rename(tmp, MATCHES)
      } catch { /* next time */ }
    }, 2000)
  }

  /** Every video sitting directly in a bucket. */
  async function scan () {
    const next = new Map()
    for (const bucket of getConfig().buckets) {
      let dir
      try { dir = resolveInSource(bucket.name) } catch { continue }
      let entries = []
      try { entries = await fsp.readdir(dir, { withFileTypes: true }) } catch { continue }
      for (const e of entries) {
        if (!e.isFile() || !VIDEO_EXT.has(path.extname(e.name).toLowerCase())) continue
        const abs = path.join(dir, e.name)
        let st
        try { st = await fsp.stat(abs) } catch { continue }
        const key = placeOf(abs, st)
        next.set(key, { key, print: store.keyOf(abs, st), id: encodeId(bucket.name + '/' + e.name), name: e.name, bucket: bucket.name, bucketId: bucket.id, size: st.size, abs })
      }
    }
    library = next
    scannedAt = Date.now()
    if (older) moveOver()
  }

  /** Older saved matches, from print keys to place keys (where a print key names one video only). */
  function moveOver () {
    const one = new Map()
    for (const e of library.values()) one.set(e.print, one.has(e.print) ? null : e.key)
    const to = (k) => one.get(k) || null
    for (const k of older.compared || []) if (to(k)) compared.add(to(k))
    for (const k of older.failed || []) if (to(k)) failed.add(to(k))
    for (const m of older.found || []) {
      const k1 = to(m.k1)
      const k2 = to(m.k2)
      if (k1 && k2) found.set(pairKey(k1, k2), { ...m, k1, k2, shorter: m.shorter === m.k1 ? k1 : k2 })
    }
    older = null
    save()
  }

  /** Fingerprints already made, off the disk, so nothing waits on the background pass. */
  let loading = null
  function loadMade () {
    if (!loading) {
      loading = (async () => {
        for (const { print } of library.values()) {
          if (prints.has(print)) continue
          const fp = await store.read(print)
          if (fp) prints.set(print, fp)
        }
      })().finally(() => { loading = null })
    }
    return loading
  }

  /** A video's fingerprint, from memory, from disk, or made now. */
  // Fingerprints being made: one job per video, shared by everyone asking for
  // it, and stopped when every asker has gone (the sorter moved on to the next
  // clip before this one was done). The background sweep never goes away, so
  // a job it is waiting for always finishes.
  const making = new Map() // key -> { promise, users, ctl }

  async function printOf (key, abs, background, signal) {
    let fp = prints.get(key)
    if (fp) return fp
    fp = await store.read(key)
    if (fp) { prints.set(key, fp); return fp }
    let job = making.get(key)
    if (!job) {
      const ctl = new AbortController()
      job = { users: 0, ctl, abs }
      job.promise = fingerprintFile(abs, background, ctl.signal)
        .then(async (made) => { await store.write(key, made).catch(() => {}); prints.set(key, made); return made })
        .finally(() => { if (making.get(key) === job) making.delete(key) })
      making.set(key, job)
    }
    const mine = job
    mine.users++
    let left = false
    const leave = () => {
      if (left) return
      left = true
      if (--mine.users === 0 && making.get(key) === mine) { making.delete(key); mine.ctl.abort() }
    }
    if (!signal) { try { return await mine.promise } finally { leave() } }
    return new Promise((resolve, reject) => {
      const gone = () => { leave(); reject(stopped()) }
      if (signal.aborted) { gone(); return }
      signal.addEventListener('abort', gone, { once: true })
      mine.promise.then(resolve, reject).finally(() => { signal.removeEventListener('abort', gone); leave() })
    })
  }

  // A video about to be moved: stop reading it (Windows would refuse the
  // move while FFmpeg has it open), and wait until FFmpeg has let go. The
  // sweep picks it up again later, at its new place.
  onRelease(async (abs) => {
    const want = path.resolve(abs).toLowerCase()
    const jobs = [...making.entries()].filter(([, j]) => j.abs && path.resolve(j.abs).toLowerCase() === want)
    for (const [key, j] of jobs) { if (making.get(key) === j) making.delete(key); j.ctl.abort() }
    await Promise.all(jobs.map(([, j]) => Promise.race([j.promise.catch(() => {}), new Promise((resolve) => setTimeout(resolve, 3000))])))
  })

  /** Compares one fingerprint with the given library videos that are ready, a few at a time. */
  async function against (abs, fp, entries) {
    const out = []
    let n = 0
    for (const e of entries) {
      if (!e || e.abs === abs) continue
      const ofp = prints.get(e.print)
      if (!ofp) continue
      const r = compare(fp, ofp)
      if (r) out.push({ other: e.key, r })
      // Never hold the server up for long: videos keep streaming meanwhile.
      if (++n % 50 === 0) await pause()
    }
    return out
  }

  function record (key, other, r) {
    found.set(pairKey(key, other), { k1: key, k2: other, kind: r.kind, shorter: r.shorter === 'a' ? key : other, offset: r.offset, cover: r.cover })
  }

  /** The background pass over the whole library. */
  function work () {
    if (running) return running
    running = (async () => {
      await load()
      if (!(await haveTools())) return
      await scan()
      await loadMade()
      if (recheck) {
        // Pairs found before a match needed several different moments: checked
        // again with the rule, and dropped if they no longer match.
        let n = 0
        for (const [k, m] of [...found]) {
          const ea = library.get(m.k1)
          const eb = library.get(m.k2)
          const a = ea && prints.get(ea.print)
          const b = eb && prints.get(eb.print)
          if (a && b && !compare(a, b)) found.delete(k)
          if (++n % 20 === 0) await pause()
        }
        recheck = false
        save()
      }
      for (const entry of library.values()) {
        if (failed.has(entry.key)) continue
        // Just filed (or moved back): left alone for a few seconds, so a
        // quick Undo is never blocked by this reading it.
        if (movedRecently(entry.abs)) continue
        let fp
        try {
          fp = await printOf(entry.print, entry.abs, true)
        } catch (err) {
          // Stopped because the file was being moved: not a broken video.
          if (err && err.name === 'AbortError') continue
          failed.add(entry.key); save(); continue
        }
        if (compared.has(entry.key) || fp.long) { compared.add(entry.key); continue }
        const done = [...compared].map((k) => library.get(k))
        for (const { other, r } of await against(entry.abs, fp, done)) record(entry.key, other, r)
        compared.add(entry.key)
        save()
      }
    })().finally(() => { running = null })
    return running
  }

  // Start a while after the app does, so starting up stays quick.
  const startLater = setTimeout(() => { if (getConfig().sourceDir) work().catch(() => {}) }, 60 * 1000)
  if (startLater.unref) startLater.unref()

  const keptPairs = () => new Set(getConfig().lookalikesKept || [])

  function info (e, fp) {
    return { id: e.id, name: e.name, bucket: e.bucket, bucketId: e.bucketId, size: e.size, duration: fp ? Math.round(fp.duration * 10) / 10 : null }
  }

  // The video on the sorting screen (or any video): what in the buckets it looks like.
  app.get('/api/lookalikes/check/:id', wrap(async (req, res) => {
    if (!(await haveTools())) throw httpError(503, 'FFmpeg is not installed or not on PATH')
    await load()
    const abs = resolveInSource(decodeId(req.params.id))
    let st
    try { st = await fsp.stat(abs) } catch { throw httpError(404, 'That video is no longer there') }
    if (Date.now() - scannedAt > 30 * 1000 && !running) await scan()
    await loadMade()
    work().catch(() => {})
    const print = store.keyOf(abs, st)
    // The sorter drops the question when it moves on; then the work stops too.
    const ctl = new AbortController()
    res.on('close', () => { if (!res.writableEnded) ctl.abort() })
    let fp
    try { fp = await printOf(print, abs, false, ctl.signal) } catch (err) { if (ctl.signal.aborted) return; throw err }
    if (fp.long) { res.json({ matches: [], long: true }); return }
    const kept = keptPairs()
    const entries = [...library.values()].filter((e) => !kept.has(pairKey(print, e.print)))
    const matches = []
    for (const { other, r } of await against(abs, fp, entries)) {
      const e = library.get(other)
      if (!e) continue
      matches.push({ ...info(e, prints.get(e.print)), kind: r.kind, thisIsShorter: r.shorter === 'a', offset: r.offset, cover: r.cover })
    }
    matches.sort((x, y) => (x.kind === y.kind ? 0 : x.kind === 'same' ? -1 : 1) || Math.min(...y.cover) - Math.min(...x.cover))
    res.json({ me: { size: st.size, duration: fp.duration }, matches })
  }))

  // Look-alikes already sitting in the buckets, and how far the check has got.
  app.get('/api/lookalikes', wrap(async (_req, res) => {
    await load()
    if (!running && Date.now() - scannedAt > 20 * 1000) await scan()
    const tools = await haveTools()
    if (tools) work().catch(() => {})
    const kept = keptPairs()
    const pairs = []
    for (const m of found.values()) {
      const a = library.get(m.k1)
      const b = library.get(m.k2)
      if (!a || !b || kept.has(pairKey(a.print, b.print))) continue
      pairs.push({ kind: m.kind, a: info(a, prints.get(a.print)), b: info(b, prints.get(b.print)), shorter: m.shorter === m.k1 ? 'a' : 'b', offset: m.offset, cover: m.cover })
    }
    pairs.sort((x, y) => (x.kind === y.kind ? 0 : x.kind === 'same' ? -1 : 1) || x.a.bucket.localeCompare(y.a.bucket))
    let long = 0
    let done = 0
    let skipped = 0
    for (const [k, e] of library) {
      const fp = prints.get(e.print)
      if (failed.has(k)) skipped++
      else if (fp && fp.long) long++
      else if (compared.has(k)) done++
    }
    res.json({ tools, running: Boolean(running), total: library.size - long - skipped, done, long, skipped, pairs })
  }))

  // "Keep both": these two are not to be offered again.
  app.post('/api/lookalikes/keep', wrap(async (req, res) => {
    const ids = [req.body && req.body.a, req.body && req.body.b]
    const keys = []
    for (const id of ids) {
      const abs = resolveInSource(decodeId(String(id || '')))
      let st
      try { st = await fsp.stat(abs) } catch { throw httpError(404, 'That video is no longer there') }
      keys.push(store.keyOf(abs, st))
    }
    const config = getConfig()
    const kept = new Set(config.lookalikesKept || [])
    kept.add(pairKey(keys[0], keys[1]))
    config.lookalikesKept = [...kept]
    await saveConfig()
    res.json({ ok: true })
  }))
}
