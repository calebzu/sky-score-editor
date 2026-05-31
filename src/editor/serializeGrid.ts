/**
 * GridScore → numbered notation (jianpu) .txt serialization (4-beat granularity, 1 beat per beat).
 *
 * Difference from `src/parser/serializeScore.ts` (Timeline → .txt):
 *   - serializeScore: complex version, preserves 8th/16th fine durations, dotted notes, holds/ties
 *   - serializeGrid:  simplified version, fixed 1 beat per beat, three voices stacked into a chord
 *
 * Purpose: in the editor's "audio-visual match" mode, use this to write the GridScore back to .txt before
 * preview/export, so synth.mjs / Remotion render the same simplified score shown on screen — guaranteeing
 * "what you see = what you hear".
 *
 * The output .txt can be parsed back by parseScore → after simplify, the GridScore is isomorphic (round-trip).
 */
import type { GridScore, GridBeat, GridCell } from "./types";

const BARS_PER_LINE = 4;

/** GridCell → numbered notation (jianpu) token (no duration suffix). Returns null for an empty cell.
 *  octave: 0=mid (no dot) / 1=high (one dot above) / 2=super-high do (two dots above). */
function cellToToken(cell: GridCell): string | null {
  if (cell.degree === null) return null;
  const dots = cell.octave === 0 ? "" : cell.octave === 1 ? "'" : "''";
  return `${cell.degree}${dots}`;
}

/** GridBeat → one beat's token string.
 *  empty beat → "0" (rest, 1 beat)
 *  single note → "5"
 *  chord → "(5 3 1)" (descending by pitch: melody → middle → bass)
 *
 *  Note: this function emits no duration suffix (each beat defaults to 1 beat = a quarter note).
 */
export function beatToToken(beat: GridBeat): string {
  // Ordered by voice semantics (melody=highest / bass=lowest), so the output is already descending.
  const tokens = [
    cellToToken(beat.melody),
    cellToToken(beat.middle),
    cellToToken(beat.bass),
  ].filter((t): t is string => t !== null);
  if (tokens.length === 0) return "0";
  if (tokens.length === 1) return tokens[0]!;
  return `(${tokens.join(" ")})`;
}

/** GridScore → complete .txt text (header + score body).
 *  4 bars per line, bars separated by ` | `, line ends with ` |`; lines separated by newlines. */
export function serializeGrid(grid: GridScore): string {
  const header =
    `# Serialized from the editor GridScore by src/editor/serializeGrid.ts.\n` +
    `# 4-beat-granularity 3-voice grid (Sky finger-playable version); durations finer than a quarter have been merged into the beat.\n` +
    `name: ${grid.name}\n` +
    `bpm: ${grid.bpm}\n` +
    `beatsPerBar: ${grid.beatsPerBar}\n` +
    `---\n`;

  const lines: string[] = [];
  for (let lineStart = 0; lineStart < grid.bars.length; lineStart += BARS_PER_LINE) {
    const lineEnd = Math.min(lineStart + BARS_PER_LINE, grid.bars.length);
    const bars: string[] = [];
    for (let b = lineStart; b < lineEnd; b++) {
      const bar = grid.bars[b]!;
      bars.push(bar.beats.map(beatToToken).join(" "));
    }
    lines.push(bars.join(" | "));
  }
  // Trailing ` |` keeps formatting uniform; added on the last line too, for parseScore tolerance.
  const body = lines.map((l) => l + " |").join("\n") + "\n";
  return header + body;
}
