// Sky community score JSON → raw "key events + millisecond timestamps + BPM" data (.json + .csv).
//
// MVP goal: split the Sky JSON into the cleanest intermediate format, from which downstream
// consumers (video render / editor / other tools) all read. No simplification, quantization,
// or chord merging; faithfully preserves the absolute time of every onset.
//
// Input: 3 Sky JSON variants (exactly matching sky2score.mjs extractOnsets)
//   1) columns      (Music Nightly): {bpm, columns:[[tempoChg, [[keyIdx,layer],...]],...]}
//      —— bpm = column rate (columns/min); time of column i = i * 60000/bpm (ms)
//   2) songNotes    (Sky Studio legacy object): {bpm, songNotes:[{key,time},...]}
//      —— time is already absolute ms
//   3) notes (v2)   (Sky Studio new array): {bpm, notes:[[keyIdx,timeMs,layer],...]}
//      —— timeMs is already absolute ms
//
// Output (base name <out>):
//   <out>.json: {name, bpm, source, notes:[{t_ms, key}, ...]}
//   <out>.csv : t_ms,key,bpm  (chord = multiple rows with same t_ms; ascending by t_ms)
//
// Key conventions:
//   - key = **Sky physical key number 1-15** (not keyIndex 0-14; so downstream maps directly to game keys)
//   - bpm = the bpm field from the original Sky JSON, **not divided by cpb** (in the columns variant it is the
//          column rate, not the musical BPM; downstream consumers that need musical BPM divide by 4 themselves).
//   - No chord merging, no duration quantization, no top-key trimming — emit all data as-is.
//
// Usage:
//   node scripts/sky2keys.mjs <input.json|URL> [-o <out_base>]
//   default out_base = out/<name>
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { parseSkyKey } from "./sky2score.mjs";

/** Extract raw key events from a Sky song object → {bpm, source, events:[{key, t_ms}, ...]}.
 *  - key stays 1-15 (already +1, not 0-14).
 *  - t_ms is a float (60000/bpm may be non-integer in the columns variant); not rounded, left to downstream.
 *  - multiple keys at one time point each get their own row (chords not merged).
 *  - ascending by t_ms; within the same t_ms, ascending by key (stable output). */
export function extractKeyEvents(song) {
  const bpm = Number(song.bpm);
  if (!Number.isFinite(bpm) || bpm <= 0) {
    throw new Error(`invalid bpm: ${JSON.stringify(song.bpm)}`);
  }

  let events;
  let source;

  if (Array.isArray(song.columns) && song.columns.length > 0) {
    source = "columns";
    const msPerCol = 60000 / bpm;
    events = [];
    song.columns.forEach((c, i) => {
      const notes = c?.[1];
      if (!Array.isArray(notes) || notes.length === 0) return;
      const t_ms = i * msPerCol;
      for (const n of notes) {
        events.push({ key: parseSkyKey(n[0]) + 1, t_ms });
      }
    });
  } else if (Array.isArray(song.songNotes) && song.songNotes.length > 0) {
    source = "songNotes";
    events = song.songNotes.map((n) => ({
      key: parseSkyKey(n.key) + 1,
      t_ms: Number(n.time),
    }));
  } else if (
    Array.isArray(song.notes) &&
    song.notes.length > 0 &&
    Array.isArray(song.notes[0])
  ) {
    source = "notes_v2";
    events = song.notes.map((n) => ({
      key: parseSkyKey(n[0]) + 1,
      t_ms: Number(n[1]),
    }));
  } else {
    throw new Error("JSON has neither columns nor songNotes nor notes(v2 array); cannot convert");
  }

  if (events.length === 0) throw new Error("no key events found");

  // Bounds check (key in 1-15) + valid t_ms
  for (const e of events) {
    if (!Number.isInteger(e.key) || e.key < 1 || e.key > 15) {
      throw new Error(`invalid key: ${e.key} (must be 1-15)`);
    }
    if (!Number.isFinite(e.t_ms) || e.t_ms < 0) {
      throw new Error(`invalid t_ms: ${e.t_ms}`);
    }
  }

  events.sort((a, b) => a.t_ms - b.t_ms || a.key - b.key);
  return { bpm, source, events };
}

/** events → CSV text (header t_ms,key,bpm; bpm column repeated per row so each line is self-contained). */
export function eventsToCsv(bpm, events) {
  const lines = ["t_ms,key,bpm"];
  for (const e of events) {
    // Keep t_ms to 3 decimals (millisecond precision is enough; avoids long fractions like 60000/220)
    const t = Number.isInteger(e.t_ms) ? e.t_ms : Number(e.t_ms.toFixed(3));
    lines.push(`${t},${e.key},${bpm}`);
  }
  return lines.join("\n") + "\n";
}

/** events → "timetable" plain text (human-readable).
 *  Each line: `<sec>s : <key> <key> ...` (grouped by t_ms; keys at the same t_ms ascending, space-separated).
 *  Good for reading the rhythm at a glance. */
export function eventsToTimedText(meta) {
  const { name, bpm, source, events } = meta;
  const spanS = events.length > 0 ? events[events.length - 1].t_ms / 1000 : 0;
  const lines = [
    `# Key score (by time point) — ${name || "untitled"}`,
    `# bpm=${bpm}  source=${source}  ${events.length} events  span ${spanS.toFixed(2)}s`,
    `# Each line: <sec>s : keys pressed simultaneously at that moment (Sky physical keys 1-15, space-separated)`,
    "",
  ];
  // Group by t_ms
  const grouped = new Map(); // t_ms → key[]
  for (const e of events) {
    if (!grouped.has(e.t_ms)) grouped.set(e.t_ms, []);
    grouped.get(e.t_ms).push(e.key);
  }
  for (const [t_ms, keys] of [...grouped.entries()].sort((a, b) => a[0] - b[0])) {
    const t = (t_ms / 1000).toFixed(3);
    const k = keys.sort((a, b) => a - b).map((x) => String(x).padStart(2, " ")).join(" ");
    lines.push(`${t.padStart(8, " ")}s : ${k}`);
  }
  return lines.join("\n") + "\n";
}

/** events → "keyboard map" ASCII grid (Sky 3×5 key layout visualization).
 *  Sky keys (CLAUDE.md convention):
 *     1  2  3  4  5
 *     6  7  8  9 10
 *    11 12 13 14 15
 *  Each moment draws a small 3×5 board: pressed positions show the key number (right-aligned 2 chars), unpressed show `·`. */
export function eventsToGridText(meta) {
  const { name, bpm, source, events } = meta;
  const spanS = events.length > 0 ? events[events.length - 1].t_ms / 1000 : 0;
  const lines = [
    `# Key score (keyboard visualization) — ${name || "untitled"}`,
    `# bpm=${bpm}  source=${source}  ${events.length} events  span ${spanS.toFixed(2)}s`,
    `# Sky key layout (3 rows × 5 cols):`,
    `#    1  2  3  4  5`,
    `#    6  7  8  9 10`,
    `#   11 12 13 14 15`,
    `# Each block: <sec>s followed by 3 keyboard-snapshot rows (pressed=key number, unpressed=·)`,
    "",
  ];
  const grouped = new Map();
  for (const e of events) {
    if (!grouped.has(e.t_ms)) grouped.set(e.t_ms, new Set());
    grouped.get(e.t_ms).add(e.key);
  }
  for (const [t_ms, keySet] of [...grouped.entries()].sort((a, b) => a[0] - b[0])) {
    const t = (t_ms / 1000).toFixed(3);
    lines.push(`${t.padStart(8, " ")}s`);
    for (let row = 0; row < 3; row++) {
      const cells = [];
      for (let col = 0; col < 5; col++) {
        const key = row * 5 + col + 1; // 1..15
        cells.push(keySet.has(key) ? String(key).padStart(2, " ") : " ·");
      }
      lines.push("         " + cells.join(" "));
    }
    lines.push("");
  }
  return lines.join("\n");
}

/** events → JSON text (keeps name / source / bpm / notes). */
export function eventsToJson(meta) {
  const { name, bpm, source, events } = meta;
  const notes = events.map((e) => ({
    t_ms: Number.isInteger(e.t_ms) ? e.t_ms : Number(e.t_ms.toFixed(3)),
    key: e.key,
  }));
  return JSON.stringify({ name: name || "untitled", bpm, source, notes }, null, 2) + "\n";
}

async function loadInput(src) {
  if (/^https?:\/\//i.test(src)) {
    const res = await fetch(src);
    if (!res.ok) throw new Error(`download failed ${res.status}: ${src}`);
    return await res.text();
  }
  return readFileSync(src, "utf8");
}

function parseArgs(argv) {
  let input = null;
  let out = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-o") out = argv[++i];
    else if (!input) input = a;
  }
  return { input, out };
}

async function main() {
  const { input, out } = parseArgs(process.argv.slice(2));
  if (!input) {
    console.error("Usage: node scripts/sky2keys.mjs <input.json|URL> [-o <out_base>]");
    console.error("  Output: <out_base>.json + <out_base>.csv");
    console.error("  default out_base = out/<name>");
    process.exit(1);
  }
  const raw = await loadInput(input);
  const json = JSON.parse(raw);
  const song = Array.isArray(json) ? json[0] : json;

  const { bpm, source, events } = extractKeyEvents(song);
  const name = song.name || "untitled";
  const base = out || `out/${name}`;

  // Auto-create the directory (out/ exists by default, but a -o pointing elsewhere may not)
  const dir = dirname(base);
  if (dir && dir !== ".") {
    try {
      mkdirSync(dir, { recursive: true });
    } catch {
      /* already exists */
    }
  }

  const jsonText = eventsToJson({ name, bpm, source, events });
  const csvText = eventsToCsv(bpm, events);
  writeFileSync(`${base}.json`, jsonText, "utf8");
  writeFileSync(`${base}.csv`, csvText, "utf8");

  const span = events.length > 0 ? events[events.length - 1].t_ms : 0;
  console.log(
    `wrote ${base}.json + ${base}.csv  (name=${name}, source=${source}, bpm=${bpm}, ${events.length} events, span ${(span / 1000).toFixed(2)}s)`,
  );
}

// Run main only when executed as a script (not when imported by tests).
if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("sky2keys.mjs")) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
