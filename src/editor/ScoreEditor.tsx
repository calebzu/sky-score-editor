import React, { useEffect, useRef } from "react";
import type { GridScore, Voice } from "./types";
import { Cell } from "./Cell";
import { useTheme } from "./appleTheme";
import { useT } from "./i18n";

/**
 * Renders the whole score laid out: 4 bars per line, each bar 4 beats × 3 voices = 12 slot cells.
 * M1 was read-only browsing; M2 changed it to onClick → numpad.
 *
 * Layout (matching the user's description "four blocks per line, three sub-rows per line, 12 numbers per block"):
 *
 *   melody | 1   .   5   . |  .  3'  2' 1' |  5   6   7   . |  .  1' 2'   . |
 *   middle | 3   .   1   . |  1  3   5  1  |  .   .   3   . |  3  5  7    . |
 *   bass   | 5   .   3   . |  .  1   .  5  |  5   .   .   5 |  .  .  .    5 |
 *           (1)            (2)             (3)              (4)
 *
 *   melody | ...                                                              |
 *   ...    more lines, scroll vertically
 *
 * During preview a semi-transparent vertical line (cursor) tracks the audio's current time across the grid, spanning all three voices.
 */

const BARS_PER_LINE = 4;

/** Walk up to the closest Y-axis scrollable ancestor (overflowY = auto / scroll).
 *  Used for cursor auto-scroll: scroll only this element, not the document, so the outer sticky top bar isn't pushed away. */
function findClosestScrollableY(el: HTMLElement): HTMLElement | null {
  let p: HTMLElement | null = el.parentElement;
  while (p) {
    const overflowY = getComputedStyle(p).overflowY;
    if ((overflowY === "auto" || overflowY === "scroll") && p.scrollHeight > p.clientHeight) {
      return p;
    }
    p = p.parentElement;
  }
  return null;
}
const VOICE_ORDER: readonly Voice[] = ["melody", "middle", "bass"] as const;
// All-voices note color = T.noteColor (one unified color: light=blue / dark=white).
// Per product decision: no longer distinguish voices by blue/orange/black, and the row-leading "melody/middle/bass" labels are dropped.

/** Coordinates of the currently selected cell (used when opening the edit popover). */
export interface CellSelection {
  barIdx: number;
  beatIdx: number;
  voice: Voice;
}

interface Props {
  grid: GridScore;
  /** Current playback beat (float, cumulative across the song; -1 = not playing). Cursor shown only when ≥0. */
  currentBeat: number;
  /** Edit mode (default false, read-only). When true, cells are clickable with hover visuals. */
  editable?: boolean;
  /** Currently selected cell (highlighted while the popover is open). null = none selected. */
  selectedCell?: CellSelection | null;
  /** Cell click callback (fires only when editable=true). Parent catches it and opens the popover. rect is the clicked cell's screen coordinates. */
  onSelectCell?: (sel: CellSelection, rect: DOMRect) => void;
}

export const ScoreEditor: React.FC<Props> = ({
  grid,
  currentBeat,
  editable,
  selectedCell,
  onSelectCell,
}) => {
  const T = useTheme();
  const t = useT();
  const { bars } = grid;
  const lines: number[][] = [];
  for (let i = 0; i < bars.length; i += BARS_PER_LINE) {
    const row: number[] = [];
    for (let j = i; j < Math.min(i + BARS_PER_LINE, bars.length); j++) row.push(j);
    lines.push(row);
  }
  if (lines.length === 0) return <div style={{ padding: 32, color: T.textTertiary }}>{t("scoreEmpty")}</div>;

  const containerRef = useRef<HTMLDivElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);
  /** Each global beatIdx → DOM of the topmost cell on that beat. */
  const beatRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  /** beatIdx of the last triggered scroll; used for throttling (currentBeat changes every frame, but skip scrolling if the beat hasn't changed). */
  const lastScrolledBeatRef = useRef<number>(-1);

  // Move the cursor following currentBeat
  useEffect(() => {
    const cursor = cursorRef.current;
    const container = containerRef.current;
    if (!cursor || !container) return;
    if (currentBeat < 0) {
      cursor.style.display = "none";
      return;
    }
    const beatIdx = Math.floor(currentBeat);
    const subBeat = currentBeat - beatIdx; // 0~1, intra-beat interpolation
    const cellEl = beatRefs.current.get(beatIdx);
    if (!cellEl) {
      cursor.style.display = "none";
      return;
    }
    const containerBox = container.getBoundingClientRect();
    const cellBox = cellEl.getBoundingClientRect();
    // x: linear interpolation until the next beat; cursor sits at the cell's left edge + offset
    const x = cellBox.left - containerBox.left + cellBox.width * subBeat;
    const y = cellBox.top - containerBox.top;
    // height spanning all three voices (cell height × 3 + tweak)
    const height = cellBox.height * 3 + 2;
    cursor.style.display = "block";
    cursor.style.transform = `translate(${x}px, ${y}px)`;
    cursor.style.height = `${height}px`;

    // Scroll to follow the cursor: scroll **only** the cell's closest scrollable ancestor (don't call
    // scrollIntoView, which by default walks up and scrolls the document, pushing the outer sticky top bar away).
    // Throttle: scroll only when the beat advances to the next one, to avoid 60Hz smooth scrolls overriding each other
    if (beatIdx !== lastScrolledBeatRef.current) {
      lastScrolledBeatRef.current = beatIdx;
      const scroller = findClosestScrollableY(cellEl);
      if (scroller) {
        const cellRect = cellEl.getBoundingClientRect();
        const scrollerRect = scroller.getBoundingClientRect();
        const margin = 100;
        const above = cellRect.top < scrollerRect.top + margin;
        const below = cellRect.bottom > scrollerRect.bottom - margin;
        if (above || below) {
          const target =
            scroller.scrollTop +
            (cellRect.top - scrollerRect.top) -
            scrollerRect.height / 2 +
            cellRect.height / 2;
          scroller.scrollTo({ top: target, behavior: "smooth" });
        }
      }
    }
  }, [currentBeat]);

  return (
    <div ref={containerRef} style={{ position: "relative", display: "flex", flexDirection: "column", gap: 28, padding: "16px 24px 48px" }}>
      {/* cursor: semi-transparent vertical line + small top/bottom triangles, spanning all three voices */}
      <div
        ref={cursorRef}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: 2,
          background: "rgba(255, 212, 121, 0.85)", // theme.colors.active warm candlelight yellow
          boxShadow: "0 0 8px rgba(255, 212, 121, 0.6)",
          pointerEvents: "none",
          display: "none",
          willChange: "transform",
          zIndex: 5,
          borderRadius: 1,
        }}
      />
      {lines.map((barIdxs, lineIdx) => (
        <Line
          key={lineIdx}
          bars={bars}
          barIdxs={barIdxs}
          beatRefs={beatRefs}
          editable={editable}
          selectedCell={selectedCell ?? null}
          onSelectCell={onSelectCell}
          noteColor={T.noteColor}
        />
      ))}
    </div>
  );
};

interface LineProps {
  bars: GridScore["bars"];
  barIdxs: number[];
  beatRefs: React.MutableRefObject<Map<number, HTMLDivElement>>;
  editable?: boolean;
  selectedCell: CellSelection | null;
  onSelectCell?: (sel: CellSelection, rect: DOMRect) => void;
  noteColor: string;
}

const Line: React.FC<LineProps> = React.memo(function Line({ bars, barIdxs, beatRefs, editable, selectedCell, onSelectCell, noteColor }) {
  return (
    <div style={{ display: "flex", flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
      {/* row-leading melody/middle/bass label column removed (per product decision: voices share one color, no need to distinguish) */}
      <div style={{ display: "flex", flexDirection: "row", gap: 8 }}>
        {barIdxs.map((barIdx) => (
          <Bar
            key={barIdx}
            bar={bars[barIdx]!}
            index={barIdx}
            beatRefs={beatRefs}
            editable={editable}
            selectedCell={selectedCell}
            onSelectCell={onSelectCell}
            noteColor={noteColor}
          />
        ))}
      </div>
    </div>
  );
});

interface BarProps {
  bar: GridScore["bars"][number];
  index: number;
  beatRefs: React.MutableRefObject<Map<number, HTMLDivElement>>;
  editable?: boolean;
  selectedCell: CellSelection | null;
  onSelectCell?: (sel: CellSelection, rect: DOMRect) => void;
  noteColor: string;
}

/** Custom memo comparison for Bar: deleting a column makes rechunkToBars rebuild every bar wrapper, but the
 *  **GridBeat references of unchanged bars are preserved** (flatten→splice→slice reuses the same beat objects).
 *  So instead of comparing the bar wrapper reference, compare the 4 beat references + whether this bar is
 *  involved in the selection change → bars before the deletion point are thereby skipped (the key delete-spam optimization). */
function barPropsEqual(prev: BarProps, next: BarProps): boolean {
  if (
    prev.index !== next.index ||
    prev.editable !== next.editable ||
    prev.noteColor !== next.noteColor ||
    prev.onSelectCell !== next.onSelectCell ||
    prev.beatRefs !== next.beatRefs
  ) {
    return false;
  }
  const pb = prev.bar.beats;
  const nb = next.bar.beats;
  for (let i = 0; i < pb.length; i++) {
    if (pb[i] !== nb[i]) return false; // this beat's content changed → re-render
  }
  // Selection highlight: only re-render when this bar is involved in the selection (before or now)
  const ps = prev.selectedCell;
  const ns = next.selectedCell;
  const pIn = ps != null && ps.barIdx === prev.index;
  const nIn = ns != null && ns.barIdx === next.index;
  if (pIn || nIn) {
    if (!pIn || !nIn) return false; // selection moved into/out of this bar
    if (ps!.beatIdx !== ns!.beatIdx || ps!.voice !== ns!.voice) return false; // selection moved within this bar
  }
  return true; // skip re-render
}

const Bar: React.FC<BarProps> = React.memo(function Bar({ bar, index, beatRefs, editable, selectedCell, onSelectCell, noteColor }) {
  // Bar borders / bar number derive from a semi-transparent noteColor (noteColor light=blue, dark=white; alpha visible in both)
  const dimColor = `${noteColor}66`; // ~40% alpha 8-hex
  return (
    <div
      style={{
        position: "relative",
        borderLeft: `2px solid ${dimColor}`,
        borderRight: `2px solid ${dimColor}`,
        padding: "4px 6px 4px",
      }}
    >
      {/* bar number */}
      <div
        style={{
          position: "absolute",
          left: 6,
          top: -16,
          fontSize: 10,
          color: dimColor,
        }}
      >
        ({index + 1})
      </div>

      {/* three voices stacked vertically (row gap leaves room for cell upper dots • / ••); 4 beats horizontal per row */}
      <div style={{ display: "flex", flexDirection: "column", rowGap: 6 }}>
        {VOICE_ORDER.map((v, voiceRowIdx) => (
          <div key={v} style={{ display: "flex", flexDirection: "row" }}>
            {bar.beats.map((beat, beatIdx) => {
              const absBeat = index * 4 + beatIdx;
              // Only attach a ref on the "melody row" (one per absBeat is enough); the cursor uses it for positioning
              const setRef =
                voiceRowIdx === 0
                  ? (el: HTMLDivElement | null) => {
                      if (el) beatRefs.current.set(absBeat, el);
                      else beatRefs.current.delete(absBeat);
                    }
                  : undefined;
              const isSelected =
                selectedCell !== null &&
                selectedCell.barIdx === index &&
                selectedCell.beatIdx === beatIdx &&
                selectedCell.voice === v;
              return (
                <div key={beatIdx} ref={setRef}>
                  <Cell
                    cell={beat[v]}
                    color={noteColor}
                    editable={editable}
                    selected={isSelected}
                    onClick={
                      editable && onSelectCell
                        ? (rect) =>
                            onSelectCell({ barIdx: index, beatIdx, voice: v }, rect)
                        : undefined
                    }
                  />
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}, barPropsEqual);
