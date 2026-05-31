import { describe, expect, it } from "vitest";
import {
  blockHarmony,
  blockMelodyKey,
  detectSubdiv,
  optimizeThreeKey,
  synthHarmonyKeys,
  type OptimizeNote,
} from "../optimizeThreeKey";

/** Group notes by t_ms into Map<t_ms, ascending key[]>. */
function groupByT(notes: OptimizeNote[]): Map<number, number[]> {
  const m = new Map<number, number[]>();
  for (const n of notes) {
    if (!m.has(n.t_ms)) m.set(n.t_ms, []);
    m.get(n.t_ms)!.push(n.key);
  }
  for (const v of m.values()) v.sort((a, b) => a - b);
  return m;
}

describe("detectSubdiv (eighth / sixteenth grid detection)", () => {
  const msPerBeat = 500;
  it("all notes land on eighth positions -> eighth", () => {
    expect(detectSubdiv([{ t_ms: 0, key: 1 }, { t_ms: 250, key: 2 }, { t_ms: 500, key: 3 }], msPerBeat)).toBe(8);
  });
  it("enough notes land on sixteenth positions -> sixteenth", () => {
    expect(
      detectSubdiv(
        [{ t_ms: 0, key: 1 }, { t_ms: 125, key: 2 }, { t_ms: 375, key: 4 }, { t_ms: 625, key: 5 }],
        msPerBeat,
      ),
    ).toBe(16);
  });
  it("empty input -> eighth", () => {
    expect(detectSubdiv([], msPerBeat)).toBe(8);
  });
});

describe("synthHarmonyKeys (synthesize harmony from melody, COMMON_PAIRS standard)", () => {
  it("sol (key 5) -> do+mi (keys 1+3)", () => {
    expect(synthHarmonyKeys(5).sort((a, b) => a - b)).toEqual([1, 3]);
  });
  it("do (key 1) -> mi+sol (keys 3+5)", () => {
    expect(synthHarmonyKeys(1).sort((a, b) => a - b)).toEqual([3, 5]);
  });
  it("high sol (key 12) -> octave below do'+mi' (keys 8+10)", () => {
    expect(synthHarmonyKeys(12).sort((a, b) => a - b)).toEqual([8, 10]);
  });
});

describe("blockMelodyKey", () => {
  it("take the highest note of slot 1; if slot 1 empty take the earliest non-empty slot; all empty -> null", () => {
    expect(blockMelodyKey([[1, 5, 3], undefined])).toBe(5);
    expect(blockMelodyKey([undefined, [2], [7, 4]])).toBe(2);
    expect(blockMelodyKey([undefined, undefined])).toBeNull();
  });
});

describe("blockHarmony (block fixed harmony)", () => {
  it("block's first chord has 2 harmony notes -> use directly (e.g. 5' 2 5 -> harmony 2,5)", () => {
    const block = [[2, 5, 12], [10], undefined, undefined, [15], undefined, undefined, undefined];
    expect(blockHarmony(block, 12)).toEqual([2, 5]);
  });
  it("no three-key chord in block (only 2-key chord) -> synthesize from melody (don't force-add a harsh 2nd note)", () => {
    const block = [[5, 12], [10], undefined, undefined, undefined, undefined, undefined, undefined];
    expect(blockHarmony(block, 12)).toEqual([8, 10]); // high sol (12) synthesizes do'+mi'
  });
  it("no chord in block -> synthesize from melody", () => {
    const block = [[5], [6], [7], undefined, [6], undefined, undefined, undefined];
    expect(blockHarmony(block, 5)).toEqual([1, 3]);
  });
});

describe("optimizeThreeKey (v3 main flow · Option Y · source v2-keep)", () => {
  const BPM = 120; // slotDur=250; block of 8 slots = 2000ms = 1 bar

  it("user example: first column 5' 2 5 (keys 12/2/5) -> slots 1 and 5 both layer the fixed harmony 2,5, each keeps its own melody", () => {
    const notes: OptimizeNote[] = [
      { t_ms: 0, key: 2 },
      { t_ms: 0, key: 5 },
      { t_ms: 0, key: 12 }, // slot0 = 5' 2 5 (melody 5')
      { t_ms: 250, key: 10 },
      { t_ms: 500, key: 13 },
      { t_ms: 1000, key: 15 }, // slot4 melody 1'' (single note)
      { t_ms: 1500, key: 12 },
    ];
    const out = groupByT(optimizeThreeKey(notes, BPM));
    expect(out.get(0)).toEqual([2, 5, 12]); // slot0 = melody 12 + harmony {2,5}
    expect(out.get(1000)).toEqual([2, 5, 15]); // slot4 = melody 15 + same harmony {2,5}
    expect(out.get(250)).toEqual([10]); // non-anchor single note
    expect(out.get(500)).toEqual([13]);
    expect(out.get(1500)).toEqual([12]);
  });

  it("both anchors get identical harmony, each keeps its own melody (Option Y)", () => {
    const notes: OptimizeNote[] = [
      { t_ms: 0, key: 2 },
      { t_ms: 0, key: 5 },
      { t_ms: 0, key: 12 },
      { t_ms: 1000, key: 15 },
    ];
    const out = groupByT(optimizeThreeKey(notes, BPM));
    const a0 = out.get(0)!;
    const a4 = out.get(1000)!;
    // harmony part (excluding each one's top melody note) is identical
    expect(a0).toContain(2);
    expect(a0).toContain(5);
    expect(a4).toContain(2);
    expect(a4).toContain(5);
    // melodies kept separately and differ
    expect(a0).toContain(12);
    expect(a4).toContain(15);
  });

  it("no chord in block -> strong beats synthesize melody-fitting harmony, melody kept", () => {
    const notes: OptimizeNote[] = [
      { t_ms: 0, key: 5 },
      { t_ms: 250, key: 6 },
      { t_ms: 500, key: 7 },
      { t_ms: 1000, key: 6 },
      { t_ms: 1500, key: 5 },
    ];
    const out = groupByT(optimizeThreeKey(notes, BPM));
    expect(out.get(0)).toEqual([1, 3, 5]); // synthesized harmony {1,3} + melody 5
    expect(out.get(1000)).toEqual([1, 3, 6]); // same harmony {1,3} + melody 6 (kept)
    expect(out.get(250)).toEqual([6]); // non-anchor single note
  });

  it("every moment has <=3 keys throughout", () => {
    const notes: OptimizeNote[] = [
      { t_ms: 0, key: 2 },
      { t_ms: 0, key: 5 },
      { t_ms: 0, key: 12 },
      { t_ms: 500, key: 6 },
    ];
    const out = groupByT(optimizeThreeKey(notes, BPM));
    for (const keys of out.values()) expect(keys.length).toBeLessThanOrEqual(3);
  });

  it("sixteenth-note piece: one bar = two 8-slot blocks, each block layers fixed harmony on its slots 1 and 5", () => {
    const notes: OptimizeNote[] = [
      { t_ms: 0, key: 2 },
      { t_ms: 0, key: 5 },
      { t_ms: 0, key: 12 }, // block0 slot0
      { t_ms: 125, key: 10 },
      { t_ms: 375, key: 11 },
      { t_ms: 500, key: 13 }, // block0 slot4 (single note)
      { t_ms: 625, key: 10 },
      { t_ms: 875, key: 9 },
      { t_ms: 1000, key: 3 },
      { t_ms: 1000, key: 6 },
      { t_ms: 1000, key: 13 }, // block1 slot0
    ];
    expect(detectSubdiv(notes, 500)).toBe(16);
    const out = groupByT(optimizeThreeKey(notes, BPM));
    expect(out.get(0)).toEqual([2, 5, 12]); // block0 slot0
    expect(out.get(500)).toEqual([2, 5, 13]); // block0 slot4: melody 13 + same harmony {2,5}
    expect(out.get(1000)).toEqual([3, 6, 13]); // block1 slot0
  });

  it("strong beat is a rest -> do not invent chord notes out of nowhere", () => {
    const notes: OptimizeNote[] = [
      { t_ms: 250, key: 5 }, // slot1 has a note; slot0/slot4 empty
      { t_ms: 500, key: 6 },
    ];
    const out = groupByT(optimizeThreeKey(notes, BPM));
    expect(out.get(0)).toBeUndefined();
    expect(out.get(1000)).toBeUndefined();
    expect(out.get(250)).toEqual([5]);
  });

  it("empty input -> empty output; invalid bpm throws", () => {
    expect(optimizeThreeKey([], BPM)).toEqual([]);
    expect(() => optimizeThreeKey([{ t_ms: 0, key: 1 }], 0)).toThrow();
  });
});
