// Sky community score JSON (Sky Music Nightly / genshin-music columns format, or Sky Studio's
// songNotes/time format) → this project's numbered notation (jianpu) .txt (with precise rhythm).
// This is the "Sky JSON → .txt" converter, which fixes the
// "rhythm drifts when reading by eye" problem.
//
// Usage:
//   node scripts/sky2score.mjs <input.json|URL> [--cpb 4] [--bpb 4] [--melody] [--max-keys 3] [-o out.txt]
//   --cpb N        columns per beat (column = smallest time step). Default 4 (Sky scores are mostly a 16th-note grid / 4·4 time).
//   --bpb N        beats per bar, default 4.
//   --melody       keep only the highest note of each column (single melody line); by default keep the whole column (chord), faithfully reproducing the Sky arrangement.
//   --max-keys N   keep at most N keys per column (trim top keys high-to-low, discarding extra bass/accompaniment). Default 3
//                  —— Sky's physical three-finger controller constraint, hard-enforced; disable with `--max-keys 0`.
//   -o PATH        output path; defaults to public/songs/<name>.txt based on the song name.
//
// Timing model: Sky Music Nightly's bpm = column rate (columns/min), so one column = 60/bpm seconds.
// Taking 1 column = 1/cpb beat gives txtBpm = bpm/cpb, and each note's duration = (number of columns to the next onset)/cpb beats —
// so playback duration exactly reproduces the original.
import { readFileSync, writeFileSync } from "node:fs";

/** keyIndex 0-14 → numbered-notation token (degree + octave marker).
 *  Uses the Sky-player numbered-notation convention:
 *    keys 1-7  = keyIndex 0-6  → degrees 1-7, **no dot** (middle register, C4 octave)
 *    keys 8-14 = keyIndex 7-13 → degrees 1-7, **upper dot `'`** (high register, C5 octave)
 *    key 15    = keyIndex 14   → degree 1, **double upper dot `''`** (super-high do, C6)
 *  This differs from keymap.ts's low/mid/high tiers (mislabeled C3-C5) — that is the project's
 *  original wrong octave mapping, pending a full migration; this converter prioritizes a single
 *  consistent upper-register notation (no `,` lower dot). */
export function keyIndexToToken(k) {
  if (!Number.isInteger(k) || k < 0 || k > 14) {
    throw new Error(`invalid keyIndex: ${k} (must be 0-14)`);
  }
  if (k < 7) return `${k + 1}`;
  if (k < 14) return `${k - 6}'`;
  return "1''";
}

/** Parse one Sky key: a number 0-14, or "1Key7" (Sky Studio), etc., normalized to keyIndex 0-14. */
export function parseSkyKey(key) {
  if (typeof key === "number") return key;
  const named = String(key).match(/Key(\d+)/i);
  if (named) return Number(named[1]);
  const tail = String(key).match(/(\d+)\s*$/);
  if (tail) return Number(tail[1]);
  throw new Error(`cannot parse Sky key: ${JSON.stringify(key)}`);
}

/** Duration (beats, quantized to multiples of 0.25) → {suffix, dashes}:
 *  suffix is appended to the token (''=quarter / '_'=eighth / '__'=sixteenth / '.'=dotted / '_.'=dotted eighth),
 *  followed by `dashes` extension dashes `-` (each adds +1 beat). */
export function durationToSuffix(beats) {
  const EPS = 1e-6;
  let whole = Math.floor(beats + EPS);
  let frac = Math.round((beats - whole) * 4) / 4; // quantize to 0/.25/.5/.75
  if (frac >= 1) {
    whole += 1;
    frac = 0;
  }
  if (frac === 0) return { suffix: "", dashes: Math.max(0, whole - 1) };
  if (frac === 0.25) return { suffix: "__", dashes: whole };
  if (frac === 0.5) {
    // Dotted quarter (1.5) reads more easily; fall back to eighth when under 1 beat
    return whole >= 1 ? { suffix: ".", dashes: whole - 1 } : { suffix: "_", dashes: 0 };
  }
  return { suffix: "_.", dashes: whole }; // 0.75
}

/** A column's keyIndices (already sorted high-to-low) + duration suffix → one body token (single note or chord). */
export function notesToToken(keyIndices, suffix) {
  const toks = keyIndices.map(keyIndexToToken);
  if (toks.length === 1) return toks[0] + suffix;
  return `(${toks.join(" ")})${suffix}`;
}

/** Extract the column grid from a Sky song object: [{col, keys:[keyIndex...]}] (non-empty columns only).
 *  Supports three formats:
 *    1) `columns` (Music Nightly): [[tempoChg, [[keyIdx, layer], ...]], ...]
 *    2) `songNotes` (Sky Studio legacy object): [{key, time}, ...]
 *    3) `notes`    (Sky Studio v2 array): [[keyIdx, timeMs, layer], ...]
 *  ② and ③ are quantized to column numbers by the columnBpm column rate; ① is already a column grid. */
function extractOnsets(song, columnBpm) {
  if (Array.isArray(song.columns) && song.columns.length > 0) {
    const onsets = [];
    song.columns.forEach((c, i) => {
      const notes = c[1] || [];
      if (notes.length === 0) return;
      const keys = [...new Set(notes.map((n) => parseSkyKey(n[0])))].sort((a, b) => b - a);
      onsets.push({ col: i, keys });
    });
    return { onsets, numCols: song.columns.length };
  }
  // Normalize the two time-quantized formats to [{key, time}], then share one quantization path.
  let timed = null;
  if (Array.isArray(song.songNotes) && song.songNotes.length > 0) {
    timed = song.songNotes.map((n) => ({ key: n.key, time: n.time }));
  } else if (Array.isArray(song.notes) && song.notes.length > 0 && Array.isArray(song.notes[0])) {
    // Sky Studio v2: [[keyIndex, timeMs, layer], ...]
    timed = song.notes.map((n) => ({ key: n[0], time: n[1] }));
  }
  if (timed) {
    const msPerCol = 60000 / columnBpm;
    const byCol = new Map();
    for (const n of timed) {
      const col = Math.round(n.time / msPerCol);
      if (!byCol.has(col)) byCol.set(col, new Set());
      byCol.get(col).add(parseSkyKey(n.key));
    }
    const onsets = [...byCol.keys()]
      .sort((a, b) => a - b)
      .map((col) => ({ col, keys: [...byCol.get(col)].sort((a, b) => b - a) }));
    const numCols = onsets.length ? onsets[onsets.length - 1].col + 1 : 0;
    return { onsets, numCols };
  }
  throw new Error("JSON has neither columns nor songNotes nor notes(v2 array); cannot convert");
}

/** Trim top keys high-to-low down to maxKeys (Sky's three-finger controller constraint). maxKeys<=0 means no trim.
 *  Returns { onsets, truncated } (onsets trimmed in place; truncated = number of columns trimmed). */
export function enforceMaxKeys(onsets, maxKeys) {
  if (!maxKeys || maxKeys <= 0) return { onsets, truncated: 0 };
  let truncated = 0;
  for (const o of onsets) {
    if (o.keys.length > maxKeys) {
      o.keys = o.keys.slice(0, maxKeys); // keys already sorted descending, so slice(0,N) takes the highest N
      truncated++;
    }
  }
  return { onsets, truncated };
}

/** Sky song object → this project's .txt text. */
export function skyToScore(song, opts = {}) {
  const columnBpm = Number(song.bpm) || 220;
  const cpb = opts.cpb || 4;
  const bpb = opts.bpb || 4;
  const melodyOnly = !!opts.melody;
  // maxKeys defaults to 3 (Sky hard constraint, CLAUDE.md / SKILL rule #3); pass 0 explicitly to disable.
  const maxKeys = opts.maxKeys === undefined ? 3 : opts.maxKeys;
  const txtBpm = Number((columnBpm / cpb).toFixed(3));

  const { onsets, numCols } = extractOnsets(song, columnBpm);
  if (onsets.length === 0) throw new Error("no notes found");
  const { truncated } = enforceMaxKeys(onsets, maxKeys);
  if (truncated > 0 && opts.warn !== false) {
    // Write to stderr so as not to pollute stdout (used by script pipelines)
    console.warn(
      `[sky2score] WARNING: ${truncated} column(s) exceeded ${maxKeys} keys; trimmed top keys high-to-low (Sky three-finger controller constraint)`,
    );
  }

  // Each onset's duration = number of columns to the next onset / cpb; the last extends to the end.
  const items = []; // {startBeat, token}
  for (let i = 0; i < onsets.length; i++) {
    const cur = onsets[i];
    const nextCol = i + 1 < onsets.length ? onsets[i + 1].col : numCols;
    const durBeats = Math.max(1 / cpb, (nextCol - cur.col) / cpb);
    const keys = melodyOnly ? [cur.keys[0]] : cur.keys;
    const { suffix, dashes } = durationToSuffix(durBeats);
    let token = notesToToken(keys, suffix);
    for (let d = 0; d < dashes; d++) token += " -";
    items.push({ startBeat: cur.col / cpb, token });
  }

  // Leading silence (first note not in column 0): insert a rest.
  const lead = onsets[0].col / cpb;
  const head = [];
  if (lead >= 1 / cpb) {
    const { suffix, dashes } = durationToSuffix(lead);
    let t = "0" + suffix;
    for (let d = 0; d < dashes; d++) t += " -";
    head.push({ startBeat: 0, token: t });
  }
  const all = [...head, ...items];

  // Insert `|` per bar, with a line break every 4 bars (layout only; the render layer re-splits bars by beatsPerBar).
  let body = "";
  let curBar = -1;
  let lineBars = 0;
  for (const { startBeat, token } of all) {
    const bar = Math.floor(startBeat / bpb + 1e-6);
    if (bar !== curBar) {
      if (curBar !== -1) {
        body += " |";
        lineBars += bar - curBar;
        if (lineBars >= 4) {
          body += "\n";
          lineBars = 0;
        } else {
          body += " ";
        }
      }
      curBar = bar;
    } else {
      body += " ";
    }
    body += token;
  }

  const name = song.name || "untitled";
  const srcKey = song.pitch ? `original key ${song.pitch}, ` : "";
  const maxKeysLine =
    maxKeys > 0
      ? `# Sky hard constraint <=${maxKeys} keys/column${truncated > 0 ? `; ${truncated} column(s) originally exceeded and had top keys trimmed high-to-low` : ""}.\n`
      : "";
  const header =
    `# ${name} — auto-converted from Sky community score JSON by scripts/sky2score.mjs (precise rhythm).\n` +
    `# ${srcKey}column rate bpm=${columnBpm}; taking ${cpb} columns/beat → this score's bpm=${txtBpm}. movable-do, synth plays in C.\n` +
    maxKeysLine +
    `name: ${name}\n` +
    `bpm: ${txtBpm}\n` +
    `beatsPerBar: ${bpb}\n` +
    `---\n`;
  return header + body + "\n";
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
  const opts = { melody: false };
  let input = null;
  let out = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--melody") opts.melody = true;
    else if (a === "--cpb") opts.cpb = Number(argv[++i]);
    else if (a === "--bpb") opts.bpb = Number(argv[++i]);
    else if (a === "--max-keys") opts.maxKeys = Number(argv[++i]);
    else if (a === "-o") out = argv[++i];
    else if (!input) input = a;
  }
  return { input, out, opts };
}

async function main() {
  const { input, out, opts } = parseArgs(process.argv.slice(2));
  if (!input) {
    console.error("Usage: node scripts/sky2score.mjs <input.json|URL> [--cpb 4] [--bpb 4] [--melody] [-o out.txt]");
    process.exit(1);
  }
  const raw = await loadInput(input);
  const json = JSON.parse(raw);
  const song = Array.isArray(json) ? json[0] : json;
  const txt = skyToScore(song, opts);
  const outPath = out || `public/songs/${song.name || "untitled"}.txt`;
  writeFileSync(outPath, txt, "utf8");
  const beats = txt.length; // informational only
  console.log(`wrote ${outPath}  (name=${song.name}, columnBpm=${song.bpm}, cpb=${opts.cpb || 4}, ${beats}B)`);
}

// Run main only when executed as a script (not when imported by tests).
if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("sky2score.mjs")) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
