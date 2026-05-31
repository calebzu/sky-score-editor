import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test, vi, afterEach } from "vitest";
import { parseScore } from "../../parser/parseScore";
import { degreeToKey } from "../../parser/keymap";
import type { BeatColumn, Degree as ParserDegree } from "../../parser/types";
import { assignVoices, mapOctave, roundToBeat, simplify } from "../simplify";

// Silence simplify's internal warnings (>3-key truncation / low octave fallback) to keep test output clean;
// restore after each case to avoid affecting other specs.
afterEach(() => {
  vi.restoreAllMocks();
});

/** Test helper: build a parser Degree (degree+octave, key auto-computed). */
function deg(degree: number, octave: "low" | "mid" | "high" = "mid"): ParserDegree {
  return { degree, octave, key: degreeToKey(degree, octave) };
}

/** Test helper: build a BeatColumn. */
function col(start: number, degrees: ParserDegree[], duration = 1): BeatColumn {
  return { start, duration, isRest: false, degrees };
}

/** Test helper: build a rest BeatColumn. */
function rest(start: number, duration = 1): BeatColumn {
  return { start, duration, isRest: true, degrees: [] };
}

describe("roundToBeat", () => {
  test("0.4 -> 0", () => {
    expect(roundToBeat(0.4)).toBe(0);
  });

  test("0.6 -> 1", () => {
    expect(roundToBeat(0.6)).toBe(1);
  });

  test("1.2 -> 1", () => {
    expect(roundToBeat(1.2)).toBe(1);
  });

  test("1.5 -> 2 (rounds up on ties)", () => {
    expect(roundToBeat(1.5)).toBe(2);
  });

  test("integers stay unchanged", () => {
    expect(roundToBeat(0)).toBe(0);
    expect(roundToBeat(3)).toBe(3);
    expect(roundToBeat(17)).toBe(17);
  });
});

describe("mapOctave", () => {
  test("low -> 0 (fallback to middle octave)", () => {
    expect(mapOctave("low")).toBe(0);
  });

  test("mid -> 0 (no-dot middle octave)", () => {
    expect(mapOctave("mid")).toBe(0);
  });

  test("high -> 1 (single upper dot)", () => {
    expect(mapOctave("high")).toBe(1);
  });
});

describe("assignVoices", () => {
  test("empty input -> empty voiced + truncated=0", () => {
    expect(assignVoices([])).toEqual({ voiced: {}, truncated: 0 });
  });

  test("1 note -> melody only", () => {
    const result = assignVoices([deg(5, "mid")]);
    expect(result.voiced.melody).toEqual({ degree: 5, octave: 0 });
    expect(result.voiced.middle).toBeUndefined();
    expect(result.voiced.bass).toBeUndefined();
    expect(result.truncated).toBe(0);
  });

  test("2 notes (high / low) -> melody + bass (skipping middle)", () => {
    // 5'(high=15) vs 1(mid=8) -> melody=5', bass=1
    const result = assignVoices([deg(5, "high"), deg(1, "mid")]);
    expect(result.voiced.melody).toEqual({ degree: 5, octave: 1 });
    expect(result.voiced.bass).toEqual({ degree: 1, octave: 0 });
    expect(result.voiced.middle).toBeUndefined();
    expect(result.truncated).toBe(0);
  });

  test("3 notes -> melody / middle / bass one each (descending pitch)", () => {
    // 1'(15), 3(10), 1(8) -> assigned to the three voices
    const result = assignVoices([deg(1, "high"), deg(3, "mid"), deg(1, "mid")]);
    expect(result.voiced.melody).toEqual({ degree: 1, octave: 1 });
    expect(result.voiced.middle).toEqual({ degree: 3, octave: 0 });
    expect(result.voiced.bass).toEqual({ degree: 1, octave: 0 });
    expect(result.truncated).toBe(0);
  });

  test("4 notes -> take the highest 3, truncated=1 (warn aggregated by the simplify main function)", () => {
    // 1'(15), 5(12), 3(10), 1(8) -> keep top 3, drop 1
    const result = assignVoices([
      deg(1, "high"),
      deg(5, "mid"),
      deg(3, "mid"),
      deg(1, "mid"),
    ]);
    expect(result.voiced.melody).toEqual({ degree: 1, octave: 1 });
    expect(result.voiced.middle).toEqual({ degree: 5, octave: 0 });
    expect(result.voiced.bass).toEqual({ degree: 3, octave: 0 });
    expect(result.truncated).toBe(1);
  });

  test("5 notes -> truncated=2", () => {
    const result = assignVoices([
      deg(1, "high"),
      deg(5, "mid"),
      deg(3, "mid"),
      deg(1, "mid"),
      deg(2, "mid"), // 1 more lowest note gets dropped
    ]);
    expect(result.truncated).toBe(2);
  });

  test("still assigns by descending pitch when input is unordered", () => {
    // intentionally shuffled: low note first, high note after
    const result = assignVoices([deg(1, "mid"), deg(1, "high"), deg(3, "mid")]);
    expect(result.voiced.melody).toEqual({ degree: 1, octave: 1 }); // high 1' = key 15
    expect(result.voiced.middle).toEqual({ degree: 3, octave: 0 }); // middle 3 = key 10
    expect(result.voiced.bass).toEqual({ degree: 1, octave: 0 }); // middle 1 = key 8
  });
});

describe("simplify — basic integration", () => {
  test("4-beat single melody 1 1 5 5 -> 1 bar + 1 trailing bar", () => {
    const tl = {
      name: "test",
      bpm: 120,
      columns: [col(0, [deg(1)]), col(1, [deg(1)]), col(2, [deg(5)]), col(3, [deg(5)])],
    };
    const grid = simplify(tl);
    expect(grid.name).toBe("test");
    expect(grid.bpm).toBe(120);
    expect(grid.beatsPerBar).toBe(4);
    // maxBeatIdx=3 -> bar count = floor(3/4)+2 = 2 (incl. trailing bar)
    expect(grid.bars.length).toBe(2);

    const bar0 = grid.bars[0]!;
    expect(bar0.beats[0]!.melody).toEqual({ degree: 1, octave: 0 });
    expect(bar0.beats[1]!.melody).toEqual({ degree: 1, octave: 0 });
    expect(bar0.beats[2]!.melody).toEqual({ degree: 5, octave: 0 });
    expect(bar0.beats[3]!.melody).toEqual({ degree: 5, octave: 0 });

    // middle/bass all empty
    for (const beat of bar0.beats) {
      expect(beat.middle.degree).toBeNull();
      expect(beat.bass.degree).toBeNull();
    }
  });

  test("sub-quarter durations snap to the nearest beat (eighths/sixteenths lost)", () => {
    // starts 0.0 / 0.4 / 1.0 / 1.25 -> after round become 0 / 0 / 1 / 1
    //   - 0.4 -> 0 (down), merges with 0.0 into beat 0;
    //   - 1.25 -> 1 (down), merges with 1.0 into beat 1.
    const tl = {
      name: "fine",
      bpm: 120,
      columns: [col(0.0, [deg(1)]), col(0.4, [deg(2)]), col(1.0, [deg(3)]), col(1.25, [deg(4)])],
    };
    const grid = simplify(tl);
    const bar0 = grid.bars[0]!;
    // beat 0 receives 1(key=8) and 2(key=9): assignVoices takes the highest -> 2 -> melody, 1 -> bass
    expect(bar0.beats[0]!.melody).toEqual({ degree: 2, octave: 0 });
    expect(bar0.beats[0]!.bass).toEqual({ degree: 1, octave: 0 });

    // beat 1 receives 3(key=10) and 4(key=11): 4 -> melody, 3 -> bass
    expect(bar0.beats[1]!.melody).toEqual({ degree: 4, octave: 0 });
    expect(bar0.beats[1]!.bass).toEqual({ degree: 3, octave: 0 });
  });

  test("chord BeatColumn (degrees=3) -> all three voices filled", () => {
    // chord: 1'(high=15) + 5(mid=12) + 3(mid=10)
    const tl = {
      name: "chord",
      bpm: 120,
      columns: [col(0, [deg(1, "high"), deg(5, "mid"), deg(3, "mid")])],
    };
    const grid = simplify(tl);
    const beat0 = grid.bars[0]!.beats[0]!;
    expect(beat0.melody).toEqual({ degree: 1, octave: 1 });
    expect(beat0.middle).toEqual({ degree: 5, octave: 0 });
    expect(beat0.bass).toEqual({ degree: 3, octave: 0 });
  });

  test("completely empty Timeline -> returns 1 empty bar", () => {
    const grid = simplify({ name: "empty", bpm: 100, columns: [] });
    expect(grid.bars.length).toBe(1);
    const bar0 = grid.bars[0]!;
    for (const beat of bar0.beats) {
      expect(beat.melody.degree).toBeNull();
      expect(beat.middle.degree).toBeNull();
      expect(beat.bass.degree).toBeNull();
    }
  });

  test("Timeline with only rests -> returns 1 empty bar (rests are not onsets)", () => {
    const grid = simplify({
      name: "rests",
      bpm: 100,
      columns: [rest(0), rest(1), rest(2), rest(3)],
    });
    expect(grid.bars.length).toBe(1);
  });

  test("multi-bar Timeline -> correct bars length (incl. trailing bar)", () => {
    // onsets land on beat 0 / 4 / 8 / 12 -> maxBeatIdx=12 -> bars = floor(12/4)+2 = 5
    const tl = {
      name: "long",
      bpm: 120,
      columns: [col(0, [deg(1)]), col(4, [deg(2)]), col(8, [deg(3)]), col(12, [deg(4)])],
    };
    const grid = simplify(tl);
    expect(grid.bars.length).toBe(5);
    expect(grid.bars[0]!.beats[0]!.melody!.degree).toBe(1);
    expect(grid.bars[1]!.beats[0]!.melody!.degree).toBe(2);
    expect(grid.bars[2]!.beats[0]!.melody!.degree).toBe(3);
    expect(grid.bars[3]!.beats[0]!.melody!.degree).toBe(4);
  });

  test("multi-beat long note onset-only: duration>1 fills only the onset beat", () => {
    // a 4-beat long note starting at beat 0: fills only beat 0, leaves 1/2/3 empty
    const tl = {
      name: "longnote",
      bpm: 120,
      columns: [col(0, [deg(5)], 4)],
    };
    const grid = simplify(tl);
    const bar0 = grid.bars[0]!;
    expect(bar0.beats[0]!.melody!.degree).toBe(5);
    expect(bar0.beats[1]!.melody.degree).toBeNull();
    expect(bar0.beats[2]!.melody.degree).toBeNull();
    expect(bar0.beats[3]!.melody.degree).toBeNull();
  });

  test("warns when a low-octave note exists (fallback to middle octave)", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const tl = {
      name: "low",
      bpm: 120,
      columns: [col(0, [deg(1, "low")])],
    };
    simplify(tl);
    expect(warnSpy).toHaveBeenCalled();
    const messages = warnSpy.mock.calls.map((c) => c[0]).join("\n");
    expect(messages).toMatch(/low/);
  });

  test("multiple onsets on the same beat merge: two BeatColumns round to the same beat, degrees merged then split into voices", () => {
    // start 0.4 -> round 0, contains note 1(mid); start 0.6 -> round 1 (note: 0.6 -> 1, not 0);
    // use 0.3 + 0.4 which both round to 0 to test merging.
    const tl = {
      name: "merge",
      bpm: 120,
      columns: [col(0.3, [deg(3)]), col(0.4, [deg(5)])],
    };
    const grid = simplify(tl);
    const beat0 = grid.bars[0]!.beats[0]!;
    // 5(key=12) > 3(key=10): melody=5, bass=3
    expect(beat0.melody).toEqual({ degree: 5, octave: 0 });
    expect(beat0.bass).toEqual({ degree: 3, octave: 0 });
  });
});

describe("simplify — real-song integration", () => {
  test("twinkle.txt -> parseScore -> simplify produces a sensible GridScore", () => {
    const path = join(process.cwd(), "public", "songs", "twinkle.txt");
    const text = readFileSync(path, "utf-8");
    const tl = parseScore(text);

    // silence warn (twinkle's first beat (1 1,) is a low chord, triggers the low warning)
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const grid = simplify(tl);
    expect(grid.name).toBe("Twinkle Twinkle");
    expect(grid.bpm).toBe(120);
    expect(grid.beatsPerBar).toBe(4);
    // Twinkle has 6 lines x 8 beats = 48 beats -> 12 bars + 1 trailing bar = 13
    expect(grid.bars.length).toBeGreaterThanOrEqual(12);

    // first beat is a chord (1 1,): low 1,(key=1) + middle 1(key=8) -> melody=1, bass=1
    const firstBeat = grid.bars[0]!.beats[0]!;
    expect(firstBeat.melody!.degree).toBe(1);
    // at least melody has a note
    expect(firstBeat.melody.degree).not.toBeNull();

    // sampling: line 2 "4 4 3 3 2 2 1 - " -> bar 1 / bar 2 melody should have notes
    const bar1 = grid.bars[1]!;
    const bar2 = grid.bars[2]!;
    const melodyPresent =
      bar1.beats.some((b) => b.melody.degree !== null) &&
      bar2.beats.some((b) => b.melody.degree !== null);
    expect(melodyPresent).toBe(true);
  });

  test("large three-voice synthesized score -> simplify runs and voice-splitting works (synthetic fixture, no song file dependency)", () => {
    // synthesize a 100-bar score with a three-voice chord on every beat (replaces the original copyrighted-song integration test, equivalent coverage: large score + three-voice splitting).
    const BARS = 100;
    const barLine = "(1 3 5) (2 4 6) (3 5 7) (4 6 1') |"; // 4 beats, a 3-note chord per beat
    const body = Array.from({ length: BARS }, () => barLine).join("\n");
    const text = `name: 三声部测试曲\nbpm: 80\nbeatsPerBar: 4\n---\n${body}\n`;
    const tl = parseScore(text);

    // silence expected warnings
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const grid = simplify(tl);
    expect(grid.name).toBe("三声部测试曲");
    expect(grid.bpm).toBe(80);
    // 100 bars -> bars should be at least >= 100
    expect(grid.bars.length).toBeGreaterThanOrEqual(100);

    // at least a fair number of bars have notes (not all empty)
    const barsWithMelody = grid.bars.filter((bar) =>
      bar.beats.some((b) => b.melody.degree !== null),
    );
    expect(barsWithMelody.length).toBeGreaterThan(50);

    // at least some bars have all three voices filled (verifies chord voice-splitting works)
    const barsWithAllVoices = grid.bars.filter((bar) =>
      bar.beats.some(
        (b) => b.melody.degree !== null && b.middle.degree !== null && b.bass.degree !== null,
      ),
    );
    expect(barsWithAllVoices.length).toBeGreaterThan(10);
  });
});
