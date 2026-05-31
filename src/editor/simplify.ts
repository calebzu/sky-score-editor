/**
 * Timeline → GridScore (4x3 grid / 4-beat granularity).
 *
 * Simplification strategy (see docs/EDITOR_DESIGN.md §3.2):
 *   1) round each BeatColumn.start to the nearest beat → beatIdx = Math.round(col.start)
 *   2) multiple notes in one beat → assign to three voices by descending pitch (highest melody / next middle / lowest bass)
 *   3) more than 3 notes per beat → keep the top 3 (follows sky2score's ≤3-key truncation, with console.warn)
 *   4) octave mapping: parser's "low"/"mid"/"high" → editor's 0/1/2
 *      "low"  → 0 (mid, no dot; shouldn't occur in real Sky scores, warn)
 *      "mid"  → 0 (mid, no dot)
 *      "high" → 1 (high, one dot above)
 *      ⚠️ the parser currently does not distinguish one/two dots above (sky-pitch-octave-bug), so octave=2 is unreachable here
 *   5) accidentals are discarded (GridCell stores no semitones; Sky has only 15 white keys)
 *   6) onset-only: a long note with duration>1 is filled only on its onset beat, later beats stay empty
 *
 * Multiple onsets in the same beat → accumulated in order: degrees from multiple BeatColumns in the same beat are merged, then assigned to voices by descending pitch.
 * Total bar count = ceil(maxBeatIdx / 4) + 1 (one extra "trailing" bar to avoid losing content at the boundary).
 * A fully empty Timeline → returns a single-bar empty GridScore.
 */

import type { BeatColumn, Degree as ParserDegree, Octave as ParserOctave } from "../parser/types";
import type { Degree, GridBar, GridCell, GridScore, Octave, Voice } from "./types";
import { emptyBar, emptyCell } from "./types";

/** Onset alignment: round a floating-point start beat to the nearest integer beat. */
export function roundToBeat(start: number): number {
  return Math.round(start);
}

/**
 * parser's three-tier octave → editor's 0/1/2.
 * - "low"  → 0 (mid; Sky has no low octave, so a real hit indicates an upstream score problem)
 * - "mid"  → 0 (mid, no dot)
 * - "high" → 1 (one dot above; the parser currently does not distinguish one/two dots, so 2 is unreachable)
 * The user can later manually change it to 2 (two dots above = super-high do) in the editor UI.
 */
export function mapOctave(parserOctave: ParserOctave): Octave {
  switch (parserOctave) {
    case "low":
      // Fall back to mid; the caller should warn at a higher level.
      return 0;
    case "mid":
      return 0;
    case "high":
      return 1;
  }
}

/** parser Degree → GridCell (discard accidental / key, keep only degree+octave). */
function toGridCell(d: ParserDegree): GridCell {
  return {
    degree: d.degree as Degree,
    octave: mapOctave(d.octave),
  };
}

/**
 * Assign 1-3 notes to the three voices by descending pitch:
 *   1 note → melody
 *   2 notes → melody + bass (skip middle, matching the "melody = top line, bass = bottom line" semantics)
 *   3 notes → melody + middle + bass
 *
 * Default decision (see docs/EDITOR_DESIGN.md §3.2 item 2 "assign by pitch"):
 *   with 2 notes, fill bass rather than middle, because "middle" is the inner/harmony voice;
 *   with only two notes they read more like melody + bass line, so leaving middle empty better matches later editing intuition.
 *
 * Input should already be in descending pitch order (parseScore sorts it, but we re-sort here as insurance).
 * For ≥4 input notes, keep the top 3 and return `truncated` (number of dropped notes). **No longer warns in place** —
 * the simplify main function aggregates and warns once per score, avoiding a screenful of warnings on dense-chord
 * songs like "Thinking Out Loud" (a v0 UX problem).
 */
export interface AssignVoicesResult {
  voiced: Partial<Record<Voice, GridCell>>;
  /** Number of dropped lowest notes (>0 for ≥4 notes; 0 for ≤3 notes). */
  truncated: number;
}

export function assignVoices(degrees: ParserDegree[]): AssignVoicesResult {
  if (degrees.length === 0) return { voiced: {}, truncated: 0 };

  // Defensive re-sort (the parser sorts by key descending, but a simplify caller may have shuffled during merge).
  const sorted = [...degrees].sort((a, b) => b.key - a.key);
  const truncated = Math.max(0, sorted.length - 3);
  const top3 = sorted.slice(0, 3);

  const first = top3[0];
  if (top3.length === 1 && first) {
    return { voiced: { melody: toGridCell(first) }, truncated };
  }
  if (top3.length === 2 && first && top3[1]) {
    return {
      voiced: { melody: toGridCell(first), bass: toGridCell(top3[1]) },
      truncated,
    };
  }
  if (first && top3[1] && top3[2]) {
    return {
      voiced: {
        melody: toGridCell(first),
        middle: toGridCell(top3[1]),
        bass: toGridCell(top3[2]),
      },
      truncated,
    };
  }
  return { voiced: {}, truncated };
}

/** Write a beat's three-voice cells into bar.beats[beatInBar] (merge: fill empty slots, do not overwrite existing notes). */
function writeBeat(bar: GridBar, beatInBar: number, voiced: Partial<Record<Voice, GridCell>>): void {
  if (beatInBar < 0 || beatInBar > 3) return;
  const beat = bar.beats[beatInBar];
  if (!beat) return;
  if (voiced.melody && beat.melody.degree === null) beat.melody = voiced.melody;
  if (voiced.middle && beat.middle.degree === null) beat.middle = voiced.middle;
  if (voiced.bass && beat.bass.degree === null) beat.bass = voiced.bass;
}

/** Merge multiple onsets in the same beat: accumulate parser degrees, then assign to voices once at the end (keeping the top 3). */
interface PerBeatAccum {
  degrees: ParserDegree[];
  hasLowOctave: boolean;
}

/**
 * Main entry: Timeline → GridScore.
 *
 * @param timeline the output of parseScore
 * @returns GridScore (4/4, bars in time order)
 */
export function simplify(timeline: {
  name: string;
  bpm: number;
  columns: BeatColumn[];
}): GridScore {
  // Step 1: scan all non-rest columns, bucketing by "round to beat".
  const beatBuckets = new Map<number, PerBeatAccum>();
  let maxBeatIdx = -1;

  for (const col of timeline.columns) {
    if (col.isRest) continue;
    if (col.degrees.length === 0) continue;
    const beatIdx = roundToBeat(col.start);
    if (beatIdx > maxBeatIdx) maxBeatIdx = beatIdx;

    let bucket = beatBuckets.get(beatIdx);
    if (!bucket) {
      bucket = { degrees: [], hasLowOctave: false };
      beatBuckets.set(beatIdx, bucket);
    }
    for (const d of col.degrees) {
      bucket.degrees.push(d);
      if (d.octave === "low") bucket.hasLowOctave = true;
    }
  }

  // Step 2: compute the bar count. Fully empty → 1 bar fallback; otherwise ceil(max/4) + 1 for a trailing bar.
  const barCount =
    maxBeatIdx < 0 ? 1 : Math.floor(maxBeatIdx / 4) + 2;
  const bars: GridBar[] = [];
  for (let i = 0; i < barCount; i++) {
    bars.push(emptyBar());
  }

  // Step 3: write each bucket into the corresponding bar.beats[beatInBar].
  let lowOctaveSeen = false;
  let truncatedBeats = 0;
  let truncatedNotes = 0;
  for (const [beatIdx, bucket] of beatBuckets) {
    if (bucket.hasLowOctave) lowOctaveSeen = true;
    const barIdx = Math.floor(beatIdx / 4);
    const beatInBar = beatIdx % 4;
    const bar = bars[barIdx];
    if (!bar) continue;
    const { voiced, truncated } = assignVoices(bucket.degrees);
    if (truncated > 0) {
      truncatedBeats++;
      truncatedNotes += truncated;
    }
    writeBeat(bar, beatInBar, voiced);
  }
  if (lowOctaveSeen) {
    // eslint-disable-next-line no-console
    console.warn(
      "[simplify] Input Timeline contains octave='low' notes; Sky scores have no low octave, mapped to mid (octave=0).",
    );
  }
  if (truncatedBeats > 0) {
    // eslint-disable-next-line no-console
    console.warn(
      `[simplify] ${truncatedBeats} beats exceeded 3 notes and were truncated (dropped ${truncatedNotes} lowest notes total; Sky controller three-finger constraint).`,
    );
  }

  return {
    name: timeline.name,
    bpm: timeline.bpm,
    beatsPerBar: 4,
    bars,
  };
}

// Test hook: re-export the empty-cell constructor for simplify.test.ts to reuse, avoiding duplicate definitions.
export { emptyCell };
