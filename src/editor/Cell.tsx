import React from "react";
import type { GridCell } from "./types";
import { cellToToken } from "./types";

/**
 * A single slot cell.
 *
 * Visual: fixed 56×26 px slot. Renders the degree number with octave dots overlaid (upper dot `'` shown smaller above the number).
 * Empty cells keep a visible thin dim border so users can see "a note can go here".
 *
 * Edit mode (editable=true):
 *  - light-blue background on hover
 *  - blue border + light-blue background when selected=true (signals "this cell is being edited")
 *  - onClick bubbles up to the parent (opens the key-picker popover)
 */
interface Props {
  cell: GridCell;
  /** Note color, injected via prop (voices may differ). */
  color: string;
  /** Edit mode (default false, readonly). When true: cursor=pointer + hover/selected visuals. */
  editable?: boolean;
  /** Whether this cell is currently selected (highlighted while the popover is open). */
  selected?: boolean;
  /** Click callback (fires only when editable=true); rect is the cell's DOMRect, used by the parent to position the popover. */
  onClick?: (rect: DOMRect) => void;
}

const SLOT_W = 56;
const SLOT_H = 26;
const NUM_SIZE = 20;
const DOT_SIZE = 14;

export const Cell: React.FC<Props> = ({ cell, color, editable, selected, onClick }) => {
  const token = cellToToken(cell);
  const [hover, setHover] = React.useState(false);
  const interactive = editable === true;

  let bg: string | undefined;
  if (interactive) {
    if (selected) bg = "rgba(91, 175, 255, 0.25)";
    else if (hover) bg = "rgba(91, 175, 255, 0.10)";
  }
  const border = selected
    ? "1px solid rgba(91, 175, 255, 0.9)"
    : "1px dashed rgba(91, 102, 153, 0.18)";

  return (
    <div
      onClick={
        interactive && onClick
          ? (e) => onClick(e.currentTarget.getBoundingClientRect())
          : undefined
      }
      onMouseEnter={interactive ? () => setHover(true) : undefined}
      onMouseLeave={interactive ? () => setHover(false) : undefined}
      style={{
        width: SLOT_W,
        height: SLOT_H,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        position: "relative",
        borderRight: selected ? border : "1px dashed rgba(91, 102, 153, 0.18)",
        outline: selected ? border : undefined,
        outlineOffset: selected ? -1 : undefined,
        background: bg,
        cursor: interactive ? "pointer" : "default",
        transition: "background 80ms ease",
        userSelect: "none",
      }}
    >
      {token === null ? null : (
        <span style={{ color, fontSize: NUM_SIZE, fontWeight: 700, position: "relative" }}>
          {cell.degree}
          {cell.octave >= 1 && (
            <span
              style={{
                // jianpu convention: upper dots centered directly above the number
                // octave=1 (single upper dot) → one •
                // octave=2 (double upper dot) → two • stacked vertically (not horizontal ••)
                position: "absolute",
                left: "50%",
                transform: "translateX(-50%)",
                top: cell.octave === 2 ? -18 : -10,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                lineHeight: 0.65,
                fontSize: DOT_SIZE,
                color,
                pointerEvents: "none",
              }}
            >
              <span>•</span>
              {cell.octave === 2 && <span>•</span>}
            </span>
          )}
        </span>
      )}
    </div>
  );
};

export const CELL_DIMENSIONS = { SLOT_W, SLOT_H } as const;
