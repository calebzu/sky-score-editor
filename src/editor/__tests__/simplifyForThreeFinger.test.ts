import { describe, it, expect } from "vitest";
import {
  simplifyForThreeFinger,
  keyToDegree,
  isCommonPair,
  pickHarmonyPair,
  COMMON_PAIRS,
} from "../simplifyForThreeFinger";

describe("keyToDegree — key number 1-15 -> degree 1-7 (across octaves)", () => {
  it("middle octave 1-7 = degree 1-7", () => {
    for (let k = 1; k <= 7; k++) expect(keyToDegree(k)).toBe(k);
  });
  it("high octave 8-14 = degree 1-7 (same as middle after mod 7)", () => {
    expect(keyToDegree(8)).toBe(1);
    expect(keyToDegree(10)).toBe(3);
    expect(keyToDegree(14)).toBe(7);
  });
  it("super-high 15 = degree 1 (do)", () => {
    expect(keyToDegree(15)).toBe(1);
  });
  it("out of range throws", () => {
    expect(() => keyToDegree(0)).toThrow();
    expect(() => keyToDegree(16)).toThrow();
  });
});

describe("isCommonPair — lookup table of 9 common pairs", () => {
  it("pair table has exactly 9 entries", () => {
    expect(COMMON_PAIRS.size).toBe(9);
  });
  it("all 9 listed pairs hit (middle octave, direct pairs)", () => {
    const cases: [number, number][] = [
      [1, 3], [1, 4], [1, 5],
      [2, 4], [2, 5], [2, 6],
      [3, 5], [3, 6],
      [4, 6],
    ];
    for (const [a, b] of cases) expect(isCommonPair(a, b)).toBe(true);
  });
  it("cross-octave also counts as a pair (key 1 + key 10 = degree 1+3 = 13)", () => {
    expect(isCommonPair(1, 10)).toBe(true); // 1 + high mi
    expect(isCommonPair(8, 3)).toBe(true); // high do + middle mi = 13
    expect(isCommonPair(15, 10)).toBe(true); // super-high do + high mi = 13
  });
  it("any pair containing si (degree 7) does not hit", () => {
    expect(isCommonPair(1, 7)).toBe(false); // 17
    expect(isCommonPair(4, 7)).toBe(false); // 47
    expect(isCommonPair(5, 7)).toBe(false); // 57
    expect(isCommonPair(6, 7)).toBe(false); // 67
  });
  it("seconds / tritones do not hit (not among the 9)", () => {
    expect(isCommonPair(1, 2)).toBe(false); // 12 (second)
    expect(isCommonPair(2, 3)).toBe(false); // 23
    expect(isCommonPair(1, 6)).toBe(false); // 16 (sixth, but not in the listed set)
  });
  it("same degree (different octave) is not a pair (11 not in the table)", () => {
    expect(isCommonPair(1, 8)).toBe(false); // do + do
    expect(isCommonPair(3, 10)).toBe(false); // mi + mi
  });
});

describe("pickHarmonyPair — pick the first common pair among candidates (ascending, bass-first)", () => {
  it("has a match -> returns [low, high]", () => {
    expect(pickHarmonyPair([1, 3])).toEqual([1, 3]);
    expect(pickHarmonyPair([2, 4, 6])).toEqual([2, 4]); // 24 is in the table, preferred
  });
  it("multiple candidate pairs -> prefer bass (lowest participant)", () => {
    // [3, 5, 8]: 35 hits, 38(degree 3+1=13) hits, 58(5+1=15) hits. 3 is the lowest
    expect(pickHarmonyPair([3, 5, 8])).toEqual([3, 5]);
  });
  it("cross-octave match", () => {
    // [1, 10]: degree 1+3 = 13 ✓
    expect(pickHarmonyPair([1, 10])).toEqual([1, 10]);
  });
  it("no match -> null", () => {
    expect(pickHarmonyPair([2, 7])).toBe(null); // 27 not in
    expect(pickHarmonyPair([1, 2])).toBe(null); // 12 not in
    expect(pickHarmonyPair([])).toBe(null);
  });
});

describe("simplifyForThreeFinger — column simplification main flow", () => {
  it("0 candidates (single-note column) -> outputs 1 key", () => {
    const out = simplifyForThreeFinger([{ t_ms: 0, key: 5 }]);
    expect(out).toEqual([{ t_ms: 0, key: 5 }]);
  });

  it("1 candidate + keep mode + mel+candidate consonant -> keeps 2 keys", () => {
    // [1, 5]: mel=5, candidate=1, degree pair 15 ∈ PAIRS ✓
    const out = simplifyForThreeFinger(
      [
        { t_ms: 0, key: 1 },
        { t_ms: 0, key: 5 },
      ],
      { twoKeyMode: "keep" },
    );
    expect(out).toEqual([
      { t_ms: 0, key: 1 },
      { t_ms: 0, key: 5 },
    ]);
  });

  it("1 candidate + keep mode + mel+candidate dissonant -> reduces to 1 key", () => {
    // [3, 7]: mel=7, candidate=3, degree pair 37 ∉ PAIRS (any si is cut) -> reduce to 1 key
    const out = simplifyForThreeFinger(
      [
        { t_ms: 0, key: 3 },
        { t_ms: 0, key: 7 },
      ],
      { twoKeyMode: "keep" },
    );
    expect(out).toEqual([{ t_ms: 0, key: 7 }]); // only mel=7 remains
  });

  it("1 candidate + keep mode + cross-octave consonant (key 8 + key 3 = 13) -> keeps 2 keys", () => {
    const out = simplifyForThreeFinger(
      [
        { t_ms: 0, key: 3 },
        { t_ms: 0, key: 8 }, // mel=8 degree 1, candidate=3 degree 3 -> 13 ✓
      ],
      { twoKeyMode: "keep" },
    );
    expect(out).toEqual([
      { t_ms: 0, key: 3 },
      { t_ms: 0, key: 8 },
    ]);
  });

  it("1 candidate + drop mode -> 1 key (mel only)", () => {
    const out = simplifyForThreeFinger(
      [
        { t_ms: 0, key: 1 },
        { t_ms: 0, key: 5 },
      ],
      { twoKeyMode: "drop" },
    );
    expect(out).toEqual([{ t_ms: 0, key: 5 }]); // only mel=5 remains
  });

  it("2 candidates with a pair -> 3 keys (mel + pair)", () => {
    // keys [1, 3, 8]: mel=8, candidates=[1,3], 13 hits -> [8, 1, 3]
    const out = simplifyForThreeFinger([
      { t_ms: 0, key: 1 },
      { t_ms: 0, key: 3 },
      { t_ms: 0, key: 8 },
    ]);
    expect(out.map((n) => n.key).sort((a, b) => a - b)).toEqual([1, 3, 8]);
  });

  it("3+ candidates with a pair -> 3 keys (take the first, bass-first)", () => {
    // keys [1, 2, 5, 10]: mel=10, candidates=[1,2,5]
    // 15(degree 1+5)✓, 12 ✗, 25 ✓. 1+5 is first -> pick [1, 5]
    const out = simplifyForThreeFinger([
      { t_ms: 0, key: 1 },
      { t_ms: 0, key: 2 },
      { t_ms: 0, key: 5 },
      { t_ms: 0, key: 10 },
    ]);
    expect(out.map((n) => n.key).sort((a, b) => a - b)).toEqual([1, 5, 10]);
  });

  it("3+ candidates with no pair at all -> mel only (conservative fallback)", () => {
    // keys [2, 7, 12]: mel=12, candidates=[2, 7]
    // 27 degree 2+7 ✗. fallback -> mel only
    const out = simplifyForThreeFinger([
      { t_ms: 0, key: 2 },
      { t_ms: 0, key: 7 },
      { t_ms: 0, key: 12 },
    ]);
    expect(out).toEqual([{ t_ms: 0, key: 12 }]);
  });

  it("cross-octave pair (key 1 + key 10 = 13 hits)", () => {
    // [1, 10, 14]: mel=14, candidates=[1, 10]. degree 1+3=13 ✓
    const out = simplifyForThreeFinger([
      { t_ms: 0, key: 1 },
      { t_ms: 0, key: 10 },
      { t_ms: 0, key: 14 },
    ]);
    expect(out.map((n) => n.key).sort((a, b) => a - b)).toEqual([1, 10, 14]);
  });

  it("each moment simplified independently (mixed consonant/dissonant)", () => {
    const out = simplifyForThreeFinger([
      { t_ms: 0, key: 1 },
      { t_ms: 0, key: 5 }, // 15 ∈ PAIRS -> kept
      { t_ms: 500, key: 3 },
      { t_ms: 500, key: 7 }, // 37 ∉ PAIRS -> reduce to 1, mel=7 only
    ]);
    expect(out).toEqual([
      { t_ms: 0, key: 1 },
      { t_ms: 0, key: 5 },
      { t_ms: 500, key: 7 },
    ]);
  });

  it("unordered input -> output ascending by t_ms, ascending within same t_ms", () => {
    const out = simplifyForThreeFinger([
      { t_ms: 1000, key: 5 },
      { t_ms: 0, key: 3 },
      { t_ms: 0, key: 1 },
    ]);
    expect(out[0]).toMatchObject({ t_ms: 0 });
    expect(out[out.length - 1]).toMatchObject({ t_ms: 1000 });
    // t=0 outputs [1, 3], ascending
    expect(out.slice(0, 2)).toEqual([
      { t_ms: 0, key: 1 },
      { t_ms: 0, key: 3 },
    ]);
  });

  it("empty input returns empty", () => {
    expect(simplifyForThreeFinger([])).toEqual([]);
  });

  it("default mode = keep", () => {
    const out = simplifyForThreeFinger([
      { t_ms: 0, key: 1 },
      { t_ms: 0, key: 5 },
    ]);
    expect(out).toHaveLength(2);
  });

  it("duplicate key within same t_ms auto-deduped", () => {
    const out = simplifyForThreeFinger([
      { t_ms: 0, key: 5 },
      { t_ms: 0, key: 5 }, // duplicate
    ]);
    expect(out).toEqual([{ t_ms: 0, key: 5 }]);
  });
});
