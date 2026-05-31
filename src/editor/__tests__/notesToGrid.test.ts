/** notesToGrid + accompanying types.keyToCell / types.cellToKey unit tests. */
import { describe, expect, it, vi, afterEach } from "vitest";
import { notesToGrid, assignVoicesByKey } from "../notesToGrid";
import { keyToCell, cellToKey, isValidCell, type GridCell } from "../types";

describe("types.keyToCell / cellToKey", () => {
  describe("keyToCell (1-15 -> degree+octave)", () => {
    it("key 1-7 -> degree=key, octave=0 (no-dot middle octave)", () => {
      for (let k = 1; k <= 7; k++) {
        const cell = keyToCell(k);
        expect(cell.degree).toBe(k);
        expect(cell.octave).toBe(0);
        expect(isValidCell(cell)).toBe(true);
      }
    });

    it("key 8-14 -> degree=key-7, octave=1 (upper-dot high octave)", () => {
      for (let k = 8; k <= 14; k++) {
        const cell = keyToCell(k);
        expect(cell.degree).toBe(k - 7);
        expect(cell.octave).toBe(1);
        expect(isValidCell(cell)).toBe(true);
      }
    });

    it("key 15 -> degree=1, octave=2 (double upper-dot super-high do)", () => {
      const cell = keyToCell(15);
      expect(cell.degree).toBe(1);
      expect(cell.octave).toBe(2);
      expect(isValidCell(cell)).toBe(true);
    });

    it("invalid key throws", () => {
      expect(() => keyToCell(0)).toThrow();
      expect(() => keyToCell(16)).toThrow();
      expect(() => keyToCell(-1)).toThrow();
      expect(() => keyToCell(1.5)).toThrow();
      expect(() => keyToCell(NaN)).toThrow();
    });
  });

  describe("cellToKey (degree+octave -> 1-15)", () => {
    it("octave=0 / degree 1-7 -> key 1-7", () => {
      for (let d = 1; d <= 7; d++) {
        expect(cellToKey({ degree: d as 1, octave: 0 })).toBe(d);
      }
    });

    it("octave=1 / degree 1-7 -> key 8-14", () => {
      for (let d = 1; d <= 7; d++) {
        expect(cellToKey({ degree: d as 1, octave: 1 })).toBe(d + 7);
      }
    });

    it("octave=2 / degree=1 -> key 15", () => {
      expect(cellToKey({ degree: 1, octave: 2 })).toBe(15);
    });

    it("empty cell throws", () => {
      expect(() => cellToKey({ degree: null, octave: 0 })).toThrow("empty cell");
    });

    it("octave=2 but degree!=1 throws (super-high do restriction)", () => {
      expect(() => cellToKey({ degree: 2, octave: 2 })).toThrow("super-high do");
      expect(() => cellToKey({ degree: 5, octave: 2 })).toThrow("super-high do");
    });
  });

  describe("inverse: keyToCell <-> cellToKey round-trip", () => {
    it("all keys 1-15 return to the original key via keyToCell->cellToKey", () => {
      for (let k = 1; k <= 15; k++) {
        expect(cellToKey(keyToCell(k))).toBe(k);
      }
    });
  });
});

describe("assignVoicesByKey", () => {
  it("0 keys -> empty voiced + truncated=0", () => {
    const r = assignVoicesByKey([]);
    expect(r.voiced).toEqual({});
    expect(r.truncated).toBe(0);
  });

  it("1 key -> melody only (middle/bass unfilled)", () => {
    const r = assignVoicesByKey([5]);
    expect(r.voiced.melody?.degree).toBe(5);
    expect(r.voiced.middle).toBeUndefined();
    expect(r.voiced.bass).toBeUndefined();
    expect(r.truncated).toBe(0);
  });

  it("2 keys -> melody (high) + bass (low), middle unfilled", () => {
    const r = assignVoicesByKey([3, 8]); // ascending input
    expect(r.voiced.melody?.degree).toBe(1); // key 8 -> degree 1 octave 1
    expect(r.voiced.melody?.octave).toBe(1);
    expect(r.voiced.bass?.degree).toBe(3); // key 3
    expect(r.voiced.middle).toBeUndefined();
    expect(r.truncated).toBe(0);
  });

  it("3 keys -> melody / middle / bass assigned in descending order", () => {
    const r = assignVoicesByKey([2, 5, 10]); // ascending
    expect(r.voiced.melody?.degree).toBe(3); // key 10 = degree 3 octave 1
    expect(r.voiced.melody?.octave).toBe(1);
    expect(r.voiced.middle?.degree).toBe(5);
    expect(r.voiced.bass?.degree).toBe(2);
    expect(r.truncated).toBe(0);
  });

  it("4+ keys auto-truncate to the highest 3 + truncated > 0", () => {
    const r = assignVoicesByKey([1, 3, 5, 10, 14]); // 5 keys
    expect(r.voiced.melody?.degree).toBe(7); // key 14 = degree 7 octave 1
    expect(r.voiced.middle?.degree).toBe(3); // key 10 = degree 3 octave 1
    expect(r.voiced.bass?.degree).toBe(5); // key 5
    expect(r.truncated).toBe(2);
  });

  it("duplicate keys deduped", () => {
    const r = assignVoicesByKey([5, 5, 5]);
    expect(r.voiced.melody?.degree).toBe(5);
    expect(r.voiced.middle).toBeUndefined();
    expect(r.voiced.bass).toBeUndefined();
    expect(r.truncated).toBe(0);
  });
});

describe("notesToGrid", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("empty notes -> single-bar empty GridScore (no throw)", () => {
    const g = notesToGrid({ notes: [], bpm: 120, name: "empty" });
    expect(g.name).toBe("empty");
    expect(g.bpm).toBe(120);
    expect(g.beatsPerBar).toBe(4);
    expect(g.bars.length).toBe(1);
    expect(g.bars[0]?.beats[0]?.melody.degree).toBeNull();
  });

  it("single note on beat 0 -> bar[0].beat[0].melody has a note", () => {
    const g = notesToGrid({
      notes: [{ t_ms: 0, key: 5 }],
      bpm: 120,
      name: "x",
    });
    expect(g.bars[0]?.beats[0]?.melody.degree).toBe(5);
    expect(g.bars[0]?.beats[0]?.melody.octave).toBe(0);
    expect(g.bars[0]?.beats[1]?.melody.degree).toBeNull(); // beat 1 still empty
  });

  it("BPM=120 -> msPerBeat=500, t_ms=500 lands on beat 1", () => {
    const g = notesToGrid({
      notes: [
        { t_ms: 0, key: 3 },
        { t_ms: 500, key: 5 },
        { t_ms: 1000, key: 7 },
      ],
      bpm: 120,
      name: "x",
    });
    expect(g.bars[0]?.beats[0]?.melody.degree).toBe(3);
    expect(g.bars[0]?.beats[1]?.melody.degree).toBe(5);
    expect(g.bars[0]?.beats[2]?.melody.degree).toBe(7);
  });

  it("quantization: nearby t_ms map to the same beat (249ms and 250ms both go to beat 0, 251ms to beat 1)", () => {
    // BPM=120 -> msPerBeat=500, Math.round(249/500)=0, Math.round(250/500)=1 (0.5 rounds to 1)
    // Math.round(251/500)=1
    const g = notesToGrid({
      notes: [
        { t_ms: 249, key: 1 },
        { t_ms: 251, key: 3 },
      ],
      bpm: 120,
      name: "x",
    });
    // 249 -> beat 0; 251 -> beat 1
    expect(g.bars[0]?.beats[0]?.melody.degree).toBe(1);
    expect(g.bars[0]?.beats[1]?.melody.degree).toBe(3);
  });

  it("3 keys on the same beat -> mel/middle/bass filled in descending order", () => {
    const g = notesToGrid({
      notes: [
        { t_ms: 0, key: 2 },
        { t_ms: 0, key: 5 },
        { t_ms: 0, key: 10 },
      ],
      bpm: 120,
      name: "x",
    });
    const b = g.bars[0]!.beats[0]!;
    // key 10 (highest) -> mel, octave 1
    expect(b.melody.degree).toBe(3);
    expect(b.melody.octave).toBe(1);
    expect(b.middle.degree).toBe(5);
    expect(b.bass.degree).toBe(2);
  });

  it("key 15 -> octave=2 degree=1", () => {
    const g = notesToGrid({
      notes: [{ t_ms: 0, key: 15 }],
      bpm: 120,
      name: "x",
    });
    expect(g.bars[0]?.beats[0]?.melody.degree).toBe(1);
    expect(g.bars[0]?.beats[0]?.melody.octave).toBe(2);
  });

  it("crosses bar: beat 4 -> bar 1 beat 0", () => {
    // BPM=120, msPerBeat=500, t_ms=2000 -> beat 4 -> bar 1 beat 0
    const g = notesToGrid({
      notes: [{ t_ms: 2000, key: 3 }],
      bpm: 120,
      name: "x",
    });
    expect(g.bars.length).toBeGreaterThanOrEqual(2);
    expect(g.bars[1]?.beats[0]?.melody.degree).toBe(3);
  });

  it("4+ keys truncated + console.warn once", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const g = notesToGrid({
      notes: [
        { t_ms: 0, key: 1 },
        { t_ms: 0, key: 3 },
        { t_ms: 0, key: 5 },
        { t_ms: 0, key: 8 },
      ],
      bpm: 120,
      name: "x",
    });
    expect(g.bars[0]?.beats[0]?.bass.degree).toBe(3); // 5 8 3 descending = 8,5,3, bass=3
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain("truncated");
  });

  it("invalid bpm throws", () => {
    expect(() => notesToGrid({ notes: [], bpm: 0, name: "x" })).toThrow("bpm");
    expect(() => notesToGrid({ notes: [], bpm: -1, name: "x" })).toThrow("bpm");
    expect(() => notesToGrid({ notes: [], bpm: NaN, name: "x" })).toThrow("bpm");
  });

  it("invalid t_ms throws", () => {
    expect(() =>
      notesToGrid({ notes: [{ t_ms: -1, key: 1 }], bpm: 120, name: "x" }),
    ).toThrow("t_ms");
  });

  it("invalid key throws (from keyToCell)", () => {
    expect(() =>
      notesToGrid({ notes: [{ t_ms: 0, key: 16 }], bpm: 120, name: "x" }),
    ).toThrow("key");
  });

  it("leaves one empty trailing bar (barCount = floor(max/4) + 2)", () => {
    // max beat = 4 (bar 1 beat 0) -> barCount = 1 + 2 = 3 (bars 0,1,2)
    const g = notesToGrid({
      notes: [{ t_ms: 2000, key: 5 }], // bpm 120 -> beat 4
      bpm: 120,
      name: "x",
    });
    expect(g.bars.length).toBe(3);
    // last bar empty
    expect(g.bars[2]?.beats[0]?.melody.degree).toBeNull();
  });

  it("passes name through + passes bpm through", () => {
    const g = notesToGrid({ notes: [], bpm: 76, name: "可惜我是水瓶座" });
    expect(g.name).toBe("可惜我是水瓶座");
    expect(g.bpm).toBe(76);
  });
});

// Extra coverage: cellToKey does not throw on valid GridCell
describe("cellToKey boundaries", () => {
  it("every cell from keyToCell can go through cellToKey without throwing", () => {
    for (let k = 1; k <= 15; k++) {
      const cell: GridCell = keyToCell(k);
      expect(() => cellToKey(cell)).not.toThrow();
    }
  });
});
