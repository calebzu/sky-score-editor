import React from "react";
import type { BeatColumn, Degree } from "../parser/types";
import {
  SLOT_W,
  LINES_PER_PAGE,
  EPS,
  detectSubdiv,
  makeGrid,
  groupLines,
  layoutLine,
  slotX,
  type GridConfig,
  type Line,
} from "../parser/layout";
import { theme } from "../theme";
import { NoteGlyph } from "./NoteGlyph";

/**
 * Fixed time-slot grid score (matching the "Xiangxiang Niannian" reference).
 * The layout algorithm lives in `../parser/layout.ts` (pure functions, reused by the editor); this file only handles the visual layer.
 *
 * Invariant: slot width is constant (SLOT_W=24) -> the playhead moves at constant speed and the layout stays tidy; higher density takes more horizontal space
 * (fewer bars per row), never narrower slots. See the layout.ts header.
 */
const NOTE_SIZE = 19;
const CHORD_SIZE = 17;
const MELODY_TOP = 18;
const CHORD_TOP = 86;
const ROW_H = 170;

const GridLines: React.FC<{ grid: GridConfig }> = ({ grid }) => {
  const { slotsPerBar, measuresPerLine } = grid;
  const els: React.ReactNode[] = [];
  // Bar lines (strong)
  for (let m = 0; m <= measuresPerLine; m++) {
    els.push(
      <div
        key={`bar-${m}`}
        style={{
          position: "absolute",
          left: m * slotsPerBar * SLOT_W,
          top: 0,
          width: 2,
          height: ROW_H,
          background: theme.colors.dim,
          opacity: 0.5,
        }}
      />,
    );
  }
  // Half-bar subdivision lines (weak): for sixteenth-note songs, split each bar into two eighth-note "column regions"
  if (slotsPerBar > 8) {
    const sub = 8; // a weak separator every 8 slots (one eighth-note region)
    for (let m = 0; m < measuresPerLine; m++) {
      for (let k = sub; k < slotsPerBar; k += sub) {
        els.push(
          <div
            key={`sub-${m}-${k}`}
            style={{
              position: "absolute",
              left: (m * slotsPerBar + k) * SLOT_W,
              top: ROW_H * 0.18,
              width: 1,
              height: ROW_H * 0.64,
              background: theme.colors.dim,
              opacity: 0.2,
            }}
          />,
        );
      }
    }
  }
  return <>{els}</>;
};

/** Stack multiple degrees vertically within one cell (highest pitch on top). */
const Stack: React.FC<{ degrees: Degree[]; size: number; color: string }> = ({ degrees, size, color }) => (
  <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
    {degrees.map((d, i) => (
      <NoteGlyph key={i} degree={d.degree} octave={d.octave} size={size} color={color} accidental={d.accidental} />
    ))}
  </div>
);

interface LineRowProps {
  line: Line;
  chords: BeatColumn[];
  grid: GridConfig;
  nowBeat: number;
}

const LineRow: React.FC<LineRowProps> = ({ line, chords, grid, nowBeat }) => {
  const { slotDur, slotsPerBar, beatsPerLine, lineWidth, subdiv, measuresPerLine } = grid;
  const lineEnd = line.startBeat + beatsPerLine;
  const onThisLine = nowBeat >= line.startBeat && nowBeat < lineEnd;

  // Current bar (gray backing strip): 0..measuresPerLine-1 within this line, -1 if not on this line.
  const barBeats = slotsPerBar * slotDur; // = beatsPerBar
  const curMeasureInLine = onThisLine
    ? Math.floor((nowBeat - line.startBeat) / barBeats + EPS)
    : -1;

  const cells = layoutLine(line, grid);

  // Playhead: linear constant speed by time, aligned to slot centers (at t=onset it lands on that slot's digit).
  const cursorX = Math.max(
    0,
    Math.min(lineWidth, ((nowBeat - line.startBeat) / slotDur + 0.5) * SLOT_W),
  );

  // Chords (@chords, stacked at each beat center; melody-only songs have none).
  const chordCells: { key: string; x: number; degrees: Degree[] }[] = [];
  for (const ch of chords) {
    const from = Math.max(ch.start, line.startBeat);
    const to = Math.min(ch.start + ch.duration, lineEnd);
    for (let b = Math.ceil(from - EPS); b < to - EPS; b++) {
      chordCells.push({
        key: `${ch.start}-${b}`,
        x: ((b - line.startBeat) / slotDur + subdiv / 2) * SLOT_W,
        degrees: ch.degrees,
      });
    }
  }

  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 14 }}>
      <div style={{ width: 36, textAlign: "right", fontSize: 15, color: theme.colors.dim, paddingTop: 4 }}>
        ({line.index * measuresPerLine + 1})
      </div>
      <div style={{ position: "relative", width: lineWidth, height: ROW_H }}>
        {curMeasureInLine >= 0 && curMeasureInLine < measuresPerLine ? (
          <div
            style={{
              position: "absolute",
              left: curMeasureInLine * slotsPerBar * SLOT_W,
              top: 0,
              width: slotsPerBar * SLOT_W,
              height: ROW_H,
              background: theme.colors.nowBar,
              borderRadius: 4,
            }}
          />
        ) : null}
        <GridLines grid={grid} />

        {onThisLine ? (
          <div
            style={{
              position: "absolute",
              left: cursorX,
              top: 2,
              width: 2,
              height: ROW_H - 4,
              background: theme.colors.current,
              boxShadow: `0 0 10px ${theme.colors.current}`,
            }}
          />
        ) : null}

        {/* Chords (at beat center, same color as melody) */}
        {chordCells.map((c) => (
          <div key={c.key} style={{ position: "absolute", left: c.x, top: CHORD_TOP, transform: "translateX(-50%)" }}>
            <Stack degrees={c.degrees} size={CHORD_SIZE} color={theme.colors.text} />
          </div>
        ))}

        {/* Melody: fixed slot grid, draw notes only at the onset slot (chords stacked vertically); onset-only, sustained notes left blank */}
        {cells.map((cell) => {
          const isCurrent =
            nowBeat >= cell.col.start && nowBeat < cell.col.start + cell.col.duration;
          const color = isCurrent ? theme.colors.current : theme.colors.text;
          return (
            <div key={`n${cell.slot}`} style={{ position: "absolute", left: slotX(cell.slot), top: MELODY_TOP, transform: "translateX(-50%)" }}>
              <Stack degrees={cell.col.degrees} size={NOTE_SIZE} color={color} />
            </div>
          );
        })}
      </div>
    </div>
  );
};

interface Props {
  columns: BeatColumn[];
  chords: BeatColumn[];
  beatsPerBar: number;
  /** Current time (beats, float) */
  nowBeat: number;
}

/** Paged fixed-slot grid score: several bars per row, 3 rows per page, paging by the current beat. */
export const ScoreSheet: React.FC<Props> = ({ columns, chords, beatsPerBar, nowBeat }) => {
  const grid = makeGrid(beatsPerBar, detectSubdiv(columns));
  const lines = groupLines(columns, grid.beatsPerLine);
  if (lines.length === 0) return null;

  let curIdx = Math.floor(nowBeat / grid.beatsPerLine + EPS);
  const maxIdx = lines[lines.length - 1]!.index;
  if (curIdx > maxIdx) curIdx = maxIdx;

  const page = Math.floor(curIdx / LINES_PER_PAGE);
  const firstLine = page * LINES_PER_PAGE;
  const visible = lines.filter((l) => l.index >= firstLine && l.index < firstLine + LINES_PER_PAGE);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 30 }}>
      {visible.map((line) => {
        const lineEnd = line.startBeat + grid.beatsPerLine;
        const lineChords = chords.filter((c) => c.start < lineEnd && c.start + c.duration > line.startBeat);
        return <LineRow key={line.index} line={line} chords={lineChords} grid={grid} nowBeat={nowBeat} />;
      })}
    </div>
  );
};
