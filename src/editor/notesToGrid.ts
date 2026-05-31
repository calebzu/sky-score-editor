/**
 * Step 2 notes array ({t_ms, key:1-15}[]) → GridScore.
 *
 * Used in the Step 5 editor: when the user picks v2-keep / v2-drop on the merge page to enter editing,
 * convert the corresponding notes array into an editable 4x3 grid.
 *
 * Quantization strategy (same as simplify.ts, but a different input source):
 *   1) round each note.t_ms to the nearest beat: `beatIdx = Math.round(t_ms / msPerBeat)`
 *   2) multiple keys at the same beatIdx → assign to voices by descending pitch (highest mel / next middle / lowest bass)
 *      - 1 key → melody
 *      - 2 keys → melody + bass (no middle, matching simplify.assignVoices)
 *      - 3 keys → melody + middle + bass
 *   3) ≥4 keys → keep the top 3 + console.warn (shouldn't happen in theory: upstream v2-keep/drop already enforces ≤3 keys)
 *   4) key 1-15 → degree+octave via types.keyToCell (1-7=octave 0 / 8-14=1 / 15=2)
 *
 * Bar count = `Math.floor(maxBeatIdx / 4) + 2` (one extra empty trailing bar so the user can append notes at the
 * end; same as simplify.ts). Empty notes → a single-bar empty GridScore.
 */

import type { GridBar, GridCell, GridScore, Voice } from "./types";
import { emptyBar, keyToCell } from "./types";

/** Assign 1-3 keys to the three voices by descending pitch (same semantics as simplify.assignVoices).
 *  For ≥4 keys, auto-keep the top 3 (fallback; the caller should already enforce this).
 *  Returns { voiced, truncated }, where truncated = number of dropped lowest keys. */
export interface AssignByKeyResult {
  voiced: Partial<Record<Voice, GridCell>>;
  truncated: number;
}

export function assignVoicesByKey(keys: number[]): AssignByKeyResult {
  if (keys.length === 0) return { voiced: {}, truncated: 0 };
  // dedupe + descending
  const sorted = [...new Set(keys)].sort((a, b) => b - a);
  const truncated = Math.max(0, sorted.length - 3);
  const top3 = sorted.slice(0, 3);
  const first = top3[0];
  if (top3.length === 1 && first !== undefined) {
    return { voiced: { melody: keyToCell(first) }, truncated };
  }
  if (top3.length === 2 && first !== undefined && top3[1] !== undefined) {
    return {
      voiced: { melody: keyToCell(first), bass: keyToCell(top3[1]) },
      truncated,
    };
  }
  if (first !== undefined && top3[1] !== undefined && top3[2] !== undefined) {
    return {
      voiced: {
        melody: keyToCell(first),
        middle: keyToCell(top3[1]),
        bass: keyToCell(top3[2]),
      },
      truncated,
    };
  }
  return { voiced: {}, truncated };
}

export interface NotesToGridInput {
  /** Notes array from Step 2 / Step 1 ({t_ms, key:1-15}[], ascending by t_ms). */
  notes: { t_ms: number; key: number }[];
  /** Music BPM (beats per minute, not the column rate). Used to quantize t_ms to beats. */
  bpm: number;
  /** Song name (written into GridScore.name and used for the export filename). */
  name: string;
}

/** Main entry: notes array → GridScore. */
export function notesToGrid(input: NotesToGridInput): GridScore {
  const { notes, bpm, name } = input;
  if (!Number.isFinite(bpm) || bpm <= 0) {
    throw new Error(`Invalid bpm: ${bpm} (must be >0)`);
  }
  const msPerBeat = 60000 / bpm;

  // Group by quantized beatIdx
  const beatBuckets = new Map<number, number[]>();
  let maxBeatIdx = -1;
  for (const n of notes) {
    if (!Number.isFinite(n.t_ms) || n.t_ms < 0) {
      throw new Error(`Invalid t_ms: ${n.t_ms}`);
    }
    const beatIdx = Math.round(n.t_ms / msPerBeat);
    let bucket = beatBuckets.get(beatIdx);
    if (!bucket) {
      bucket = [];
      beatBuckets.set(beatIdx, bucket);
    }
    bucket.push(n.key);
    if (beatIdx > maxBeatIdx) maxBeatIdx = beatIdx;
  }

  // Bar count (one extra empty trailing bar, same as simplify.ts)
  const barCount = maxBeatIdx < 0 ? 1 : Math.floor(maxBeatIdx / 4) + 2;
  const bars: GridBar[] = [];
  for (let i = 0; i < barCount; i++) bars.push(emptyBar());

  // Fill bars
  let truncatedBeats = 0;
  let truncatedNotes = 0;
  for (const [beatIdx, keys] of beatBuckets) {
    const barIdx = Math.floor(beatIdx / 4);
    const beatInBar = beatIdx % 4;
    const bar = bars[barIdx];
    if (!bar) continue;
    const { voiced, truncated } = assignVoicesByKey(keys);
    if (truncated > 0) {
      truncatedBeats++;
      truncatedNotes += truncated;
    }
    const beat = bar.beats[beatInBar];
    if (!beat) continue;
    if (voiced.melody) beat.melody = voiced.melody;
    if (voiced.middle) beat.middle = voiced.middle;
    if (voiced.bass) beat.bass = voiced.bass;
  }

  if (truncatedBeats > 0) {
    // eslint-disable-next-line no-console
    console.warn(
      `[notesToGrid] ${truncatedBeats} beats exceeded 3 keys and were truncated (dropped ${truncatedNotes} lowest keys total; ` +
        `unexpected: source data should already be ≤3 keys. Check whether upstream passed v1 by mistake)`,
    );
  }

  return {
    name,
    bpm,
    beatsPerBar: 4,
    bars,
  };
}
