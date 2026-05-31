// Synthesize a chime-timbre WAV from a numbered-notation (jianpu) .txt (same source as the visuals, perfectly on beat).
// Usage: node scripts/synth.mjs public/songs/twinkle.txt  → generates a .wav in the same directory
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

export const SAMPLE_RATE = 44100;
const C4 = 261.6256;
// Semitones above the tonic for each degree of the C-major scale
const MAJOR_SEMITONES = [0, 2, 4, 5, 7, 9, 11];
// Octaves: low=C4 region, mid=C5 region, high=C6 region (consistent with keymap's key octaves)
const OCTAVE_SEMITONES = { low: 0, mid: 12, high: 24 };

/** Sky physical key number 1-15 → frequency (Hz). Follows the project's existing OCTAVE_SEMITONES
 *  convention, consistent with the .txt synthesis path:
 *   keys 1-7   = degrees 1-7 + no dot (mid region)  → C5-B5
 *   keys 8-14  = degrees 1-7 + upper dot (high region) → C6-B6
 *   key 15     = degree 1 + upper dot (high region)  → C6 (same pitch as 8; the project's sky-pitch-octave-bug is known, kept consistent for now) */
export function keyToFreq(key) {
  if (!Number.isInteger(key) || key < 1 || key > 15) {
    throw new Error(`invalid key: ${key} (must be 1-15)`);
  }
  // Degrees 1-7 (keys 1-7 map directly, keys 8-14 subtract 7, key 15 → 1)
  const degree = key <= 7 ? key : key <= 14 ? key - 7 : 1;
  // Octave: keys 1-7 = mid, keys 8-15 = high
  const octave = key <= 7 ? "mid" : "high";
  const semis = OCTAVE_SEMITONES[octave] + MAJOR_SEMITONES[degree - 1];
  return C4 * Math.pow(2, semis / 12);
}

function stripComment(line) {
  // '#' starts a comment, but '#1'–'#7' (sharps) are not comments
  for (let i = 0; i < line.length; i++) {
    if (line.charAt(i) === "#" && !/[1-7]/.test(line.charAt(i + 1))) {
      return line.slice(0, i);
    }
  }
  return line;
}

function tokenize(text) {
  const tokens = [];
  let i = 0;
  while (i < text.length) {
    const c = text.charAt(i);
    if (/\s/.test(c)) { i++; continue; }
    if (c === "|" || c === "-") { tokens.push(c); i++; continue; }
    if (c === "(") {
      const end = text.indexOf(")", i);
      if (end === -1) throw new Error("unclosed chord parenthesis");
      let j = end + 1;
      while (j < text.length && /[_.]/.test(text.charAt(j))) j++;
      tokens.push(text.slice(i, j));
      i = j;
      continue;
    }
    if (c === "{") {
      const end = text.indexOf("}", i);
      if (end === -1) throw new Error("unclosed tuplet group '{'");
      tokens.push(text.slice(i, end + 1));
      i = end + 1;
      continue;
    }
    if (/[0-9#b]/.test(c)) {
      let j = i + 1;
      while (j < text.length && /[0-9',’_.]/.test(text.charAt(j))) j++;
      tokens.push(text.slice(i, j));
      i = j;
      continue;
    }
    throw new Error(`invalid character: '${c}'`);
  }
  return tokens;
}

// Duration (beats): base 1 beat, each _ ×0.5, each . ×1.5 (consistent with parseScore)
function durationFromMarks(marks) {
  let dur = 1;
  for (const ch of marks) {
    if (ch === "_") dur *= 0.5;
    else if (ch === ".") dur *= 1.5;
  }
  return dur;
}

function noteToFreq(tok) {
  const m = tok.match(/^([#b]?)([1-7])([',’]*)$/);
  if (!m) throw new Error(`invalid note: '${tok}'`);
  const acc = m[1] === "#" ? 1 : m[1] === "b" ? -1 : 0;
  const degree = Number(m[2]);
  const marks = m[3] || "";
  const up = (marks.match(/['’]/g) || []).length;
  const down = (marks.match(/,/g) || []).length;
  const octave = up ? "high" : down ? "low" : "mid";
  const semis = OCTAVE_SEMITONES[octave] + MAJOR_SEMITONES[degree - 1] + acc;
  return C4 * Math.pow(2, semis / 12);
}

function parse(text) {
  const lines = text.split(/\r?\n/);
  const sep = lines.findIndex((l) => stripComment(l).trim() === "---");
  const headerLines = sep !== -1 ? lines.slice(0, sep) : [];
  const bodyLines = sep !== -1 ? lines.slice(sep + 1) : lines;

  let bpm = 120;
  for (const l of headerLines) {
    const m = stripComment(l).trim().match(/^bpm\s*:\s*(.+)$/i);
    if (m) bpm = Number(m[1]);
  }

  // Optional @chords section in the body: melody before it, accompaniment chords after (one bar per token)
  const chordSep = bodyLines.findIndex(
    (l) => stripComment(l).trim().toLowerCase() === "@chords",
  );
  const melodyLines = chordSep === -1 ? bodyLines : bodyLines.slice(0, chordSep);
  const chordBodyLines = chordSep === -1 ? [] : bodyLines.slice(chordSep + 1);

  // events: { freqs:[Hz] (empty for rest), start: beat, duration: beats }
  const events = [];
  let cursor = 0;
  for (const raw of melodyLines) {
    const content = stripComment(raw).trim();
    if (!content) continue;
    for (const tok of tokenize(content)) {
      if (tok === "|") continue;
      if (tok === "-") {
        const last = events[events.length - 1];
        if (!last) throw new Error("extension dash '-' has no preceding note");
        last.duration += 1;
        cursor += 1;
        continue;
      }
      if (tok.startsWith("{")) {
        // Tuplet group: split 1 beat evenly across the group
        const inner = tok.slice(1, -1).trim().split(/\s+/).filter(Boolean);
        if (inner.length === 0) throw new Error("empty tuplet group '{}'");
        const each = 1 / inner.length;
        for (const item of inner) {
          const freqs = item.startsWith("0") ? [] : [noteToFreq(item)];
          events.push({ freqs, start: cursor, duration: each });
          cursor += each;
        }
        continue;
      }
      let freqs;
      let marks;
      if (tok.startsWith("(")) {
        const close = tok.indexOf(")");
        const inner = tok.slice(1, close).trim().split(/\s+/).filter(Boolean);
        freqs = inner.map(noteToFreq);
        marks = tok.slice(close + 1);
      } else if (tok.startsWith("0")) {
        freqs = [];
        marks = tok.slice(1);
      } else {
        const mm = tok.match(/^([#b]?[1-7][',’]*)([_.]*)$/);
        if (!mm) throw new Error(`invalid note: '${tok}'`);
        freqs = [noteToFreq(mm[1])];
        marks = mm[2] || "";
      }
      const duration = durationFromMarks(marks);
      events.push({ freqs, start: cursor, duration });
      cursor += duration;
    }
  }

  // beatsPerBar (used to position chords by bar)
  let beatsPerBar = 4;
  for (const l of headerLines) {
    const m = stripComment(l).trim().match(/^beatsPerBar\s*:\s*(\d+)$/i);
    if (m) beatsPerBar = Number(m[1]);
  }

  // Chords: each (..) occupies 1 bar, struck lightly beat by beat (synced with the visuals); - extends, 0 is an empty bar
  const chordEvents = [];
  let measureIdx = 0;
  for (const raw of chordBodyLines) {
    const content = stripComment(raw).trim();
    if (!content) continue;
    for (const tok of tokenize(content)) {
      if (tok === "|") continue;
      if (tok === "-") {
        const last = chordEvents[chordEvents.length - 1];
        // Extend: add another bar struck beat by beat
        const baseFreqs = last ? last.freqs : null;
        if (baseFreqs) {
          for (let b = 0; b < beatsPerBar; b++) {
            chordEvents.push({ freqs: baseFreqs, start: (measureIdx * beatsPerBar) + b, duration: 1 });
          }
        }
        measureIdx++;
        continue;
      }
      if (tok === "0") { measureIdx++; continue; }
      if (!tok.startsWith("(")) throw new Error(`chord section only accepts (..) / - / 0: '${tok}'`);
      const close = tok.indexOf(")");
      const freqs = tok.slice(1, close).trim().split(/\s+/).filter(Boolean).map(noteToFreq);
      for (let b = 0; b < beatsPerBar; b++) {
        chordEvents.push({ freqs, start: (measureIdx * beatsPerBar) + b, duration: 1 });
      }
      measureIdx++;
    }
  }

  return { bpm, events, chordEvents, totalBeats: cursor };
}

// ─── Piano timbre = real sample playback (Salamander Grand Piano / Yamaha C5, CC-BY 3.0) ───
// Pure additive synthesis can't reach a grand piano's hammer/resonance/release character (no matter how
// you stack harmonics it stays "electronic"), so we use single-note samples: pick the nearest sample per note,
// resample to the target frequency (linear interpolation), use the sample's own natural decay tail,
// fade out at the end to prevent clicks, then normalize the whole thing to prevent clipping. Samples are
// spaced a minor third apart (A3..C7); pitch-shifting <=1.5 semitones is nearly lossless.
const SAMPLE_NAMES = ["A3","C4","Ds4","Fs4","A4","C5","Ds5","Fs5","A5","C6","Ds6","Fs6","A6","C7"];

/** Note name (e.g. C4 / Ds4=sharp) → MIDI number (C4=60, A4=69). */
function nameToMidi(name) {
  const m = name.match(/^([A-G])(s?)(\d)$/);
  if (!m) throw new Error(`invalid sample name: ${name}`);
  const semis = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]];
  return 12 * (Number(m[3]) + 1) + semis + (m[2] === "s" ? 1 : 0);
}

/** Read a mono 16-bit PCM WAV → Float32 (scans chunks, robustly parses ffmpeg output). */
function readWav(path) {
  const b = readFileSync(path);
  let p = 12, channels = 1, bits = 16, dataOff = -1, dataLen = 0;
  while (p + 8 <= b.length) {
    const id = b.toString("ascii", p, p + 4);
    const sz = b.readUInt32LE(p + 4);
    if (id === "fmt ") { channels = b.readUInt16LE(p + 10); bits = b.readUInt16LE(p + 22); }
    else if (id === "data") { dataOff = p + 8; dataLen = sz; break; }
    p += 8 + sz + (sz & 1);
  }
  if (dataOff < 0) throw new Error(`WAV has no data chunk: ${path}`);
  const bytes = bits / 8;
  const frames = Math.floor(dataLen / (bytes * channels));
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let s = 0;
    for (let c = 0; c < channels; c++) s += b.readInt16LE(dataOff + (i * channels + c) * bytes);
    out[i] = s / channels / 32768;
  }
  return out;
}

/** Load the sample set (ascending by midi, with base frequency attached). */
export function loadSamples(dir) {
  return SAMPLE_NAMES
    .map((n) => {
      const midi = nameToMidi(n);
      return { midi, freq: 440 * Math.pow(2, (midi - 69) / 12), data: readWav(join(dir, `${n}.wav`)) };
    })
    .sort((a, b) => a.midi - b.midi);
}

/** Pick the sample nearest the target frequency (smallest semitone difference). */
function pickSample(samples, freq) {
  const midi = 69 + 12 * Math.log2(freq / 440);
  let best = samples[0], bd = Infinity;
  for (const s of samples) {
    const d = Math.abs(s.midi - midi);
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}

/** Mix one note into the buffer via sample resampling (linear interpolation). */
function renderNote(buf, samples, freq, startSample, ringSamples, gain) {
  const smp = pickSample(samples, freq);
  const rate = freq / smp.freq; // resample ratio (target / sample base frequency)
  const src = smp.data;
  const srcLen = src.length;
  const relLen = Math.floor(0.15 * SAMPLE_RATE); // tail fade-out to prevent truncation clicks
  for (let i = 0; i < ringSamples; i++) {
    const pos = i * rate;
    const i0 = Math.floor(pos);
    if (i0 + 1 >= srcLen) break; // sample plays out naturally
    const frac = pos - i0;
    let v = src[i0] * (1 - frac) + src[i0 + 1] * frac;
    if (i > ringSamples - relLen) v *= (ringSamples - i) / relLen;
    const idx = startSample + i;
    if (idx < buf.length) buf[idx] += v * gain;
  }
}

export function synth({ bpm, events, chordEvents = [], totalBeats }, samples) {
  const beatDur = 60 / bpm;
  const totalSamples = Math.ceil(totalBeats * beatDur * SAMPLE_RATE) + 4 * SAMPLE_RATE;
  const buf = new Float32Array(totalSamples);
  // @chords accompaniment section (this project writes the "three voices" into the melody columns, so this is usually empty)
  for (const { freqs, start, duration } of chordEvents) {
    if (!freqs || freqs.length === 0) continue;
    const startS = Math.floor(start * beatDur * SAMPLE_RATE);
    const ringS = Math.floor((duration * beatDur + 2.5) * SAMPLE_RATE);
    for (const f of freqs) renderNote(buf, samples, f, startS, ringS, 0.5 / freqs.length);
  }
  // Melody / three-voice chord columns: tails overlap naturally (no damper feel)
  for (const { freqs, start, duration } of events) {
    if (freqs.length === 0) continue; // rest
    const startS = Math.floor(start * beatDur * SAMPLE_RATE);
    const ringS = Math.floor((duration * beatDur + 3.0) * SAMPLE_RATE);
    for (const f of freqs) renderNote(buf, samples, f, startS, ringS, 1 / freqs.length);
  }
  // Normalize to 0.9 to prevent clipping from overlapping voices
  let peak = 0;
  for (let i = 0; i < buf.length; i++) { const a = Math.abs(buf[i]); if (a > peak) peak = a; }
  if (peak > 0) { const g = 0.9 / peak; for (let i = 0; i < buf.length; i++) buf[i] *= g; }
  return buf;
}

export function writeWav(path, buf) {
  const n = buf.length;
  const out = Buffer.alloc(44 + n * 2);
  out.write("RIFF", 0);
  out.writeUInt32LE(36 + n * 2, 4);
  out.write("WAVE", 8);
  out.write("fmt ", 12);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20); // PCM
  out.writeUInt16LE(1, 22); // mono
  out.writeUInt32LE(SAMPLE_RATE, 24);
  out.writeUInt32LE(SAMPLE_RATE * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write("data", 36);
  out.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const v = Math.max(-1, Math.min(1, buf[i]));
    out.writeInt16LE((v * 32767) | 0, 44 + i * 2);
  }
  writeFileSync(path, out);
}

/** Convert sky2keys' notes array [{t_ms, key}] into the input format synth() expects.
 *  - Multiple keys at the same t_ms become one event (freqs array)
 *  - Each note's duration (beats) = the interval until the next onset; the last is fixed at 2 beats
 *  - The piano's natural decay is not interrupted (renderNote plays per ringSamples and stops naturally past the sample length) */
export function notesToSynthInput(notes, bpm) {
  if (!Array.isArray(notes) || notes.length === 0) {
    return { bpm, events: [], totalBeats: 0 };
  }
  // Group by t_ms
  const byTms = new Map();
  for (const n of notes) {
    if (!byTms.has(n.t_ms)) byTms.set(n.t_ms, []);
    byTms.get(n.t_ms).push(n.key);
  }
  const tList = [...byTms.keys()].sort((a, b) => a - b);
  const events = [];
  const beatsPerMs = bpm / 60000; // beats = ms × bpm / 60000
  for (let i = 0; i < tList.length; i++) {
    const t_ms = tList[i];
    const nextTms = i + 1 < tList.length ? tList[i + 1] : t_ms + 2000; // leave 2s of decay for the last note
    const duration = Math.max(0.01, (nextTms - t_ms) * beatsPerMs);
    const keys = [...new Set(byTms.get(t_ms))];
    const freqs = keys.map(keyToFreq);
    events.push({ freqs, start: t_ms * beatsPerMs, duration });
  }
  const totalBeats = (tList[tList.length - 1] + 2000) * beatsPerMs;
  return { bpm, events, totalBeats };
}

// CLI entry: runs only when executed directly as a script (not when imported by other modules)
const isMain =
  import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("synth.mjs");
if (isMain) {
  const songPath = process.argv[2] ?? "public/songs/twinkle.txt";
  const text = readFileSync(songPath, "utf8");
  const song = parse(text);
  const samplesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "samples", "piano");
  const buf = synth(song, loadSamples(samplesDir));
  const outPath = songPath.replace(/\.txt$/, ".wav");
  writeWav(outPath, buf);
  console.log(
    `wrote ${outPath}  (${(buf.length / SAMPLE_RATE).toFixed(2)}s, bpm=${song.bpm}, ${song.events.length} notes/rests, ${song.totalBeats} beats)`,
  );
}
