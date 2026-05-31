import { degreeToKey } from "./keymap";
import type { BeatColumn, Degree, Octave, ScoreLine, Timeline } from "./types";

/** Default render frame rate; can be overridden by the parseScore caller. */
export const DEFAULT_FPS = 30;
const DEFAULT_BEATS_PER_BAR = 4;

/** Strip the comment after `#` in a line; but `#1`-`#7` (sharps) are not comments. */
function stripComment(line: string): string {
  for (let i = 0; i < line.length; i++) {
    if (line.charAt(i) === "#" && !/[1-7]/.test(line.charAt(i + 1))) {
      return line.slice(0, i);
    }
  }
  return line;
}

function splitHeaderBody(lines: string[]): {
  headerLines: string[];
  bodyLines: string[];
} {
  const sep = lines.findIndex((l) => stripComment(l).trim() === "---");
  if (sep !== -1) {
    return { headerLines: lines.slice(0, sep), bodyLines: lines.slice(sep + 1) };
  }
  let i = 0;
  for (; i < lines.length; i++) {
    const line = stripComment(lines[i] ?? "").trim();
    if (line === "") continue;
    if (/^[A-Za-z_]\w*\s*:/.test(line)) continue;
    break;
  }
  return { headerLines: lines.slice(0, i), bodyLines: lines.slice(i) };
}

function parseHeader(headerLines: string[]): Record<string, string> {
  const header: Record<string, string> = {};
  for (const raw of headerLines) {
    const line = stripComment(raw).trim();
    if (line === "") continue;
    const m = line.match(/^([A-Za-z_]\w*)\s*:\s*(.*)$/);
    if (m && m[1]) header[m[1].toLowerCase()] = (m[2] ?? "").trim();
  }
  return header;
}

/**
 * Scan one score-body line into tokens:
 * note `5` / chord `(...)` (both may carry duration suffixes `_` `.`) / rest `0` / tie `-` / bar line `|`.
 */
function tokenizeLine(text: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text.charAt(i);
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === "|" || c === "-") {
      tokens.push(c);
      i++;
      continue;
    }
    if (c === "(") {
      const end = text.indexOf(")", i);
      if (end === -1) throw new Error("Unclosed chord parenthesis '('");
      let j = end + 1;
      // A chord may carry a duration suffix
      while (j < text.length && /[_.]/.test(text.charAt(j))) j++;
      tokens.push(text.slice(i, j));
      i = j;
      continue;
    }
    if (c === "{") {
      // Triplet/tuplet group: splits 1 beat evenly
      const end = text.indexOf("}", i);
      if (end === -1) throw new Error("Unclosed tuplet brace '{'");
      tokens.push(text.slice(i, end + 1));
      i = end + 1;
      continue;
    }
    // A note may carry an accidental prefix (# sharp / b flat)
    if (/[0-9#b]/.test(c)) {
      let j = i + 1;
      // A note may carry an octave mark (' high / , low) and a duration suffix (_ halve / . dotted)
      while (j < text.length && /[0-9',’_.]/.test(text.charAt(j))) j++;
      tokens.push(text.slice(i, j));
      i = j;
      continue;
    }
    throw new Error(`Invalid character in score body: '${c}'`);
  }
  return tokens;
}

/** Compute duration (beats) from suffix marks: base 1 beat, each `_` x0.5, each `.` x1.5. */
function durationFromMarks(marks: string): number {
  let dur = 1;
  for (const ch of marks) {
    if (ch === "_") dur *= 0.5;
    else if (ch === ".") dur *= 1.5;
  }
  return dur;
}

/** Parse a single note token (e.g. `5` / `1'` / `3,` / `#5` / `b3,`) into a {@link Degree}. */
function parseNote(tok: string): Degree {
  const m = tok.match(/^([#b]?)([1-7])([',’]*)$/);
  if (!m || !m[2]) {
    throw new Error(`Invalid note: '${tok}' (expected 1-7, optional # b accidental and ' , octave)`);
  }
  const accSym = m[1] ?? "";
  const degree = Number(m[2]);
  const marks = m[3] ?? "";
  const ups = (marks.match(/['’]/g) ?? []).length;
  const downs = (marks.match(/,/g) ?? []).length;
  if (ups > 0 && downs > 0) {
    throw new Error(`Note '${tok}' cannot carry both high and low octave marks`);
  }
  const octave: Octave = ups > 0 ? "high" : downs > 0 ? "low" : "mid";
  const base: Degree = { degree, octave, key: degreeToKey(degree, octave) };
  if (accSym === "#") return { ...base, accidental: 1 };
  if (accSym === "b") return { ...base, accidental: -1 };
  return base;
}

function parseChord(tok: string): Degree[] {
  const inner = tok.slice(1, -1).trim();
  const notes = inner.split(/\s+/).filter(Boolean).map(parseNote);
  if (notes.length === 0) throw new Error("Empty chord '()'");
  // Highest note on top
  notes.sort((a, b) => b.key - a.key);
  return notes;
}

/**
 * Parse Sky jianpu (numbered notation) text into a {@link Timeline}. See the
 * "jianpu format" section in the project CLAUDE.md. Each score-body line becomes
 * one display line (for the 3-lines-per-page layout).
 */
export function parseScore(text: string, fps: number = DEFAULT_FPS): Timeline {
  const rawLines = text.split(/\r?\n/);
  const { headerLines, bodyLines } = splitHeaderBody(rawLines);
  const header = parseHeader(headerLines);

  const bpm = header.bpm !== undefined ? Number(header.bpm) : NaN;
  if (!Number.isFinite(bpm) || bpm <= 0) {
    throw new Error("Score header is missing a valid bpm (e.g. `bpm: 120`)");
  }
  const name = header.name ?? "Untitled";
  const beatsPerBar =
    header.beatsperbar !== undefined
      ? Number(header.beatsperbar)
      : DEFAULT_BEATS_PER_BAR;

  // Optional `@chords` section in the body: before it is the melody, after it are accompaniment chords (one bar per token).
  const chordSep = bodyLines.findIndex(
    (l) => stripComment(l).trim().toLowerCase() === "@chords",
  );
  const melodyLines = chordSep === -1 ? bodyLines : bodyLines.slice(0, chordSep);
  const chordBodyLines = chordSep === -1 ? [] : bodyLines.slice(chordSep + 1);

  const lines: ScoreLine[] = [];
  const columns: BeatColumn[] = [];
  let cursor = 0; // current accumulated beat (float)

  for (const raw of melodyLines) {
    const content = stripComment(raw).trim();
    if (content === "") continue;
    const lineCols: BeatColumn[] = [];
    const startBeat = cursor;
    for (const tok of tokenizeLine(content)) {
      if (tok === "|") continue; // bar line is visual only, takes no time
      if (tok === "-") {
        // Tie: extend the previous column by 1 beat
        const last = columns[columns.length - 1];
        if (!last) throw new Error("Tie '-' has no preceding note to extend");
        last.duration += 1;
        cursor += 1;
        continue;
      }
      if (tok.startsWith("{")) {
        // Tuplet group: notes inside split 1 beat evenly
        const inner = tok.slice(1, -1).trim().split(/\s+/).filter(Boolean);
        if (inner.length === 0) throw new Error("Empty tuplet group '{}'");
        const each = 1 / inner.length;
        for (const item of inner) {
          const isRestItem = item.startsWith("0");
          const col: BeatColumn = {
            start: cursor,
            duration: each,
            isRest: isRestItem,
            degrees: isRestItem ? [] : [parseNote(item)],
          };
          lineCols.push(col);
          columns.push(col);
          cursor += each;
        }
        continue;
      }
      let isRest: boolean;
      let degrees: Degree[];
      let marks: string;
      if (tok.startsWith("(")) {
        const close = tok.indexOf(")");
        degrees = parseChord(tok.slice(0, close + 1));
        marks = tok.slice(close + 1);
        isRest = false;
      } else if (tok.startsWith("0")) {
        const m = tok.match(/^0([_.]*)$/);
        if (!m) throw new Error(`Invalid rest: '${tok}' (expected 0, optional _ or . duration suffix)`);
        marks = m[1] ?? "";
        degrees = [];
        isRest = true;
      } else {
        const m = tok.match(/^([#b]?[1-7][',’]*)([_.]*)$/);
        if (!m || !m[1]) {
          throw new Error(`Invalid note: '${tok}' (expected 1-7, optional # b accidental, ' , octave and _ . duration)`);
        }
        degrees = [parseNote(m[1])];
        marks = m[2] ?? "";
        isRest = false;
      }
      const duration = durationFromMarks(marks);
      const col: BeatColumn = { start: cursor, duration, isRest, degrees };
      lineCols.push(col);
      columns.push(col);
      cursor += duration;
    }
    if (lineCols.length > 0) {
      lines.push({
        index: lines.length,
        startBeat,
        beats: cursor - startBeat,
        columns: lineCols,
      });
    }
  }

  const chords = parseChords(chordBodyLines, beatsPerBar);

  return { name, bpm, beatsPerBar, fps, lines, columns, chords, totalBeats: cursor };
}

/** Parse the `@chords` section: each `(...)` chord spans 1 bar, `-` extends the previous chord by 1 bar, `0` is an empty bar. */
function parseChords(chordLines: string[], beatsPerBar: number): BeatColumn[] {
  const chords: BeatColumn[] = [];
  let measureIdx = 0;
  for (const raw of chordLines) {
    const content = stripComment(raw).trim();
    if (content === "") continue;
    for (const tok of tokenizeLine(content)) {
      if (tok === "|") continue;
      if (tok === "-") {
        const last = chords[chords.length - 1];
        if (last) last.duration += beatsPerBar;
        measureIdx++;
        continue;
      }
      if (tok === "0") {
        measureIdx++; // empty bar, no chord
        continue;
      }
      if (!tok.startsWith("(")) {
        throw new Error(`Chord section accepts only (...) chords / - / 0, got '${tok}'`);
      }
      const close = tok.indexOf(")");
      chords.push({
        start: measureIdx * beatsPerBar,
        duration: beatsPerBar,
        isRest: false,
        degrees: parseChord(tok.slice(0, close + 1)),
      });
      measureIdx++;
    }
  }
  return chords;
}
