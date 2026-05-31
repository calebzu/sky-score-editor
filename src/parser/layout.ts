import type { BeatColumn } from "./types";

/**
 * Fixed time-slot grid layout (pure-function layer, decoupled from rendering).
 *
 * Model: each bar has a fixed S equal-width slots (S = beatsPerBar x subdiv). Slot
 * position is determined by time (`slot = round((noteStart - barStart) / slotDur)`):
 * onsets get a digit (chords stacked), holds get a tie `-`, empty beats stay blank.
 * The cursor slides at constant speed in real time (position proportional to time),
 * so rhythm is correct, layout is even, and the cursor never changes speed.
 *
 * Granularity: default 8th-note slots (4/4 -> 8 slots/bar); if the score contains
 * 16th notes it upgrades to 16th-note slots (16 slots/bar). Slot width is constant,
 * so a 16th-note score halves bars per line (8th: 4 bars/line -> 16th: 2 bars/line =
 * "two regions") without shrinking the font. Triplets (1/3 beat) snap to the nearest
 * slot (audio-visual sync comes from the cursor + audio, so position is approximate).
 */
export const SLOT_W = 24; // slot pixel width (constant, never scaled by density — the 8-slot invariant)
export const LINE_AVAIL_W = 1090; // available pixel width per line (1280 - margins - bar-number column); sets bars per line
export const LINES_PER_PAGE = 3; // lines per full-screen page (3 lines, paired with a taller ROW_H to fill the screen)
export const EPS = 1e-6;

/** Whether x is an integer multiple of base (within tolerance). */
export function isMultipleOf(x: number, base: number): boolean {
  const q = x / base;
  return Math.abs(q - Math.round(q)) < 1e-4;
}

/** Detect slot granularity: any 16th note (onset/duration not a multiple of 0.5, triplets count too) -> 4 (16 slots/bar), else 2 (8 slots). */
export function detectSubdiv(columns: BeatColumn[]): number {
  const needs16 = columns.some(
    (c) => !isMultipleOf(c.start, 0.5) || !isMultipleOf(c.duration, 0.5),
  );
  return needs16 ? 4 : 2;
}

export interface GridConfig {
  subdiv: number;
  slotDur: number; // duration per slot (beats)
  slotsPerBar: number;
  measuresPerLine: number;
  beatsPerLine: number; // duration per line (beats)
  lineWidth: number; // pixel width per line
}

export function makeGrid(beatsPerBar: number, subdiv: number): GridConfig {
  const slotDur = 1 / subdiv;
  const slotsPerBar = beatsPerBar * subdiv;
  // Bars per line = how many full bar-slot groups fit in the available width (slot width is constant, so higher density -> fewer bars per line).
  const measuresPerLine = Math.min(8, Math.max(1, Math.floor(LINE_AVAIL_W / (slotsPerBar * SLOT_W))));
  return {
    subdiv,
    slotDur,
    slotsPerBar,
    measuresPerLine,
    beatsPerLine: measuresPerLine * beatsPerBar,
    lineWidth: measuresPerLine * slotsPerBar * SLOT_W,
  };
}

export interface Line {
  index: number;
  startBeat: number;
  notes: BeatColumn[]; // sounding columns in this line (excludes rests)
}

/** Regroup flat columns into lines by a fixed bars-per-line count (ignores .txt line breaks). */
export function groupLines(columns: BeatColumn[], beatsPerLine: number): Line[] {
  const lines: Line[] = [];
  for (const col of columns) {
    if (col.isRest) continue;
    const lineIdx = Math.floor(col.start / beatsPerLine + EPS);
    let line = lines.find((l) => l.index === lineIdx);
    if (!line) {
      line = { index: lineIdx, startBeat: lineIdx * beatsPerLine, notes: [] };
      lines.push(line);
    }
    line.notes.push(col);
  }
  lines.sort((a, b) => a.index - b.index);
  return lines;
}

/** A slot cell: an onset (digit / stacked chord). slot is the line-absolute slot index. */
export interface Cell {
  slot: number;
  col: BeatColumn;
}

/**
 * Lay a line into slot cells: slotsPerBar slots per bar, fill onset slots with notes
 * (chords stacked) by time, leave the rest blank.
 * onset-only (matching the reference score): holds draw no tie; duration is expressed
 * by trailing blank slots — slot width is constant so blank spacing is proportional to
 * duration, keeping rhythm clear and consistent with the constant-speed cursor.
 */
export function layoutLine(line: Line, grid: GridConfig): Cell[] {
  const cells: Cell[] = [];
  const { slotDur, slotsPerBar, measuresPerLine } = grid;
  for (let m = 0; m < measuresPerLine; m++) {
    const barStart = line.startBeat + m * (slotsPerBar * slotDur);
    const barEnd = barStart + slotsPerBar * slotDur;
    const inBar = line.notes.filter((n) => n.start >= barStart - EPS && n.start < barEnd - EPS);

    for (let s = 0; s < slotsPerBar; s++) {
      const absSlot = m * slotsPerBar + s;
      // Does an onset snap to this slot? If so fill it, else leave blank (onset-only).
      const onset = inBar.find((n) => Math.round((n.start - barStart) / slotDur) === s);
      if (onset) cells.push({ slot: absSlot, col: onset });
    }
  }
  return cells;
}

/** Slot center x. */
export function slotX(slot: number): number {
  return slot * SLOT_W + SLOT_W / 2;
}
