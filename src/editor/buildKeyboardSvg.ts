import type { Sky2KeysResult } from "./api";
import type { Theme } from "./appleTheme";

/** Render sky2keys output as a "Sky Studio style" diamond keyboard diagram (SVG string).
 *  Apple minimal/premium look: follows theme (light gray surface / dark surface) + SF Pro font + system orange pressed color.
 *
 *  Sky keyboard = 3 rows x 5 cols, 15 keys total (key numbers 1-15, per CLAUDE.md).
 *  Each key is drawn as a 45°-rotated rounded square (i.e. a diamond):
 *    - pressed: Apple orange (light #ff9500 / dark #ff9f0a) filled + same-color stroke + soft shadow
 *    - unpressed: transparent + theme gray stroke
 *
 *  Layout math (critical, do not miscompute):
 *    a 45°-rotated square's diagonal = CELL × √2 ≈ 1.414·CELL
 *    so ROW_H/COL_W must both be ≥ CELL × √2, otherwise adjacent diamonds collide.
 *    Here CELL=22 → diagonal ≈ 31, ROW_H=46, COL_W=54 → 15-23px clearance.
 *
 *  theme is optional; falls back to light when omitted (backward compatible).
 *  opts.columns: tile timestamp blocks into multiple columns (default 1 = vertical stack, for on-screen preview).
 *  opts.maxHeightPx: given a target height, auto-compute column count (cap total height) — a single-column long
 *  song produces an SVG tens of thousands of px tall and fails rasterization past the browser canvas limit. Pass
 *  this when exporting a tall image; no need to count blocks yourself. */
export function buildKeyboardSvg(
  result: Sky2KeysResult,
  T?: Theme,
  opts?: { columns?: number; maxHeightPx?: number },
): string {
  let notes: { t_ms: number; key: number }[];
  try {
    const parsed = JSON.parse(result.jsonText);
    notes = parsed.notes || [];
  } catch {
    notes = [];
  }

  // Group by t_ms → [(t_ms, Set<key>)]
  const grouped = new Map<number, Set<number>>();
  for (const n of notes) {
    if (!grouped.has(n.t_ms)) grouped.set(n.t_ms, new Set());
    grouped.get(n.t_ms)!.add(n.key);
  }
  const tList = [...grouped.entries()].sort((a, b) => a[0] - b[0]);

  // ===== Visual constants (Apple style; must keep diamonds from overlapping) =====
  const CELL = 22;            // diamond side length (bounding square side)
  // After 45° rotation, diamond span = CELL × √2 ≈ 31.1; all spacings below exceed it
  const ROW_H = 46;           // row spacing within a block (center-y spacing), > CELL·√2 ≈ 31
  const COL_W = 54;           // column spacing (center-x spacing), > CELL·√2 ≈ 31
  const PAD_TOP = 28;         // SVG top padding
  const PAD_RIGHT = 32;
  const PAD_BOTTOM = 28;
  const SECTION_GAP = 28;     // extra spacing between blocks
  const SECTION_H = 3 * ROW_H + SECTION_GAP;

  // Total keyboard width: the first diamond's center x = PAD_LEFT + CELL/2 (i.e. first col_x).
  // Computing via "center-point column width" is clearer: 5 columns span x_first to x_last = 4 × COL_W
  const KB_W = 4 * COL_W + Math.ceil(CELL * Math.SQRT2); // margin for the last diamond's right edge

  // Multi-column tiling (default 1 column = vertical stack): each section = timestamp area TS_W + keyboard KB_W.
  // Given maxHeightPx, auto-compute column count (cap total height to stay under the canvas limit).
  let columns = Math.max(1, Math.floor(opts?.columns ?? 1));
  if (opts?.maxHeightPx && tList.length > 0) {
    const usable = Math.max(SECTION_H, opts.maxHeightPx - PAD_TOP - PAD_BOTTOM);
    const rowsFit = Math.max(1, Math.floor(usable / SECTION_H));
    columns = Math.max(columns, Math.ceil(tList.length / rowsFit));
  }
  const rows = Math.max(1, Math.ceil(tList.length / columns));
  const TS_W = 64;            // timestamp width per column
  const COL_GAP = 30;         // gap between columns
  const LEFT_MARGIN = 16;
  const SECTION_W = TS_W + KB_W; // width occupied by one section
  const WIDTH = LEFT_MARGIN + columns * SECTION_W + (columns - 1) * COL_GAP + PAD_RIGHT;
  const HEIGHT = PAD_TOP + rows * SECTION_H + PAD_BOTTOM;

  /** section i → top-left origin (row-major in multi-column: fill left→right, then wrap). */
  const sectionOrigin = (i: number) => {
    const col = i % columns;
    const row = Math.floor(i / columns);
    return {
      xOff: LEFT_MARGIN + col * (SECTION_W + COL_GAP),
      yBase: PAD_TOP + row * SECTION_H,
      isRowStart: col === 0,
    };
  };

  // ===== Colors (follow theme; fall back to light tokens when T is absent) =====
  const C = {
    bg: T?.surface ?? "#fafafa",
    sectionLine: T?.border ?? "#e5e5ea",
    timeText: T?.textTertiary ?? "#86868b",
    keyEmpty: "transparent",
    keyEmptyBorder: T?.borderStrong ?? "#d2d2d7",
    keyPressed: T?.orange ?? "#ff9500",
    keyPressedBorder: T?.orange ?? "#ff9500",
  };

  // Font: SVG text uses the `-apple-system, "SF Pro Display"` family; downstream browsers/Preview can fall back
  const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", "Segoe UI", system-ui, sans-serif';

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" font-family='${FONT}'>`,
  );
  // Soft shadow (attached to the rect when pressed; flood-color follows theme orange)
  parts.push(
    `<defs><filter id="kPressedShadow" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="1" stdDeviation="1.2" flood-color="${C.keyPressed}" flood-opacity="0.32"/></filter></defs>`,
  );
  parts.push(`<rect width="${WIDTH}" height="${HEIGHT}" fill="${C.bg}"/>`);

  const kbLeft = TS_W; // keyboard left edge offset relative to xOff within a section
  tList.forEach(([t_ms, keys], i) => {
    const { xOff, yBase } = sectionOrigin(i);

    // Block separator line (non-first rows only: draw a horizontal line at the section top, spanning section width)
    if (i >= columns) {
      const lineY = yBase - SECTION_GAP / 2;
      parts.push(
        `<line x1="${xOff}" y1="${lineY}" x2="${xOff + SECTION_W}" y2="${lineY}" stroke="${C.sectionLine}" stroke-width="1"/>`,
      );
    }

    // Timestamp (right-aligned 14px left of the keyboard's left edge, vertically centered on the 3-row midpoint)
    const tSec = (t_ms / 1000).toFixed(2);
    const tY = yBase + (3 * ROW_H) / 2 - ROW_H / 2 + 5; // visual centering tweak
    parts.push(
      `<text x="${xOff + kbLeft - 14}" y="${tY}" fill="${C.timeText}" font-size="13" text-anchor="end" font-weight="500">${tSec}s</text>`,
    );

    // 3x5 diamond keyboard
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 5; col++) {
        const key = row * 5 + col + 1; // 1..15
        const pressed = keys.has(key);
        // Center point: place the first diamond's center at xOff + kbLeft + CELL·√2/2, leaving rotation margin
        const cx = xOff + kbLeft + Math.ceil((CELL * Math.SQRT2) / 2) + col * COL_W;
        const cy = yBase + ROW_H / 2 + row * ROW_H;
        const x = cx - CELL / 2;
        const y = cy - CELL / 2;
        const filter = pressed ? ' filter="url(#kPressedShadow)"' : "";
        parts.push(
          `<rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" ` +
            `transform="rotate(45 ${cx} ${cy})" ` +
            `fill="${pressed ? C.keyPressed : C.keyEmpty}" ` +
            `stroke="${pressed ? C.keyPressedBorder : C.keyEmptyBorder}" ` +
            `stroke-width="${pressed ? 1.8 : 1.4}" rx="3" ry="3"${filter}/>`,
        );
      }
    }
  });

  parts.push("</svg>");
  return parts.join("");
}
