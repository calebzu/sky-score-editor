import type { Octave } from "./types";

/** Sky keyboard: 3 rows x 5 cols = 15 keys. Keys numbered 1-15 row by row. */
export const ROWS = 3;
export const COLS = 5;
export const TOTAL_KEYS = ROWS * COLS;

export interface KeyPos {
  /** 0-based row */
  row: number;
  /** 0-based col */
  col: number;
}

/**
 * Key number (1-15) -> grid coordinate.
 *   1  2  3  4  5
 *   6  7  8  9 10
 *  11 12 13 14 15
 */
export function keyToPos(key: number): KeyPos {
  if (!Number.isInteger(key) || key < 1 || key > TOTAL_KEYS) {
    throw new Error(`Invalid key number: ${key} (expected 1-${TOTAL_KEYS})`);
  }
  const idx = key - 1;
  return { row: Math.floor(idx / COLS), col: idx % COLS };
}

/**
 * Degree + octave -> physical key number. Sky's default range spans only two
 * octaves (C4-C6):
 *   low  -> keys 1-7   (lower dot)
 *   mid  -> keys 8-14  (no dot)
 *   high -> key 15     (upper dot, only do is usable; clamped to 15 if out of range)
 */
const OCTAVE_BASE: Record<Octave, number> = { low: 0, mid: 7, high: 14 };

export function degreeToKey(degree: number, octave: Octave): number {
  if (!Number.isInteger(degree) || degree < 1 || degree > 7) {
    throw new Error(`Invalid degree: ${degree} (expected 1-7)`);
  }
  const k = OCTAVE_BASE[octave] + degree;
  return Math.max(1, Math.min(TOTAL_KEYS, k));
}
