/** Step 12: notes → slot-granular numbered notation (jianpu) for tall-image PNG / text copy.
 *
 *  Same "fixed time-slot grid" (onset-only) as the video ScoreSheet:
 *   - quantize to 8th-note slots (default) / 16th-note slots (when the score contains 16th notes), preserving rhythm (empty slots stay blank)
 *   - each onset slot stacks that moment's keys vertically (highest = melody on top, the rest descending below)
 *
 *  Three layers in this file (pure functions, reusing optimizeThreeKey.detectSubdiv):
 *   1. quantizeToSlots: notes → per-slot key table (descending) + subdiv/slotsPerBar (the quantization core, shared by both renderers)
 *   2. buildScoreGrid : quantized result → "N 8-slot blocks per line" grid model (for the canvas dot renderer)
 *   3. buildScoreText : quantized result → plain text (monospace-aligned, for copy / debug)
 *  PNG styling (black background / white text / octave dots / song title / watermark) is added in the pngExport render layer. */

import { detectSubdiv } from "./optimizeThreeKey";
import { keyToScoreToken } from "./buildScoreV1";

export interface ScoreNote {
  t_ms: number;
  key: number;
}

export interface BuildScoreTextOptions {
  /** Time-signature numerator, default 4 (MVP fixed 4/4). */
  beatsPerBar?: number;
  /** Bars per line; defaults by subdiv: 8th→4, 16th→2 (matching the video). */
  measuresPerLine?: number;
}

/** Quantized result: each slot's keys at that moment (descending, highest on top); empty slots are empty arrays. */
export interface QuantizedSlots {
  subdiv: 8 | 16;
  slotsPerBeat: number;
  slotsPerBar: number;
  /** slots[s] = keys onset in this slot (deduped + descending); empty array if no onset. Length = maxSlot+1. */
  slots: number[][];
}

/** notes → per-slot key table (the quantization core, shared by buildScoreGrid / buildScoreText). */
export function quantizeToSlots(
  notes: ScoreNote[],
  musicBpm: number,
  beatsPerBar = 4,
): QuantizedSlots {
  if (!Number.isFinite(musicBpm) || musicBpm <= 0) throw new Error(`Invalid bpm: ${musicBpm}`);
  const msPerBeat = 60000 / musicBpm;
  const subdiv = detectSubdiv(notes, msPerBeat); // 8 | 16
  const slotsPerBeat = subdiv / 4;
  const slotsPerBar = beatsPerBar * slotsPerBeat;

  if (notes.length === 0) {
    return { subdiv, slotsPerBeat, slotsPerBar, slots: [] };
  }

  const slotDurMs = msPerBeat / slotsPerBeat;
  const slotMap = new Map<number, number[]>();
  let maxSlot = 0;
  for (const n of notes) {
    const s = Math.round(n.t_ms / slotDurMs);
    let bucket = slotMap.get(s);
    if (!bucket) {
      bucket = [];
      slotMap.set(s, bucket);
    }
    bucket.push(n.key);
    if (s > maxSlot) maxSlot = s;
  }

  const slots: number[][] = [];
  for (let s = 0; s <= maxSlot; s++) {
    const keys = slotMap.get(s);
    slots.push(keys ? [...new Set(keys)].sort((a, b) => b - a) : []);
  }
  return { subdiv, slotsPerBeat, slotsPerBar, slots };
}

export interface BuildScoreGridOptions {
  beatsPerBar?: number;
  /** Number of "8-slot blocks" per line; default 4 (user-decided: "four blocks per line"). */
  blocksPerLine?: number;
}

/** Grid model of N 8-slot blocks per line (for the canvas dot renderer). */
export interface ScoreGridModel {
  subdiv: 8 | 16;
  /** Slots per bar (8 or 16). */
  slotsPerBar: number;
  /** Slots per "block" (always 8 = the 8-slot base unit). */
  regionSlots: number;
  /** Slots per line = blocksPerLine × regionSlots. */
  slotsPerLine: number;
  /** Blocks per line. */
  blocksPerLine: number;
  /** lines[row][slot-in-row 0..slotsPerLine-1] = keys in that slot (descending), empty array for empty slots. Last row padded with empties to full line width. */
  lines: number[][][];
}

const REGION_SLOTS = 8; // "8 slots is the base unit" — one block = 8 slots

/** notes → grid model (blocksPerLine 8-slot blocks per line). */
export function buildScoreGrid(
  notes: ScoreNote[],
  musicBpm: number,
  opts: BuildScoreGridOptions = {},
): ScoreGridModel {
  const beatsPerBar = opts.beatsPerBar ?? 4;
  const blocksPerLine = Math.max(1, opts.blocksPerLine ?? 4);
  const { subdiv, slotsPerBar, slots } = quantizeToSlots(notes, musicBpm, beatsPerBar);
  const slotsPerLine = blocksPerLine * REGION_SLOTS;

  const lines: number[][][] = [];
  if (slots.length > 0) {
    for (let start = 0; start < slots.length; start += slotsPerLine) {
      const line: number[][] = [];
      for (let i = 0; i < slotsPerLine; i++) {
        line.push(slots[start + i] ?? []);
      }
      lines.push(line);
    }
  }

  return { subdiv, slotsPerBar, regionSlots: REGION_SLOTS, slotsPerLine, blocksPerLine, lines };
}

/** notes → plain-text numbered notation (jianpu) (monospace-aligned; for copy / debug, PNG uses buildScoreGrid instead). */
export function buildScoreText(
  notes: ScoreNote[],
  musicBpm: number,
  opts: BuildScoreTextOptions = {},
): string {
  const beatsPerBar = opts.beatsPerBar ?? 4;
  const { subdiv, slotsPerBar, slots } = quantizeToSlots(notes, musicBpm, beatsPerBar);
  if (slots.length === 0) return "\n";

  // Monospace column width
  let tokenW = 1;
  for (const keys of slots) for (const k of keys) tokenW = Math.max(tokenW, keyToScoreToken(k).length);
  const pad = (s: string) => s.padEnd(tokenW);
  const blank = " ".repeat(tokenW);

  const measuresPerLine = Math.max(1, opts.measuresPerLine ?? (subdiv === 16 ? 2 : 4));
  const slotsPerLine = measuresPerLine * slotsPerBar;
  const maxSlot = slots.length - 1;

  const lines: string[] = [];
  for (let lineStart = 0; lineStart <= maxSlot; lineStart += slotsPerLine) {
    let maxRows = 1;
    for (let s = lineStart; s < lineStart + slotsPerLine; s++) {
      const c = slots[s];
      if (c && c.length > maxRows) maxRows = c.length;
    }
    for (let r = 0; r < maxRows; r++) {
      const barTexts: string[] = [];
      for (let m = 0; m < measuresPerLine; m++) {
        const cells: string[] = [];
        for (let sib = 0; sib < slotsPerBar; sib++) {
          const s = lineStart + m * slotsPerBar + sib;
          const c = slots[s];
          cells.push(c && r < c.length ? pad(keyToScoreToken(c[r]!)) : blank);
        }
        barTexts.push(cells.join(" "));
      }
      lines.push(barTexts.join(" | ").trimEnd());
    }
    lines.push(""); // blank line between lines
  }
  return lines.join("\n").trimEnd() + "\n";
}
