import React, { useEffect, useRef } from "react";
import { useTheme, btnSecondaryStyle, btnGhostStyle } from "./appleTheme";
import { useT } from "./i18n";

/**
 * Sky 15-key keyboard popover: a 3×5 grid; clicking a key fills that key.
 *
 * Key-number layout (matches sky2keys.eventsToGridText / the in-game Sky layout):
 *   row 0: 1  2  3  4  5    (no dot, mid octave, degree 1-5)
 *   row 1: 6  7  8  9 10    (6-7 mid octave / 8-10 upper-dot high octave, degree 1-3)
 *   row 2: 11 12 13 14 15   (11-14 upper-dot high octave degree 4-7 / 15 double-upper-dot super-high do)
 *
 * Display labels: keys 1-7 show "1"-"7"; keys 8-14 show "1'"-"7'"; key 15 shows "1''".
 * Kept in sync with the project's cellToToken / sky2score.keyIndexToToken.
 *
 * Interaction:
 *  - click a key → onPick(key:1-15)
 *  - click "Clear" → onPick(null)
 *  - click "Cancel" / Esc / click outside → onCancel()
 *  - position: fixed, placed 6px below anchorRect; flips above if it overflows the viewport
 */

export interface SkyKeypadPopoverProps {
  /** Screen coordinates of the anchoring cell (getBoundingClientRect()). */
  anchorRect: DOMRect;
  /** The key the cell already has (highlighted); null = empty cell (the "Clear" button is dimmed). */
  currentKey: number | null;
  /** User picked a key (1-15) or cleared it (null). */
  onPick: (key: number | null) => void;
  /** Cancel (Esc / click outside / Cancel button). */
  onCancel: () => void;
  /** Step 11 column operations (optional): insert an empty column before/after the current one, or delete it. The row renders only if passed. */
  onInsertBefore?: () => void;
  onInsertAfter?: () => void;
  onDeleteColumn?: () => void;
}

const POPOVER_W = 280;
const POPOVER_H = 290; // includes the column-operations row
const VIEWPORT_PAD = 8;

// Key-number layout = 1..15 reshaped into 3 rows × 5 cols (matches the Sky game + sky2keys.eventsToGridText)
const KEY_GRID: readonly (readonly number[])[] = [
  [1, 2, 3, 4, 5],
  [6, 7, 8, 9, 10],
  [11, 12, 13, 14, 15],
] as const;

/** Key number → jianpu token (display only; same semantics as cellToToken but takes a key directly). */
function keyLabel(k: number): string {
  if (k <= 7) return String(k);
  if (k <= 14) return `${k - 7}'`;
  return "1''";
}

export const SkyKeypadPopover: React.FC<SkyKeypadPopoverProps> = ({
  anchorRect,
  currentKey,
  onPick,
  onCancel,
  onInsertBefore,
  onInsertAfter,
  onDeleteColumn,
}) => {
  const T = useTheme();
  const t = useT();
  const popoverRef = useRef<HTMLDivElement>(null);

  // Close on click-outside + Esc
  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (!popoverRef.current) return;
      if (popoverRef.current.contains(e.target as Node)) return;
      onCancel();
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      }
    };
    // Register after a deferred mount to avoid catching the "click cell" event currently being dispatched
    const id = window.setTimeout(() => {
      document.addEventListener("mousedown", onClickOutside);
      document.addEventListener("keydown", onEsc);
    }, 0);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener("mousedown", onClickOutside);
      document.removeEventListener("keydown", onEsc);
    };
  }, [onCancel]);

  // Clamp to viewport bounds
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let left = anchorRect.left + anchorRect.width / 2 - POPOVER_W / 2;
  let top = anchorRect.bottom + 6;
  if (left < VIEWPORT_PAD) left = VIEWPORT_PAD;
  if (left + POPOVER_W > vw - VIEWPORT_PAD) left = vw - POPOVER_W - VIEWPORT_PAD;
  if (top + POPOVER_H > vh - VIEWPORT_PAD) {
    // flip above the cell
    top = anchorRect.top - POPOVER_H - 6;
    if (top < VIEWPORT_PAD) top = VIEWPORT_PAD; // final fallback: pin to top
  }

  const cellEmpty = currentKey === null;

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label={t("keypadAria")}
      style={{
        position: "fixed",
        left,
        top,
        width: POPOVER_W,
        background: T.bg,
        border: `1px solid ${T.border}`,
        borderRadius: T.radius,
        boxShadow: "0 8px 24px rgba(0,0,0,0.12), 0 2px 6px rgba(0,0,0,0.06)",
        padding: 12,
        zIndex: 1000,
        fontFamily: T.font,
      }}
    >
      <div style={{ fontSize: 11, color: T.textSecondary, marginBottom: 8, letterSpacing: "0.02em" }}>
        {t("keypadTitle")}
        {currentKey !== null && t("keypadCurrent", { k: keyLabel(currentKey) })}
      </div>
      <div style={{ display: "grid", gridTemplateRows: "repeat(3, 1fr)", gap: 4 }}>
        {KEY_GRID.map((row, ri) => (
          <div
            key={ri}
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(5, 1fr)",
              gap: 4,
            }}
          >
            {row.map((k) => {
              const active = currentKey === k;
              return (
                <button
                  key={k}
                  onClick={() => onPick(k)}
                  style={{
                    height: 38,
                    background: active ? T.accent : T.surfaceAlt,
                    color: active ? "#fff" : T.text,
                    border: `1px solid ${active ? T.accent : T.border}`,
                    borderRadius: T.radiusSm,
                    fontFamily: T.font,
                    fontSize: 14,
                    fontWeight: 600,
                    cursor: "pointer",
                    transition: "background 80ms ease, color 80ms ease",
                  }}
                >
                  {keyLabel(k)}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      {/* Step 11 column operations: insert an empty column before/after the current one, or delete it (add/remove spacing) */}
      {(onInsertBefore || onInsertAfter || onDeleteColumn) && (
        <div
          style={{
            display: "flex",
            gap: 6,
            marginTop: 10,
            paddingTop: 10,
            borderTop: `1px solid ${T.border}`,
            alignItems: "center",
          }}
        >
          <span style={{ fontSize: 11, color: T.textSecondary, marginRight: "auto" }}>{t("keypadColumnOps")}</span>
          {onInsertBefore && (
            <button onClick={onInsertBefore} style={btnSecondaryStyle(T)} title={t("keypadInsertBeforeTitle")}>
              {t("keypadInsertBefore")}
            </button>
          )}
          {onDeleteColumn && (
            <button onClick={onDeleteColumn} style={btnSecondaryStyle(T)} title={t("keypadDeleteColTitle")}>
              {t("keypadDeleteCol")}
            </button>
          )}
          {onInsertAfter && (
            <button onClick={onInsertAfter} style={btnSecondaryStyle(T)} title={t("keypadInsertAfterTitle")}>
              {t("keypadInsertAfter")}
            </button>
          )}
        </div>
      )}

      <div style={{ display: "flex", gap: 8, marginTop: 10, justifyContent: "flex-end" }}>
        <button
          onClick={() => onPick(null)}
          disabled={cellEmpty}
          style={btnSecondaryStyle(T, cellEmpty)}
          title={t("keypadClearTitle")}
        >
          {t("keypadClear")}
        </button>
        <button onClick={onCancel} style={btnGhostStyle(T)}>
          {t("keypadCancel")}
        </button>
      </div>
    </div>
  );
};
