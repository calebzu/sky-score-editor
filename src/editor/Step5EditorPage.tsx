import { useCallback, useEffect, useRef, useState } from "react";
import { notesToGrid } from "./notesToGrid";
import { gridToNotes } from "./gridToNotes";
import { serializeGrid } from "./serializeGrid";
import { buildScoreGrid } from "./buildScoreText";
import { scoreGridToPngBlob, downloadBlob } from "./pngExport";
import { insertColumn, deleteColumn, deleteColumns, toGlobalBeatIdx } from "./gridColumns";
import {
  synthNotes,
  absoluteUrl,
  renderMp4,
  pollRenderProgress,
  type RenderProgress,
} from "./api";
import { openFile, showInFolder, isElectron } from "./electronShell";
import { ScoreEditor, type CellSelection } from "./ScoreEditor";
import { SkyKeypadPopover } from "./SkyKeypadPopover";
import {
  useTheme,
  StatusBar,
  btnPrimaryStyle,
  btnSecondaryStyle,
  btnGhostStyle,
} from "./appleTheme";
import { useT, type MsgKey } from "./i18n";
import {
  cellToKey,
  emptyCell,
  keyToCell,
  type GridScore,
} from "./types";

/**
 * Step 5: editable numbered score + preview + export.
 *
 * Data flow:
 *   Step12Page picks v2-keep / v2-drop → clicks "Edit this version" → passes in initialData
 *   → notesToGrid → GridScore (local state)
 *   → user clicks a cell → opens SkyKeypadPopover → edits the cell
 *   → clicks "Preview" → gridToNotes → POST /api/synth-notes → wav
 *   → clicks "Export .txt / .wav" → Blob download
 *
 * Design decisions (decided by the user 2026-05-28):
 *  - in-memory editing only (no save to public/songs/)
 *  - preview is manually triggered (not re-synthesized on every cell edit)
 *  - whole score laid out (reuses ScoreEditor's existing rendering)
 *  - the old "editor (advanced)" tab was removed; this page is the only editing entry point
 */

export interface Step5InitData {
  /** notes array from Step 2 (the simplifyForThreeFinger result for v2-keep or v2-drop). */
  notes: { t_ms: number; key: number }[];
  /** **grid-quantization bpm** (columns variant = Sky column rate, each 16th note gets its own cell; songNotes/notes = music bpm).
   *  Fed to notesToGrid + written into grid.bpm. Name kept for history; the true music bpm is musicBpm. */
  bpm: number;
  /** **true music bpm** (columns variant = bpm/4), used only for quantizing the "export numbered-score tall image" (the image needs music beats to match the version page). */
  musicBpm: number;
  /** Song name (used for export filenames + top-bar display). */
  name: string;
  /** Source label (v2-keep / v2-drop / v3), display only. */
  sourceLabel: "v2-keep" | "v2-drop" | "v3";
}

interface Step5EditorPageProps {
  /** Source data passed in from Step12Page; null = nothing passed, show the empty hint. */
  initData: Step5InitData | null;
  /** Return to the merged page (index.tsx switches back to the 'main' tab). */
  onBack: () => void;
}

// ─── Render-progress banner (Apple-style: thin bar + phase text + completion button group) ───
// PHASE_LABEL stores an i18n key, resolved via t() at render time so it follows the zh/en toggle.
const PHASE_LABEL: Record<RenderProgress["phase"], MsgKey> = {
  starting: "phStarting",
  bundling: "phBundling",
  rendering: "phRendering",
  encoding: "phEncoding",
  done: "phDone",
  error: "phError",
};

interface RenderBannerProps {
  T: ReturnType<typeof useTheme>;
  render: RenderProgress;
  onClose: () => void;
  onOpen: () => void;
  onShowInFolder: () => void;
  canShowInFolder: boolean;
}

function RenderBanner({ T, render, onClose, onOpen, onShowInFolder, canShowInFolder }: RenderBannerProps) {
  const t = useT();
  const isDone = render.phase === "done";
  const isError = render.phase === "error";
  const isBusy = !isDone && !isError;
  // progress ratio: use current/total when the render phase has them; otherwise give a continuous progress feel (bundling estimates 0-30% from elapsedMs)
  const pct = (() => {
    if (isDone) return 1;
    if (render.total > 0) {
      // render-frame progress → occupies the 10-95% range (first 10% for bundling, last 5% for encoding)
      return 0.1 + 0.85 * (render.current / render.total);
    }
    if (render.phase === "bundling" || render.phase === "starting") {
      // total not available yet; fake 0-10% progress from elapsed time (reaches 10% only at 30s)
      return Math.min(0.1, render.elapsedMs / 300_000);
    }
    if (render.phase === "encoding") return 0.95;
    return 0;
  })();
  const phaseText = t(PHASE_LABEL[render.phase]);
  const remainSec = (() => {
    if (!isBusy || render.current === 0 || render.total === 0) return null;
    const perFrameMs = render.elapsedMs / render.current;
    return Math.round((perFrameMs * (render.total - render.current)) / 1000);
  })();

  const barBg = isError ? T.red : isDone ? T.accent : T.accent;

  return (
    <div
      style={{
        padding: "10px 32px 12px",
        borderTop: `1px solid ${T.border}`,
        background: T.surface,
      }}
    >
      {/* top row: icon + phase text + frame count + right-side button group */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          fontSize: 13,
          color: T.text,
        }}
      >
        <span style={{ fontSize: 15 }}>{isError ? "⚠️" : isDone ? "✓" : "🎬"}</span>
        <span style={{ fontWeight: 600 }}>{isDone ? t("rbReady") : isError ? t("rbFailed") : `${phaseText}…`}</span>
        {isBusy && render.total > 0 && (
          <span style={{ color: T.textSecondary, fontFamily: T.fontMono, fontSize: 12 }}>
            {t("rbFrames", { cur: render.current, total: render.total })}
            {remainSec !== null && remainSec > 0 && t("rbRemain", { s: remainSec })}
          </span>
        )}
        {isDone && render.mp4Url && (
          <span style={{ color: T.textSecondary, fontFamily: T.fontMono, fontSize: 12 }}>
            {t("rbElapsed", {
              s: (render.elapsedMs / 1000).toFixed(1),
              file: render.mp4Path?.split(/[\\/]/).pop() ?? "",
            })}
          </span>
        )}
        {isError && render.error && (
          <span style={{ color: T.red, fontFamily: T.fontMono, fontSize: 12, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {render.error.slice(0, 200)}
          </span>
        )}
        <div style={{ flex: 1 }} />
        {isDone && (
          <>
            <button onClick={onOpen} style={btnPrimaryStyle(T)}>
              {t("rbOpen")}
            </button>
            {canShowInFolder && (
              <button onClick={onShowInFolder} style={btnSecondaryStyle(T)}>
                {t("rbShowInFolder")}
              </button>
            )}
          </>
        )}
        <button onClick={onClose} style={btnGhostStyle(T)}>
          {isDone || isError ? t("rbClose") : t("rbCancel")}
        </button>
      </div>
      {/* progress bar: ultra-thin 3px, Apple-style, animated rounded corners */}
      <div
        style={{
          marginTop: 8,
          height: 3,
          background: T.border,
          borderRadius: 2,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            width: `${Math.round(pct * 100)}%`,
            height: "100%",
            background: barBg,
            borderRadius: 2,
            transition: "width 180ms ease-out",
          }}
        />
      </div>
    </div>
  );
}

export function Step5EditorPage({ initData, onBack }: Step5EditorPageProps) {
  const T = useTheme();
  const t = useT();
  const [grid, setGrid] = useState<GridScore | null>(null);
  const [selectedCell, setSelectedCell] = useState<CellSelection | null>(null);
  const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);
  const [wavUrl, setWavUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  /** Preview playback progress (float beats, -1 = not playing). The cursor moves horizontally with this value. */
  const [currentBeat, setCurrentBeat] = useState<number>(-1);
  /** Ref to the audio element: the rAF loop reads its currentTime directly (smoother than onTimeUpdate's ~10Hz). */
  const audioRef = useRef<HTMLAudioElement | null>(null);
  /** Current rAF handle; started/stopped on play/pause. */
  const rafIdRef = useRef<number>(0);
  /** Ref to the latest grid value: read inside the rAF tick closure to avoid capturing a stale value. */
  const gridRef = useRef<GridScore | null>(null);
  // Preview race protection: increment a token on each new synth request
  const synthTokenRef = useRef(0);

  // Step 6: video render state
  const [render, setRender] = useState<RenderProgress | null>(null);
  /** Fn to cancel polling (called on unmount / completion, stops setTimeout). */
  const renderStopRef = useRef<(() => void) | null>(null);
  // Prevent setState after unmount
  useEffect(
    () => () => {
      if (renderStopRef.current) renderStopRef.current();
    },
    [],
  );

  // Sync the latest grid to the ref (the rAF tick reads the ref to get the latest bpm)
  useEffect(() => {
    gridRef.current = grid;
  }, [grid]);

  // Stop rAF on unmount (prevent leak)
  useEffect(
    () => () => {
      cancelAnimationFrame(rafIdRef.current);
    },
    [],
  );

  // rAF loop: 60Hz read audio.currentTime → compute beat → update cursor state (HTMLAudio's
  // onTimeUpdate is only ~10Hz in browsers and not smooth enough; a dedicated rAF is needed for fluidity)
  const tickRaf = () => {
    const a = audioRef.current;
    const g = gridRef.current;
    if (!a || !g || a.paused || a.ended) {
      rafIdRef.current = 0;
      return;
    }
    setCurrentBeat((a.currentTime * g.bpm) / 60);
    rafIdRef.current = requestAnimationFrame(tickRaf);
  };

  const handleAudioPlay = () => {
    cancelAnimationFrame(rafIdRef.current);
    rafIdRef.current = requestAnimationFrame(tickRaf);
  };
  const handleAudioPause = () => {
    cancelAnimationFrame(rafIdRef.current);
    rafIdRef.current = 0;
    // sync the latest position once (rAF may be a frame behind before pausing), so the cursor stops on a visible beat
    const a = audioRef.current;
    const g = gridRef.current;
    if (a && g) setCurrentBeat((a.currentTime * g.bpm) / 60);
  };
  const handleAudioEnded = () => {
    cancelAnimationFrame(rafIdRef.current);
    rafIdRef.current = 0;
    setCurrentBeat(-1);
  };
  const handleAudioSeeked = () => {
    const a = audioRef.current;
    const g = gridRef.current;
    if (a && g) setCurrentBeat((a.currentTime * g.bpm) / 60);
  };

  // Init: convert initData into a GridScore
  useEffect(() => {
    if (!initData) {
      setGrid(null);
      setDirty(false);
      setWavUrl("");
      setStatus("");
      setError("");
      return;
    }
    try {
      const g = notesToGrid({
        notes: initData.notes,
        bpm: initData.bpm,
        name: initData.name,
      });
      setGrid(g);
      setDirty(false);
      setWavUrl("");
      setStatus(
        t("edLoaded", {
          name: initData.name,
          label: initData.sourceLabel,
          bpm: initData.bpm,
          bars: g.bars.length,
        }),
      );
      setError("");
    } catch (e) {
      setError(t("edLoadFail", { msg: (e as Error).message }));
      setGrid(null);
    }
  }, [initData]);

  // useCallback prevents ScoreEditor from getting a new function every frame when currentBeat changes,
  // which would invalidate React.memo(Bar/Line) (props.onSelectCell reference would change each time)
  const handleSelectCell = useCallback((sel: CellSelection, rect: DOMRect) => {
    setSelectedCell(sel);
    setAnchorRect(rect);
  }, []);

  const handleCancelPopover = () => {
    setSelectedCell(null);
    setAnchorRect(null);
  };

  // Apply the popover selection: edit the corresponding grid cell
  const handlePick = (key: number | null) => {
    if (!grid || !selectedCell) return;
    const { barIdx, beatIdx, voice } = selectedCell;
    const newCell = key === null ? emptyCell() : keyToCell(key);

    // immutable update: clone grid → bars[barIdx] → beats[beatIdx] → voice
    const newBars = grid.bars.map((bar, bi) => {
      if (bi !== barIdx) return bar;
      const newBeats = bar.beats.map((beat, bj) => {
        if (bj !== beatIdx) return beat;
        return { ...beat, [voice]: newCell };
      }) as typeof bar.beats;
      return { beats: newBeats };
    });
    setGrid({ ...grid, bars: newBars });
    setDirty(true);
    setStatus(
      key === null
        ? t("edCleared", { bar: barIdx + 1, beat: beatIdx + 1, voice })
        : t("edFilled", { key, bar: barIdx + 1, beat: beatIdx + 1, voice }),
    );
    setError("");
    // close popover
    setSelectedCell(null);
    setAnchorRect(null);
    // old wav invalidated (grid changed)
    setWavUrl("");
  };

  // Step 11 column operations: insert an empty column before/after the selected cell's column, or delete it (whole-score reflow, keeps 4/4)
  const handleInsertColumn = (before: boolean) => {
    if (!grid || !selectedCell) return;
    const idx = toGlobalBeatIdx(selectedCell.barIdx, selectedCell.beatIdx) + (before ? 0 : 1);
    setGrid(insertColumn(grid, idx));
    setDirty(true);
    setWavUrl("");
    setStatus(
      before
        ? t("edInsertedBefore", { bar: selectedCell.barIdx + 1, beat: selectedCell.beatIdx + 1 })
        : t("edInsertedAfter", { bar: selectedCell.barIdx + 1, beat: selectedCell.beatIdx + 1 }),
    );
    setError("");
    setSelectedCell(null);
    setAnchorRect(null);
  };

  // Delete column (popover "Delete col" button): remove one beat at the selected cell's column, then close the popover.
  const handleDeleteColumn = () => {
    if (!grid || !selectedCell) return;
    const idx = toGlobalBeatIdx(selectedCell.barIdx, selectedCell.beatIdx);
    const next = deleteColumn(grid, idx);
    if (next === grid) return; // out-of-range no-op
    setGrid(next);
    setDirty(true);
    setWavUrl("");
    setStatus(t("edDeletedCol", { bar: selectedCell.barIdx + 1, beat: selectedCell.beatIdx + 1 }));
    setError("");
    setSelectedCell(null);
    setAnchorRect(null);
  };

  // Keyboard Delete spam: coalesce the multiple keydowns accumulated within one frame (OS key-repeat can fire
  // >30/s) into a single batched delete — at most one setGrid → one re-render per frame, so per-beat reflow
  // never floods the main thread (the root cause of delete-spam jank).
  // Read latest grid/selection via refs to avoid re-subscribing the window listener on every grid change.
  const selectedCellRef = useRef(selectedCell);
  useEffect(() => {
    selectedCellRef.current = selectedCell;
  }, [selectedCell]);
  const pendingDelRef = useRef(0); // columns queued for deletion this frame
  const delRafRef = useRef(0); // scheduled rAF id (0 = none)

  const flushDeletes = () => {
    delRafRef.current = 0;
    const count = pendingDelRef.current;
    pendingDelRef.current = 0;
    const g = gridRef.current;
    const sel = selectedCellRef.current;
    if (count <= 0 || !g || !sel) return;
    const idx = toGlobalBeatIdx(sel.barIdx, sel.beatIdx);
    const next = deleteColumns(g, idx, count);
    if (next === g) return; // out of range / nothing to delete
    setGrid(next);
    setDirty(true);
    setWavUrl("");
    setError("");
    setStatus(t("edDeletedCol", { bar: sel.barIdx + 1, beat: sel.beatIdx + 1 }));
    // Keep the cursor at the same global beat (columns shifted left → it now lands on the former next column),
    // so holding Delete keeps eating forward; clamp to the end so it never goes out of range.
    const totalBeats = next.bars.length * 4;
    const clamped = Math.max(0, Math.min(idx, totalBeats - 1));
    setSelectedCell({
      barIdx: Math.floor(clamped / 4),
      beatIdx: clamped % 4,
      voice: sel.voice,
    });
  };

  // window keydown: Delete/Backspace queues one deletion and schedules a rAF; Escape closes the popover.
  // Only acts while a cell is selected; ignored when an input is focused (BPM / name fields need normal editing).
  // Subscribe once; read refs for latest state.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!selectedCellRef.current || !gridRef.current) return;
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || el?.isContentEditable) return;
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        pendingDelRef.current += 1;
        if (!delRafRef.current) delRafRef.current = requestAnimationFrame(flushDeletes);
      } else if (e.key === "Escape") {
        handleCancelPopover();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (delRafRef.current) cancelAnimationFrame(delRafRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The key the currently selected cell already has (for popover highlighting)
  const currentKey: number | null = (() => {
    if (!grid || !selectedCell) return null;
    const cell = grid.bars[selectedCell.barIdx]?.beats[selectedCell.beatIdx]?.[selectedCell.voice];
    if (!cell || cell.degree === null) return null;
    try {
      return cellToKey(cell);
    } catch {
      return null;
    }
  })();

  const handlePlay = async () => {
    if (!grid) return;
    setBusy(true);
    setError("");
    setStatus(t("edSynthing"));
    const myToken = ++synthTokenRef.current;
    try {
      const notes = gridToNotes(grid);
      if (notes.length === 0) {
        if (synthTokenRef.current !== myToken) return;
        setError(t("edEmptyNothing"));
        setBusy(false);
        return;
      }
      // suffix "edit" distinguishes this from Step 3's v1/keep/drop saved files
      const r = await synthNotes(grid.name, grid.bpm, notes, "edit");
      if (synthTokenRef.current !== myToken) return;
      const url = absoluteUrl(r.wavUrl) + `?t=${Date.now()}`;
      setWavUrl(url);
      setStatus(t("edSynthDone", { n: notes.length, s: (r.audioSec ?? 0).toFixed(1) }));
      // new wav resets the cursor (the old wav's playback position is invalid)
      setCurrentBeat(-1);
    } catch (e) {
      if (synthTokenRef.current !== myToken) return;
      setError(t("edSynthFail", { msg: (e as Error).message }));
    } finally {
      if (synthTokenRef.current === myToken) setBusy(false);
    }
  };

  const handleExportTxt = () => {
    if (!grid) return;
    const txt = serializeGrid(grid);
    const blob = new Blob([txt], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${grid.name}.edited.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  // Step 13: export the "edited numbered-score tall image" (reuses the Step 12.4 dot-grid renderer).
  // ⚠️ grid.bpm is the **grid-quantization bpm** (columns songs = column rate, 1 16th note per cell); the tall image needs the **music bpm**
  // to quantize by music beats into bars matching the version page (otherwise 4× the bars, collapsing into chords). Convert via the grid.bpm-to-initial ratio,
  // to handle the case where the user dragged the BPM slider and changed grid.bpm.
  const handleExportScorePng = async () => {
    if (!grid) return;
    try {
      const notes = gridToNotes(grid);
      if (notes.length === 0) {
        setError(t("edExportEmpty"));
        return;
      }
      const musicBpm =
        initData && initData.bpm > 0 ? (grid.bpm * initData.musicBpm) / initData.bpm : grid.bpm;
      const blob = await scoreGridToPngBlob(buildScoreGrid(notes, musicBpm), {
        title: grid.name,
        subtitle: `BPM ${Math.round(musicBpm * 100) / 100}`,
        watermark: "满满", // exported PNG watermark = author signature (data, does not follow the locale toggle)
      });
      downloadBlob(blob, `${grid.name}.edited.png`);
    } catch (e) {
      setError(t("exportImgFail", { msg: (e as Error).message }));
    }
  };

  // Step 6: export mp4. Requires that Preview was clicked first → wavUrl exists → _slot.edit.wav exists
  const handleRenderMp4 = async () => {
    if (!grid || !wavUrl) return;
    setError("");
    // stop the old poll (if the banner is still open and the user clicks again)
    if (renderStopRef.current) {
      renderStopRef.current();
      renderStopRef.current = null;
    }
    setRender({
      phase: "starting",
      current: 0,
      total: 0,
      mp4Url: null,
      mp4Path: null,
      error: null,
      elapsedMs: 0,
    });
    try {
      const scoreTxt = serializeGrid(grid);
      const { jobId } = await renderMp4(grid.name, scoreTxt, "_slot.edit.wav");
      const stop = pollRenderProgress(
        jobId,
        (p) => setRender(p),
        (p) => {
          setRender(p);
          renderStopRef.current = null;
        },
      );
      renderStopRef.current = stop;
    } catch (e) {
      setRender({
        phase: "error",
        current: 0,
        total: 0,
        mp4Url: null,
        mp4Path: null,
        error: (e as Error).message,
        elapsedMs: 0,
      });
    }
  };

  const handleCloseRenderBanner = () => {
    if (renderStopRef.current) {
      renderStopRef.current();
      renderStopRef.current = null;
    }
    setRender(null);
  };

  const handleOpenMp4 = async () => {
    if (!render?.mp4Path) return;
    const err = await openFile(render.mp4Path);
    if (err) setError(t("edOpenFail", { msg: err }));
  };
  const handleShowMp4InFolder = async () => {
    if (!render?.mp4Path) return;
    await showInFolder(render.mp4Path);
  };

  // Step 5.10: BPM editing. No upper limit (only rejects non-numbers / ≤0); on change, immediately update
  // grid, mark dirty + clear the old wav (tempo changed, needs re-preview).
  // Note grid.bpm is the "grid-quantization bpm / column rate" (columns songs = musicBpm×4), so a song at
  // music 120 already has a column rate of 480 — the old 400 cap blocked valid input, hence removed.
  // A local string state mirrors the intermediate state: allows invalid values during the user's
  // "click → clear → type new number" process (empty / "1"); syncs to grid only when valid; on blur,
  // rolls the display back to grid.bpm.
  const [bpmInput, setBpmInput] = useState<string>("");
  useEffect(() => {
    if (grid) setBpmInput(String(grid.bpm));
  }, [grid?.bpm]);

  const handleBpmInput = (val: string) => {
    setBpmInput(val);
    const n = parseInt(val, 10);
    if (!grid) return;
    if (Number.isFinite(n) && n >= 1 && n !== grid.bpm) {
      setGrid({ ...grid, bpm: n });
      setDirty(true);
      setWavUrl(""); // old wav invalidated (BPM changed)
      setStatus(t("edBpmChanged", { n }));
    }
  };

  const handleBpmBlur = () => {
    // on blur, if the displayed value is invalid (empty / out of range), roll back to grid.bpm
    if (grid) setBpmInput(String(grid.bpm));
  };

  const handleReset = () => {
    if (!initData) return;
    try {
      const g = notesToGrid({
        notes: initData.notes,
        bpm: initData.bpm,
        name: initData.name,
      });
      setGrid(g);
      setDirty(false);
      setWavUrl("");
      setSelectedCell(null);
      setAnchorRect(null);
      setStatus(t("edReset", { label: initData.sourceLabel }));
      setError("");
    } catch (e) {
      setError(t("edResetFail", { msg: (e as Error).message }));
    }
  };

  if (!initData) {
    return (
      <div
        style={{
          padding: 40,
          color: T.textSecondary,
          fontFamily: T.font,
          fontSize: 14,
          lineHeight: 1.6,
        }}
      >
        {t("edEmptyPre")}
        <b>{t("verV2Keep")}</b>
        {t("edEmptyMid")}
        <b>{t("verV2Drop")}</b>
        {t("edEmptyPost")}
        <div style={{ marginTop: 16 }}>
          <button onClick={onBack} style={btnSecondaryStyle(T)}>
            {t("edBack")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        // Grid 3-row layout: auto top bar / 1fr main area (fills + own scroll) / auto bottom bar
        // More robust than flex+sticky: 1fr strictly fits, never stretched by content, and doesn't need sticky at all
        height: "100%",
        display: "grid",
        gridTemplateRows: "auto 1fr auto",
        overflow: "hidden",
        background: T.bg,
        fontFamily: T.font,
        color: T.text,
      }}
    >
      {/* row 1: top bar (toolbar + audio) — grid auto row, doesn't scroll → always on top */}
      <div
        style={{
          zIndex: 50,
          background: T.navBg,
          backdropFilter: "saturate(180%) blur(20px)",
          WebkitBackdropFilter: "saturate(180%) blur(20px)",
          borderBottom: `1px solid ${T.border}`,
        }}
      >
      {/* toolbar row */}
      <div
        style={{
          padding: "12px 32px",
          display: "flex",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <button onClick={onBack} style={btnGhostStyle(T)}>
          {t("edBack")}
        </button>
        <div style={{ display: "flex", flexDirection: "column", lineHeight: 1.3 }}>
          <span style={{ fontSize: 15, fontWeight: 600 }}>
            {initData.name}
            {dirty && <span style={{ color: T.orange, marginLeft: 6 }}>●</span>}
          </span>
          <span style={{ fontSize: 11, color: T.textTertiary, display: "flex", alignItems: "center", gap: 4 }}>
            {t("edSourcePrefix", { label: initData.sourceLabel })}
            <input
              type="number"
              min={1}
              step={1}
              value={bpmInput}
              onChange={(e) => handleBpmInput(e.target.value)}
              onBlur={handleBpmBlur}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              }}
              disabled={!grid}
              title={t("edBpmInputTitle")}
              style={{
                width: 56,
                padding: "1px 4px",
                fontSize: 11,
                background: T.surfaceAlt,
                color: T.text,
                border: `1px solid ${T.border}`,
                borderRadius: 4,
                fontFamily: T.fontMono,
                textAlign: "center",
                outline: "none",
              }}
            />
            {t("edBarsSuffix", { n: grid?.bars.length ?? 0 })}
          </span>
        </div>
        <div style={{ flex: 1 }} />
        <button onClick={handlePlay} disabled={busy || !grid} style={btnPrimaryStyle(T, busy || !grid)}>
          {busy ? t("edSynthingBtn") : t("edListenBtn")}
        </button>
        <button onClick={handleExportTxt} disabled={!grid} style={btnSecondaryStyle(T, !grid)}>
          {t("edExportTxt")}
        </button>
        <button onClick={handleExportScorePng} disabled={!grid} style={btnSecondaryStyle(T, !grid)}>
          {t("edExportScoreImg")}
        </button>
        <button
          onClick={handleRenderMp4}
          disabled={!wavUrl || render?.phase === "starting" || render?.phase === "bundling" || render?.phase === "rendering" || render?.phase === "encoding"}
          style={btnPrimaryStyle(T, !wavUrl)}
          title={!wavUrl ? t("edMp4TitleDisabled") : t("edMp4TitleEnabled")}
        >
          {t("edExportMp4")}
        </button>
        <button onClick={handleReset} disabled={!dirty} style={btnGhostStyle(T, !dirty)}>
          {t("edResetBtn")}
        </button>
      </div>

      {/* audio (appears after preview) + rAF 60Hz cursor sync (onPlay starts rAF / onPause stops it)
          pause doesn't reset to zero, so the user can see where it stopped and edit nearby cells easily */}
      {wavUrl && (
        <div style={{ padding: "8px 32px" }}>
          <audio
            ref={audioRef}
            key={wavUrl}
            src={wavUrl}
            controls
            onPlay={handleAudioPlay}
            onPause={handleAudioPause}
            onEnded={handleAudioEnded}
            onSeeked={handleAudioSeeked}
            style={{ width: "100%", height: 34 }}
          />
        </div>
      )}
      {/* Step 6: render banner — Apple-style thin bar, at the bottom of the top bar, above the main area */}
      {render && (
        <RenderBanner
          T={T}
          render={render}
          onClose={handleCloseRenderBanner}
          onOpen={handleOpenMp4}
          onShowInFolder={handleShowMp4InFolder}
          canShowInFolder={isElectron}
        />
      )}
      </div>{/* /row 1 top bar */}

      {/* row 2: main area 1fr — strictly fits the grid's remaining height, inner overflow:auto manages its own scroll */}
      <div style={{ overflow: "auto", background: T.bg, minHeight: 0 }}>
        {grid ? (
          <ScoreEditor
            grid={grid}
            currentBeat={currentBeat}
            editable
            selectedCell={selectedCell}
            onSelectCell={handleSelectCell}
          />
        ) : (
          <div style={{ padding: 32, color: T.textSecondary }}>{t("edLoading")}</div>
        )}
      </div>

      {/* popover */}
      {selectedCell && anchorRect && (
        <SkyKeypadPopover
          anchorRect={anchorRect}
          currentKey={currentKey}
          onPick={handlePick}
          onCancel={handleCancelPopover}
          onInsertBefore={() => handleInsertColumn(true)}
          onInsertAfter={() => handleInsertColumn(false)}
          onDeleteColumn={handleDeleteColumn}
        />
      )}

      <div style={{ padding: "0 32px 16px" }}>
        <StatusBar status={status} error={error} />
      </div>
    </div>
  );
}
