import { describe, expect, test } from "vitest";
import { parseScore } from "../parseScore";
import { degreeToKey, keyToPos } from "../keymap";

const header = "name: 测试\nbpm: 120\n---\n";

describe("parseScore — header", () => {
  test("parses name / bpm / beatsPerBar", () => {
    const tl = parseScore("name: 想想念念\nbpm: 90\nbeatsPerBar: 3\n---\n1 2 3");
    expect(tl.name).toBe("想想念念");
    expect(tl.bpm).toBe(90);
    expect(tl.beatsPerBar).toBe(3);
  });

  test("throws when bpm is missing", () => {
    expect(() => parseScore("name: x\n---\n1 2 3")).toThrow(/bpm/);
  });

  test("without --- separator, leading key: value lines are still recognized as header", () => {
    const tl = parseScore("bpm: 100\n1 2 3");
    expect(tl.bpm).toBe(100);
    expect(tl.totalBeats).toBe(3);
  });
});

describe("parseScore — notes and octaves", () => {
  test("mid range has no dot, maps to keys 8-14", () => {
    const tl = parseScore(header + "1 7");
    expect(tl.columns[0]!.degrees[0]).toEqual({ degree: 1, octave: "mid", key: 8 });
    expect(tl.columns[1]!.degrees[0]).toEqual({ degree: 7, octave: "mid", key: 14 });
  });

  test("low octave , → low, maps to keys 1-7", () => {
    const tl = parseScore(header + "1, 5,");
    expect(tl.columns[0]!.degrees[0]).toEqual({ degree: 1, octave: "low", key: 1 });
    expect(tl.columns[1]!.degrees[0]).toEqual({ degree: 5, octave: "low", key: 5 });
  });

  test("high octave ' → high, maps to key 15 (clamped)", () => {
    const tl = parseScore(header + "1'");
    expect(tl.columns[0]!.degrees[0]).toEqual({ degree: 1, octave: "high", key: 15 });
  });

  test("throws when both high and low marks are present", () => {
    expect(() => parseScore(header + "1',")).toThrow(/both/);
  });
});

describe("parseScore — chords", () => {
  test("multi-note chord, sorted by pitch descending (highest on top)", () => {
    const tl = parseScore(header + "(1 5, 3)");
    // keys: 1→8(mid), 5,→5(low), 3→10(mid) → descending 10,8,5
    expect(tl.columns[0]!.degrees.map((d) => d.key)).toEqual([10, 8, 5]);
  });

  test("throws on empty chord", () => {
    expect(() => parseScore(header + "()")).toThrow(/Empty chord/);
  });

  test("throws on unclosed chord parenthesis", () => {
    expect(() => parseScore(header + "(1 5")).toThrow(/Unclosed/);
  });
});

describe("parseScore — durations", () => {
  test("each note defaults to 1 beat, start accumulates", () => {
    const tl = parseScore(header + "1 2 3");
    expect(tl.columns.map((c) => c.start)).toEqual([0, 1, 2]);
    expect(tl.columns.map((c) => c.duration)).toEqual([1, 1, 1]);
    expect(tl.totalBeats).toBe(3);
  });

  test("underscore _ halves (eighth), __ is sixteenth", () => {
    const tl = parseScore(header + "5_ 5_ 5__ 5__");
    expect(tl.columns.map((c) => c.duration)).toEqual([0.5, 0.5, 0.25, 0.25]);
    expect(tl.columns.map((c) => c.start)).toEqual([0, 0.5, 1, 1.25]);
    expect(tl.totalBeats).toBe(1.5);
  });

  test("dot . is x1.5; dotted eighth _. is 0.75", () => {
    const tl = parseScore(header + "5. 5_.");
    expect(tl.columns.map((c) => c.duration)).toEqual([1.5, 0.75]);
    expect(tl.totalBeats).toBe(2.25);
  });

  test("tie - extends the previous note by 1 beat (not a rest)", () => {
    const tl = parseScore(header + "5 - - 3");
    expect(tl.columns.length).toBe(2);
    expect(tl.columns[0]).toMatchObject({ start: 0, duration: 3, isRest: false });
    expect(tl.columns[1]).toMatchObject({ start: 3, duration: 1 });
    expect(tl.totalBeats).toBe(4);
  });

  test("throws when a line-leading tie has no preceding note", () => {
    expect(() => parseScore(header + "- 1")).toThrow(/Tie/);
  });

  test("chord may carry a duration suffix", () => {
    const tl = parseScore(header + "(1 3 5)_ (1 3 5).");
    expect(tl.columns.map((c) => c.duration)).toEqual([0.5, 1.5]);
  });
});

describe("parseScore — accidentals", () => {
  test("#5 sharp: accidental=1, key still follows the natural degree", () => {
    const tl = parseScore(header + "#5");
    expect(tl.columns[0]!.degrees[0]).toEqual({
      degree: 5,
      octave: "mid",
      key: 12,
      accidental: 1,
    });
  });

  test("b3 flat: accidental=-1", () => {
    const tl = parseScore(header + "b3");
    expect(tl.columns[0]!.degrees[0]).toMatchObject({ degree: 3, accidental: -1 });
  });

  test("a plain note has no accidental field", () => {
    const tl = parseScore(header + "5");
    expect(tl.columns[0]!.degrees[0]).toEqual({ degree: 5, octave: "mid", key: 12 });
  });

  test("accidental combines with octave and duration: #5,_", () => {
    const tl = parseScore(header + "#5,_");
    expect(tl.columns[0]!).toMatchObject({ duration: 0.5 });
    expect(tl.columns[0]!.degrees[0]).toMatchObject({ degree: 5, octave: "low", accidental: 1 });
  });
});

describe("parseScore — triplets {}", () => {
  test("{1 2 3} splits 1 beat evenly across 3 notes", () => {
    const tl = parseScore(header + "{1 2 3}");
    expect(tl.columns.length).toBe(3);
    expect(tl.columns.map((c) => c.duration)).toEqual([1 / 3, 1 / 3, 1 / 3]);
    expect(tl.columns[0]!.start).toBe(0);
    expect(tl.columns[2]!.start).toBeCloseTo(2 / 3, 10);
    expect(tl.totalBeats).toBeCloseTo(1, 10);
    expect(tl.columns[1]!.degrees[0]!.degree).toBe(2);
  });

  test("a triplet may contain rest 0", () => {
    const tl = parseScore(header + "{1 0 3}");
    expect(tl.columns[1]!.isRest).toBe(true);
    expect(tl.columns.map((c) => c.isRest)).toEqual([false, true, false]);
  });

  test("plain note after a triplet, start accumulates correctly", () => {
    const tl = parseScore(header + "{1 1 1} 5");
    expect(tl.columns[3]!.start).toBeCloseTo(1, 10);
    expect(tl.columns[3]!.duration).toBe(1);
  });
});

describe("parseScore — rests", () => {
  test("0 is a rest, takes 1 beat, isRest is true", () => {
    const tl = parseScore(header + "1 0 3");
    expect(tl.columns[1]).toMatchObject({ start: 1, duration: 1, isRest: true, degrees: [] });
    expect(tl.totalBeats).toBe(3);
  });

  test("a rest may carry a duration suffix 0_", () => {
    const tl = parseScore(header + "0_ 0_");
    expect(tl.columns.map((c) => c.duration)).toEqual([0.5, 0.5]);
    expect(tl.columns.every((c) => c.isRest)).toBe(true);
    expect(tl.totalBeats).toBe(1);
  });
});

describe("parseScore — chord section @chords", () => {
  test("chords is empty without @chords", () => {
    const tl = parseScore(header + "1 2 3 4");
    expect(tl.chords).toEqual([]);
  });

  test("each chord spans one bar, start accumulates by bar", () => {
    const tl = parseScore(header + "1 2 3 4 | 5 6 7 1\n@chords\n(1 3 5) (5 7 2)");
    expect(tl.chords.length).toBe(2);
    expect(tl.chords[0]).toMatchObject({ start: 0, duration: 4 });
    expect(tl.chords[1]).toMatchObject({ start: 4, duration: 4 });
    expect(tl.chords[0]!.degrees.map((d) => d.degree).sort()).toEqual([1, 3, 5]);
  });

  test("- extends the previous chord by one bar, 0 is an empty bar", () => {
    const tl = parseScore(header + "1\n@chords\n(1 3 5) - 0 (4 6 1)");
    expect(tl.chords.length).toBe(2);
    expect(tl.chords[0]).toMatchObject({ start: 0, duration: 8 }); // spans 2 bars
    expect(tl.chords[1]).toMatchObject({ start: 12, duration: 4 }); // bar 4
  });
});

describe("parseScore — lines and beats", () => {
  test("bar line takes no time", () => {
    const tl = parseScore(header + "1 2 | 3 4");
    expect(tl.totalBeats).toBe(4);
  });

  test("each score-body line becomes a display line, recording startBeat and line total duration", () => {
    const tl = parseScore(header + "1 2 3\n4 5 6");
    expect(tl.lines.length).toBe(2);
    expect(tl.lines[0]!.startBeat).toBe(0);
    expect(tl.lines[0]!.beats).toBe(3);
    expect(tl.lines[1]!.startBeat).toBe(3);
    expect(tl.lines[1]!.columns.map((c) => c.start)).toEqual([3, 4, 5]);
  });

  test("comments and blank lines produce no display line", () => {
    const tl = parseScore(header + "# 注释\n1 2\n\n3 4");
    expect(tl.lines.length).toBe(2);
  });
});

describe("parseScore — invalid input", () => {
  test("throws on degree 8", () => {
    expect(() => parseScore(header + "8")).toThrow(/Invalid note/);
  });

  test("throws on invalid character", () => {
    expect(() => parseScore(header + "1 a 2")).toThrow(/Invalid character/);
  });
});

describe("keymap", () => {
  test("degreeToKey across three octaves", () => {
    expect(degreeToKey(1, "low")).toBe(1);
    expect(degreeToKey(7, "low")).toBe(7);
    expect(degreeToKey(1, "mid")).toBe(8);
    expect(degreeToKey(7, "mid")).toBe(14);
    expect(degreeToKey(1, "high")).toBe(15);
  });

  test("keyToPos corners and center", () => {
    expect(keyToPos(1)).toEqual({ row: 0, col: 0 });
    expect(keyToPos(8)).toEqual({ row: 1, col: 2 });
    expect(keyToPos(15)).toEqual({ row: 2, col: 4 });
  });
});
