/**
 * Score editor data model (GridScore).
 *
 * 4x3 grid model: one bar = 4 beats horizontal × 3 voices vertical = 12 slots.
 * Each cell holds at most one note; three voices stacked in one beat = a chord (≤3 keys, per the Sky hard constraint).
 *
 * Octave uses three tiers 0/1/2, **decoupled from parser/types.ts's low/mid/high**:
 *   0 = no dot (Sky keys 1-7, C4 mid octave, sky2score outputs `1`-`7`)
 *   1 = one dot above `'` (Sky keys 8-14, C5 high octave, sky2score outputs `1'`-`7'`)
 *   2 = two dots above `''` (Sky key 15, only super-high do `1''` is valid; enforced at the UI/serialize layer)
 * Defined by the editor itself to avoid polluting the existing parser/types.ts (whose "high" actually covers both
 * dot-above tiers, a known bug).
 */

export type Degree = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type Octave = 0 | 1 | 2;
export type Voice = "melody" | "middle" | "bass";

/** A single slot: null = empty; when non-empty, stores numbered-notation pitch + octave tier. */
export interface GridCell {
  degree: Degree | null;
  octave: Octave;
}

/** A beat's three stacked voices (melody = top line). */
export interface GridBeat {
  melody: GridCell;
  middle: GridCell;
  bass: GridCell;
}

/** One bar = 4 beats (MVP fixed 4/4). */
export interface GridBar {
  beats: [GridBeat, GridBeat, GridBeat, GridBeat];
}

/** Whole score. bpm/name correspond to the .txt header. */
export interface GridScore {
  name: string;
  bpm: number;
  /** MVP fixed at 4; the field is kept for future support of 3/4 etc. */
  beatsPerBar: 4;
  bars: GridBar[];
}

export const VOICES: readonly Voice[] = ["melody", "middle", "bass"] as const;

/** Empty-cell constructor (avoids shared references causing in-place mutation pollution). */
export function emptyCell(): GridCell {
  return { degree: null, octave: 0 };
}

/** Empty beat (all three voices empty). */
export function emptyBeat(): GridBeat {
  return {
    melody: emptyCell(),
    middle: emptyCell(),
    bass: emptyCell(),
  };
}

/** Empty bar (4 empty beats). */
export function emptyBar(): GridBar {
  return { beats: [emptyBeat(), emptyBeat(), emptyBeat(), emptyBeat()] };
}

/** Whether a cell is empty. */
export function isEmptyCell(cell: GridCell): boolean {
  return cell.degree === null;
}

/** Validate a cell: degree∈{null,1..7}; octave∈{0,1,2}; when octave=2, degree must be 1 (super-high do restriction). */
export function isValidCell(cell: GridCell): boolean {
  if (cell.degree === null) return true;
  if (!Number.isInteger(cell.degree) || cell.degree < 1 || cell.degree > 7) return false;
  if (cell.octave !== 0 && cell.octave !== 1 && cell.octave !== 2) return false;
  if (cell.octave === 2 && cell.degree !== 1) return false;
  return true;
}

/** GridCell → numbered notation (jianpu) token ('1' / "2'" / "1''"). Returns null for an empty cell (caller decides layout). */
export function cellToToken(cell: GridCell): string | null {
  if (cell.degree === null) return null;
  const dots = cell.octave === 0 ? "" : cell.octave === 1 ? "'" : "''";
  return `${cell.degree}${dots}`;
}

/** Sky physical key number 1-15 → GridCell (degree + octave).
 *   1-7  → degree=key, octave=0 (mid, no dot)
 *   8-14 → degree=key-7, octave=1 (high, one dot above)
 *   15   → degree=1,  octave=2 (super-high do, two dots above)
 *  Mirrors scripts/synth.mjs#keyToFreq and buildScoreV1#keyToScoreToken. */
export function keyToCell(key: number): GridCell {
  if (!Number.isInteger(key) || key < 1 || key > 15) {
    throw new Error(`Invalid key: ${key} (expected 1-15)`);
  }
  if (key <= 7) return { degree: key as Degree, octave: 0 };
  if (key <= 14) return { degree: (key - 7) as Degree, octave: 1 };
  return { degree: 1, octave: 2 };
}

/** GridCell → Sky physical key number 1-15. Throws for an empty cell (the caller should check isEmptyCell first). */
export function cellToKey(cell: GridCell): number {
  if (cell.degree === null) {
    throw new Error("Cannot convert an empty cell to a key");
  }
  if (cell.octave === 0) return cell.degree;
  if (cell.octave === 1) return cell.degree + 7;
  // octave === 2
  if (cell.degree !== 1) {
    throw new Error(`When octave=2, degree must be 1 (super-high do restriction), got ${cell.degree}`);
  }
  return 15;
}
