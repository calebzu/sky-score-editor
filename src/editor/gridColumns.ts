/** Score editor "insert empty column / delete column" pure functions (Step 11).
 *
 *  A column = one beat (3 voices vertically). Inserting an empty column = inserting an empty beat at a beat
 *  position (everything after shifts right) → adds a gap; deleting a column = removing a beat (everything after
 *  shifts left) → removes a gap.
 *
 *  Data model "full reflow": flatten all bars into a continuous beat sequence → splice → re-chunk into bars of 4
 *  (keeping MVP fixed 4/4; pad the last bar with empty beats if under 4). At least 1 bar.
 *
 *  Pure and immutable: returns a new GridScore without mutating the input (GridBeat references are reused, since the
 *  whole project updates immutably). */

import type { GridBeat, GridBar, GridScore } from "./types";
import { emptyBar, emptyBeat } from "./types";

/** Whole-score beat sequence (flattened bars.beats). */
function flattenBeats(grid: GridScore): GridBeat[] {
  return grid.bars.flatMap((b) => b.beats);
}

/** Re-chunk a continuous beat sequence into bars of 4 (pad last bar to 4); empty → 1 empty bar. */
function rechunkToBars(flat: GridBeat[]): GridBar[] {
  if (flat.length === 0) return [emptyBar()];
  const bars: GridBar[] = [];
  for (let i = 0; i < flat.length; i += 4) {
    const slice = flat.slice(i, i + 4);
    while (slice.length < 4) slice.push(emptyBeat());
    bars.push({ beats: slice as [GridBeat, GridBeat, GridBeat, GridBeat] });
  }
  return bars;
}

/** Insert an empty beat at global beat index globalBeatIdx (everything after shifts right).
 *  idx is clamped to [0, beatCount] (appending at the end is valid). */
export function insertColumn(grid: GridScore, globalBeatIdx: number): GridScore {
  const flat = flattenBeats(grid);
  const idx = Math.max(0, Math.min(globalBeatIdx, flat.length));
  flat.splice(idx, 0, emptyBeat());
  return { ...grid, bars: rechunkToBars(flat) };
}

/** Delete the beat at global beat index globalBeatIdx (everything after shifts left). Returns unchanged if out of range. */
export function deleteColumn(grid: GridScore, globalBeatIdx: number): GridScore {
  const flat = flattenBeats(grid);
  if (globalBeatIdx < 0 || globalBeatIdx >= flat.length) return grid;
  flat.splice(globalBeatIdx, 1);
  return { ...grid, bars: rechunkToBars(flat) };
}

/** Delete `count` beats starting at startIdx (everything after shifts left). Used when "holding Delete"
 *  to coalesce the multiple deletions accumulated within one frame into a single splice + single rechunk
 *  (one re-render instead of one per beat, avoiding per-beat reflow jank).
 *  Returns unchanged if count≤0 or startIdx is out of range; clamps to the end if count exceeds remaining beats. */
export function deleteColumns(grid: GridScore, startIdx: number, count: number): GridScore {
  if (count <= 0) return grid;
  const flat = flattenBeats(grid);
  if (startIdx < 0 || startIdx >= flat.length) return grid;
  const n = Math.min(count, flat.length - startIdx);
  if (n <= 0) return grid;
  flat.splice(startIdx, n);
  return { ...grid, bars: rechunkToBars(flat) };
}

/** (barIdx, beatIdx) → global beat index (MVP fixed 4 beats/bar). */
export function toGlobalBeatIdx(barIdx: number, beatIdx: number): number {
  return barIdx * 4 + beatIdx;
}
