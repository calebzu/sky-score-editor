import { describe, it, expect } from "vitest";
import { buildScoreV1, groupIntoColumns, keyToScoreToken } from "../buildScoreV1";

describe("keyToScoreToken", () => {
  it("middle octave 1-7 = no dot", () => {
    expect(keyToScoreToken(1)).toBe("1");
    expect(keyToScoreToken(7)).toBe("7");
  });
  it("high octave 8-14 = single upper dot", () => {
    expect(keyToScoreToken(8)).toBe("1'");
    expect(keyToScoreToken(14)).toBe("7'");
  });
  it("super-high 15 = double upper dot", () => {
    expect(keyToScoreToken(15)).toBe("1''");
  });
  it("never outputs lower dot `,` (per Answer template convention)", () => {
    for (let k = 1; k <= 15; k++) {
      expect(keyToScoreToken(k)).not.toMatch(/,/);
    }
  });
  it("out of range throws", () => {
    expect(() => keyToScoreToken(0)).toThrow();
    expect(() => keyToScoreToken(16)).toThrow();
  });
});

describe("groupIntoColumns", () => {
  it("same t_ms grouped into one column; melody = highest note; rest ascending", () => {
    const cols = groupIntoColumns([
      { t_ms: 0, key: 1 },
      { t_ms: 0, key: 5 },
      { t_ms: 0, key: 8 },
      { t_ms: 500, key: 3 },
    ]);
    expect(cols).toEqual([
      { t_ms: 0, melody: 8, rest: [1, 5] }, // melody=8, rest ascending=[1,5]
      { t_ms: 500, melody: 3, rest: [] },
    ]);
  });

  it("unordered input auto-sorts ascending by t_ms", () => {
    const cols = groupIntoColumns([
      { t_ms: 700, key: 1 },
      { t_ms: 0, key: 2 },
      { t_ms: 300, key: 3 },
    ]);
    expect(cols.map((c) => c.t_ms)).toEqual([0, 300, 700]);
  });

  it("single key = column height 1 (no rest)", () => {
    const cols = groupIntoColumns([{ t_ms: 0, key: 7 }]);
    expect(cols).toEqual([{ t_ms: 0, melody: 7, rest: [] }]);
  });

  it("5-key chord: melody = highest, the remaining 4 ascending", () => {
    const cols = groupIntoColumns([
      { t_ms: 100, key: 1 },
      { t_ms: 100, key: 8 },
      { t_ms: 100, key: 3 },
      { t_ms: 100, key: 15 },
      { t_ms: 100, key: 5 },
    ]);
    expect(cols[0]).toEqual({ t_ms: 100, melody: 15, rest: [1, 3, 5, 8] });
  });
});

describe("buildScoreV1 — numbered-notation text generation", () => {
  const sample = {
    name: "Test",
    bpm: 120,
    notes: [
      { t_ms: 0, key: 1 },
      { t_ms: 0, key: 5 },
      { t_ms: 500, key: 3 },
      { t_ms: 1000, key: 8 },
      { t_ms: 1000, key: 1 },
      { t_ms: 1000, key: 3 },
    ],
  };

  it("includes header name / bpm / column-count info", () => {
    const txt = buildScoreV1(sample);
    expect(txt).toContain("Test");
    expect(txt).toContain("bpm=120");
    expect(txt).toContain("3 columns");
  });

  it("has ms / mel / h1 row structure (ASCII labels guarantee alignment)", () => {
    const txt = buildScoreV1(sample);
    expect(txt).toMatch(/^ms:/m);
    expect(txt).toMatch(/^mel:/m);
    expect(txt).toMatch(/^h1:/m);
  });

  it("melody row contains the numbered-notation token of each column's highest note", () => {
    const txt = buildScoreV1(sample);
    const melLine = txt.split("\n").find((l) => l.startsWith("mel:"))!;
    // t=0 melody=key5->"5"; t=500 melody=key3->"3"; t=1000 melody=key8->"1'"
    expect(melLine).toMatch(/5/);
    expect(melLine).toMatch(/3/);
    expect(melLine).toMatch(/1'/);
  });

  it("accompaniment rows: t=0 column has key1->`1`; t=1000 column has key1->`1` + key3->`3` (h1+h2)", () => {
    const txt = buildScoreV1(sample);
    const lines = txt.split("\n");
    const h1 = lines.find((l) => l.startsWith("h1:"))!;
    const h2 = lines.find((l) => l.startsWith("h2:"))!;
    expect(h1).toBeDefined();
    expect(h2).toBeDefined();
    // h1: t=0 -> "1" (lowest of rest), t=500 -> "·" (no rest), t=1000 -> "1"
    expect(h1.split(/\s+/).filter(Boolean)).toEqual(["h1:", "1", "·", "1"]);
    // h2: t=0 -> "·", t=500 -> "·", t=1000 -> "3"
    expect(h2.split(/\s+/).filter(Boolean)).toEqual(["h2:", "·", "·", "3"]);
  });

  it("colsPerLine controls columns per segment", () => {
    const notes = Array.from({ length: 30 }, (_, i) => ({ t_ms: i * 100, key: ((i % 7) + 1) }));
    const txt = buildScoreV1({ name: "X", bpm: 60, notes }, { colsPerLine: 5 });
    // 30 columns / 5 per segment = 6 segments
    const msLines = txt.split("\n").filter((l) => l.startsWith("ms:"));
    expect(msLines).toHaveLength(6);
  });

  it("empty notes does not crash, header only", () => {
    const txt = buildScoreV1({ name: "Empty", bpm: 60, notes: [] });
    expect(txt).toContain("0 columns");
    expect(txt).not.toMatch(/^mel:/m);
  });

  it("each column equal-width aligned (column start positions of ms row and mel row match exactly)", () => {
    const txt = buildScoreV1(sample, { colsPerLine: 3 });
    const lines = txt.split("\n");
    const msLine = lines.find((l) => l.startsWith("ms:"))!;
    const melLine = lines.find((l) => l.startsWith("mel:"))!;
    const msPositions = [...msLine.matchAll(/\S+/g)].map((m) => m.index);
    const melPositions = [...melLine.matchAll(/\S+/g)].map((m) => m.index);
    expect(msPositions.slice(1)).toEqual(melPositions.slice(1));
  });
});
