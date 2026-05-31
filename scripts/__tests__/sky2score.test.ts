import { describe, it, expect } from "vitest";
// The converter is a .mjs script (alongside synth.mjs), but its pure functions are exported and testable.
import {
  keyIndexToToken,
  parseSkyKey,
  durationToSuffix,
  notesToToken,
  skyToScore,
  enforceMaxKeys,
} from "../sky2score.mjs";
import { parseScore } from "../../src/parser/parseScore";

describe("keyIndexToToken (Sky player notation convention)", () => {
  it("boundaries for mid (no dot) / high (upper dot) / super-high (double upper dot) are correct", () => {
    expect(keyIndexToToken(0)).toBe("1"); // mid do (Sky key 1)
    expect(keyIndexToToken(6)).toBe("7"); // mid si (Sky key 7)
    expect(keyIndexToToken(7)).toBe("1'"); // high do (Sky key 8)
    expect(keyIndexToToken(13)).toBe("7'"); // high si (Sky key 14)
    expect(keyIndexToToken(14)).toBe("1''"); // super-high do (Sky key 15)
  });

  it("never outputs the lower dot `,` (upper-register notation only)", () => {
    for (let k = 0; k <= 14; k++) {
      expect(keyIndexToToken(k)).not.toMatch(/,/);
    }
  });

  it("throws when out of range", () => {
    expect(() => keyIndexToToken(-1)).toThrow();
    expect(() => keyIndexToToken(15)).toThrow();
  });
});

describe("parseSkyKey", () => {
  it("handles both columns numbers and Sky Studio strings", () => {
    expect(parseSkyKey(7)).toBe(7);
    expect(parseSkyKey("1Key0")).toBe(0);
    expect(parseSkyKey("1Key14")).toBe(14);
    expect(parseSkyKey("2Key9")).toBe(9); // the layer prefix has no effect
  });
});

describe("durationToSuffix (beats → suffix + number of extension dashes)", () => {
  const cases: [number, string, number][] = [
    [0.25, "__", 0],
    [0.5, "_", 0],
    [0.75, "_.", 0],
    [1, "", 0],
    [1.25, "__", 1],
    [1.5, ".", 0],
    [1.75, "_.", 1],
    [2, "", 1],
    [2.5, ".", 1],
    [3, "", 2],
    [4, "", 3],
  ];
  it.each(cases)("%f beats → '%s' + %i extension dashes", (beats, suffix, dashes) => {
    expect(durationToSuffix(beats)).toEqual({ suffix, dashes });
  });
});

describe("notesToToken", () => {
  it("single note has no parentheses", () => {
    expect(notesToToken([14], "")).toBe("1''"); // super-high do
    expect(notesToToken([8], "_")).toBe("2'_"); // high re
    expect(notesToToken([0], "")).toBe("1"); // mid do
  });
  it("multiple notes form a chord, with the suffix outside the parentheses (sorted descending by keyIndex)", () => {
    expect(notesToToken([7, 0], ".")).toBe("(1' 1)."); // high do + mid do
  });
});

describe("skyToScore (overall) + integration with parseScore", () => {
  const song = {
    name: "t",
    bpm: 240, // column rate; cpb=4 → this score's bpm=60
    pitch: "C",
    columns: [
      [0, [[8, "1"]]], // col0: mid do, spans 4 columns = 1 beat
      [0, []],
      [0, []],
      [0, []],
      [0, [[9, "1"], [7, "1"]]], // col4: chord, spans 4 columns = 1 beat
      [0, []],
      [0, []],
      [0, []],
    ] as [number, [number, string][]][],
  };

  it("header bpm = column rate / cpb", () => {
    const txt = skyToScore(song);
    expect(txt).toMatch(/bpm: 60\b/);
    expect(txt).toMatch(/beatsPerBar: 4/);
  });

  it("the generated body parses with parseScore and durations are precise", () => {
    const txt = skyToScore(song);
    const tl = parseScore(txt, 30);
    expect(tl.bpm).toBe(60);
    expect(tl.totalBeats).toBeCloseTo(2, 6); // two onsets of 1 beat each
    expect(tl.columns).toHaveLength(2);
    expect(tl.columns[0]!.degrees).toHaveLength(1); // single note
    expect(tl.columns[1]!.degrees).toHaveLength(2); // chord
  });

  it("--melody keeps only the highest note of each column", () => {
    const txt = skyToScore(song, { melody: true });
    const tl = parseScore(txt, 30);
    expect(tl.columns[1]!.degrees).toHaveLength(1); // chord collapsed to a single note
  });

  it("cpb override changes duration scaling", () => {
    const txt = skyToScore(song, { cpb: 8 }); // 8 columns/beat → each note 0.5 beats
    const tl = parseScore(txt, 30);
    expect(tl.bpm).toBe(30);
    expect(tl.totalBeats).toBeCloseTo(1, 6);
  });
});

describe("enforceMaxKeys (Sky <=3 keys hard constraint)", () => {
  it("when exceeding maxKeys, trims the bass and keeps the top N (onsets already descending)", () => {
    const onsets = [
      { col: 0, keys: [12, 7, 5, 3] }, // 4 keys
      { col: 4, keys: [9, 5] }, // 2 keys, unchanged
      { col: 8, keys: [14, 13, 12, 8, 0] }, // 5 keys
    ];
    const { onsets: out, truncated } = enforceMaxKeys(onsets, 3);
    expect(truncated).toBe(2);
    expect(out[0]!.keys).toEqual([12, 7, 5]);
    expect(out[1]!.keys).toEqual([9, 5]);
    expect(out[2]!.keys).toEqual([14, 13, 12]);
  });

  it("maxKeys=0 or negative does not trim (enforce disabled)", () => {
    const onsets = [{ col: 0, keys: [12, 7, 5, 3, 1] }];
    const { truncated } = enforceMaxKeys(onsets, 0);
    expect(truncated).toBe(0);
    expect(onsets[0]!.keys).toEqual([12, 7, 5, 3, 1]);
  });

  it("skyToScore enforces <=3 keys by default (Sky hard constraint)", () => {
    const fourKeySong = {
      name: "t",
      bpm: 240,
      pitch: "C",
      columns: [
        [0, [[12, "1"], [7, "1"], [5, "1"], [0, "1"]]], // 4 keys
        [0, []], [0, []], [0, []],
      ] as [number, [number, string][]][],
    };
    const txt = skyToScore(fourKeySong);
    const tl = parseScore(txt, 30);
    expect(tl.columns[0]!.degrees).toHaveLength(3); // trimmed to 3 by default
    expect(txt).toMatch(/<=3 keys\/column/); // header marker
    expect(txt).toMatch(/1 column\(s\) originally exceeded and had top keys trimmed high-to-low/);
  });

  it("--max-keys 0 explicitly disables and keeps all notes", () => {
    const fourKeySong = {
      name: "t",
      bpm: 240,
      pitch: "C",
      columns: [
        [0, [[12, "1"], [7, "1"], [5, "1"], [0, "1"]]],
        [0, []], [0, []], [0, []],
      ] as [number, [number, string][]][],
    };
    const txt = skyToScore(fourKeySong, { maxKeys: 0, warn: false });
    const tl = parseScore(txt, 30);
    expect(tl.columns[0]!.degrees).toHaveLength(4); // not trimmed
  });
});

describe("Sky Studio v2 `notes` array format [[keyIndex,timeMs,layer]]", () => {
  // column rate 240 → msPerCol = 250ms; t=0 col0, t=1000 col4
  const v2Song = {
    name: "v2",
    bpm: 240,
    pitch: "C",
    notes: [
      [7, 0, "1"], // col0: high do (1')
      [9, 1000, "1"], // col4: high mi (3')
      [12, 1000, "1"], // col4: high si (7') —— same column as the previous row, forming a chord
    ] as [number, number, string][],
  };

  it("parses onsets just like columns/songNotes", () => {
    const txt = skyToScore(v2Song);
    const tl = parseScore(txt, 30);
    expect(tl.bpm).toBe(60); // 240 / cpb=4
    expect(tl.columns).toHaveLength(2);
    expect(tl.columns[0]!.degrees).toHaveLength(1); // single note
    expect(tl.columns[1]!.degrees).toHaveLength(2); // chord
  });

  it("multiple notes in the same column are merged and deduplicated; descending by pitch", () => {
    const dup = {
      name: "v2dup",
      bpm: 240,
      pitch: "C",
      notes: [
        [5, 0, "1"], // col0
        [7, 0, "2"], // col0 simultaneously (different layer)
        [5, 0, "1"], // col0 exact duplicate
      ] as [number, number, string][],
    };
    const txt = skyToScore(dup);
    const tl = parseScore(txt, 30);
    expect(tl.columns).toHaveLength(1);
    expect(tl.columns[0]!.degrees).toHaveLength(2); // {5,7} → 2 after dedup
  });

  it("throws when none of columns/songNotes/notes are present", () => {
    expect(() => skyToScore({ name: "x", bpm: 240, pitch: "C" } as any)).toThrow(
      /notes\(v2 array\)|cannot convert/,
    );
  });

  it("an empty notes array also counts as \"no data\"", () => {
    expect(() =>
      skyToScore({ name: "x", bpm: 240, pitch: "C", notes: [] } as any),
    ).toThrow(/cannot convert/);
  });
});
