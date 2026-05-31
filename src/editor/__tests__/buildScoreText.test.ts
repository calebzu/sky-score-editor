import { describe, expect, it } from "vitest";
import {
  buildScoreText,
  buildScoreGrid,
  quantizeToSlots,
  type ScoreNote,
} from "../buildScoreText";

const BPM = 120; // msPerBeat=500; eighth slot 250ms / sixteenth slot 125ms

describe("buildScoreText (notes -> slot-granularity plain-text score)", () => {
  it("single note onset-only: onset slot holds the digit, empty slots stay blank", () => {
    const notes: ScoreNote[] = [
      { t_ms: 0, key: 1 },
      { t_ms: 500, key: 5 }, // beat 3 (slot 2, eighth slot)
    ];
    const txt = buildScoreText(notes, BPM);
    const row0 = txt.split("\n")[0]!;
    expect(row0).toMatch(/1/);
    expect(row0).toMatch(/5/);
    // there should be an empty slot (gap) between 1 and 5, not adjacent
    expect(row0.indexOf("5") - row0.indexOf("1")).toBeGreaterThan(2);
  });

  it("chord vertical stack: highest note = melody on top, the rest descending below", () => {
    const txt = buildScoreText([
      { t_ms: 0, key: 1 },
      { t_ms: 0, key: 3 },
      { t_ms: 0, key: 5 },
    ], BPM);
    const rows = txt.split("\n");
    expect(rows[0]!.trim().startsWith("5")).toBe(true); // top = highest note 5
    expect(rows[1]!.trim().startsWith("3")).toBe(true);
    expect(rows[2]!.trim().startsWith("1")).toBe(true);
  });

  it("octave upper-dot token participates in column-width alignment", () => {
    const txt = buildScoreText([{ t_ms: 0, key: 12 }, { t_ms: 250, key: 1 }], BPM); // 12 -> 5'
    expect(txt).toContain("5'");
  });

  it("contains sixteenth notes -> upgrades to sixteenth slots (2 bars per line)", () => {
    const notes: ScoreNote[] = [
      { t_ms: 0, key: 1 },
      { t_ms: 125, key: 2 }, // sixteenth position
      { t_ms: 375, key: 4 },
      { t_ms: 625, key: 5 },
    ];
    const txt = buildScoreText(notes, BPM);
    expect(txt).toContain("|"); // has bar separators
    expect(txt).toContain("2"); // sixteenth note preserved
  });

  it("multiple bars separated by |", () => {
    const notes: ScoreNote[] = Array.from({ length: 16 }, (_, i) => ({ t_ms: i * 250, key: 1 }));
    const txt = buildScoreText(notes, BPM);
    expect(txt.split("\n")[0]).toContain("|");
  });

  it("empty input -> just a newline; invalid bpm throws", () => {
    expect(buildScoreText([], BPM)).toBe("\n");
    expect(() => buildScoreText([{ t_ms: 0, key: 1 }], 0)).toThrow();
  });
});

describe("quantizeToSlots (notes -> per-slot key table)", () => {
  it("single note lands in the correct slot, the rest empty", () => {
    const q = quantizeToSlots([{ t_ms: 0, key: 1 }, { t_ms: 500, key: 5 }], BPM);
    expect(q.subdiv).toBe(8);
    expect(q.slotsPerBar).toBe(8);
    expect(q.slots[0]).toEqual([1]);
    expect(q.slots[1]).toEqual([]); // 250ms slot empty
    expect(q.slots[2]).toEqual([5]); // 500ms = slot 2 (eighth slot 250ms)
  });

  it("chord in same slot: dedupe + descending", () => {
    const q = quantizeToSlots([
      { t_ms: 0, key: 1 },
      { t_ms: 0, key: 5 },
      { t_ms: 0, key: 3 },
      { t_ms: 0, key: 5 }, // duplicate -> deduped
    ], BPM);
    expect(q.slots[0]).toEqual([5, 3, 1]);
  });

  it("contains sixteenth notes -> subdiv=16, slotsPerBar=16", () => {
    const q = quantizeToSlots([
      { t_ms: 0, key: 1 },
      { t_ms: 125, key: 2 },
      { t_ms: 375, key: 4 },
    ], BPM);
    expect(q.subdiv).toBe(16);
    expect(q.slotsPerBar).toBe(16);
  });

  it("empty input -> empty slots array; invalid bpm throws", () => {
    expect(quantizeToSlots([], BPM).slots).toEqual([]);
    expect(() => quantizeToSlots([{ t_ms: 0, key: 1 }], -1)).toThrow();
  });
});

describe("buildScoreGrid (notes -> N eight-slot blocks per line)", () => {
  it("default: 4 eight-slot blocks per line = 32 slots/line", () => {
    const g = buildScoreGrid([{ t_ms: 0, key: 1 }], BPM);
    expect(g.regionSlots).toBe(8);
    expect(g.blocksPerLine).toBe(4);
    expect(g.slotsPerLine).toBe(32);
    expect(g.lines).toHaveLength(1);
    expect(g.lines[0]).toHaveLength(32); // padded to full line
    expect(g.lines[0]![0]).toEqual([1]);
    expect(g.lines[0]![1]).toEqual([]);
  });

  it("exceeds one line -> split into multiple lines, each padded to full width", () => {
    // 33 consecutive eighth notes -> spans 2 lines (32 + 1)
    const notes: ScoreNote[] = Array.from({ length: 33 }, (_, i) => ({ t_ms: i * 250, key: 1 }));
    const g = buildScoreGrid(notes, BPM);
    expect(g.lines).toHaveLength(2);
    expect(g.lines[0]).toHaveLength(32);
    expect(g.lines[1]).toHaveLength(32);
    expect(g.lines[1]![0]).toEqual([1]); // 33rd note in first slot of line 2
    expect(g.lines[1]![1]).toEqual([]); // padded afterward
  });

  it("blocksPerLine is configurable", () => {
    const g = buildScoreGrid([{ t_ms: 0, key: 1 }], BPM, { blocksPerLine: 2 });
    expect(g.slotsPerLine).toBe(16);
    expect(g.lines[0]).toHaveLength(16);
  });

  it("chord slot keeps descending key table", () => {
    const g = buildScoreGrid([
      { t_ms: 0, key: 1 },
      { t_ms: 0, key: 8 },
      { t_ms: 0, key: 5 },
    ], BPM);
    expect(g.lines[0]![0]).toEqual([8, 5, 1]);
  });

  it("empty input -> empty lines", () => {
    expect(buildScoreGrid([], BPM).lines).toEqual([]);
  });
});
