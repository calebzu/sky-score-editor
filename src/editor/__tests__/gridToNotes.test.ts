/** gridToNotes unit tests + round-trip inverse with notesToGrid. */
import { describe, expect, it } from "vitest";
import { gridToNotes } from "../gridToNotes";
import { notesToGrid } from "../notesToGrid";
import { emptyBar, type GridScore } from "../types";

function emptyGrid(barCount: number, bpm = 120, name = "x"): GridScore {
  const bars = [];
  for (let i = 0; i < barCount; i++) bars.push(emptyBar());
  return { name, bpm, beatsPerBar: 4, bars };
}

describe("gridToNotes", () => {
  it("fully empty grid -> []", () => {
    const notes = gridToNotes(emptyGrid(3));
    expect(notes).toEqual([]);
  });

  it("single melody cell -> single note", () => {
    const g = emptyGrid(1);
    g.bars[0]!.beats[0]!.melody = { degree: 5, octave: 0 };
    const notes = gridToNotes(g);
    expect(notes).toEqual([{ t_ms: 0, key: 5 }]);
  });

  it("BPM=120 -> t_ms = beatIdx * 500", () => {
    const g = emptyGrid(2);
    g.bars[0]!.beats[1]!.melody = { degree: 3, octave: 0 };
    g.bars[1]!.beats[0]!.melody = { degree: 5, octave: 0 };
    const notes = gridToNotes(g);
    expect(notes).toEqual([
      { t_ms: 500, key: 3 },
      { t_ms: 2000, key: 5 },
    ]);
  });

  it("3 voices on the same beat -> 3 notes, same t_ms different key", () => {
    const g = emptyGrid(1);
    g.bars[0]!.beats[0]!.melody = { degree: 5, octave: 1 }; // key 12
    g.bars[0]!.beats[0]!.middle = { degree: 3, octave: 1 }; // key 10
    g.bars[0]!.beats[0]!.bass = { degree: 1, octave: 0 }; // key 1
    const notes = gridToNotes(g);
    // key ascending within the same t_ms
    expect(notes).toEqual([
      { t_ms: 0, key: 1 },
      { t_ms: 0, key: 10 },
      { t_ms: 0, key: 12 },
    ]);
  });

  it("key 15 cell -> outputs key=15", () => {
    const g = emptyGrid(1);
    g.bars[0]!.beats[0]!.melody = { degree: 1, octave: 2 };
    expect(gridToNotes(g)).toEqual([{ t_ms: 0, key: 15 }]);
  });

  it("empty bar in the middle -> no notes, non-contiguous t_ms is OK", () => {
    const g = emptyGrid(3);
    g.bars[0]!.beats[0]!.melody = { degree: 1, octave: 0 };
    g.bars[2]!.beats[0]!.melody = { degree: 5, octave: 0 };
    // bar 1 fully empty
    const notes = gridToNotes(g);
    expect(notes).toEqual([
      { t_ms: 0, key: 1 },
      { t_ms: 4000, key: 5 }, // bar 2 beat 0 = global beat 8 * 500
    ]);
  });

  it("output ascending by t_ms, then ascending by key within same t_ms", () => {
    const g = emptyGrid(1);
    // fill beat 1 / beat 0 / beat 2 in arbitrary order
    g.bars[0]!.beats[2]!.melody = { degree: 7, octave: 0 };
    g.bars[0]!.beats[0]!.middle = { degree: 3, octave: 0 };
    g.bars[0]!.beats[1]!.bass = { degree: 5, octave: 0 };
    const notes = gridToNotes(g);
    expect(notes).toEqual([
      { t_ms: 0, key: 3 },
      { t_ms: 500, key: 5 },
      { t_ms: 1000, key: 7 },
    ]);
  });

  it("invalid bpm throws", () => {
    expect(() => gridToNotes(emptyGrid(1, 0))).toThrow("bpm");
    expect(() => gridToNotes(emptyGrid(1, -1))).toThrow("bpm");
  });

  it("invalid cell (octave=2 but degree!=1) throws", () => {
    const g = emptyGrid(1);
    g.bars[0]!.beats[0]!.melody = { degree: 5, octave: 2 }; // invalid
    expect(() => gridToNotes(g)).toThrow("super-high do");
  });
});

describe("round-trip: notesToGrid -> gridToNotes inverse", () => {
  it("notes with onsets on whole beats survive a grid round-trip unchanged (order + content)", () => {
    // BPM=120, msPerBeat=500, all notes land on whole-beat positions 0/500/1000/...
    const original: { t_ms: number; key: number }[] = [
      { t_ms: 0, key: 1 },
      { t_ms: 0, key: 5 }, // chord on same beat
      { t_ms: 500, key: 3 },
      { t_ms: 1000, key: 8 },
      { t_ms: 1500, key: 10 },
      { t_ms: 2000, key: 15 }, // crosses bar, key 15
    ];
    const grid = notesToGrid({ notes: original, bpm: 120, name: "round" });
    const restored = gridToNotes(grid);
    expect(restored).toEqual(original);
  });

  it("3-key chord preserves three voices through a round-trip", () => {
    const original = [
      { t_ms: 0, key: 2 },
      { t_ms: 0, key: 5 },
      { t_ms: 0, key: 10 },
    ];
    const grid = notesToGrid({ notes: original, bpm: 120, name: "chord" });
    const restored = gridToNotes(grid);
    expect(restored).toEqual(original);
  });

  it("off-beat t_ms aligns to a beat after grid quantization (lossy: this tests idempotence)", () => {
    // 249ms quantizes to beat 0 (t_ms=0), so after the round-trip t_ms=0
    const original = [{ t_ms: 249, key: 5 }];
    const grid = notesToGrid({ notes: original, bpm: 120, name: "quant" });
    const restored = gridToNotes(grid);
    expect(restored).toEqual([{ t_ms: 0, key: 5 }]);
    // a second round-trip should be idempotent
    const grid2 = notesToGrid({ notes: restored, bpm: 120, name: "quant" });
    expect(gridToNotes(grid2)).toEqual(restored);
  });
});
