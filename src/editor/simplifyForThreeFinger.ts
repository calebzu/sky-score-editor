/** Step 2 v2 simplifier: trim each moment's multiple keys (possibly 4-5+) down to ≤3 keys (Sky controller three-finger physical constraint).
 *
 *  User-decided rules (discussion 2026-05-27):
 *   1. mel = the column's highest key = melody (always kept)
 *   2. candidates = the remaining keys (ascending)
 *   3. 0 candidates → output [mel] (single note)
 *   4. 1 candidate → mode 'keep' → if the mel+candidate degree pair ∈ pair table → [mel, candidate] (2 keys)
 *                                  else → [mel] (drop the dissonant isolated accompaniment note)
 *                  mode 'drop' → [mel] (always reduce to 1 key, sparsest)
 *   5. ≥2 candidates → find two among the candidates whose degree pair ∈ {13,14,15,24,25,26,35,36,46}
 *                find → [mel, pair-low, pair-high] (3 keys)
 *                none → [mel] (conservative fallback, drop all candidates)
 *
 *  Unified principle "every pair of simultaneous keys after simplification must be consonant":
 *   - 3-key case: mel + 2 candidates → the two candidates must be pairwise consonant (in the pair table)
 *   - 2-key case: mel + 1 candidate → mel and the candidate must be consonant (in the pair table)
 *   - not satisfied → degrade to mel only
 *
 *  Degree computation (unified across octaves):
 *   keys 1-7   → degrees 1-7 (mid octave, C4)
 *   keys 8-14  → degrees 1-7 (high octave, C5; same degree as mid after mod 7)
 *   key 15     → degree 1 (super-high do, C6)
 *  ∴ key 1 + key 10 = degree 1 + degree 3 = "13" ✓ counts as a common pair
 *
 *  Known shortcoming (v3 optimization):
 *   - "pure chord" misclassification: when the top note stays constant across consecutive t_ms (e.g. a 15 15 15 rhythm),
 *     the highest note 5 is taken as mel, but it may actually be a pure-chord texture. v2 does not address this; left to v3 cross-moment analysis. */

export interface SimplifyOptions {
  /** How to handle an original 2-key column (mel + 1 candidate):
   *  - 'keep': keep 2 keys (closer to the original score)
   *  - 'drop': reduce to 1 key (sparser, strictly matching the user's "a chord has exactly 2 digits" description)
   *  Default 'keep'. */
  twoKeyMode?: "keep" | "drop";
}

/** 9 common degree pairs (user heuristic, C-major consonant intervals, all skipping si=degree 7). */
export const COMMON_PAIRS: ReadonlySet<string> = new Set([
  "13",
  "14",
  "15",
  "24",
  "25",
  "26",
  "35",
  "36",
  "46",
]);

/** Sky physical key number 1-15 → numbered notation (jianpu) degree 1-7 (cross-octave mapping). */
export function keyToDegree(key: number): number {
  if (!Number.isInteger(key) || key < 1 || key > 15) {
    throw new Error(`Invalid key: ${key} (expected 1-15)`);
  }
  if (key <= 7) return key;
  if (key <= 14) return key - 7;
  return 1; // key 15 = super-high do = degree 1
}

/** Whether two keys form a common pair (degree pair ∈ COMMON_PAIRS). */
export function isCommonPair(a: number, b: number): boolean {
  const [lo, hi] = [keyToDegree(a), keyToDegree(b)].sort((x, y) => x - y);
  return COMMON_PAIRS.has(`${lo}${hi}`);
}

/** Pick the first candidate pair that forms a common pair (ascending traversal, preferring the lower bass).
 *  Returns [low key, high key] or null (no pair). */
export function pickHarmonyPair(candidatesAsc: number[]): [number, number] | null {
  for (let i = 0; i < candidatesAsc.length; i++) {
    for (let j = i + 1; j < candidatesAsc.length; j++) {
      if (isCommonPair(candidatesAsc[i]!, candidatesAsc[j]!)) {
        return [candidatesAsc[i]!, candidatesAsc[j]!];
      }
    }
  }
  return null;
}

/** Main function: notes array → simplified notes array (≤3 keys per column).
 *  Input and output share the same structure ({t_ms, key}); some keys are removed after simplification. */
export function simplifyForThreeFinger(
  notes: { t_ms: number; key: number }[],
  opts: SimplifyOptions = {},
): { t_ms: number; key: number }[] {
  const twoKeyMode = opts.twoKeyMode || "keep";

  // 1. Group by t_ms
  const grouped = new Map<number, number[]>();
  for (const n of notes) {
    if (!grouped.has(n.t_ms)) grouped.set(n.t_ms, []);
    grouped.get(n.t_ms)!.push(n.key);
  }

  // 2. Simplify each group by the rules
  const result: { t_ms: number; key: number }[] = [];
  for (const [t_ms, keys] of [...grouped.entries()].sort((a, b) => a[0] - b[0])) {
    const dedup = [...new Set(keys)].sort((a, b) => a - b); // ascending, deduped
    const mel = dedup[dedup.length - 1]!;
    const candidatesAsc = dedup.slice(0, -1);

    let keep: number[];
    if (candidatesAsc.length === 0) {
      keep = [mel];
    } else if (candidatesAsc.length === 1) {
      if (twoKeyMode === "drop") {
        keep = [mel]; // drop mode: always mel only
      } else {
        // keep mode: keep 2 keys only if mel + candidate are consonant; dissonant → reduce to 1 key (drop candidate)
        keep = isCommonPair(mel, candidatesAsc[0]!) ? [mel, candidatesAsc[0]!] : [mel];
      }
    } else {
      const pair = pickHarmonyPair(candidatesAsc);
      keep = pair ? [mel, pair[0], pair[1]] : [mel];
    }

    // Output ascending by key (matching the sky2keys convention of ascending key within the same t_ms)
    keep.sort((a, b) => a - b);
    for (const k of keep) result.push({ t_ms, key: k });
  }
  return result;
}
