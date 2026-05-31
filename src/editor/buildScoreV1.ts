/** Step 2 v1: sky2keys notes array → numbered notation (jianpu) text (intermediate artifact for human review).
 *
 *  Rules (user-decided):
 *   - one column per t_ms (multiple keys at the same t_ms = stacked vertically in one column)
 *   - row 1 = melody = the column's highest key converted to numbered notation
 *   - remaining rows (from row 2 down) = the other keys ordered by pitch **low to high**
 *     - row 2 = the lowest of the rest
 *     - row 3 = the next-lowest
 *     - ...
 *   - key → numbered notation (project CLAUDE.md convention / "Answer" template):
 *     - keys 1-7   → 1-7 (mid octave, no dot)
 *     - keys 8-14  → 1'-7' (high octave, one dot above)
 *     - key 15     → 1'' (super-high, two dots above)
 *   - columns are equal-width, top-aligned to the melody; column height = keys pressed at that moment (no chord = height 1)
 *   - up to `colsPerLine` columns per line; overflow wraps to a new block
 *
 *  v1 melody heuristic: highest key = melody.
 *  v2 (TODO) will add an optional heuristic based on the Sky JSON layer field. */

export interface BuildScoreV1Input {
  name: string;
  bpm: number;
  /** sky2keys notes array, ascending by t_ms, arbitrary order within the same t_ms. */
  notes: { t_ms: number; key: number }[];
}

export interface BuildScoreV1Options {
  /** Columns per block (per line); default 12 for readability. */
  colsPerLine?: number;
}

/** Sky physical key number 1-15 → numbered notation (jianpu) token (no dot / `'` / `''`).
 *  Mirrors scripts/sky2score.mjs#keyIndexToToken (but that takes 0-14 input, this takes 1-15). */
export function keyToScoreToken(key: number): string {
  if (!Number.isInteger(key) || key < 1 || key > 15) {
    throw new Error(`Invalid key: ${key} (expected 1-15)`);
  }
  if (key <= 7) return `${key}`;
  if (key <= 14) return `${key - 7}'`;
  return "1''";
}

/** notes array grouped by t_ms into a "column" structure: each column has melody + rest (low to high). */
export interface Column {
  t_ms: number;
  melody: number; // melody key number (column's highest)
  rest: number[]; // remaining key numbers, ordered low to high
}

export function groupIntoColumns(notes: { t_ms: number; key: number }[]): Column[] {
  const grouped = new Map<number, number[]>();
  for (const n of notes) {
    if (!grouped.has(n.t_ms)) grouped.set(n.t_ms, []);
    grouped.get(n.t_ms)!.push(n.key);
  }
  const cols: Column[] = [];
  for (const [t_ms, keys] of [...grouped.entries()].sort((a, b) => a[0] - b[0])) {
    keys.sort((a, b) => a - b); // ascending
    const melody = keys[keys.length - 1]!;
    const rest = keys.slice(0, -1); // ascending minus the max = rest, low to high
    cols.push({ t_ms, melody, rest });
  }
  return cols;
}

/** Main entry: notes array → numbered notation (jianpu) text. */
export function buildScoreV1(input: BuildScoreV1Input, opts: BuildScoreV1Options = {}): string {
  const colsPerLine = Math.max(1, opts.colsPerLine || 12);
  const cols = groupIntoColumns(input.notes);

  // Equal column width: width = longest token across the score (ensures alignment), min 3
  const allTokens: string[] = [];
  for (const c of cols) {
    allTokens.push(keyToScoreToken(c.melody));
    for (const r of c.rest) allTokens.push(keyToScoreToken(r));
  }
  const tokenW = Math.max(3, ...allTokens.map((t) => t.length));
  // ms column width: by max timestamp character count (>=4)
  const maxTms = cols.length > 0 ? Math.max(...cols.map((c) => c.t_ms)) : 0;
  const msW = Math.max(4, String(Math.round(maxTms)).length);
  // Actual width per column (wider of token vs ms, +1 spacing)
  const COL_W = Math.max(tokenW, msW) + 1;
  // Row prefix: all-ASCII so .length matches visual width (a CJK character has string length 1 but renders ~2 cells wide, misaligning).
  // Use a fixed 5-char prefix "ms / mel / h1 h2 h3 ..." (including trailing space) so everything aligns.
  const PREFIX_LEN = 5;
  const padPrefix = (s: string) => s.padEnd(PREFIX_LEN);
  const padToken = (t: string) => t.padEnd(COL_W);

  const lines: string[] = [];
  const spanS = cols.length > 0 ? cols[cols.length - 1]!.t_ms / 1000 : 0;
  lines.push(`# numbered notation v1 (melody = highest key) — ${input.name}`);
  lines.push(`# bpm=${input.bpm}  ${cols.length} columns  span ${spanS.toFixed(2)}s`);
  lines.push(`# octave: no dot=mid (keys 1-7)  '=high (keys 8-14)  ''=super-high (key 15)`);
  lines.push(`# row labels: ms=millisecond timestamp  mel=melody (column's highest)  h1=lowest of rest  h2=next-lowest ...`);
  lines.push("");

  for (let s = 0; s < cols.length; s += colsPerLine) {
    const seg = cols.slice(s, s + colsPerLine);
    const segMaxRest = Math.max(0, ...seg.map((c) => c.rest.length));

    // ms row
    let msLine = padPrefix("ms:");
    for (const c of seg) msLine += String(c.t_ms).padEnd(COL_W);
    lines.push(msLine.trimEnd());

    // mel row
    let melLine = padPrefix("mel:");
    for (const c of seg) melLine += padToken(keyToScoreToken(c.melody));
    lines.push(melLine.trimEnd());

    // h1, h2, ... rows
    for (let r = 0; r < segMaxRest; r++) {
      const label = padPrefix(`h${r + 1}:`);
      let line = label;
      for (const c of seg) {
        if (r < c.rest.length) {
          line += padToken(keyToScoreToken(c.rest[r]!));
        } else {
          line += padToken("·");
        }
      }
      lines.push(line.trimEnd());
    }

    // Blank line between blocks (not after the last block)
    if (s + colsPerLine < cols.length) lines.push("");
  }

  return lines.join("\n") + "\n";
}
