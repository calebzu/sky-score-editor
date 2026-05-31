/** Step 10 v3 "chord-simplified version": full (v1) → three-key (v2-keep) → this version.
 *  **Starting from v2-keep (two keys retained)**, collapse harmony onto each 8-slot block's strong beats (slots 1 and 5):
 *  melody is kept throughout; strong beats additionally stack a **fixed harmony**; all other slots play single-note melody.
 *  The most beginner-friendly playable version.
 *
 *  Rules (user-decided 2026-05-29, locked after several revisions):
 *   - **source = v2-keep notes** (already ≤3 keys, harmony meets the COMMON_PAIRS standard)
 *   - strong-beat slots 1 and 5 = **that slot's own melody (top note) + the block's fixed harmony** (= melody + chord, full 3 keys)
 *   - **harmony is identical**: slots 1 and 5 stack the same fixed harmony (melody may differ → Option Y, melody fully retained)
 *   - all other slots = **single-note melody** (harmony removed)
 *   - block fixed harmony = the v2 harmony (non-top notes) of the block's **first chord slot**;
 *     if v2 gives only 1 harmony note → fill to 2 via COMMON_PAIRS; **if the block has no chord → synthesize fitting harmony from the melody**
 *   - harmony uses only v2's consonance standard (COMMON_PAIRS, avoiding si=7)
 *
 *  A block = a constant 8 slots (the "8 slots is the base unit" invariant): 8th-note song, 8 slots = 1 bar (anchored on beats 1 and 3);
 *  16th-note song, 16 slots = 1 bar = 2 blocks (each with its own slots 1 and 5).
 *
 *  Pure function: zero Remotion / React dependency, unit-testable. Reuses keyToDegree / isCommonPair from simplifyForThreeFinger. */

import { keyToDegree } from "./simplifyForThreeFinger";

export interface OptimizeNote {
  t_ms: number;
  key: number;
}

const BLOCK_SLOTS = 8;
/** Anchor positions (0-based slot index within a block): slot 1 + slot 5. */
const ANCHOR_SLOTS: readonly number[] = [0, 4];
/** If the fraction of notes landing on "16th-only" phases (≈0.25/0.75 within a beat) exceeds this → treat as a 16th-note song. */
const SIXTEENTH_RATIO = 0.12;

/** Synthesized harmony lookup: melody degree → 2 harmony degrees. All three notes are pairwise within COMMON_PAIRS (avoiding si=7).
 *  I.e. "the other two notes of the natural triad built on the melody". */
const SYNTH_HARMONY: Record<number, [number, number]> = {
  1: [3, 5], // do → mi sol (C)
  2: [4, 6], // re → fa la (Dm)
  3: [1, 5], // mi → do sol (C)
  4: [2, 6], // fa → re la (Dm)
  5: [1, 3], // sol → do mi (C)
  6: [2, 4], // la → re fa (Dm)
  7: [2, 5], // si → re sol (fallback; si has no COMMON_PAIRS partner)
};

/** Detect whether the song is an 8th- or 16th-note grid: count the fraction of notes on "16th-only" phases. */
export function detectSubdiv(notes: OptimizeNote[], msPerBeat: number): 8 | 16 {
  if (notes.length === 0) return 8;
  let sixteenthOnly = 0;
  for (const n of notes) {
    const phase = (((n.t_ms % msPerBeat) + msPerBeat) % msPerBeat) / msPerBeat; // 0..1
    const dTo8 = Math.min(phase, Math.abs(phase - 0.5), Math.abs(phase - 1));
    const dTo16 = Math.min(Math.abs(phase - 0.25), Math.abs(phase - 0.75));
    if (dTo16 < dTo8) sixteenthOnly++;
  }
  return sixteenthOnly / notes.length > SIXTEENTH_RATIO ? 16 : 8;
}

/** Place a degree at the nearest physical key ≤ melKey (prefer the octave below; if mel is too low, fall back to the lowest candidate). */
function placeBelow(degree: number, melKey: number): number {
  const cands = [degree, degree + 7].filter((k) => k >= 1 && k <= 14); // skip key 15 (super-high do only)
  const below = cands.filter((k) => k < melKey);
  if (below.length > 0) return Math.max(...below);
  return Math.min(...cands);
}

/** Synthesize 2 harmony keys from the melody (look up SYNTH_HARMONY, place below the melody). */
export function synthHarmonyKeys(melKey: number): number[] {
  const m = keyToDegree(melKey);
  const pair = SYNTH_HARMONY[m]!;
  const k1 = placeBelow(pair[0], melKey);
  const k2 = placeBelow(pair[1], melKey);
  return [...new Set([k1, k2])].filter((k) => k !== melKey);
}

/** Block melody key = highest note of slot 1; if slot 1 is empty, the highest note of the block's earliest non-empty slot; all empty → null. */
export function blockMelodyKey(blockSlotKeys: (number[] | undefined)[]): number | null {
  const slot0 = blockSlotKeys[0];
  if (slot0 && slot0.length > 0) return Math.max(...slot0);
  for (const keys of blockSlotKeys) {
    if (keys && keys.length > 0) return Math.max(...keys);
  }
  return null;
}

/** The block's fixed harmony (2 keys): take the 2 harmony notes (non-top) of the block's **first v2 three-key chord**
 *  (v2 already guarantees they are a COMMON_PAIR and consonant with each other, e.g. 2,5 in the example). If the block
 *  has no three-key chord → synthesize the other two notes of a clean triad from the melody.
 *  (Do not force-fill from a 2-key chord's single harmony note — that easily produces a harsh second.) */
export function blockHarmony(blockSlotKeys: (number[] | undefined)[], blockMel: number): number[] {
  for (const keys of blockSlotKeys) {
    if (!keys) continue;
    const dedup = [...new Set(keys)].sort((a, b) => a - b);
    if (dedup.length >= 3) return dedup.slice(0, -1).slice(-2); // the 2 non-top notes of a 3-key chord = clean harmony
  }
  return synthHarmonyKeys(blockMel); // no three-key chord → synthesize
}

/** Main entry: v2-keep notes → v3 chord-simplified notes.
 *  @param notes **v2-keep notes** ({t_ms, key:1-15}, already ≤3 keys, harmony meeting COMMON_PAIRS)
 *  @param bpm   **music BPM** (the columns variant must ÷cpb first; the caller handles the conversion). */
export function optimizeThreeKey(notes: OptimizeNote[], bpm: number): OptimizeNote[] {
  if (!Number.isFinite(bpm) || bpm <= 0) {
    throw new Error(`Invalid bpm: ${bpm} (must be >0)`);
  }
  if (notes.length === 0) return [];

  const msPerBeat = 60000 / bpm;
  const subdiv = detectSubdiv(notes, msPerBeat);
  const slotDur = msPerBeat / (subdiv / 4); // 8th→2 slots/beat; 16th→4 slots/beat

  // 1. Quantize: notes → slotIdx → keys
  const slotKeys = new Map<number, number[]>();
  let maxSlot = 0;
  for (const n of notes) {
    if (!Number.isFinite(n.t_ms) || n.t_ms < 0) {
      throw new Error(`Invalid t_ms: ${n.t_ms}`);
    }
    const slotIdx = Math.round(n.t_ms / slotDur);
    let bucket = slotKeys.get(slotIdx);
    if (!bucket) {
      bucket = [];
      slotKeys.set(slotIdx, bucket);
    }
    bucket.push(n.key);
    if (slotIdx > maxSlot) maxSlot = slotIdx;
  }

  // 2. Split into blocks → compute each block's fixed harmony → strong beats stack harmony (keeping melody), others single-note
  const out: OptimizeNote[] = [];
  const blockCount = Math.floor(maxSlot / BLOCK_SLOTS) + 1;
  for (let b = 0; b < blockCount; b++) {
    const baseSlot = b * BLOCK_SLOTS;
    const blockSlotKeys: (number[] | undefined)[] = [];
    for (let s = 0; s < BLOCK_SLOTS; s++) blockSlotKeys[s] = slotKeys.get(baseSlot + s);

    const blockMel = blockMelodyKey(blockSlotKeys);
    if (blockMel === null) continue; // whole block empty
    const harmony = blockHarmony(blockSlotKeys, blockMel);

    for (let s = 0; s < BLOCK_SLOTS; s++) {
      const slotIdx = baseSlot + s;
      if (slotIdx > maxSlot) break;
      const keysHere = blockSlotKeys[s];
      const mel = keysHere && keysHere.length > 0 ? Math.max(...keysHere) : null;
      const tMs = Math.round(slotIdx * slotDur);

      if (ANCHOR_SLOTS.includes(s)) {
        // Strong beat: only place if there's a melody (melody + fixed harmony = full 3 keys); if the beat is a rest, don't fabricate one
        if (mel !== null) {
          for (const k of [...new Set([mel, ...harmony])].sort((a, b) => a - b)) {
            out.push({ t_ms: tMs, key: k });
          }
        }
      } else if (mel !== null) {
        out.push({ t_ms: tMs, key: mel }); // non-anchor slot: single-note melody
      }
    }
  }

  out.sort((a, b) => a.t_ms - b.t_ms || a.key - b.key);
  return out;
}
