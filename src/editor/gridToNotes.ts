/**
 * GridScore → notes array ({t_ms, key:1-15}[]). Inverse of notesToGrid.
 *
 * Used for Step 5 editor preview: after the user edits cells, convert the current GridScore back to a notes
 * array and feed it to `POST /api/synth-notes` to synthesize a wav.
 *
 * Output contract (mirrors sky2keys.mjs for downstream consistency):
 *  - notes ascending by t_ms, ascending by key within the same t_ms
 *  - 3 voices in one beat → 3 notes at the same t_ms with different keys (not merged)
 *  - empty cells do not appear in the output
 *  - t_ms is a float (60000/bpm is usually non-integer)
 *  - trailing all-empty bars (empty-bar placeholders) are also traversed, but produce 0 notes
 */

import { cellToKey, VOICES, type GridScore } from "./types";

/** Main entry: GridScore → notes array. */
export function gridToNotes(grid: GridScore): { t_ms: number; key: number }[] {
  if (!Number.isFinite(grid.bpm) || grid.bpm <= 0) {
    throw new Error(`Invalid bpm: ${grid.bpm}`);
  }
  const msPerBeat = 60000 / grid.bpm;
  const notes: { t_ms: number; key: number }[] = [];

  for (let barIdx = 0; barIdx < grid.bars.length; barIdx++) {
    const bar = grid.bars[barIdx];
    if (!bar) continue;
    for (let beatInBar = 0; beatInBar < 4; beatInBar++) {
      const beat = bar.beats[beatInBar];
      if (!beat) continue;
      const beatIdxGlobal = barIdx * 4 + beatInBar;
      const t_ms = beatIdxGlobal * msPerBeat;
      for (const voice of VOICES) {
        const cell = beat[voice];
        if (cell.degree === null) continue;
        notes.push({ t_ms, key: cellToKey(cell) });
      }
    }
  }

  notes.sort((a, b) => a.t_ms - b.t_ms || a.key - b.key);
  return notes;
}
