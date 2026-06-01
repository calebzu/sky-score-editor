// Score editor backend HTTP server (zero npm dependencies, pure node standard library).
//
// === Usage ===
//   node scripts/editor-server.mjs
//
// On startup, listens on 127.0.0.1:5174 (avoiding 5173 reserved for Vite). Ctrl+C exits gracefully.
//
// === API list ===
//   GET  /api/health                 → { ok: true, version }
//   GET  /api/songs                  → [{ name, bpm, mtime, sizeBytes }]
//   GET  /api/songs/:name            → text/plain (raw .txt content)
//   PUT  /api/songs/:name            → 200 OK (body is raw .txt text)
//   POST /api/synth   { name, text? }→ { wavUrl } calls scripts/synth.mjs to synthesize wav
//   POST /api/render  { name }       → { mp4Url, durationMs } calls npx remotion render to produce mp4
//   POST /api/sky2keys { jsonText }  → { name, bpm, source, eventCount, spanMs, jsonText, csvText }
//                                       —— step1 GUI: Sky JSON → raw key events (not written to disk; downloaded by the frontend)
//   POST /api/synth-notes { name, bpm, notes, suffix } → { wavUrl, durationMs, sizeBytes, audioSec }
//                                       —— step3 GUI: notes array → piano wav (writes out/_slot.<suffix>.wav, 4 fixed slots without song name)
//   POST /api/render-mp4 { name, scoreTxt, wavSlot } → 202 { jobId }
//                                       —— step6: editor score + wav slot → mp4. Returns jobId immediately; poll status
//   GET  /api/render-mp4/status?jobId=… → { phase, current, total, mp4Url?, mp4Path?, error?, elapsedMs }
//   GET  /api/library/index          → public/library-index.json (library metadata index, ~2.5MB)
//   GET  /api/library/song?path=…    → raw Sky JSON text (jsDelivr/GitHub raw proxy + local LRU cache)
//                                       —— step7: when picking from the library, Electron can't fetch cross-origin directly, so it goes through the backend proxy
//   GET  /public-files/songs/<file>  → static file (public/songs/*.{txt,wav})
//   GET  /public-files/out/<file>    → static file (out/*.mp4)
//   OPTIONS *                        → CORS preflight 204
//
// === Concurrency model ===
//   - render: single global mutex (only one render at a time, ~3-5 minutes).
//   - synth: locked per song name (avoids concurrent synthesis of the same song); different names run in parallel.
//   - other requests (read / write / static) are not locked.
//
// === CORS ===
//   All responses allow http://localhost:5173; OPTIONS returns 204 directly.
//
// === Remotion --props approach ===
//   On render, instead of editing src/Root.tsx, pass song/audio via a command-line --props file.
//   _p.json = { song: "songs/<name>.txt", audio: "songs/<name>.wav", timeline: null }
//   (timeline is null; calculateMetadata re-parses it from staticFile, consistent with defaultProps).
//   Written to out/_p.json before each render and cleaned up afterward.
//
// === Security ===
//   - name must not contain .. / \ /, otherwise 400.
//   - static files use path.resolve then a startsWith directory-boundary check.
//   - hard body size limit of 1MB.
//   - child_process always uses spawn + args array (no shell, injection-safe).

import { createServer } from "node:http";
import { stat, readdir, readFile, writeFile, unlink, mkdir, copyFile } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { spawn } from "node:child_process";
import { resolve, join, extname, dirname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID, createHash } from "node:crypto";
import {
  extractKeyEvents,
  eventsToCsv,
  eventsToJson,
  eventsToTimedText,
  eventsToGridText,
} from "./sky2keys.mjs";
import {
  loadSamples,
  synth as synthAudio,
  writeWav as writeWavFile,
  notesToSynthInput,
  SAMPLE_RATE,
} from "./synth.mjs";

// ---------------- Config ----------------
const VERSION = "0.1.1";
const HOST = "127.0.0.1";
const PORT = 5174;
// "*" so the packaged renderer (loaded via file://, whose Origin is the opaque "null") can call this
// localhost API. Safe here: the server binds to 127.0.0.1 only and uses no cookies/credentials, so "*"
// grants nothing a same-machine process couldn't already reach. Dev (Origin http://localhost:5175) also passes.
const ALLOW_ORIGIN = "*";
const MAX_BODY_BYTES = 4 * 1024 * 1024; // 4MB (the synth API passes a notes array; large songs may be hundreds of KB)

// Project root: one level above scripts/editor-server.mjs
const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, "..");
// Writable dirs. In a packaged Electron app, PROJECT_ROOT lives under read-only resources
// (e.g. Program Files), so electron/main.cjs passes user-writable locations via env. In dev these env
// vars are unset and we fall back to the project tree (behavior unchanged).
//   SKY_PUBLIC_DIR → where we write songs/ (.txt, synth .wav, _render.*, _backup); also Remotion's --public-dir
//   SKY_OUT_DIR    → where mp4 / props / wav slots / library cache are written
const PUBLIC_DIR = process.env.SKY_PUBLIC_DIR
  ? resolve(process.env.SKY_PUBLIC_DIR)
  : resolve(PROJECT_ROOT, "public");
const OUT_DIR = process.env.SKY_OUT_DIR
  ? resolve(process.env.SKY_OUT_DIR)
  : resolve(PROJECT_ROOT, "out");
const SONGS_DIR = resolve(PUBLIC_DIR, "songs");
const BACKUP_DIR = resolve(SONGS_DIR, "_backup");
const SYNTH_SCRIPT = resolve(PROJECT_ROOT, "scripts", "synth.mjs");
// Step 7: library CDN cache directory (gitignored since all of out/ is already ignored)
const LIBRARY_CACHE_DIR = resolve(OUT_DIR, "_library_cache");
// When writes are redirected (packaged), Remotion must serve the SAME writable public dir so that
// staticFile(songs/_render.*) resolves to what handleRenderMp4 just wrote there. In dev this is null
// and we omit --public-dir, letting Remotion use its default (PROJECT_ROOT/public).
// Note: SAMPLES_DIR and library-index.json deliberately keep reading from the bundled (read-only)
// PROJECT_ROOT/public — they are inputs only, never written, so they don't need to move.
const REMOTION_PUBLIC_DIR = process.env.SKY_PUBLIC_DIR ? resolve(process.env.SKY_PUBLIC_DIR) : null;
// Bundled Chrome Headless Shell. Packaged builds set this (electron/main.cjs → resources/...); in dev it
// is null and Remotion uses its own downloaded/cached browser. Passed to render as --browser-executable
// so a packaged, possibly offline machine never tries to download Chrome from storage.googleapis.com.
const BROWSER_EXECUTABLE = process.env.SKY_BROWSER_EXECUTABLE
  ? resolve(process.env.SKY_BROWSER_EXECUTABLE)
  : null;

// ---------------- Concurrency locks ----------------
const renderLock = { busy: false };
const synthLocks = new Set(); // Set<string>(name)
const synthNotesLock = { busy: false }; // /api/synth-notes is CPU-heavy, globally mutexed

// ---------------- Step 6: async render jobs (polling model) ----------------
// Map<jobId, JobState>. JobState = {phase, current, total, mp4Url?, mp4Path?, error?, startedAt, finishedAt?}
// Kept for 5 minutes after completion (so the frontend has time to fetch it); expired entries are GC'd.
const renderJobs = new Map();
const RENDER_JOB_TTL_MS = 5 * 60 * 1000;
setInterval(() => {
  const now = Date.now();
  for (const [jid, st] of renderJobs.entries()) {
    if (st.finishedAt && now - st.finishedAt > RENDER_JOB_TTL_MS) {
      renderJobs.delete(jid);
    }
  }
}, 60 * 1000).unref();

// ---------------- Piano sample cache (loaded at startup to avoid re-reading 7MB per request) ----------------
const SAMPLES_DIR = resolve(PROJECT_ROOT, "public", "samples", "piano");
let cachedSamples = null;
function getSamples() {
  if (!cachedSamples) cachedSamples = loadSamples(SAMPLES_DIR);
  return cachedSamples;
}

// ---------------- Utility functions ----------------

/** Validate name: no .. / \ /, non-empty. Returns true if valid. */
function isSafeName(name) {
  if (!name || typeof name !== "string") return false;
  if (name.length === 0 || name.length > 255) return false;
  if (name.includes("..") || name.includes("/") || name.includes("\\")) return false;
  if (name.includes("\0")) return false;
  return true;
}

/** Validate that a file path is within the given root directory (prevents directory traversal). */
function isInside(rootDir, fullPath) {
  const r = resolve(rootDir);
  const f = resolve(fullPath);
  return f === r || f.startsWith(r + sep);
}

/** Normalize an absolute path to forward slashes. Node's fs accepts them on Windows, and it avoids
 *  backslash-quoting surprises when an absolute path (possibly containing spaces) is handed to the
 *  Remotion CLI as an output / --props / --public-dir argument. */
function toUnixPath(p) {
  return p.split(sep).join("/");
}

/** Extra Remotion CLI render flags needed when running inside the packaged desktop app, where the
 *  project tree is read-only. All are gated on env set by electron/main.cjs (absent in dev → empty):
 *    --public-dir         serve the writable public dir so staticFile(songs/_render.*) resolves to it
 *    --browser-executable use the Chrome we bundled — never download (works offline / in sandboxes)
 *    --bundle-cache=false don't write Webpack's fs cache into the read-only node_modules/.cache
 *  (The Webpack bundle output itself already goes to os.tmpdir(), which is writable, so no flag needed.) */
function extraRemotionArgs() {
  const extra = [];
  if (REMOTION_PUBLIC_DIR) extra.push(`--public-dir=${toUnixPath(REMOTION_PUBLIC_DIR)}`);
  if (BROWSER_EXECUTABLE) {
    extra.push(`--browser-executable=${toUnixPath(BROWSER_EXECUTABLE)}`);
    extra.push("--bundle-cache=false");
  }
  return extra;
}

/** Add CORS headers. */
function withCors(headers = {}) {
  return {
    "Access-Control-Allow-Origin": ALLOW_ORIGIN,
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    ...headers,
  };
}

/** Write a JSON response. */
function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, withCors({
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
  }));
  res.end(body);
}

/** Write a text response (UTF-8 by default). */
function sendText(res, status, text, contentType = "text/plain; charset=utf-8") {
  const body = Buffer.from(text, "utf-8");
  res.writeHead(status, withCors({
    "Content-Type": contentType,
    "Content-Length": body.length,
  }));
  res.end(body);
}

/** Write an error response. */
function sendError(res, status, msg) {
  sendJson(res, status, { error: msg });
}

/** Read the request body (with a size limit). Returns a Buffer. */
function readBody(req) {
  return new Promise((resolveBody, rejectBody) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        rejectBody(new Error(`body too large (max ${MAX_BODY_BYTES} bytes)`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolveBody(Buffer.concat(chunks)));
    req.on("error", rejectBody);
  });
}

/** Simple parse of the bpm from a .txt header (returns null on failure). */
function extractBpm(text) {
  const m = text.match(/^bpm\s*:\s*([\d.]+)/m);
  return m ? Number(m[1]) : null;
}

/** Validate that .txt content is basically valid: contains "name:" and the "---" separator. */
function validateScoreText(text) {
  if (!text || text.length === 0) return "empty body";
  if (!/^name\s*:/m.test(text)) return 'missing "name:" header';
  if (!/^---\s*$/m.test(text)) return 'missing "---" separator';
  return null;
}

/** File extension → Content-Type. */
function contentTypeFor(ext) {
  switch (ext.toLowerCase()) {
    case ".wav": return "audio/wav";
    case ".mp4": return "video/mp4";
    case ".txt": return "text/plain; charset=utf-8";
    case ".json": return "application/json; charset=utf-8";
    default: return "application/octet-stream";
  }
}

/** Run a child_process and return { code, stdout, stderr }. No shell. */
function runProcess(cmd, args, opts = {}) {
  return new Promise((resolveProc) => {
    const child = spawn(cmd, args, { cwd: PROJECT_ROOT, shell: false, ...opts });
    const outChunks = [];
    const errChunks = [];
    child.stdout.on("data", (c) => outChunks.push(c));
    child.stderr.on("data", (c) => errChunks.push(c));
    child.on("error", (err) => {
      resolveProc({
        code: -1,
        stdout: Buffer.concat(outChunks).toString("utf-8"),
        stderr: (Buffer.concat(errChunks).toString("utf-8") || "") + `\n[spawn error] ${err.message}`,
      });
    });
    child.on("close", (code) => {
      resolveProc({
        code,
        stdout: Buffer.concat(outChunks).toString("utf-8"),
        stderr: Buffer.concat(errChunks).toString("utf-8"),
      });
    });
  });
}

// ---------------- Route handlers ----------------

/** GET /api/health */
async function handleHealth(req, res) {
  sendJson(res, 200, { ok: true, version: VERSION });
}

/** GET /api/songs */
async function handleListSongs(req, res) {
  try {
    const entries = await readdir(SONGS_DIR);
    const result = [];
    for (const name of entries) {
      if (!name.endsWith(".txt")) continue;
      const full = join(SONGS_DIR, name);
      try {
        const st = await stat(full);
        if (!st.isFile()) continue;
        const text = await readFile(full, "utf-8");
        result.push({
          name,
          bpm: extractBpm(text),
          mtime: st.mtime.toISOString(),
          sizeBytes: st.size,
        });
      } catch {
        // Ignore errors on individual files and continue
      }
    }
    // Descending by modification time (newest first)
    result.sort((a, b) => (a.mtime < b.mtime ? 1 : -1));
    sendJson(res, 200, result);
  } catch (err) {
    sendError(res, 500, `failed to list songs: ${err.message}`);
  }
}

/** GET /api/songs/:name */
async function handleGetSong(req, res, name) {
  if (!isSafeName(name)) return sendError(res, 400, "invalid name");
  const full = resolve(SONGS_DIR, name);
  if (!isInside(SONGS_DIR, full)) return sendError(res, 400, "path traversal");
  try {
    const st = await stat(full);
    if (!st.isFile()) return sendError(res, 404, "not a file");
    const text = await readFile(full, "utf-8");
    sendText(res, 200, text);
  } catch (err) {
    if (err.code === "ENOENT") return sendError(res, 404, "not found");
    sendError(res, 500, `read failed: ${err.message}`);
  }
}

/** PUT /api/songs/:name */
async function handlePutSong(req, res, name) {
  if (!isSafeName(name)) return sendError(res, 400, "invalid name");
  if (!name.endsWith(".txt")) return sendError(res, 400, "name must end with .txt");
  const full = resolve(SONGS_DIR, name);
  if (!isInside(SONGS_DIR, full)) return sendError(res, 400, "path traversal");

  let body;
  try {
    body = await readBody(req);
  } catch (err) {
    return sendError(res, 400, err.message);
  }
  const text = body.toString("utf-8");
  const invalidReason = validateScoreText(text);
  if (invalidReason) return sendError(res, 400, `invalid score: ${invalidReason}`);

  try {
    await mkdir(SONGS_DIR, { recursive: true });
    const backedUp = await ensureBackup(name, full);
    await writeFile(full, text, "utf-8");
    sendJson(res, 200, {
      ok: true,
      name,
      sizeBytes: Buffer.byteLength(text, "utf-8"),
      backedUp,
    });
  } catch (err) {
    sendError(res, 500, `write failed: ${err.message}`);
  }
}

/**
 * Save a copy of the original .txt to _backup/<name>.txt before it is first overwritten.
 * Skips if a backup already exists — ensuring "the backup is always the raw original".
 * Returns true = a new backup was made this time / false = a backup already exists or the source file doesn't exist.
 * Swallows any error (warn only): backup is nice-to-have and must not block the main write.
 */
async function ensureBackup(name, originalPath) {
  try {
    const origStat = await stat(originalPath).catch(() => null);
    if (!origStat?.isFile()) return false;
    await mkdir(BACKUP_DIR, { recursive: true });
    const backupPath = resolve(BACKUP_DIR, name);
    const backupStat = await stat(backupPath).catch(() => null);
    if (backupStat) return false;
    const origText = await readFile(originalPath, "utf-8");
    await writeFile(backupPath, origText, "utf-8");
    console.log(`[backup] ${name} → _backup/${name}`);
    return true;
  } catch (err) {
    console.warn(`[backup] ${name} backup failed (continuing write): ${err.message}`);
    return false;
  }
}

/** POST /api/synth { name, text? } */
async function handleSynth(req, res) {
  let body;
  try {
    body = await readBody(req);
  } catch (err) {
    return sendError(res, 400, err.message);
  }
  let payload;
  try {
    payload = JSON.parse(body.toString("utf-8") || "{}");
  } catch {
    return sendError(res, 400, "invalid JSON body");
  }
  const { name, text } = payload || {};
  if (!isSafeName(name)) return sendError(res, 400, "invalid name");
  if (!name.endsWith(".txt")) return sendError(res, 400, "name must end with .txt");

  const txtPath = resolve(SONGS_DIR, name);
  if (!isInside(SONGS_DIR, txtPath)) return sendError(res, 400, "path traversal");

  // Per-name concurrency lock
  if (synthLocks.has(name)) {
    return sendError(res, 409, `synth already running for ${name}`);
  }
  synthLocks.add(name);

  try {
    // If text was supplied, write to disk first (auto-backup the original before first overwrite)
    if (typeof text === "string" && text.length > 0) {
      const invalidReason = validateScoreText(text);
      if (invalidReason) return sendError(res, 400, `invalid score: ${invalidReason}`);
      await mkdir(SONGS_DIR, { recursive: true });
      await ensureBackup(name, txtPath);
      await writeFile(txtPath, text, "utf-8");
    } else {
      // Must already exist
      try {
        await stat(txtPath);
      } catch {
        return sendError(res, 404, `no text supplied and ${name} not found on disk`);
      }
    }

    // Call synth.mjs with the ABSOLUTE txt path so the .wav is written next to it in the (writable)
    // songs dir. (A relative "public/songs/x.txt" would resolve against cwd=PROJECT_ROOT, which is
    // read-only when packaged. synth.mjs reads its piano samples from its own __dirname, so cwd is moot.)
    const { code, stderr } = await runProcess(process.execPath, [SYNTH_SCRIPT, txtPath], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    });
    if (code !== 0) {
      return sendError(res, 500, stderr || `synth exited with code ${code}`);
    }
    const wavName = name.replace(/\.txt$/, ".wav");
    sendJson(res, 200, {
      ok: true,
      wavUrl: `/public-files/songs/${encodeURIComponent(wavName)}`,
    });
  } catch (err) {
    sendError(res, 500, `synth failed: ${err.message}`);
  } finally {
    synthLocks.delete(name);
  }
}

/** POST /api/render { name } */
async function handleRender(req, res) {
  if (renderLock.busy) {
    return sendError(res, 409, "another render is in progress");
  }

  let body;
  try {
    body = await readBody(req);
  } catch (err) {
    return sendError(res, 400, err.message);
  }
  let payload;
  try {
    payload = JSON.parse(body.toString("utf-8") || "{}");
  } catch {
    return sendError(res, 400, "invalid JSON body");
  }
  const { name } = payload || {};
  if (!isSafeName(name)) return sendError(res, 400, "invalid name");
  if (!name.endsWith(".txt")) return sendError(res, 400, "name must end with .txt");

  const txtPath = resolve(SONGS_DIR, name);
  if (!isInside(SONGS_DIR, txtPath)) return sendError(res, 400, "path traversal");
  try {
    await stat(txtPath);
  } catch {
    return sendError(res, 404, `${name} not found`);
  }

  renderLock.busy = true;
  const startedAt = Date.now();
  const baseName = name.replace(/\.txt$/, "");
  const mp4Name = `${baseName}.mp4`;
  const wavName = `${baseName}.wav`;
  const mp4OutPath = resolve(OUT_DIR, mp4Name);
  const propsPath = resolve(OUT_DIR, "_p.json");

  try {
    await mkdir(OUT_DIR, { recursive: true });

    // --props file: song / audio use forward slashes (staticFile uses them on the web side)
    // timeline=null lets calculateMetadata re-parse.
    const propsPayload = {
      song: `songs/${name}`,
      audio: `songs/${wavName}`,
      timeline: null,
    };
    await writeFile(propsPath, JSON.stringify(propsPayload), "utf-8");

    // Spawn the Remotion CLI via Electron's bundled Node (process.execPath + ELECTRON_RUN_AS_NODE),
    // resolving the CLI entry file directly. Same approach as handleRenderMp4 and electron/main.cjs:
    // avoids npx.cmd (which Node 20+ rejects under spawn shell:false, CVE-2024-27980) and needs no
    // Node on PATH. Output / props are absolute (forward-slashed) so they land in the writable OUT_DIR
    // even when cwd=PROJECT_ROOT is read-only (packaged); --public-dir points Remotion at the writable
    // public dir so staticFile() reads the song/audio we expect (omitted in dev → Remotion's default).
    const remotionCli = resolve(PROJECT_ROOT, "node_modules", "@remotion", "cli", "remotion-cli.js");
    const args = [
      remotionCli,
      "render",
      "SkyScore",
      toUnixPath(mp4OutPath),
      `--props=${toUnixPath(propsPath)}`,
      ...extraRemotionArgs(),
    ];

    const { code, stderr, stdout } = await runProcess(process.execPath, args, {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    });
    if (code !== 0) {
      return sendError(res, 500, stderr || stdout || `render exited with code ${code}`);
    }

    const durationMs = Date.now() - startedAt;
    sendJson(res, 200, {
      ok: true,
      mp4Url: `/public-files/out/${encodeURIComponent(mp4Name)}`,
      durationMs,
    });
  } catch (err) {
    sendError(res, 500, `render failed: ${err.message}`);
  } finally {
    renderLock.busy = false;
    // Clean up the temporary props file
    try { await unlink(propsPath); } catch { /* ignore */ }
  }
}

/** POST /api/sky2keys
 *  body: { jsonText: string }  —— raw Sky JSON (any variant: columns / songNotes / notes-v2)
 *  → 200 { name, bpm, source, eventCount, spanMs, jsonText, csvText }
 *
 *  Pure conversion, not written to disk (files are triggered by frontend download). step1 GUI backend entry. */
async function handleSky2Keys(req, res) {
  let body;
  try {
    body = await readBody(req);
  } catch (err) {
    return sendError(res, 400, err.message);
  }
  let payload;
  try {
    payload = JSON.parse(body.toString("utf-8") || "{}");
  } catch {
    return sendError(res, 400, "invalid JSON body");
  }
  const { jsonText } = payload || {};
  if (typeof jsonText !== "string" || jsonText.length === 0) {
    return sendError(res, 400, "missing jsonText");
  }

  // Parse the Sky JSON pasted / uploaded by the user. Return friendly errors (user input is an uncontrolled source).
  let song;
  try {
    const parsed = JSON.parse(jsonText);
    song = Array.isArray(parsed) ? parsed[0] : parsed;
  } catch (err) {
    return sendError(res, 400, `input is not valid JSON: ${err.message}`);
  }
  if (!song || typeof song !== "object") {
    return sendError(res, 400, "JSON top level is neither an object nor an array");
  }

  let bpm, source, events;
  try {
    const result = extractKeyEvents(song);
    bpm = result.bpm;
    source = result.source;
    events = result.events;
  } catch (err) {
    return sendError(res, 422, `conversion failed: ${err.message}`);
  }

  const name = song.name || "untitled";
  const meta = { name, bpm, source, events };
  const outJson = eventsToJson(meta);
  const outCsv = eventsToCsv(bpm, events);
  const outTimed = eventsToTimedText(meta);
  const outGrid = eventsToGridText(meta);
  const spanMs = events.length > 0 ? events[events.length - 1].t_ms : 0;

  sendJson(res, 200, {
    name,
    bpm,
    source,
    eventCount: events.length,
    spanMs,
    jsonText: outJson,
    csvText: outCsv,
    timedText: outTimed,
    gridText: outGrid,
  });
}

/** POST /api/synth-notes
 *  body: { name: string, bpm: number, notes: [{t_ms, key}], suffix: string }
 *  → 200 { wavUrl, durationMs, sizeBytes }
 *
 *  Step 3: synthesize a piano wav directly from the notes array output by sky2keys (or simplified).
 *  Writes to out/<name>.<suffix>.wav; the frontend uses wavUrl to play/download.
 *  CPU-heavy + only one at a time (synthNotesLock). */
async function handleSynthFromNotes(req, res) {
  if (synthNotesLock.busy) return sendError(res, 409, "another synth-notes in progress");

  let body;
  try {
    body = await readBody(req);
  } catch (err) {
    return sendError(res, 400, err.message);
  }
  let payload;
  try {
    payload = JSON.parse(body.toString("utf-8") || "{}");
  } catch {
    return sendError(res, 400, "invalid JSON body");
  }
  const { name, bpm, notes, suffix } = payload || {};
  if (!isSafeName(name)) return sendError(res, 400, "invalid name");
  if (!isSafeName(suffix)) return sendError(res, 400, "invalid suffix");
  // No bpm upper limit: in synth, start(beats)=t_ms×bpm/60000, then ×beatDur(60/bpm) cancels bpm out,
  // so wav length depends only on t_ms → an arbitrarily large bpm never blows up synthesis length.
  // Only reject non-numbers / ≤0. (columns songs have a column rate = musicBpm×4, often >1000, which the
  // old cap wrongly rejected.)
  if (!Number.isFinite(bpm) || bpm <= 0) {
    return sendError(res, 400, "invalid bpm");
  }
  if (!Array.isArray(notes) || notes.length === 0) {
    return sendError(res, 400, "notes must be a non-empty array");
  }
  // Lightweight notes-structure check (sampled, to avoid scanning all N=thousands of elements)
  const sample = notes[0];
  if (!sample || typeof sample.t_ms !== "number" || typeof sample.key !== "number") {
    return sendError(res, 400, "notes elements must look like {t_ms:number, key:number}");
  }

  synthNotesLock.busy = true;
  const startedAt = Date.now();
  // 4 fixed slots: _slot.v1.wav / _slot.v2-keep.wav / _slot.v2-drop.wav / _slot.edit.wav.
  // No song name → repeatedly pasting JSON for many songs still only uses 4 files, zero accumulation, zero sweep logic.
  // The frontend's a.download still includes the song name when offering the download (handled by Step12Page / Step5EditorPage).
  const fileName = `_slot.${suffix}.wav`;
  const outPath = resolve(OUT_DIR, fileName);
  if (!isInside(OUT_DIR, outPath)) {
    synthNotesLock.busy = false;
    return sendError(res, 400, "path traversal");
  }

  try {
    await mkdir(OUT_DIR, { recursive: true });
    const samples = getSamples();
    const input = notesToSynthInput(notes, bpm);
    const buf = synthAudio(input, samples);
    writeWavFile(outPath, buf);
    const sizeBytes = Buffer.byteLength(buf) * 2; // approximate: 2 bytes per sample
    const durationMs = Date.now() - startedAt;
    sendJson(res, 200, {
      wavUrl: `/public-files/out/${encodeURIComponent(fileName)}`,
      durationMs,
      sizeBytes,
      audioSec: buf.length / SAMPLE_RATE,
    });
  } catch (err) {
    sendError(res, 500, `synth failed: ${err.message}`);
  } finally {
    synthNotesLock.busy = false;
  }
}

/** POST /api/render-mp4
 *  body: { name: string, scoreTxt: string, wavSlot: string }
 *  → 202 { jobId }   ← returns immediately; the frontend polls /api/render-mp4/status?jobId=...
 *  → 409 if renderLock busy
 *
 *  Step 6: render the editor's finished score + an already-synthesized wav slot into mp4.
 *  Flow:
 *   1. validate name / scoreTxt / wavSlot
 *   2. write public/songs/_render.txt = scoreTxt
 *   3. copy out/<wavSlot> → public/songs/_render.wav
 *   4. spawn `npx remotion render SkyScore out/<name>.mp4 --props=...`
 *   5. listen on stdout, parse "Rendering frame X/N" → update jobState
 *   6. close event → phase=done|error
 */
async function handleRenderMp4(req, res) {
  if (renderLock.busy) {
    return sendError(res, 409, "another render is in progress");
  }

  let body;
  try {
    body = await readBody(req);
  } catch (err) {
    return sendError(res, 400, err.message);
  }
  let payload;
  try {
    payload = JSON.parse(body.toString("utf-8") || "{}");
  } catch {
    return sendError(res, 400, "invalid JSON body");
  }
  const { name, scoreTxt, wavSlot } = payload || {};
  if (!isSafeName(name)) return sendError(res, 400, "invalid name");
  if (typeof scoreTxt !== "string" || scoreTxt.length === 0) {
    return sendError(res, 400, "scoreTxt must be a non-empty string");
  }
  const invalid = validateScoreText(scoreTxt);
  if (invalid) return sendError(res, 400, `invalid scoreTxt: ${invalid}`);
  if (!isSafeName(wavSlot) || !wavSlot.endsWith(".wav")) {
    return sendError(res, 400, "invalid wavSlot (must be _slot.*.wav)");
  }
  const wavSrcPath = resolve(OUT_DIR, wavSlot);
  if (!isInside(OUT_DIR, wavSrcPath)) return sendError(res, 400, "path traversal");
  try {
    await stat(wavSrcPath);
  } catch {
    return sendError(res, 404, `wav not found: ${wavSlot} (generate it first via the preview button)`);
  }

  // Write _render.txt + copy the wav to public/songs/ so SkyScore's staticFile can read them
  const renderTxtPath = resolve(SONGS_DIR, "_render.txt");
  const renderWavPath = resolve(SONGS_DIR, "_render.wav");
  const mp4Name = `${name}.mp4`;
  const mp4OutPath = resolve(OUT_DIR, mp4Name);
  const propsPath = resolve(OUT_DIR, "_p_render.json");

  if (!isInside(SONGS_DIR, renderTxtPath) || !isInside(SONGS_DIR, renderWavPath)) {
    return sendError(res, 500, "path traversal (render targets)");
  }
  if (!isInside(OUT_DIR, mp4OutPath)) return sendError(res, 500, "path traversal (mp4)");

  // Acquire lock + create job
  renderLock.busy = true;
  const jobId = randomUUID();
  const jobState = {
    phase: "starting",
    current: 0,
    total: 0,
    mp4Url: null,
    mp4Path: null,
    error: null,
    startedAt: Date.now(),
    finishedAt: null,
    child: null,
  };
  renderJobs.set(jobId, jobState);

  // Return jobId immediately; remaining work proceeds asynchronously
  sendJson(res, 202, { jobId });

  // Run the render in the background (fire-and-forget)
  (async () => {
    try {
      await mkdir(SONGS_DIR, { recursive: true });
      await mkdir(OUT_DIR, { recursive: true });
      await writeFile(renderTxtPath, scoreTxt, "utf-8");
      await copyFile(wavSrcPath, renderWavPath);

      // SkyScore's staticFile uses forward slashes
      const propsPayload = {
        song: "songs/_render.txt",
        audio: "songs/_render.wav",
        timeline: null,
      };
      await writeFile(propsPath, JSON.stringify(propsPayload), "utf-8");

      // ⚠️ Windows + Node 20+ tightened the spawn(.cmd, shell:false) security policy (CVE-2024-27980 fix),
      // so `spawn("npx.cmd", ...)` directly throws EINVAL. Workaround: use process.execPath to run
      // node_modules/@remotion/cli/remotion-cli.js directly (same approach as electron/main.cjs spawnNodeScript).
      const remotionCli = resolve(
        PROJECT_ROOT,
        "node_modules",
        "@remotion",
        "cli",
        "remotion-cli.js",
      );
      // Absolute (forward-slashed) output + props so they land in the writable OUT_DIR even when
      // cwd=PROJECT_ROOT is read-only (packaged). --public-dir points Remotion at the writable public dir
      // where we just wrote _render.txt / _render.wav (omitted in dev → Remotion uses PROJECT_ROOT/public).
      const args = [
        remotionCli,
        "render",
        "SkyScore",
        toUnixPath(mp4OutPath),
        `--props=${toUnixPath(propsPath)}`,
        ...extraRemotionArgs(),
      ];

      jobState.phase = "bundling";

      const child = spawn(process.execPath, args, {
        cwd: PROJECT_ROOT,
        shell: false,
        // editor-server itself may run in Electron's Node mode (ELECTRON_RUN_AS_NODE=1, see main.cjs).
        // The child must inherit it too, otherwise launching the Electron binary would go GUI.
        env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      });
      jobState.child = child;

      // Progress parsing: loosely match "Rendering frame X/N" / "Encoded frame X" etc.
      // Remotion 4's stdout was observed to contain the form "Rendering frame 12 / 120 (10%)"
      const parseProgress = (textChunk) => {
        // Prefer matching the frame keyword
        const re = /Rendering\s+frame\D*(\d+)\D+(\d+)/gi;
        let m;
        let last = null;
        while ((m = re.exec(textChunk)) !== null) {
          last = [parseInt(m[1], 10), parseInt(m[2], 10)];
        }
        if (last && Number.isFinite(last[0]) && Number.isFinite(last[1])) {
          jobState.current = last[0];
          jobState.total = last[1];
          jobState.phase = "rendering";
        }
        // Sniff the phase state
        if (/Bundled/i.test(textChunk)) {
          if (jobState.phase === "starting") jobState.phase = "bundling";
        }
        if (/Found composition/i.test(textChunk) || /Rendering/i.test(textChunk)) {
          if (jobState.phase === "bundling" || jobState.phase === "starting") {
            jobState.phase = "rendering";
          }
        }
        if (/Encoding|Stitching/i.test(textChunk)) {
          jobState.phase = "encoding";
        }
      };

      const errChunks = [];
      child.stdout.on("data", (c) => {
        const s = c.toString("utf-8");
        process.stdout.write(`[remotion] ${s}`);
        parseProgress(s);
      });
      child.stderr.on("data", (c) => {
        const s = c.toString("utf-8");
        process.stderr.write(`[remotion] ${s}`);
        errChunks.push(s);
        // Remotion often writes progress to stderr too
        parseProgress(s);
      });

      child.on("error", (err) => {
        jobState.phase = "error";
        jobState.error = `spawn failed: ${err.message}`;
        jobState.finishedAt = Date.now();
        renderLock.busy = false;
      });

      child.on("close", async (code) => {
        try {
          await unlink(propsPath);
        } catch {
          /* ignore */
        }
        if (code === 0) {
          jobState.phase = "done";
          jobState.mp4Url = `/public-files/out/${encodeURIComponent(mp4Name)}`;
          jobState.mp4Path = mp4OutPath;
          // Max out current/total at the end so the frontend progress bar doesn't stop at 99%
          if (jobState.total > 0) jobState.current = jobState.total;
        } else {
          jobState.phase = "error";
          jobState.error = errChunks.join("").trim() || `render exited code ${code}`;
        }
        jobState.finishedAt = Date.now();
        renderLock.busy = false;
      });
    } catch (err) {
      jobState.phase = "error";
      jobState.error = `render setup failed: ${err.message}`;
      jobState.finishedAt = Date.now();
      renderLock.busy = false;
    }
  })();
}

/** GET /api/render-mp4/status?jobId=xxx
 *  → 200 { phase, current, total, mp4Url?, mp4Path?, error?, elapsedMs }
 *  → 404 if jobId unknown / GC-expired
 *
 *  The frontend polls every 250ms until phase=done|error.
 */
function handleRenderMp4Status(req, res, url) {
  const jobId = url.searchParams.get("jobId");
  if (!jobId) return sendError(res, 400, "missing jobId");
  const st = renderJobs.get(jobId);
  if (!st) return sendError(res, 404, "unknown jobId (may have expired and been GC'd)");
  sendJson(res, 200, {
    phase: st.phase,
    current: st.current,
    total: st.total,
    mp4Url: st.mp4Url,
    mp4Path: st.mp4Path,
    error: st.error,
    elapsedMs: (st.finishedAt ?? Date.now()) - st.startedAt,
  });
}

/** GET /api/library/index
 *  Step 7: return the contents of public/library-index.json.
 *  Dedicated endpoint (doesn't reuse handleStatic's bucket system); the path semantics are clear. */
async function handleLibraryIndex(req, res) {
  const indexPath = resolve(PROJECT_ROOT, "public", "library-index.json");
  try {
    const buf = await readFile(indexPath);
    res.writeHead(200, withCors({
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": buf.length,
    }));
    res.end(buf);
  } catch (err) {
    return sendError(res, 404, `library-index.json does not exist (run node scripts/build-library-index.mjs first): ${err.message}`);
  }
}

/** GET /api/library/song?path=<rel>
 *  Step 7: proxy the Sky1984 library to the frontend (the Electron sandbox can't connect cross-origin directly).
 *  Local LRU cache (out/_library_cache/<sha1>.json) + jsDelivr CDN primary / GitHub raw fallback.
 *
 *  rel looks like "Chinese/A/Aiyue..txt" (forward slash, relative to Songs/).
 *  Returns the raw Sky JSON text (not parsed, format unchanged). */
async function handleLibrarySong(req, res, url) {
  const path = url.searchParams.get("path");
  if (!path || typeof path !== "string") return sendError(res, 400, "missing path");
  if (path.length > 500) return sendError(res, 400, "path too long");
  // Security: validate per path segment (cannot reject the literal ".." — filenames may contain double dots, e.g. "Aiyue..txt")
  if (path.includes("\\") || path.startsWith("/") || /^[a-z]+:/i.test(path)) {
    return sendError(res, 400, "invalid path");
  }
  for (const seg of path.split("/")) {
    if (seg === "" || seg === "." || seg === "..") {
      return sendError(res, 400, "invalid path segment");
    }
  }

  // Cache key = sha1(path)
  const cacheKey = createHash("sha1").update(path).digest("hex");
  const cachePath = resolve(LIBRARY_CACHE_DIR, `${cacheKey}.json`);

  // HIT
  try {
    const buf = await readFile(cachePath);
    res.writeHead(200, withCors({
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": buf.length,
      "X-Cache": "HIT",
    }));
    res.end(buf);
    return;
  } catch {
    /* miss → fetch */
  }

  // MISS: try jsDelivr first, fall back to GitHub raw
  const encodedPath = path.split("/").map(encodeURIComponent).join("/");
  const jsdelivrUrl = `https://cdn.jsdelivr.net/gh/Ai-Vonie/Sky1984-Sheets-Collection@master/Songs/${encodedPath}`;
  const githubRawUrl = `https://raw.githubusercontent.com/Ai-Vonie/Sky1984-Sheets-Collection/master/Songs/${encodedPath}`;

  let text = null;
  let lastErr = "";
  for (const tryUrl of [jsdelivrUrl, githubRawUrl]) {
    try {
      const r = await fetch(tryUrl, { redirect: "follow" });
      if (!r.ok) {
        lastErr = `${tryUrl} → ${r.status}`;
        continue;
      }
      text = await r.text();
      break;
    } catch (err) {
      lastErr = `${tryUrl} → ${err.message}`;
    }
  }
  if (text === null) {
    return sendError(res, 502, `remote fetch failed: ${lastErr}`);
  }

  // Write cache (failure does not block the response)
  try {
    await mkdir(LIBRARY_CACHE_DIR, { recursive: true });
    await writeFile(cachePath, text, "utf-8");
  } catch {
    /* a failed cache write is not fatal */
  }

  const buf = Buffer.from(text, "utf-8");
  res.writeHead(200, withCors({
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": buf.length,
    "X-Cache": "MISS",
  }));
  res.end(buf);
}

/** GET /public-files/songs/<file> or /public-files/out/<file> */
async function handleStatic(req, res, subPath) {
  // subPath looks like "songs/xxx.wav" or "out/xxx.mp4"
  const segments = subPath.split("/").filter(Boolean);
  if (segments.length < 2) return sendError(res, 404, "not found");
  const bucket = segments[0];
  const rest = segments.slice(1).map(decodeURIComponent).join(sep);

  let rootDir;
  if (bucket === "songs") rootDir = SONGS_DIR;
  else if (bucket === "out") rootDir = OUT_DIR;
  else return sendError(res, 404, "unknown bucket");

  // Filename security check: disallow ..
  if (rest.includes("..")) return sendError(res, 400, "path traversal");
  const full = resolve(rootDir, rest);
  if (!isInside(rootDir, full)) return sendError(res, 400, "path traversal");

  try {
    const st = await stat(full);
    if (!st.isFile()) return sendError(res, 404, "not a file");
    const ct = contentTypeFor(extname(full));
    const total = st.size;

    // Support HTTP Range (206 Partial Content) — required for scrubbing audio/video.
    // Browser/Electron <audio> sends `Range: bytes=N-M` when seeking; without Range support, seeking won't work.
    const rangeHeader = req.headers["range"];
    if (rangeHeader && /^bytes=/.test(rangeHeader)) {
      // Parse "bytes=START-END" or "bytes=START-" (END defaults to total-1)
      const m = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
      if (!m) {
        res.writeHead(416, withCors({ "Content-Range": `bytes */${total}` }));
        res.end();
        return;
      }
      let start = m[1] === "" ? NaN : Number(m[1]);
      let end = m[2] === "" ? total - 1 : Number(m[2]);
      // Suffix range "bytes=-N" = the last N bytes
      if (m[1] === "" && m[2] !== "") {
        start = Math.max(0, total - Number(m[2]));
        end = total - 1;
      }
      if (!Number.isFinite(start) || start < 0 || start >= total || end >= total || start > end) {
        res.writeHead(416, withCors({ "Content-Range": `bytes */${total}` }));
        res.end();
        return;
      }
      const chunkSize = end - start + 1;
      res.writeHead(206, withCors({
        "Content-Type": ct,
        "Content-Length": chunkSize,
        "Content-Range": `bytes ${start}-${end}/${total}`,
        "Accept-Ranges": "bytes",
        "Cache-Control": "no-store",
      }));
      const stream = createReadStream(full, { start, end });
      stream.on("error", () => { try { res.destroy(); } catch { /* ignore */ } });
      stream.pipe(res);
      return;
    }

    // Full 200 response — still declare Accept-Ranges so the client knows it can seek
    res.writeHead(200, withCors({
      "Content-Type": ct,
      "Content-Length": total,
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-store",
    }));
    const stream = createReadStream(full);
    stream.on("error", () => { try { res.destroy(); } catch { /* ignore */ } });
    stream.pipe(res);
  } catch (err) {
    if (err.code === "ENOENT") return sendError(res, 404, "not found");
    sendError(res, 500, `static read failed: ${err.message}`);
  }
}

// ---------------- Route dispatch ----------------

async function dispatch(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const { pathname } = url;

  // OPTIONS preflight
  if (req.method === "OPTIONS") {
    res.writeHead(204, withCors());
    res.end();
    return;
  }

  if (req.method === "GET" && pathname === "/api/health") {
    return handleHealth(req, res);
  }
  if (req.method === "GET" && pathname === "/api/songs") {
    return handleListSongs(req, res);
  }
  if (pathname.startsWith("/api/songs/")) {
    const name = decodeURIComponent(pathname.slice("/api/songs/".length));
    if (req.method === "GET") return handleGetSong(req, res, name);
    if (req.method === "PUT") return handlePutSong(req, res, name);
    return sendError(res, 405, "method not allowed");
  }
  if (req.method === "POST" && pathname === "/api/synth") {
    return handleSynth(req, res);
  }
  if (req.method === "POST" && pathname === "/api/render") {
    return handleRender(req, res);
  }
  if (req.method === "POST" && pathname === "/api/sky2keys") {
    return handleSky2Keys(req, res);
  }
  if (req.method === "POST" && pathname === "/api/synth-notes") {
    return handleSynthFromNotes(req, res);
  }
  if (req.method === "POST" && pathname === "/api/render-mp4") {
    return handleRenderMp4(req, res);
  }
  if (req.method === "GET" && pathname === "/api/render-mp4/status") {
    return handleRenderMp4Status(req, res, url);
  }
  if (req.method === "GET" && pathname === "/api/library/index") {
    return handleLibraryIndex(req, res);
  }
  if (req.method === "GET" && pathname === "/api/library/song") {
    return handleLibrarySong(req, res, url);
  }
  if (req.method === "GET" && pathname.startsWith("/public-files/")) {
    return handleStatic(req, res, pathname.slice("/public-files/".length));
  }

  sendError(res, 404, `no route for ${req.method} ${pathname}`);
}

// ---------------- Server startup ----------------

const server = createServer(async (req, res) => {
  const start = Date.now();
  const tag = `[${new Date().toISOString()}] ${req.method} ${req.url}`;
  try {
    await dispatch(req, res);
  } catch (err) {
    // Fallback: dispatch should have handled it internally, but in case a throw slipped through
    if (!res.headersSent) sendError(res, 500, `unhandled: ${err.message}`);
  } finally {
    const dur = Date.now() - start;
    // Use process.stdout.write instead of console.log (per project rules)
    process.stdout.write(`${tag} → ${res.statusCode} ${dur}ms\n`);
  }
});

// Graceful shutdown: reject new connections, wait for in-flight requests to finish.
let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  process.stdout.write(`\n[editor-server] received ${signal}, shutting down...\n`);
  server.close(() => {
    process.stdout.write("[editor-server] closed.\n");
    process.exit(0);
  });
  // Fallback: force-exit if not done after 5 seconds
  setTimeout(() => {
    process.stdout.write("[editor-server] force exit after timeout.\n");
    process.exit(1);
  }, 5000).unref();
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

server.listen(PORT, HOST, () => {
  process.stdout.write(`[editor-server v${VERSION}] listening on http://${HOST}:${PORT}\n`);
  process.stdout.write(`  project root: ${PROJECT_ROOT}\n`);
  process.stdout.write(`  songs dir:    ${SONGS_DIR}\n`);
  process.stdout.write(`  out dir:      ${OUT_DIR}\n`);
  process.stdout.write(`  cors origin:  ${ALLOW_ORIGIN}\n`);
});
