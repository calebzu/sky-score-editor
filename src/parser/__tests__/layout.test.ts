import { describe, expect, test } from "vitest";
import type { BeatColumn, Degree } from "../types";
import {
  EPS,
  LINE_AVAIL_W,
  SLOT_W,
  detectSubdiv,
  groupLines,
  isMultipleOf,
  layoutLine,
  makeGrid,
  slotX,
  type Line,
} from "../layout";

/** Build a sounding column (default 1 beat, single note do). */
function note(start: number, duration = 1, degree = 1): BeatColumn {
  const d: Degree = { degree, octave: "mid", key: 7 + degree };
  return { start, duration, isRest: false, degrees: [d] };
}

/** Build a rest column. */
function rest(start: number, duration = 1): BeatColumn {
  return { start, duration, isRest: true, degrees: [] };
}

describe("isMultipleOf — boundaries and tolerance", () => {
  test("exact multiple (within 1e-4 tolerance)", () => {
    expect(isMultipleOf(2, 0.5)).toBe(true);
    expect(isMultipleOf(1.5, 0.5)).toBe(true);
    expect(isMultipleOf(0, 0.5)).toBe(true);
  });

  test("half-multiple (not an integer multiple)", () => {
    expect(isMultipleOf(0.75, 0.5)).toBe(false);
    expect(isMultipleOf(0.25, 0.5)).toBe(false);
  });

  test("triplet 1/3 beat is not a multiple of 0.5", () => {
    expect(isMultipleOf(1 / 3, 0.5)).toBe(false);
    expect(isMultipleOf(2 / 3, 0.5)).toBe(false);
  });

  test("negative numbers", () => {
    expect(isMultipleOf(-1, 0.5)).toBe(true);
    expect(isMultipleOf(-0.75, 0.5)).toBe(false);
  });

  test("values within tolerance count as integer multiples", () => {
    // Float accumulation error: 0.1 + 0.2 - 0.3 ≈ 5.55e-17, always true within 1e-4
    expect(isMultipleOf(0.5 + 1e-6, 0.5)).toBe(true);
    expect(isMultipleOf(0.5 - 1e-6, 0.5)).toBe(true);
  });
});

describe("detectSubdiv — slot granularity detection", () => {
  test("whole beats only → 2 (8th-note slots)", () => {
    const cols = [note(0), note(1), note(2), note(3)];
    expect(detectSubdiv(cols)).toBe(2);
  });

  test("with half-beat 0.5 → still 2 (8th-note slots suffice)", () => {
    const cols = [note(0, 0.5), note(0.5, 0.5), note(1, 1)];
    expect(detectSubdiv(cols)).toBe(2);
  });

  test("with 0.25-beat sixteenth → 4 (16th-note slots)", () => {
    const cols = [note(0, 0.25), note(0.25, 0.25), note(0.5, 0.5)];
    expect(detectSubdiv(cols)).toBe(4);
  });

  test("with 0.75 dotted eighth (not a multiple of half-beat) → 4", () => {
    const cols = [note(0, 0.75), note(0.75, 0.25)];
    expect(detectSubdiv(cols)).toBe(4);
  });

  test("with triplet 1/3 beat (not a multiple of 0.5) → 4", () => {
    const cols = [note(0, 1 / 3), note(1 / 3, 1 / 3), note(2 / 3, 1 / 3)];
    expect(detectSubdiv(cols)).toBe(4);
  });

  test("empty columns → 2 (default)", () => {
    expect(detectSubdiv([])).toBe(2);
  });
});

describe("makeGrid — grid config", () => {
  test("4/4 + 8th-note slots: slotsPerBar=8, measuresPerLine=5", () => {
    // floor(1090 / (8 * 24)) = floor(5.677) = 5
    const grid = makeGrid(4, 2);
    expect(grid.subdiv).toBe(2);
    expect(grid.slotDur).toBe(0.5);
    expect(grid.slotsPerBar).toBe(8);
    expect(grid.measuresPerLine).toBe(5);
    expect(grid.beatsPerLine).toBe(20);
    expect(grid.lineWidth).toBe(5 * 8 * SLOT_W);
  });

  test("4/4 + 16th-note slots: slotsPerBar=16, measuresPerLine=2", () => {
    // floor(1090 / (16 * 24)) = floor(2.838) = 2
    const grid = makeGrid(4, 4);
    expect(grid.subdiv).toBe(4);
    expect(grid.slotDur).toBe(0.25);
    expect(grid.slotsPerBar).toBe(16);
    expect(grid.measuresPerLine).toBe(2);
    expect(grid.beatsPerLine).toBe(8);
    expect(grid.lineWidth).toBe(2 * 16 * SLOT_W);
  });

  test("measuresPerLine is at least 1 (never zero even at extreme density)", () => {
    // At very large subdiv, floor would be 0; max(1, ...) should clamp it
    const grid = makeGrid(4, 32);
    expect(grid.measuresPerLine).toBe(1);
  });

  test("measuresPerLine is at most 8 (avoid an over-long line)", () => {
    // Tiny 1/4-beat slots: floor(1090/(1*24)) = 45, clamped to 8 by min(8, ...)
    const grid = makeGrid(1, 1);
    expect(grid.measuresPerLine).toBe(8);
  });

  test("3/4 + 8th-note slots: slotsPerBar=6, measuresPerLine=7", () => {
    // floor(1090 / (6 * 24)) = floor(7.569) = 7
    const grid = makeGrid(3, 2);
    expect(grid.slotsPerBar).toBe(6);
    expect(grid.measuresPerLine).toBe(7);
    expect(grid.beatsPerLine).toBe(21);
  });
});

describe("groupLines — grouping by line", () => {
  test("spans 2 lines (4/4 8th-note slots → 20 beats per line)", () => {
    const grid = makeGrid(4, 2);
    const cols = [note(0), note(10), note(20), note(30)]; // first 2 on line 0, last 2 on line 1
    const lines = groupLines(cols, grid.beatsPerLine);
    expect(lines.length).toBe(2);
    expect(lines[0]!.index).toBe(0);
    expect(lines[0]!.startBeat).toBe(0);
    expect(lines[0]!.notes.map((n) => n.start)).toEqual([0, 10]);
    expect(lines[1]!.index).toBe(1);
    expect(lines[1]!.startBeat).toBe(20);
    expect(lines[1]!.notes.map((n) => n.start)).toEqual([20, 30]);
  });

  test("rest columns are filtered out", () => {
    const cols = [note(0), rest(1), note(2), rest(3)];
    const lines = groupLines(cols, 8);
    expect(lines.length).toBe(1);
    expect(lines[0]!.notes.length).toBe(2);
    expect(lines[0]!.notes.every((n) => !n.isRest)).toBe(true);
  });

  test("returned in ascending index order", () => {
    // Deliberately unordered input: columns of two lines fed interleaved
    const cols = [note(8), note(0), note(9), note(1)];
    const lines = groupLines(cols, 8);
    expect(lines.length).toBe(2);
    expect(lines[0]!.index).toBe(0);
    expect(lines[1]!.index).toBe(1);
  });

  test("empty input → empty array", () => {
    expect(groupLines([], 8)).toEqual([]);
  });

  test("all rests → empty array", () => {
    const cols = [rest(0), rest(1), rest(2)];
    expect(groupLines(cols, 8)).toEqual([]);
  });
});

describe("layoutLine — laying a line into slot cells", () => {
  test("onset-only: cell count = onset count (holds draw no tie)", () => {
    const grid = makeGrid(4, 2); // 8th-note slots
    // Two onsets: a 1-beat note + a 3-beat hold
    const cols = [note(0, 1), note(1, 3)];
    const line: Line = { index: 0, startBeat: 0, notes: cols };
    const cells = layoutLine(line, grid);
    expect(cells.length).toBe(2);
  });

  test("slot matches time: slot = round((start - barStart) / slotDur)", () => {
    const grid = makeGrid(4, 2); // slotsPerBar=8, slotDur=0.5
    // Bar 0 onset at beat 0 → slot 0; beat 1.5 → slot 3; bar 1 onset at beat 4 → line-absolute slot = 8
    const cols = [note(0), note(1.5), note(4)];
    const line: Line = { index: 0, startBeat: 0, notes: cols };
    const cells = layoutLine(line, grid);
    expect(cells.map((c) => c.slot)).toEqual([0, 3, 8]);
  });

  test("16th-note slots: slot uses 0.25-beat granularity", () => {
    const grid = makeGrid(4, 4); // slotsPerBar=16, slotDur=0.25
    // Onsets at beats 0, 0.25, 0.75 → slots 0, 1, 3
    const cols = [note(0, 0.25), note(0.25, 0.5), note(0.75, 0.25)];
    const line: Line = { index: 0, startBeat: 0, notes: cols };
    const cells = layoutLine(line, grid);
    expect(cells.map((c) => c.slot)).toEqual([0, 1, 3]);
  });

  test("line with startBeat != 0: slot is based on line-relative time", () => {
    const grid = makeGrid(4, 2); // 20 beats per line
    // Line 1 (startBeat=20) at beat 21 → line offset 1 beat → bar 0 slot 2
    const cols = [note(21)];
    const line: Line = { index: 1, startBeat: 20, notes: cols };
    const cells = layoutLine(line, grid);
    expect(cells.length).toBe(1);
    expect(cells[0]!.slot).toBe(2);
  });

  test("chord column: cells keep the col reference (degrees intact)", () => {
    const grid = makeGrid(4, 2);
    const chord: BeatColumn = {
      start: 0,
      duration: 1,
      isRest: false,
      degrees: [
        { degree: 5, octave: "mid", key: 12 },
        { degree: 3, octave: "mid", key: 10 },
        { degree: 1, octave: "mid", key: 8 },
      ],
    };
    const line: Line = { index: 0, startBeat: 0, notes: [chord] };
    const cells = layoutLine(line, grid);
    expect(cells.length).toBe(1);
    expect(cells[0]!.col.degrees.length).toBe(3);
  });
});

describe("slotX — slot center pixel position", () => {
  test("slot 0 → half slot width", () => {
    expect(slotX(0)).toBe(SLOT_W / 2);
  });

  test("slot n → n*SLOT_W + half slot width", () => {
    expect(slotX(5)).toBe(5 * SLOT_W + SLOT_W / 2);
    expect(slotX(15)).toBe(15 * SLOT_W + SLOT_W / 2);
  });
});

describe("constant consistency", () => {
  test("EPS is a small positive number (not 0)", () => {
    expect(EPS).toBeGreaterThan(0);
    expect(EPS).toBeLessThan(1e-3);
  });

  test("LINE_AVAIL_W / SLOT_W are the current layout baseline", () => {
    expect(LINE_AVAIL_W).toBe(1090);
    expect(SLOT_W).toBe(24);
  });
});
