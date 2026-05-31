import { describe, it, expect } from "vitest";
import {
  extractKeyEvents,
  eventsToCsv,
  eventsToJson,
  eventsToTimedText,
  eventsToGridText,
} from "../sky2keys.mjs";

// Equivalent mini-samples of the three Sky JSON variants:
//   - onset 1: keyIndex 0 + 4 (Sky keys 1+5), time 0ms
//   - onset 2: keyIndex 7 (Sky key 8), time 500ms
//   - onset 3: keyIndex 14 (Sky key 15), time 1000ms
// bpm=120 (column rate = 120 columns/min = 500ms/column) → same column number = same t_ms.

describe("extractKeyEvents — three Sky JSON variants are semantically equivalent", () => {
  it("columns variant (Music Nightly)", () => {
    const song = {
      name: "Test Columns",
      bpm: 120,
      columns: [
        [0, [[0, 0], [4, 0]]], // col 0 → t=0
        [0, [[7, 0]]],         // col 1 → t=500
        [0, [[14, 0]]],        // col 2 → t=1000
      ],
    };
    const { bpm, source, events } = extractKeyEvents(song);
    expect(bpm).toBe(120);
    expect(source).toBe("columns");
    expect(events).toEqual([
      { t_ms: 0, key: 1 },
      { t_ms: 0, key: 5 },
      { t_ms: 500, key: 8 },
      { t_ms: 1000, key: 15 },
    ]);
  });

  it("songNotes variant (Sky Studio legacy object)", () => {
    const song = {
      name: "Test SongNotes",
      bpm: 120,
      songNotes: [
        { key: "1Key0", time: 0 },
        { key: "1Key4", time: 0 },
        { key: "1Key7", time: 500 },
        { key: "1Key14", time: 1000 },
      ],
    };
    const { events, source } = extractKeyEvents(song);
    expect(source).toBe("songNotes");
    expect(events).toEqual([
      { t_ms: 0, key: 1 },
      { t_ms: 0, key: 5 },
      { t_ms: 500, key: 8 },
      { t_ms: 1000, key: 15 },
    ]);
  });

  it("notes v2 variant (Sky Studio array)", () => {
    const song = {
      name: "Test NotesV2",
      bpm: 120,
      notes: [
        [0, 0, 0],
        [4, 0, 0],
        [7, 500, 0],
        [14, 1000, 0],
      ],
    };
    const { events, source } = extractKeyEvents(song);
    expect(source).toBe("notes_v2");
    expect(events).toEqual([
      { t_ms: 0, key: 1 },
      { t_ms: 0, key: 5 },
      { t_ms: 500, key: 8 },
      { t_ms: 1000, key: 15 },
    ]);
  });

  it("all three variants produce the exact same events array", () => {
    const cols = extractKeyEvents({
      bpm: 120,
      columns: [
        [0, [[0, 0], [4, 0]]],
        [0, [[7, 0]]],
        [0, [[14, 0]]],
      ],
    });
    const sn = extractKeyEvents({
      bpm: 120,
      songNotes: [
        { key: 0, time: 0 },
        { key: 4, time: 0 },
        { key: 7, time: 500 },
        { key: 14, time: 1000 },
      ],
    });
    const v2 = extractKeyEvents({
      bpm: 120,
      notes: [[0, 0, 0], [4, 0, 0], [7, 500, 0], [14, 1000, 0]],
    });
    expect(cols.events).toEqual(sn.events);
    expect(sn.events).toEqual(v2.events);
  });
});

describe("extractKeyEvents — sorting & chords", () => {
  it("unordered input is sorted ascending by t_ms, and ascending by key within the same t_ms", () => {
    const song = {
      bpm: 120,
      songNotes: [
        { key: 7, time: 500 },
        { key: 0, time: 0 },
        { key: 4, time: 0 },
        { key: 14, time: 1000 },
      ],
    };
    const { events } = extractKeyEvents(song);
    expect(events.map((e) => [e.t_ms, e.key])).toEqual([
      [0, 1],
      [0, 5],
      [500, 8],
      [1000, 15],
    ]);
  });

  it("chords are not merged: N keys at the same t_ms = N events", () => {
    const song = {
      bpm: 120,
      columns: [
        [0, [[0, 0], [2, 0], [4, 0]]], // 3-key chord
      ],
    };
    const { events } = extractKeyEvents(song);
    expect(events).toHaveLength(3);
    expect(events.every((e) => e.t_ms === 0)).toBe(true);
  });

  it("columns variant: 4-key chord is not top-trimmed (preserves sky2score --max-keys=0 semantics)", () => {
    const song = {
      bpm: 120,
      columns: [[0, [[0, 0], [2, 0], [4, 0], [7, 0]]]],
    };
    const { events } = extractKeyEvents(song);
    expect(events).toHaveLength(4);
  });
});

describe("extractKeyEvents — time precision (columns variant)", () => {
  it("bpm=220 → msPerCol=272.727... float preserved", () => {
    const song = {
      bpm: 220,
      columns: [
        [0, [[0, 0]]],
        [0, [[1, 0]]],
        [0, [[2, 0]]],
      ],
    };
    const { events } = extractKeyEvents(song);
    expect(events[0].t_ms).toBe(0);
    expect(events[1].t_ms).toBeCloseTo(272.727, 2);
    expect(events[2].t_ms).toBeCloseTo(545.454, 2);
  });
});

describe("extractKeyEvents — error handling", () => {
  it("throws on invalid bpm", () => {
    expect(() => extractKeyEvents({ bpm: 0, songNotes: [{ key: 0, time: 0 }] })).toThrow(/bpm/);
    expect(() => extractKeyEvents({ bpm: -5, songNotes: [{ key: 0, time: 0 }] })).toThrow(/bpm/);
    expect(() => extractKeyEvents({ bpm: "x", songNotes: [{ key: 0, time: 0 }] })).toThrow(/bpm/);
  });

  it("throws when all three fields are missing", () => {
    expect(() => extractKeyEvents({ bpm: 120 })).toThrow(/cannot convert/);
    expect(() => extractKeyEvents({ bpm: 120, columns: [], songNotes: [], notes: [] })).toThrow(
      /cannot convert/,
    );
  });

  it("throws when a field is present but has no notes", () => {
    // columns are all empty
    expect(() =>
      extractKeyEvents({
        bpm: 120,
        columns: [
          [0, []],
          [0, []],
        ],
      }),
    ).toThrow(/key events/);
  });

  it("throws on out-of-range key", () => {
    expect(() => extractKeyEvents({ bpm: 120, songNotes: [{ key: 15, time: 0 }] })).toThrow(
      /key/,
    );
    expect(() => extractKeyEvents({ bpm: 120, songNotes: [{ key: -1, time: 0 }] })).toThrow(
      /key/,
    );
  });

  it("throws on negative t_ms", () => {
    expect(() => extractKeyEvents({ bpm: 120, songNotes: [{ key: 0, time: -10 }] })).toThrow(
      /t_ms/,
    );
  });
});

describe("eventsToCsv / eventsToJson", () => {
  it("CSV header + bpm repeated per row", () => {
    const csv = eventsToCsv(120, [
      { t_ms: 0, key: 1 },
      { t_ms: 0, key: 5 },
      { t_ms: 500, key: 8 },
    ]);
    expect(csv).toBe("t_ms,key,bpm\n0,1,120\n0,5,120\n500,8,120\n");
  });

  it("CSV t_ms keeps 3 decimal places", () => {
    const csv = eventsToCsv(220, [{ t_ms: 272.7272727, key: 1 }]);
    expect(csv).toContain("272.727,1,220");
  });

  it("JSON shape: {name, bpm, source, notes}", () => {
    const text = eventsToJson({
      name: "Test",
      bpm: 120,
      source: "columns",
      events: [
        { t_ms: 0, key: 1 },
        { t_ms: 500, key: 8 },
      ],
    });
    const parsed = JSON.parse(text);
    expect(parsed).toEqual({
      name: "Test",
      bpm: 120,
      source: "columns",
      notes: [
        { t_ms: 0, key: 1 },
        { t_ms: 500, key: 8 },
      ],
    });
  });

  it("JSON missing name → 'untitled'", () => {
    const text = eventsToJson({ bpm: 120, source: "x", events: [{ t_ms: 0, key: 1 }] });
    expect(JSON.parse(text).name).toBe("untitled");
  });
});

describe("eventsToTimedText — list keys by time point (human-readable)", () => {
  it("chord: multiple keys at the same t_ms go on one line, ascending by key number", () => {
    const text = eventsToTimedText({
      name: "Test",
      bpm: 120,
      source: "songNotes",
      events: [
        { t_ms: 700, key: 5 },
        { t_ms: 700, key: 1 },
        { t_ms: 3700, key: 10 },
        { t_ms: 3700, key: 3 },
        { t_ms: 3700, key: 8 },
      ],
    });
    expect(text).toContain("0.700s :  1  5");
    expect(text).toContain("3.700s :  3  8 10");
  });

  it("header contains name / bpm / source / event count / span", () => {
    const text = eventsToTimedText({
      name: "abc",
      bpm: 99,
      source: "columns",
      events: [{ t_ms: 1500, key: 7 }],
    });
    expect(text).toContain("abc");
    expect(text).toContain("bpm=99");
    expect(text).toContain("source=columns");
    expect(text).toContain("1 events");
    expect(text).toContain("1.50s");
  });

  it("times are output in ascending order (even with unordered input)", () => {
    const text = eventsToTimedText({
      name: "T",
      bpm: 60,
      source: "x",
      events: [
        { t_ms: 2000, key: 1 },
        { t_ms: 500, key: 2 },
        { t_ms: 1000, key: 3 },
      ],
    });
    const body = text.split("\n").filter((l) => /^\s+\d/.test(l));
    expect(body[0]).toContain("0.500s");
    expect(body[1]).toContain("1.000s");
    expect(body[2]).toContain("2.000s");
  });
});

describe("eventsToGridText — 3×5 keyboard ASCII grid", () => {
  it("for a chord, pressed positions show key numbers and unpressed positions show ·", () => {
    const text = eventsToGridText({
      name: "Test",
      bpm: 120,
      source: "x",
      events: [
        { t_ms: 0, key: 1 }, // row 1, col 1
        { t_ms: 0, key: 8 }, // row 2, col 3
        { t_ms: 0, key: 15 }, // row 3, col 5
      ],
    });
    expect(text).toContain("0.000s");
    // The three rows should contain key 1 / key 8 / key 15 respectively, with · elsewhere
    const lines = text.split("\n");
    const tIdx = lines.findIndex((l) => l.includes("0.000s"));
    const row1 = lines[tIdx + 1];
    const row2 = lines[tIdx + 2];
    const row3 = lines[tIdx + 3];
    expect(row1).toContain(" 1 "); // key 1 at row 1, col 1
    expect(row1).toContain(" ·"); // · elsewhere
    expect(row2).toContain(" 8 ");
    expect(row3).toContain("15");
  });

  it("header contains the key-layout description", () => {
    const text = eventsToGridText({
      name: "Test",
      bpm: 120,
      source: "x",
      events: [{ t_ms: 0, key: 1 }],
    });
    expect(text).toContain("Sky key layout");
    expect(text).toContain("1  2  3  4  5");
    expect(text).toContain("11 12 13 14 15");
  });

  it("empty positions are all filled with ·", () => {
    const text = eventsToGridText({
      name: "T",
      bpm: 60,
      source: "x",
      events: [{ t_ms: 0, key: 1 }],
    });
    // Only key 1 is pressed; the other 14 slots are all ·
    const lines = text.split("\n");
    const tIdx = lines.findIndex((l) => l.includes("0.000s"));
    const body = lines.slice(tIdx + 1, tIdx + 4).join("\n");
    expect((body.match(/·/g) || []).length).toBe(14);
  });
});
