/**
 * Fetch wrapper for editor-server.mjs (http://localhost:5174).
 * Every call returns a Promise; errors throw uniformly (status + backend error string).
 */

// Force IPv4: on Windows `localhost` resolves to [::1] (IPv6) first. If another
// project on the same machine holds IPv6:5174, the request is misrouted there
// (returning unrelated 404/200). Pin to 127.0.0.1 to bypass the trap of two
// processes sharing the same port number across IPv4/IPv6.
const API_BASE = "http://127.0.0.1:5174";

export interface SongMeta {
  name: string;
  bpm: number | null;
  mtime: string;
  sizeBytes: number;
}

async function check(res: Response): Promise<Response> {
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`[${res.status}] ${res.statusText} ${body}`.trim());
  }
  return res;
}

export async function listSongs(): Promise<SongMeta[]> {
  const res = await fetch(`${API_BASE}/api/songs`);
  await check(res);
  return res.json();
}

export async function loadSong(name: string): Promise<string> {
  const res = await fetch(`${API_BASE}/api/songs/${encodeURIComponent(name)}`);
  await check(res);
  return res.text();
}

export async function saveSong(name: string, text: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/songs/${encodeURIComponent(name)}`, {
    method: "PUT",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: text,
  });
  await check(res);
}

export async function synth(name: string, text?: string): Promise<{ wavUrl: string }> {
  const res = await fetch(`${API_BASE}/api/synth`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, text }),
  });
  await check(res);
  return res.json();
}

export async function render(name: string): Promise<{ mp4Url: string; durationMs: number }> {
  const res = await fetch(`${API_BASE}/api/render`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  await check(res);
  return res.json();
}

/** Resolve a backend-relative URL (e.g. /public-files/songs/xx.wav) to an absolute :5174 URL. */
export function absoluteUrl(relUrl: string): string {
  if (relUrl.startsWith("http")) return relUrl;
  return `${API_BASE}${relUrl}`;
}

export interface Sky2KeysResult {
  name: string;
  bpm: number;
  source: string;
  eventCount: number;
  spanMs: number;
  jsonText: string;
  csvText: string;
  /** Human-readable "timetable" text: one timestamp per line plus the key numbers at that moment. */
  timedText: string;
  /** ASCII "keyboard diagram" 3x5 grid: one block per timestamp; pressed shows key number, unpressed shows ·. */
  gridText: string;
}

/** Step 1 GUI: send Sky JSON text to the backend to convert into raw key events. Throws on failure (error message includes 4xx status). */
export async function sky2keys(jsonText: string): Promise<Sky2KeysResult> {
  const res = await fetch(`${API_BASE}/api/sky2keys`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonText }),
  });
  await check(res);
  return res.json();
}

export interface SynthNotesResult {
  wavUrl: string; // relative path; resolve with absoluteUrl()
  durationMs: number;
  sizeBytes: number;
  audioSec: number;
}

/** Step 3 GUI: send a notes array to the backend to synthesize a piano wav.
 *  CPU-heavy and runs one at a time (backend mutex); concurrent requests are rejected with 409. */
export async function synthNotes(
  name: string,
  bpm: number,
  notes: { t_ms: number; key: number }[],
  suffix: string,
): Promise<SynthNotesResult> {
  const res = await fetch(`${API_BASE}/api/synth-notes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, bpm, notes, suffix }),
  });
  await check(res);
  return res.json();
}

// ============= Step 6: editor → mp4 video render =============

export type RenderPhase = "starting" | "bundling" | "rendering" | "encoding" | "done" | "error";

export interface RenderProgress {
  phase: RenderPhase;
  current: number;
  total: number;
  mp4Url: string | null;
  mp4Path: string | null;
  error: string | null;
  elapsedMs: number;
}

/** Step 6: editor GridScore (already serializeGrid'd to .txt) + wav slot → mp4.
 *  Returns a jobId immediately; the frontend polls with pollRenderProgress until phase=done|error.
 *  Backend renderLock mutex: concurrent requests are rejected with 409. */
export async function renderMp4(
  name: string,
  scoreTxt: string,
  wavSlot: string,
): Promise<{ jobId: string }> {
  const res = await fetch(`${API_BASE}/api/render-mp4`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, scoreTxt, wavSlot }),
  });
  await check(res);
  return res.json();
}

/** Fetch the progress of a jobId once. Used by frontend polling. 404 = jobId expired and GC'd. */
export async function getRenderProgress(jobId: string): Promise<RenderProgress> {
  const res = await fetch(
    `${API_BASE}/api/render-mp4/status?jobId=${encodeURIComponent(jobId)}`,
  );
  await check(res);
  return res.json();
}

// ============= Step 7: Sky1984 song library =============

export interface LibraryEntry {
  /** Songs/-relative forward-slash path, e.g. "Chinese/A/Aiyue..txt". Used as the path param when fetching a song. */
  path: string;
  /** Bare filename with .txt stripped, e.g. "Aiyue.". Merged with name when searching. */
  filename: string;
  /** Top-level category, e.g. "Chinese" / "A" / "!0-15s". */
  category: string;
  /** Sub-category (only A-Z under Chinese); null for other categories. */
  sublevel: string | null;
  /** Raw .txt file size in bytes. */
  sizeBytes: number;
  /** root.name field inside the JSON; falls back to filename on parse failure. */
  name: string;
}

export interface LibraryIndex {
  generatedAt: string;
  source: string;
  total: number;
  errors: number;
  entries: LibraryEntry[];
}

/** Fetch on first drawer open; cache once at the component layer rather than fetching on every open. */
export async function loadLibraryIndex(): Promise<LibraryIndex> {
  const res = await fetch(`${API_BASE}/api/library/index`);
  await check(res);
  return res.json();
}

/** Fetch a single library song's raw Sky JSON text via backend proxy (jsDelivr primary, GitHub raw fallback, local LRU cache). */
export async function loadLibrarySong(path: string): Promise<string> {
  const res = await fetch(`${API_BASE}/api/library/song?path=${encodeURIComponent(path)}`);
  await check(res);
  return res.text();
}

/** Start a polling loop: fetch progress every 250ms until done|error, then call onDone.
 *  Returns a stop function (for cancellation on unmount). */
export function pollRenderProgress(
  jobId: string,
  onProgress: (p: RenderProgress) => void,
  onDone: (p: RenderProgress) => void,
  intervalMs = 250,
): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const tick = async () => {
    if (stopped) return;
    try {
      const p = await getRenderProgress(jobId);
      if (stopped) return;
      onProgress(p);
      if (p.phase === "done" || p.phase === "error") {
        onDone(p);
        return;
      }
    } catch (e) {
      if (stopped) return;
      // 404 / network error counts as done-error
      onDone({
        phase: "error",
        current: 0,
        total: 0,
        mp4Url: null,
        mp4Path: null,
        error: (e as Error).message,
        elapsedMs: 0,
      });
      return;
    }
    timer = setTimeout(tick, intervalMs);
  };
  tick();

  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}
