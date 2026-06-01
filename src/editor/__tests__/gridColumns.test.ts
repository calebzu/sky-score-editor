import { describe, expect, it } from "vitest";
import { deleteColumn, deleteColumns, insertColumn, toGlobalBeatIdx } from "../gridColumns";
import { emptyBeat, type Degree, type GridBeat, type GridScore } from "../types";

/** Build a single melody-note beat (for marking). */
function mel(deg: Degree): GridBeat {
  return { melody: { degree: deg, octave: 0 }, middle: emptyBeat().middle, bass: emptyBeat().bass };
}

/** Build a GridScore from a flat beat sequence (split into 4-beat bars, last bar padded). */
function gridOf(flat: GridBeat[]): GridScore {
  const bars: GridScore["bars"] = [];
  for (let i = 0; i < flat.length; i += 4) {
    const slice = flat.slice(i, i + 4);
    while (slice.length < 4) slice.push(emptyBeat());
    bars.push({ beats: slice as GridScore["bars"][number]["beats"] });
  }
  if (bars.length === 0) bars.push({ beats: [emptyBeat(), emptyBeat(), emptyBeat(), emptyBeat()] });
  return { name: "t", bpm: 120, beatsPerBar: 4, bars };
}

/** Melody degree at a global beat index (empty -> null). */
function melAt(grid: GridScore, globalIdx: number): Degree | null {
  const flat = grid.bars.flatMap((b) => b.beats);
  return flat[globalIdx]?.melody.degree ?? null;
}

describe("toGlobalBeatIdx", () => {
  it("(barIdx,beatIdx) -> global beat index", () => {
    expect(toGlobalBeatIdx(0, 0)).toBe(0);
    expect(toGlobalBeatIdx(1, 2)).toBe(6);
  });
});

describe("insertColumn (insert empty column -> add gap)", () => {
  it("insert empty in the middle: that position becomes empty, everything after shifts right", () => {
    const grid = gridOf([mel(1), mel(2), mel(3), mel(4)]); // beats 0-3
    const out = insertColumn(grid, 2); // insert empty before beat 2
    expect(melAt(out, 0)).toBe(1);
    expect(melAt(out, 1)).toBe(2);
    expect(melAt(out, 2)).toBeNull(); // new empty beat
    expect(melAt(out, 3)).toBe(3); // original beat 2 shifted right to 3
    expect(melAt(out, 4)).toBe(4);
  });

  it("insert reflows across bars: inserting a beat into a full 4-beat bar pushes the 4th beat to the next bar", () => {
    const grid = gridOf([mel(1), mel(2), mel(3), mel(4)]); // 1 bar
    const out = insertColumn(grid, 0); // insert empty at start -> 5 beats -> 2 bars
    expect(out.bars.length).toBe(2);
    expect(melAt(out, 0)).toBeNull();
    expect(melAt(out, 4)).toBe(4); // original last beat moves to first beat of bar 2
  });

  it("insert at end (idx = beat count) is valid", () => {
    const grid = gridOf([mel(1)]);
    const out = insertColumn(grid, 4); // out of range, clamped to end
    expect(melAt(out, 0)).toBe(1);
    expect(out.bars.length).toBeGreaterThanOrEqual(1);
  });
});

describe("deleteColumn (delete empty column -> reduce gap)", () => {
  it("delete a middle beat: everything after shifts left", () => {
    const grid = gridOf([mel(1), mel(2), mel(3), mel(4)]);
    const out = deleteColumn(grid, 1); // delete beat 1 (mel 2)
    expect(melAt(out, 0)).toBe(1);
    expect(melAt(out, 1)).toBe(3); // original beat 2 shifted left
    expect(melAt(out, 2)).toBe(4);
    expect(melAt(out, 3)).toBeNull();
  });

  it("after deleting a beat everything reflows left (trailing padded beats kept, behavior predictable)", () => {
    const grid = gridOf([mel(1), mel(2), mel(3), mel(4), mel(5)]); // 5 real beats -> 2 bars (8 beats incl. padding)
    expect(grid.bars.length).toBe(2);
    const out = deleteColumn(grid, 0); // delete mel(1)
    expect(melAt(out, 0)).toBe(2); // everything after shifts left
    expect(melAt(out, 3)).toBe(5);
    expect(out.bars.length).toBe(2); // 8->7 beats -> still 2 bars (last bar padded)
  });

  it("out-of-range delete -> returns unchanged", () => {
    const grid = gridOf([mel(1), mel(2)]);
    expect(deleteColumn(grid, 99)).toBe(grid);
    expect(deleteColumn(grid, -1)).toBe(grid);
  });

  it("delete down to empty -> still keeps 1 empty bar", () => {
    const grid = gridOf([mel(1)]);
    const out = deleteColumn(grid, 0);
    expect(out.bars.length).toBe(1);
    expect(melAt(out, 0)).toBeNull();
  });
});

describe("deleteColumns (batch delete -> coalesced delete-spam)", () => {
  it("delete `count` beats from startIdx: everything after shifts left", () => {
    const grid = gridOf([mel(1), mel(2), mel(3), mel(4), mel(5)]);
    const out = deleteColumns(grid, 1, 3); // delete beats 1-3 (mel 2,3,4)
    expect(melAt(out, 0)).toBe(1);
    expect(melAt(out, 1)).toBe(5); // original beat 4 shifted to 1
    expect(melAt(out, 2)).toBeNull();
  });

  it("count exceeding remaining beats -> clamps to the end, no overflow", () => {
    const grid = gridOf([mel(1), mel(2), mel(3)]);
    const out = deleteColumns(grid, 1, 999); // from beat 1 to the end
    expect(melAt(out, 0)).toBe(1);
    expect(melAt(out, 1)).toBeNull();
    expect(out.bars.length).toBe(1);
  });

  it("count<=0 or startIdx out of range -> returns unchanged", () => {
    const grid = gridOf([mel(1), mel(2)]);
    expect(deleteColumns(grid, 0, 0)).toBe(grid);
    expect(deleteColumns(grid, 0, -1)).toBe(grid);
    expect(deleteColumns(grid, 99, 1)).toBe(grid);
    expect(deleteColumns(grid, -1, 1)).toBe(grid);
  });

  it("batch delete is equivalent to repeated single deletes (consistent semantics)", () => {
    const grid = gridOf([mel(1), mel(2), mel(3), mel(4), mel(5), mel(6)]);
    const batch = deleteColumns(grid, 2, 2);
    let seq = deleteColumn(grid, 2);
    seq = deleteColumn(seq, 2);
    expect(batch.bars.flatMap((b) => b.beats).map((x) => x.melody.degree)).toEqual(
      seq.bars.flatMap((b) => b.beats).map((x) => x.melody.degree),
    );
  });
});
