import { describe, it, expect } from "vitest";
import { beatToToken, serializeGrid } from "../serializeGrid";
import { emptyBar, emptyBeat, type GridBeat, type GridScore } from "../types";
import { parseScore } from "../../parser/parseScore";
import { simplify } from "../simplify";

function beat(
  melody?: { d: number; o?: 0 | 1 | 2 },
  middle?: { d: number; o?: 0 | 1 | 2 },
  bass?: { d: number; o?: 0 | 1 | 2 },
): GridBeat {
  const b = emptyBeat();
  if (melody) b.melody = { degree: melody.d as 1 | 2 | 3 | 4 | 5 | 6 | 7, octave: melody.o ?? 0 };
  if (middle) b.middle = { degree: middle.d as 1 | 2 | 3 | 4 | 5 | 6 | 7, octave: middle.o ?? 0 };
  if (bass) b.bass = { degree: bass.d as 1 | 2 | 3 | 4 | 5 | 6 | 7, octave: bass.o ?? 0 };
  return b;
}

describe("beatToToken", () => {
  it("fully empty -> 0 (rest)", () => {
    expect(beatToToken(emptyBeat())).toBe("0");
  });

  it("melody only -> single-note token", () => {
    expect(beatToToken(beat({ d: 5 }))).toBe("5");
  });

  it("melody only, high octave -> with upper dot", () => {
    expect(beatToToken(beat({ d: 5, o: 1 }))).toBe("5'");
  });

  it("super-high do (double upper dot)", () => {
    expect(beatToToken(beat({ d: 1, o: 2 }))).toBe("1''");
  });

  it("three-voice chord -> wrapped in parentheses", () => {
    expect(beatToToken(beat({ d: 5, o: 1 }, { d: 3 }, { d: 1 }))).toBe("(5' 3 1)");
  });

  it("two voices (melody+bass, skipping middle)", () => {
    expect(beatToToken(beat({ d: 5 }, undefined, { d: 1 }))).toBe("(5 1)");
  });
});

describe("serializeGrid (overall)", () => {
  it("empty GridScore (single empty bar) -> header + one line 0 0 0 0 |", () => {
    const grid: GridScore = {
      name: "empty",
      bpm: 60,
      beatsPerBar: 4,
      bars: [emptyBar()],
    };
    const txt = serializeGrid(grid);
    expect(txt).toMatch(/name: empty/);
    expect(txt).toMatch(/bpm: 60/);
    expect(txt).toMatch(/beatsPerBar: 4/);
    expect(txt).toMatch(/0 0 0 0 \|/);
  });

  it("4 bars single melody + 1 chord -> correct output", () => {
    const grid: GridScore = {
      name: "t",
      bpm: 100,
      beatsPerBar: 4,
      bars: [
        { beats: [beat({ d: 1 }), beat({ d: 2 }), beat({ d: 3 }), beat({ d: 4 })] },
        { beats: [beat({ d: 5 }), beat({ d: 6 }), beat({ d: 7 }), beat({ d: 1, o: 1 })] },
        {
          beats: [
            beat({ d: 1, o: 1 }, { d: 5 }, { d: 1 }),
            emptyBeat(),
            emptyBeat(),
            emptyBeat(),
          ],
        },
        { beats: [emptyBeat(), emptyBeat(), emptyBeat(), emptyBeat()] },
      ],
    };
    const txt = serializeGrid(grid);
    expect(txt).toMatch(/1 2 3 4 \| 5 6 7 1' \| \(1' 5 1\) 0 0 0 \| 0 0 0 0 \|/);
  });

  it("wraps to a new line beyond 4 bars", () => {
    const bars = Array.from({ length: 6 }, () => emptyBar());
    const grid: GridScore = { name: "long", bpm: 60, beatsPerBar: 4, bars };
    const txt = serializeGrid(grid);
    // score body should have 2 lines (4+2), each ending in ` |`
    const bodyLines = txt.split("---\n")[1]!.trim().split("\n");
    expect(bodyLines).toHaveLength(2);
    expect(bodyLines[0]).toMatch(/0 0 0 0 \| 0 0 0 0 \| 0 0 0 0 \| 0 0 0 0 \|$/);
    expect(bodyLines[1]).toMatch(/0 0 0 0 \| 0 0 0 0 \|$/);
  });
});

describe("serializeGrid round-trip: parse -> simplify -> serializeGrid -> parse -> simplify isomorphic", () => {
  // Key property: after the editor saves then reloads, what you see should match before saving (4-beat-granularity grid is stable).
  it("Twinkle is isomorphic after round-trip (bars length + non-empty cell count per beat match)", () => {
    const text = `name: 小星星\nbpm: 120\nbeatsPerBar: 4\n---\n1 1 5 5 | 6 6 5 - | 4 4 3 3 | 2 2 1 - |\n`;
    const tl1 = parseScore(text);
    const g1 = simplify(tl1);
    const text2 = serializeGrid(g1);
    const tl2 = parseScore(text2);
    const g2 = simplify(tl2);
    expect(g2.name).toBe(g1.name);
    expect(g2.bpm).toBe(g1.bpm);
    // bars length may differ by 1 (trailing empty bar varies), allow +/-1
    expect(Math.abs(g2.bars.length - g1.bars.length)).toBeLessThanOrEqual(1);
    // non-empty cell count per beat (semantics preserved)
    const countNonNull = (g: typeof g1) =>
      g.bars
        .flatMap((b) => b.beats)
        .flatMap((bt) => [bt.melody, bt.middle, bt.bass])
        .filter((c) => c.degree !== null).length;
    expect(countNonNull(g2)).toBe(countNonNull(g1));
  });
});
