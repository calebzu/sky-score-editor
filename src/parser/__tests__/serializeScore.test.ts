// serializeScore unit tests + a "semantic round-trip" integration test against parseScore.
//
// The round-trip does not require string equality (comments/whitespace/bar-line positions/
// octave notation may all change), only that after parse → Timeline_A → serialize → text2 →
// parse → Timeline_B the core semantics match:
//   bpm / beatsPerBar / totalBeats / columns.length / each column's start, duration, isRest, degrees.length.
// Known loss: (1) legacy low octave `,` becomes mid after round-trip (Sky has no low range, serialize forces no dot);
//             (2) triplet `{}` 1/3 beat quantizes to 0.25 beat → duration changes, so it is excluded from round-trip cases.
import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { parseScore } from "../parseScore";
import { degreeToToken, durationToSuffix, serializeScore } from "../serializeScore";
import type { BeatColumn, Degree, Timeline } from "../types";

const ROOT = join(__dirname, "../../../");
const FPS = 30;

function loadSong(name: string): string {
  return readFileSync(join(ROOT, "public/songs", name), "utf8");
}

// Convenience builder: returns the simplest Timeline for unit tests.
function mkTimeline(cols: BeatColumn[], opts?: Partial<Timeline>): Timeline {
  const totalBeats = cols.reduce((s, c) => s + c.duration, 0);
  return {
    name: opts?.name ?? "t",
    bpm: opts?.bpm ?? 120,
    beatsPerBar: opts?.beatsPerBar ?? 4,
    fps: opts?.fps ?? FPS,
    lines: opts?.lines ?? [],
    columns: cols,
    chords: opts?.chords ?? [],
    totalBeats: opts?.totalBeats ?? totalBeats,
  };
}

function note(degree: number, octave: Degree["octave"] = "mid", accidental?: 1 | -1): Degree {
  // key computation matches keymap.ts: low 0-7, mid 7-14, high 14-15 (clamp).
  const base = octave === "low" ? 0 : octave === "mid" ? 7 : 14;
  const key = Math.max(1, Math.min(15, base + degree));
  return accidental !== undefined
    ? { degree, octave, key, accidental }
    : { degree, octave, key };
}

describe("durationToSuffix (beats → suffix + tie count)", () => {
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
  it.each(cases)("%f beats → '%s' + %i ties", (beats, suffix, dashes) => {
    expect(durationToSuffix(beats)).toEqual({ suffix, dashes });
  });
});

describe("degreeToToken", () => {
  it("mid no dot / high upper dot", () => {
    expect(degreeToToken(note(1, "mid"))).toBe("1");
    expect(degreeToToken(note(7, "mid"))).toBe("7");
    expect(degreeToToken(note(1, "high"))).toBe("1'");
    expect(degreeToToken(note(5, "high"))).toBe("5'");
  });

  it("accidental prefix", () => {
    expect(degreeToToken(note(5, "mid", 1))).toBe("#5");
    expect(degreeToToken(note(3, "mid", -1))).toBe("b3");
    expect(degreeToToken(note(5, "high", 1))).toBe("#5'");
  });

  it("low octave downgraded to no dot (Sky has no low range, matching the project rule)", () => {
    // Legacy .txt may contain `1,`; the parser still parses it as low, but serialize forces no dot.
    expect(degreeToToken(note(1, "low"))).toBe("1");
    expect(degreeToToken(note(5, "low"))).toBe("5");
  });
});

describe("serializeScore — header", () => {
  it("contains name / bpm / beatsPerBar and the `---` separator", () => {
    const text = serializeScore(mkTimeline([], { name: "曲", bpm: 90, beatsPerBar: 3 }));
    expect(text).toMatch(/name: 曲/);
    expect(text).toMatch(/bpm: 90/);
    expect(text).toMatch(/beatsPerBar: 3/);
    expect(text).toMatch(/^---$/m);
  });

  it("empty columns still produce text accepted by parseScore", () => {
    const text = serializeScore(mkTimeline([], { bpm: 100, beatsPerBar: 4 }));
    const tl = parseScore(text, FPS);
    expect(tl.bpm).toBe(100);
    expect(tl.columns).toHaveLength(0);
    expect(tl.totalBeats).toBe(0);
  });
});

describe("serializeScore — single note / chord / rest", () => {
  it("default 1-beat single note has no suffix", () => {
    const text = serializeScore(
      mkTimeline([
        { start: 0, duration: 1, isRest: false, degrees: [note(5, "mid")] },
        { start: 1, duration: 1, isRest: false, degrees: [note(3, "mid")] },
      ]),
    );
    // The score-body line should contain only "5 3"
    expect(text.split("---\n")[1]!.trim()).toBe("5 3");
  });

  it("eighth suffix `_`, sixteenth `__`, dotted `.`, dotted eighth `_.`", () => {
    const text = serializeScore(
      mkTimeline([
        { start: 0, duration: 0.5, isRest: false, degrees: [note(1, "mid")] },
        { start: 0.5, duration: 0.25, isRest: false, degrees: [note(2, "mid")] },
        { start: 0.75, duration: 1.5, isRest: false, degrees: [note(3, "mid")] },
        { start: 2.25, duration: 0.75, isRest: false, degrees: [note(4, "mid")] },
      ]),
    );
    expect(text.split("---\n")[1]!.trim()).toBe("1_ 2__ 3. 4_.");
  });

  it("a long note uses ties ` -` (each +1 beat)", () => {
    const text = serializeScore(
      mkTimeline([
        { start: 0, duration: 4, isRest: false, degrees: [note(5, "mid")] },
      ]),
    );
    // 4 beats → no suffix + 3 ties
    expect(text.split("---\n")[1]!.trim()).toBe("5 - - -");
  });

  it("multi-note chord uses `(a b c)` parentheses", () => {
    const text = serializeScore(
      mkTimeline([
        {
          start: 0,
          duration: 1,
          isRest: false,
          // BeatColumn.degrees is already sorted by pitch descending (highest on top).
          degrees: [note(5, "high"), note(3, "mid"), note(1, "mid")],
        },
      ]),
    );
    expect(text.split("---\n")[1]!.trim()).toBe("(5' 3 1)");
  });

  it("chord with a duration suffix: `(a b c)_`", () => {
    const text = serializeScore(
      mkTimeline([
        {
          start: 0,
          duration: 0.5,
          isRest: false,
          degrees: [note(3, "mid"), note(1, "mid")],
        },
      ]),
    );
    expect(text.split("---\n")[1]!.trim()).toBe("(3 1)_");
  });

  it("rest `0`, may carry a suffix", () => {
    const text = serializeScore(
      mkTimeline([
        { start: 0, duration: 1, isRest: true, degrees: [] },
        { start: 1, duration: 0.5, isRest: true, degrees: [] },
      ]),
    );
    expect(text.split("---\n")[1]!.trim()).toBe("0 0_");
  });
});

describe("serializeScore — bar lines and line breaks", () => {
  it("inserts ` | ` before a cross-bar onset", () => {
    // 4 beats/bar, four 1-beat notes + one 1-beat note = the 5th lands in bar 1
    const cols: BeatColumn[] = [];
    for (let i = 0; i < 5; i++) {
      cols.push({
        start: i,
        duration: 1,
        isRest: false,
        degrees: [note(((i % 7) + 1) as number, "mid")],
      });
    }
    const text = serializeScore(mkTimeline(cols));
    // There should be a ` | ` before the 5th token
    expect(text).toMatch(/\| \d/);
  });

  it("breaks a line every 4 bars (matching sky2score style)", () => {
    // 5 bars, each with one 4-beat note → 5 columns; at the 5th onset lineBars==4 has already broken.
    const cols: BeatColumn[] = [];
    for (let i = 0; i < 5; i++) {
      cols.push({
        start: i * 4,
        duration: 4,
        isRest: false,
        degrees: [note(1, "mid")],
      });
    }
    const text = serializeScore(mkTimeline(cols));
    // The body should contain one internal newline (excluding the trailing one).
    const body = text.split("---\n")[1]!;
    const internalNewlines = (body.trimEnd().match(/\n/g) ?? []).length;
    expect(internalNewlines).toBeGreaterThanOrEqual(1);
  });
});

describe("serializeScore + parseScore — round-trip of a synthesized Timeline", () => {
  it("mix of single note/chord/rest/eighth, unchanged after round-trip", () => {
    const tl1 = mkTimeline(
      [
        { start: 0, duration: 0.5, isRest: false, degrees: [note(1, "mid")] },
        { start: 0.5, duration: 0.5, isRest: false, degrees: [note(2, "mid")] },
        { start: 1, duration: 1, isRest: true, degrees: [] },
        {
          start: 2,
          duration: 1,
          isRest: false,
          degrees: [note(5, "high"), note(3, "mid"), note(1, "mid")],
        },
        { start: 3, duration: 1, isRest: false, degrees: [note(7, "mid")] },
      ],
      { bpm: 120, beatsPerBar: 4 },
    );
    const text = serializeScore(tl1);
    const tl2 = parseScore(text, FPS);
    expect(tl2.bpm).toBe(120);
    expect(tl2.beatsPerBar).toBe(4);
    expect(tl2.columns).toHaveLength(tl1.columns.length);
    for (let i = 0; i < tl1.columns.length; i++) {
      const a = tl1.columns[i]!;
      const b = tl2.columns[i]!;
      expect(b.start).toBeCloseTo(a.start, 4);
      expect(b.duration).toBeCloseTo(a.duration, 4);
      expect(b.isRest).toBe(a.isRest);
      expect(b.degrees.length).toBe(a.degrees.length);
    }
    expect(tl2.totalBeats).toBeCloseTo(tl1.totalBeats, 4);
  });
});

// Real-song round-trip: take a few representative .txt from public/songs/, parse twice and compare semantics.
// Scope notes:
//   - demo.txt          — contains `1,` legacy low-octave notation (serialize downgrades it).
//   - twinkle.txt        — contains `1,` and `5,` low-octave chords.
const ROUND_TRIP_FILES = ["demo.txt", "twinkle.txt"];

describe("real-song round-trip (parse → serialize → parse isomorphic)", () => {
  for (const name of ROUND_TRIP_FILES) {
    it(`round-trip ${name}`, () => {
      const path = join(ROOT, "public/songs", name);
      if (!existsSync(path)) {
        // Skip if the file is missing (case file names may vary with repo state).
        return;
      }
      const text1 = loadSong(name);
      const tl1 = parseScore(text1, FPS);
      const text2 = serializeScore(tl1);
      const tl2 = parseScore(text2, FPS);

      // Core metadata
      expect(tl2.bpm).toBe(tl1.bpm);
      expect(tl2.beatsPerBar).toBe(tl1.beatsPerBar);
      expect(tl2.totalBeats).toBeCloseTo(tl1.totalBeats, 3);
      expect(tl2.columns).toHaveLength(tl1.columns.length);

      // Per-column semantic alignment: start / duration / isRest / chord count.
      // Degree sequences compared as multisets (low downgrade may reorder, so compare degree numbers unordered).
      for (let i = 0; i < tl1.columns.length; i++) {
        const a = tl1.columns[i]!;
        const b = tl2.columns[i]!;
        expect(b.start).toBeCloseTo(a.start, 3);
        expect(b.duration).toBeCloseTo(a.duration, 3);
        expect(b.isRest).toBe(a.isRest);
        expect(b.degrees.length).toBe(a.degrees.length);
        // Degree sets match (octave not compared, since low → mid is a known downgrade).
        const degA = a.degrees.map((d) => d.degree).sort();
        const degB = b.degrees.map((d) => d.degree).sort();
        expect(degB).toEqual(degA);
      }
    });
  }
});
