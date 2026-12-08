import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { cleanSpeed, soundSpeed } from './speed.js'

/**
 * The preview of the Voice pitch dial. Changing a voice's pitch cleanly takes
 * proper sound processing that a browser cannot do live without an echo, so
 * the editor asks for the piece's sound made here, with the same filters as
 * the export (speed, curve, pitch and all), and plays that in place of the
 * video's own sound. What you hear is what you will get.
 *
 * Made once per piece and setting, kept in .cache/voices.
 */
export function mountVoices (app, { CACHE_DIR, wrap, httpError, resolveInSource, decodeId, haveTools }) {
  const DIR = path.join(CACHE_DIR, 'voices')
  const making = new Map() // key -> promise

  function render (file, start, end, speed, trim, out) {
    const piece = { start: 0, end: end - start, speed }
    const fmt = '[0:a:0]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,'
    const graph = trim
      ? soundSpeed(piece, fmt, '[v0]', 0, 0, 48000, 'v', true) + `;[v0]atrim=start=${trim.start.toFixed(4)}:duration=${trim.keep.toFixed(4)},asetpts=PTS-STARTPTS[out]`
      : soundSpeed(piece, fmt, '[out]', 0, 0, 48000, 'v', true)
    const args = ['-hide_banner', '-v', 'error', '-y', '-ss', String(start), '-t', String(end - start), '-i', file,
      '-filter_complex', graph, '-map', '[out]', '-vn', '-c:a', 'aac', '-b:a', '160k', out]
    return new Promise((resolve, reject) => {
      const p = spawn('ffmpeg', args, { windowsHide: true })
      let err = ''
      p.stderr.on('data', (d) => { err = (err + d).slice(-2000) })
      p.on('error', reject)
      p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.trim().split('\n').pop() || 'FFmpeg failed'))))
    })
  }

  // The sound of one piece, voice changed: { url } once it is ready.
  app.post('/api/voice', wrap(async (req, res) => {
    if (!(await haveTools())) throw httpError(503, 'FFmpeg is not installed or not on PATH')
    const b = req.body || {}
    const file = resolveInSource(decodeId(String(b.id || '')))
    let st
    try { st = await fsp.stat(file) } catch { throw httpError(404, 'That clip is no longer there') }
    const start = Math.max(0, Number(b.start) || 0)
    const end = Number(b.end)
    if (!(end > start)) throw httpError(400, 'The piece ends before it starts')
    const speed = cleanSpeed(b)
    if (!speed || !speed.tone) throw httpError(400, 'Only a piece with its voice raised or lowered needs this')
    // A chunk: made with spare footage either side, of which `keep` seconds
    // from `trimStart` are kept.
    const keep = Number(b.keep)
    const trim = keep > 0 ? { start: Math.max(0, Number(b.trimStart) || 0), keep } : null
    const key = crypto.createHash('sha1').update(JSON.stringify(['fast', file, st.size, st.mtimeMs, start, end, speed, trim])).digest('hex').slice(0, 24)
    const out = path.join(DIR, key + '.m4a')
    if (!fs.existsSync(out)) {
      if (!making.has(key)) {
        making.set(key, (async () => {
          await fsp.mkdir(DIR, { recursive: true })
          const tmp = out + '.' + process.pid + '.part.m4a'
          try {
            await render(file, start, end, speed, trim, tmp)
            await fsp.rename(tmp, out)
          } catch (err) {
            await fsp.rm(tmp, { force: true }).catch(() => {})
            throw err
          }
        })().finally(() => making.delete(key)))
      }
      try { await making.get(key) } catch (err) { throw httpError(500, 'Could not prepare the voice: ' + err.message) }
    }
    res.json({ url: '/api/voice/' + key + '.m4a' })
  }))

  app.get('/api/voice/:file', (req, res) => {
    const name = String(req.params.file)
    if (!/^[0-9a-f]{24}\.m4a$/.test(name)) { res.status(404).end(); return }
    const file = path.join(DIR, name)
    if (!fs.existsSync(file)) { res.status(404).end(); return }
    res.type('audio/mp4')
    res.sendFile(file, { dotfiles: 'allow' })
  })
}
