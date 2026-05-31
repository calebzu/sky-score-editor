/** Step 12: browser-side tall-image PNG export.
 *  - scoreGridToPngBlob: grid numbered notation (jianpu) (buildScoreGrid output) → black-background white-digit tall image
 *    (octave = dots directly above the digit / 4 8-slot blocks per line / 3 voices stacked / serif title + bpm + very faint watermark),
 *    visually aligned with the editor Cell + video ScoreSheet.
 *  - svgToPngBlob: keyboard-diagram SVG (buildKeyboardSvg output) → PNG (with canvas size-limit protection)
 *  - downloadBlob: trigger a browser download
 *
 *  Depends on canvas / Image / document; per project convention, not unit-tested (same as synthBrowser).
 *  The pure layout/octave-mapping logic lives in buildScoreGrid / keyToCell (already unit-tested). */

import type { ScoreGridModel } from "./buildScoreText";
import { keyToCell } from "./types";

export interface ScorePngOptions {
  /** Song name (large white serif at the top). */
  title: string;
  /** Subtitle (bpm etc., gray). */
  subtitle?: string;
  /** Background watermark text (very faint, once every few lines); not drawn if empty. */
  watermark?: string;
}

// ===== Visual constants (aligned with the editor Cell: digit centered + dots drawn directly above; black background, white text) =====
const DPR = 2; // high-resolution export
const BG = "#000000"; // pure black (user-decided, not purple)
const FG = "#ffffff"; // white digits
const SLOT_W = 26; // per-slot column width (constant; denser content takes more horizontal space, never shrink the slot)
const NUM_SIZE = 22; // digit font size
const VOICE_ROW_H = 40; // one voice row height (including the dot area above the digit)
const DOT_R = 2.4; // octave dot radius
const REGION_SLOTS = 8; // one block = 8 slots
const REGION_GAP = 16; // horizontal gap between blocks
const LINE_GAP = 32; // gap between lines (including bar-number space)
const SIDE_PAD = 48; // left/right padding
const HEADER_H = 150;
const FOOTER_H = 48;
const SERIF = 'Georgia, "Times New Roman", "Songti SC", "STSong", serif';
const SANS = '"PingFang SC", "Microsoft YaHei", "Segoe UI", system-ui, sans-serif';
const NUM_FONT = '"SF Mono", "JetBrains Mono", "Consolas", monospace';
const BAR_LINE = "rgba(255,255,255,0.34)"; // bar line (strong)
const REGION_LINE = "rgba(255,255,255,0.13)"; // 8-slot weak separator
const BAR_NUM = "rgba(255,255,255,0.36)";

function toBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("canvas.toBlob returned empty (image may exceed the browser size limit)"))), "image/png"),
  );
}

/** "Slot-in-line index" → that slot's digit center x (accounting for inter-block gaps). */
function slotCenterX(slotInLine: number, startX: number): number {
  const region = Math.floor(slotInLine / REGION_SLOTS);
  const inRegion = slotInLine % REGION_SLOTS;
  return startX + region * (REGION_SLOTS * SLOT_W + REGION_GAP) + inRegion * SLOT_W + SLOT_W / 2;
}

/** Draw one note: the digit + octave dots directly above it (octave 1 = 1 dot, 2 = 2 dots stacked; no dots below). */
function drawNote(ctx: CanvasRenderingContext2D, key: number, cx: number, rowTop: number): void {
  const { degree, octave } = keyToCell(key);
  if (degree === null) return;
  const digitCenterY = rowTop + 26; // leave ~15px above for the dots
  ctx.fillStyle = FG;
  ctx.font = `700 ${NUM_SIZE}px ${NUM_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(degree), cx, digitCenterY);
  if (octave >= 1) {
    const digitTop = digitCenterY - NUM_SIZE / 2;
    ctx.beginPath();
    ctx.arc(cx, digitTop - 5, DOT_R, 0, Math.PI * 2); // first dot
    if (octave >= 2) ctx.arc(cx, digitTop - 12, DOT_R, 0, Math.PI * 2); // two dots stacked
    ctx.fill();
  }
}

/** Grid numbered notation (jianpu) → black-background tall-image PNG Blob (octave dots, 4 8-slot blocks per line, 3 voices stacked). */
export async function scoreGridToPngBlob(grid: ScoreGridModel, opts: ScorePngOptions): Promise<Blob> {
  const { lines, slotsPerLine, slotsPerBar } = grid;
  const VOICE_ROWS = 3; // fixed 3 voice rows (block 3x8)

  // Dimensions
  const blocksPerLine = slotsPerLine / REGION_SLOTS;
  const contentW = blocksPerLine * REGION_SLOTS * SLOT_W + (blocksPerLine - 1) * REGION_GAP;
  const width = Math.max(1080, contentW + SIDE_PAD * 2);
  const startX = (width - contentW) / 2;
  const lineH = VOICE_ROWS * VOICE_ROW_H + LINE_GAP;
  const height = HEADER_H + Math.max(1, lines.length) * lineH + FOOTER_H;

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * DPR);
  canvas.height = Math.round(height * DPR);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(DPR, DPR);

  // Background (pure black)
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, width, height);

  // Watermark (very faint, sparse, light serif; once every ~5 lines)
  if (opts.watermark) {
    ctx.save();
    ctx.fillStyle = "rgba(255,255,255,0.028)";
    ctx.font = `300 96px ${SERIF}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const step = lineH * 5;
    for (let y = HEADER_H + lineH * 1.5; y < height - FOOTER_H; y += step) {
      ctx.fillText(opts.watermark, width / 2, y);
    }
    ctx.restore();
  }

  // Header: song name (large serif) + subtitle (gray) + separator line
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#ffffff";
  ctx.font = `600 46px ${SERIF}`;
  ctx.fillText(opts.title, width / 2, 66);
  if (opts.subtitle) {
    ctx.fillStyle = "#9a9aa5";
    ctx.font = `400 22px ${SANS}`;
    ctx.fillText(opts.subtitle, width / 2, 102);
  }
  ctx.strokeStyle = "rgba(255,255,255,0.16)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(SIDE_PAD, HEADER_H - 24);
  ctx.lineTo(width - SIDE_PAD, HEADER_H - 24);
  ctx.stroke();

  // Score body
  lines.forEach((line, lineIdx) => {
    const lineTop = HEADER_H + lineIdx * lineH;
    const gridTop = lineTop + 6; // leave a little room for bar numbers
    const gridBottom = gridTop + VOICE_ROWS * VOICE_ROW_H;

    // Bar lines / 8-slot weak separators / bar numbers
    for (let s = 0; s < slotsPerLine; s++) {
      const globalSlot = lineIdx * slotsPerLine + s;
      const isBarStart = globalSlot % slotsPerBar === 0;
      const isRegionStart = s % REGION_SLOTS === 0;
      if (!isBarStart && !isRegionStart) continue;
      // Draw the separator at the slot digit's left edge
      const x = slotCenterX(s, startX) - SLOT_W / 2;
      ctx.strokeStyle = isBarStart ? BAR_LINE : REGION_LINE;
      ctx.lineWidth = isBarStart ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(x, gridTop);
      ctx.lineTo(x, gridBottom);
      ctx.stroke();
      if (isBarStart) {
        ctx.fillStyle = BAR_NUM;
        ctx.font = `400 11px ${SANS}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
        ctx.fillText(`(${Math.floor(globalSlot / slotsPerBar) + 1})`, x + 3, lineTop + 2);
      }
    }

    // Notes: each slot stacks that moment's keys (highest on top = row 0)
    for (let s = 0; s < slotsPerLine; s++) {
      const keys = line[s];
      if (!keys || keys.length === 0) continue;
      const cx = slotCenterX(s, startX);
      for (let r = 0; r < VOICE_ROWS && r < keys.length; r++) {
        drawNote(ctx, keys[r]!, cx, gridTop + r * VOICE_ROW_H);
      }
    }
  });

  return toBlob(canvas);
}

const MAX_CANVAS_PX = 32000; // browser canvas per-side limit ~32767, with margin

/** SVG string → PNG Blob (scale× sharpness; auto-reduce scale to protect against oversizing). */
export async function svgToPngBlob(svg: string, scale = 2): Promise<Blob> {
  const w = parseFloat(svg.match(/width="(\d+(?:\.\d+)?)"/)?.[1] ?? "800");
  const h = parseFloat(svg.match(/height="(\d+(?:\.\d+)?)"/)?.[1] ?? "600");
  // Prevent exceeding the canvas per-side limit (otherwise toBlob returns empty)
  const safeScale = Math.min(scale, MAX_CANVAS_PX / w, MAX_CANVAS_PX / h);
  const svgBlob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("SVG failed to load"));
      img.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * safeScale);
    canvas.height = Math.round(h * safeScale);
    const ctx = canvas.getContext("2d")!;
    ctx.scale(safeScale, safeScale);
    ctx.drawImage(img, 0, 0);
    return await toBlob(canvas);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Trigger a browser download of a Blob. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
