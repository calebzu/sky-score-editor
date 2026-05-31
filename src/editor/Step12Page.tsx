import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type ChangeEvent,
} from "react";
import { sky2keys, synthNotes, absoluteUrl, type Sky2KeysResult } from "./api";
import { buildKeyboardSvg } from "./buildKeyboardSvg";
import { buildScoreV1 } from "./buildScoreV1";
import { simplifyForThreeFinger } from "./simplifyForThreeFinger";
import { optimizeThreeKey } from "./optimizeThreeKey";
import { buildScoreGrid } from "./buildScoreText";
import { scoreGridToPngBlob, svgToPngBlob, downloadBlob } from "./pngExport";
import { LibraryDrawer } from "./LibraryDrawer";
import {
  useTheme,
  useThemeMode,
  Card,
  CardHeader,
  StatusBar,
  btnPrimaryStyle,
  btnSecondaryStyle,
  btnGhostStyle,
  segmentStyle,
} from "./appleTheme";
import { useT, type MsgKey } from "./i18n";
import type { Step5InitData } from "./Step5EditorPage";

/** Merged Steps 1+2: paste Sky JSON once, automatically produce a keyboard map + 3 score versions + 3 piano wavs.
 *  Layout: input on the left / output on the right. Output area has 4 flat tabs (keyboard map / v1 / v2-keep / v2-drop).
 *  Pipeline: debounce 300ms → sky2keys (backend) → simplify×2 + buildScoreV1×3 (front-end pure functions)
 *        → synthNotes serial×3 (backend, mutually exclusive)
 *  All setStates triggered by stale input are skipped via inputTokenRef stale-check, avoiding races. */

// 4 score versions (v3 = three-key optimized: chords land only on the strong beats 1 & 5 of each 8-slot block, with the two anchors consistent within the block)
// label now stores an i18n key (labelKey), resolved via t() at render time so it follows the zh/en toggle.
type ScoreVersion = "v1" | "v2-keep" | "v2-drop" | "v3";
const VERSIONS: { kind: ScoreVersion; labelKey: MsgKey; suffix: string; wavSuffix: string }[] = [
  { kind: "v1", labelKey: "verV1", suffix: "score-v1", wavSuffix: "v1" },
  { kind: "v2-keep", labelKey: "verV2Keep", suffix: "score-v2-keep", wavSuffix: "v2-keep" },
  { kind: "v2-drop", labelKey: "verV2Drop", suffix: "score-v2-drop", wavSuffix: "v2-drop" },
  { kind: "v3", labelKey: "verV3", suffix: "score-v3", wavSuffix: "v3" },
];

// Output tabs: keyboard map + 4 score versions (5 total)
type OutTab = "grid" | ScoreVersion;
const OUT_TABS: { kind: OutTab; labelKey: MsgKey }[] = [
  { kind: "grid", labelKey: "tabGrid" },
  { kind: "v1", labelKey: "verV1" },
  { kind: "v2-keep", labelKey: "verV2Keep" },
  { kind: "v2-drop", labelKey: "verV2Drop" },
  { kind: "v3", labelKey: "verV3" },
];

type NotesByVer = Record<ScoreVersion, { t_ms: number; key: number }[]>;
type ScoresByVer = Record<ScoreVersion, string>;
type WavsByVer = Record<ScoreVersion, string>;

const EMPTY_NOTES: NotesByVer = { v1: [], "v2-keep": [], "v2-drop": [], v3: [] };
const EMPTY_SCORES: ScoresByVer = { v1: "", "v2-keep": "", "v2-drop": "", v3: "" };
const EMPTY_WAVS: WavsByVer = { v1: "", "v2-keep": "", "v2-drop": "", v3: "" };

const COLS_PER_LINE = 12; // columns per score segment (the merged page drops the slider to stay simple)
const DEBOUNCE_MS = 300;

interface Step12PageProps {
  /** Fired when the user clicks "Edit this version" on the v2-keep / v2-drop tab, jumping to the Sky editor tab. */
  onEditVersion?: (data: Step5InitData) => void;
}

export function Step12Page({ onEditVersion }: Step12PageProps = {}) {
  const T = useTheme();
  const t = useT();
  const { mode } = useThemeMode();
  // input + debounce
  const [inputText, setInputText] = useState("");
  const [debouncedInput, setDebouncedInput] = useState("");
  // sky2keys result (drives the keyboard map)
  const [result, setResult] = useState<Sky2KeysResult | null>(null);
  // 3 score versions + 3 versions of notes (for wav synthesis + diagnostic badge) + 3 wav URLs
  const [scores, setScores] = useState<ScoresByVer>(EMPTY_SCORES);
  const [notes, setNotes] = useState<NotesByVer>(EMPTY_NOTES);
  const [wavUrls, setWavUrls] = useState<WavsByVer>(EMPTY_WAVS);
  // output tab
  const [outTab, setOutTab] = useState<OutTab>("grid");
  // UI state
  const [phase, setPhase] = useState<"idle" | "parsing" | "synthing" | "done" | "error">("idle");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [focused, setFocused] = useState(false);
  const [copied, setCopied] = useState(false);
  // Step 7: library drawer
  const [libraryOpen, setLibraryOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const inputTokenRef = useRef(0);

  // Step 7: Ctrl/Cmd+K global shortcut to open the drawer
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        setLibraryOpen((v) => !v);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const isGridTab = outTab === "grid";
  const isScoreTab = !isGridTab;
  const scoreVersion = isScoreTab ? (outTab as ScoreVersion) : null;
  const currentVersion = scoreVersion ? VERSIONS.find((v) => v.kind === scoreVersion)! : null;
  const hasResult = result !== null;
  const hasScore = scoreVersion ? Boolean(scores[scoreVersion]) : false;

  // ---- debounce ----
  useEffect(() => {
    const t = setTimeout(() => setDebouncedInput(inputText), DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [inputText]);

  // ---- main pipeline ----
  useEffect(() => {
    if (!debouncedInput.trim()) {
      setResult(null);
      setScores(EMPTY_SCORES);
      setNotes(EMPTY_NOTES);
      setWavUrls(EMPTY_WAVS);
      setPhase("idle");
      setStatus("");
      setError("");
      return;
    }
    const myToken = ++inputTokenRef.current;
    (async () => {
      setPhase("parsing");
      setError("");
      setStatus(t("s12Parsing"));
      setWavUrls(EMPTY_WAVS);
      try {
        // 1. sky2keys
        const r = await sky2keys(debouncedInput);
        if (inputTokenRef.current !== myToken) return;
        setResult(r);

        // 2. simplify + buildScoreV1
        const notesRaw: { t_ms: number; key: number }[] = (() => {
          try {
            return JSON.parse(r.jsonText).notes || [];
          } catch {
            throw new Error(t("s12ParseJsonFail"));
          }
        })();
        const notesKeep = simplifyForThreeFinger(notesRaw, { twoKeyMode: "keep" });
        const notesDrop = simplifyForThreeFinger(notesRaw, { twoKeyMode: "drop" });
        // v3 chord simplification: **starts from v2-keep** (two keys kept, harmony already meets the COMMON_PAIRS standard).
        // Quantization must use the **music bpm** — for the columns variant r.bpm is the column rate (cpb=4, see sky2score.mjs),
        // so ÷4 gives the music bpm; the songNotes/notes variants are already music bpm.
        const musicBpm = r.source === "columns" ? r.bpm / 4 : r.bpm;
        const notesV3 = optimizeThreeKey(notesKeep, musicBpm);
        const baseInput = { name: r.name, bpm: r.bpm };
        const nextNotes: NotesByVer = {
          v1: notesRaw,
          "v2-keep": notesKeep,
          "v2-drop": notesDrop,
          v3: notesV3,
        };
        const nextScores: ScoresByVer = {
          v1: buildScoreV1({ ...baseInput, notes: notesRaw }, { colsPerLine: COLS_PER_LINE }),
          "v2-keep": buildScoreV1({ ...baseInput, notes: notesKeep }, { colsPerLine: COLS_PER_LINE }),
          "v2-drop": buildScoreV1({ ...baseInput, notes: notesDrop }, { colsPerLine: COLS_PER_LINE }),
          v3: buildScoreV1({ name: r.name, bpm: musicBpm, notes: notesV3 }, { colsPerLine: COLS_PER_LINE }),
        };
        if (inputTokenRef.current !== myToken) return;
        setNotes(nextNotes);
        setScores(nextScores);

        // 3. synthesize 3 wavs serially
        setPhase("synthing");
        const fmtPct = (a: number, b: number) =>
          b === 0 ? "0%" : `${(((b - a) / b) * 100).toFixed(1)}%`;
        setStatus(
          t("s12StatusSynthing", {
            name: r.name,
            bpm: r.bpm,
            events: r.eventCount,
            keep: fmtPct(notesKeep.length, notesRaw.length),
            drop: fmtPct(notesDrop.length, notesRaw.length),
          }),
        );
        const nextUrls: WavsByVer = { v1: "", "v2-keep": "", "v2-drop": "", v3: "" };
        for (const v of VERSIONS) {
          if (inputTokenRef.current !== myToken) return;
          const ns = nextNotes[v.kind];
          if (ns.length === 0) continue;
          setStatus(t("s12SynthingVer", { label: t(v.labelKey), n: ns.length }));
          const wr = await synthNotes(r.name, r.bpm, ns, v.wavSuffix);
          if (inputTokenRef.current !== myToken) return;
          nextUrls[v.kind] = absoluteUrl(wr.wavUrl) + `?t=${Date.now()}`;
          setWavUrls({ ...nextUrls });
        }
        if (inputTokenRef.current !== myToken) return;
        setPhase("done");
        setStatus(
          t("s12StatusDone", {
            name: r.name,
            bpm: r.bpm,
            events: r.eventCount,
            keep: fmtPct(notesKeep.length, notesRaw.length),
            drop: fmtPct(notesDrop.length, notesRaw.length),
          }),
        );
      } catch (e) {
        if (inputTokenRef.current !== myToken) return;
        setError((e as Error).message);
        setPhase("error");
        setStatus("");
      }
    })();
  }, [debouncedInput]);

  // ---- file loading ----
  const loadTextFromFile = (file: File) => {
    if (file.size > 5 * 1024 * 1024) {
      setError(t("s12FileTooLarge", { name: file.name }));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setInputText(String(reader.result || ""));
      setError("");
      setStatus(t("s12FileRead", { name: file.name, kb: (file.size / 1024).toFixed(1) }));
    };
    reader.onerror = () => setError(t("s12FileReadFail", { name: file.name }));
    reader.readAsText(file, "utf-8");
  };

  const handleFilePick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) loadTextFromFile(file);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) loadTextFromFile(file);
  };

  const handleClear = () => {
    setInputText("");
    setCopied(false);
  };

  // ---- current tab's "text" (for copy / download) ----
  const currentText: string = (() => {
    if (isGridTab) return result ? buildKeyboardSvg(result, T) : "";
    if (scoreVersion) return scores[scoreVersion];
    return "";
  })();

  const hasOut = isGridTab ? hasResult : hasScore;

  // ---- copy / download ----
  const handleCopy = async () => {
    if (!currentText) return;
    try {
      await navigator.clipboard.writeText(currentText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setError(t("s12CopyFail"));
    }
  };

  // ---- export tall PNG (replaces txt/wav download; keyboard score SVG→PNG / numbered score text→PNG) ----
  // music bpm: for the columns variant r.bpm is the column rate; ÷4 gives the music bpm (same source as v3 quantization).
  const musicBpm = result ? (result.source === "columns" ? result.bpm / 4 : result.bpm) : 0;

  /** A version's notes → slot-granular grid score → tall PNG Blob (pure black background, white text + octave dots + four 8-slot blocks per row). */
  const scoreVersionToPng = async (v: ScoreVersion): Promise<Blob> => {
    const label = t(VERSIONS.find((x) => x.kind === v)!.labelKey);
    return scoreGridToPngBlob(buildScoreGrid(notes[v], musicBpm), {
      title: result!.name,
      subtitle: `BPM ${musicBpm}  ·  ${label}`,
      watermark: "满满", // exported PNG watermark = author signature (data, does not follow the locale toggle)
    });
  };

  const handleDownloadPng = async () => {
    if (!result) return;
    try {
      if (isGridTab) {
        // keyboard-score tall image: pass maxHeightPx to auto-tile into multiple columns, avoiding the canvas size limit on long songs
        const svg = buildKeyboardSvg(result, T, { maxHeightPx: 10000 });
        downloadBlob(await svgToPngBlob(svg), `${result.name}-${t("fnKeyboard")}.png`);
      } else if (scoreVersion && notes[scoreVersion].length > 0) {
        downloadBlob(await scoreVersionToPng(scoreVersion), `${result.name}-${currentVersion!.wavSuffix}.png`);
      }
    } catch (e) {
      setError(t("exportImgFail", { msg: (e as Error).message }));
    }
  };

  const handleDownloadAllScorePng = async () => {
    if (!result) return;
    try {
      for (const v of VERSIONS) {
        if (notes[v.kind].length === 0) continue;
        downloadBlob(await scoreVersionToPng(v.kind), `${result.name}-${v.wavSuffix}.png`);
      }
    } catch (e) {
      setError(t("exportImgFail", { msg: (e as Error).message }));
    }
  };

  // ---- render ----
  return (
    <div
      style={{
        padding: "32px 40px",
        display: "flex",
        flexDirection: "column",
        gap: 24,
        color: T.text,
        fontFamily: T.font,
        background: T.bg,
        minHeight: "100%",
      }}
    >
      {/* title (slimmed down in dark mode: hide the sub-description, per the product decision "dark mode is more minimal") */}
      <div>
        <h2 style={{ margin: 0, fontSize: 28, fontWeight: 600, letterSpacing: "-0.02em" }}>
          {t("s12Title")}
        </h2>
        {mode !== "dark" && (
          <div style={{ marginTop: 6, fontSize: 14, color: T.textSecondary, lineHeight: 1.5 }}>
            {t("s12DescPre")}
            <b>{t("s12DescBold")}</b>
            {t("s12DescPost")}
          </div>
        )}
      </div>

      {/* two columns: input on the left / output on the right */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24, minHeight: 560 }}>
        {/* ===== left: input ===== */}
        <Card>
          <CardHeader
            title={t("s12InputTitle")}
            right={
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <span style={{ fontSize: 12, color: T.textTertiary }}>
                  {inputText.length > 0 ? `${(inputText.length / 1024).toFixed(1)} KB` : ""}
                </span>
                <button
                  onClick={() => setLibraryOpen(true)}
                  style={btnSecondaryStyle(T)}
                  title={t("s12LibraryBtnTitle")}
                >
                  {t("s12LibraryBtn")}
                </button>
                <label style={btnSecondaryStyle(T)}>
                  {t("s12PickFile")}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,.txt"
                    onChange={handleFilePick}
                    style={{ display: "none" }}
                  />
                </label>
                {(inputText || result) && (
                  <button onClick={handleClear} style={btnGhostStyle(T)}>
                    {t("s12Clear")}
                  </button>
                )}
              </div>
            }
          />
          <textarea
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onDrop={handleDrop}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder={t("s12Placeholder")}
            spellCheck={false}
            style={{
              flex: 1,
              minHeight: 460,
              background: dragOver ? T.blueSoft : T.surfaceAlt,
              color: T.text,
              border: `1px ${dragOver ? "dashed" : "solid"} ${dragOver ? T.accent : focused ? T.accent : T.border}`,
              borderRadius: T.radius,
              padding: 14,
              fontFamily: T.fontMono,
              fontSize: 12.5,
              lineHeight: 1.5,
              resize: "vertical",
              outline: "none",
              transition: "border-color 120ms ease, background 120ms ease",
              boxShadow: focused ? `0 0 0 3px ${T.accent}1a` : "none",
            }}
          />
          {/* phase indicator */}
          <div
            style={{
              fontSize: 12,
              color:
                phase === "error"
                  ? T.red
                  : phase === "done"
                    ? T.accent
                    : phase === "idle"
                      ? T.textTertiary
                      : T.orange,
              fontFamily: T.fontMono,
            }}
          >
            {phase === "idle" && t("s12PhaseIdle")}
            {phase === "parsing" && t("s12PhaseParsing")}
            {phase === "synthing" && t("s12PhaseSynthing")}
            {phase === "done" && t("s12PhaseDone")}
            {phase === "error" && t("s12PhaseError")}
          </div>
        </Card>

        {/* ===== right: output (4 flat tabs) ===== */}
        <Card>
          <CardHeader
            title={t("s12OutputTitle")}
            right={
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <button onClick={handleCopy} disabled={!hasOut} style={btnGhostStyle(T, !hasOut)}>
                  {copied ? t("s12Copied") : t("s12Copy")}
                </button>
                <button
                  onClick={handleDownloadPng}
                  disabled={!hasOut}
                  style={btnSecondaryStyle(T, !hasOut)}
                >
                  {isGridTab ? t("s12DownloadKbImg") : t("s12DownloadScoreImg")}
                </button>
                {isScoreTab && (
                  <button
                    onClick={handleDownloadAllScorePng}
                    disabled={!hasOut}
                    style={btnGhostStyle(T, !hasOut)}
                  >
                    {t("s12DownloadAllImg")}
                  </button>
                )}
                {isScoreTab && scoreVersion !== "v1" && onEditVersion && (
                  <button
                    onClick={() => {
                      if (!result || !scoreVersion) return;
                      onEditVersion({
                        notes: notes[scoreVersion],
                        // grid uses the **column-rate bpm** (result.bpm): so each 16th note gets its own cell and the melody is preserved.
                        // Passing the music bpm would squeeze multiple 16th notes on the same beat into a chord (the 13.5 rollback lesson).
                        // musicBpm is passed separately, used only by "export numbered-score tall image" (the image needs the music bpm to match the version page).
                        bpm: result.bpm,
                        musicBpm,
                        name: result.name,
                        sourceLabel: scoreVersion,
                      });
                    }}
                    disabled={!hasOut}
                    style={btnPrimaryStyle(T, !hasOut)}
                    title={t("s12EditBtnTitle")}
                  >
                    {t("s12EditBtn")}
                  </button>
                )}
              </div>
            }
          />
          {/* 4-tab segmented control */}
          <div
            style={{
              display: "inline-flex",
              alignSelf: "flex-start",
              background: T.surfaceAlt,
              padding: 3,
              borderRadius: T.radiusSm,
              border: `1px solid ${T.border}`,
              flexWrap: "wrap",
            }}
          >
            {OUT_TABS.map((tab) => (
              <button
                key={tab.kind}
                onClick={() => setOutTab(tab.kind)}
                disabled={!hasResult}
                style={segmentStyle(T, outTab === tab.kind, !hasResult)}
              >
                {t(tab.labelKey)}
              </button>
            ))}
          </div>
          {/* diagnostic badge (shown only on score tabs) */}
          {isScoreTab && result && hasScore && (
            <div style={{ fontSize: 12, color: T.textTertiary, fontFamily: T.fontMono }}>
              {t("s12BadgeEvents", {
                v1: notes.v1.length,
                keep: notes["v2-keep"].length,
                drop: notes["v2-drop"].length,
                v3: notes.v3.length,
              })}
              {notes.v1.length === notes["v2-keep"].length &&
                notes.v1.length === notes["v2-drop"].length && (
                  <span style={{ color: T.orange, marginLeft: 6 }}>{t("s12BadgeSame")}</span>
                )}
            </div>
          )}
          {/* current version's audio (appears only on score tabs + after synthesis completes) */}
          {isScoreTab && scoreVersion && wavUrls[scoreVersion] && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: "10px 12px",
                background: T.surfaceAlt,
                border: `1px solid ${T.border}`,
                borderRadius: T.radius,
              }}
            >
              <audio
                key={wavUrls[scoreVersion]}
                src={wavUrls[scoreVersion]}
                controls
                style={{ flex: 1, height: 34 }}
              />
              <span style={{ fontSize: 11, color: T.textTertiary, whiteSpace: "nowrap" }}>{t("s12Listen")}</span>
            </div>
          )}
          {/* preview area */}
          {isGridTab ? (
            <div
              style={{
                flex: 1,
                minHeight: 360,
                background: T.surfaceAlt,
                border: `1px solid ${T.border}`,
                borderRadius: T.radius,
                overflow: "auto",
              }}
              dangerouslySetInnerHTML={{ __html: currentText || "" }}
            />
          ) : (
            <pre
              style={{
                flex: 1,
                minHeight: 360,
                margin: 0,
                background: T.surfaceAlt,
                color: T.text,
                border: `1px solid ${T.border}`,
                borderRadius: T.radius,
                padding: 14,
                fontFamily: T.fontMono,
                fontSize: 12.5,
                lineHeight: 1.5,
                overflow: "auto",
                whiteSpace: "pre",
              }}
            >
              {currentText || t("s12ScorePlaceholder")}
            </pre>
          )}
        </Card>
      </div>

      <StatusBar status={status} error={error} />

      {/* Step 7: library drawer (after selecting a song, setInputText auto-triggers the pipeline) */}
      <LibraryDrawer
        open={libraryOpen}
        onClose={() => setLibraryOpen(false)}
        onPick={(jsonText) => {
          setInputText(jsonText);
          setError("");
          setStatus(t("s12LibLoaded"));
        }}
      />
    </div>
  );
}
