/** Octave: low (lower dot) / mid (no dot) / high (upper dot). */
export type Octave = "low" | "mid" | "high";

/** A single jianpu note: degree 1-7 + octave, plus the mapped physical key 1-15. */
export interface Degree {
  /** Jianpu degree 1-7 */
  degree: number;
  octave: Octave;
  /** Sky physical key 1-15 (for keyboard highlight; based on natural degree, unaffected by accidentals) */
  key: number;
  /** Accidental semitone: 1=sharp(#) / -1=flat(b); omitted for naturals. Affects pitch/display, not the key. */
  accidental?: 1 | -1;
}

/** One column: a single note, chord (stacked notes), or rest, with start beat and duration (beats, float). */
export interface BeatColumn {
  /** Start beat (0-based, float; eighth=0.5, dotted=1.5...) */
  start: number;
  /** Duration (beats, float; default 1 beat = quarter note) */
  duration: number;
  isRest: boolean;
  /** Notes on the same beat, sorted by pitch descending (highest on top) */
  degrees: Degree[];
}

/** A display line (one line of the score body), used for page-turning layout. */
export interface ScoreLine {
  index: number;
  /** Global start beat of this line's first column (float) */
  startBeat: number;
  /** Total duration of this line (beats, float) */
  beats: number;
  columns: BeatColumn[];
}

/** The fully parsed timeline consumed by the renderer. */
export interface Timeline {
  name: string;
  bpm: number;
  beatsPerBar: number;
  fps: number;
  /** Grouped by line, for the 3-lines-per-page layout */
  lines: ScoreLine[];
  /** Flat view of all columns (including rests), sorted by beat, for per-beat keyboard lookup */
  columns: BeatColumn[];
  /** Accompaniment chords (each spanning one or more bars), for the score's "melody + chords" stacked voices. May be empty. */
  chords: BeatColumn[];
  /** Total beats (including rests), determines video length */
  totalBeats: number;
}
