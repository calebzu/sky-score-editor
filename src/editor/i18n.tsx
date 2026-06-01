import {
  createContext,
  useContext,
  useMemo,
  useState,
  useEffect,
  type ReactNode,
} from "react";

/** Lightweight hand-rolled i18n — mirrors the ThemeProvider pattern in appleTheme.tsx 1:1.
 *  - `zh` / `en` are two flat dictionaries; their key sets must be identical (enforced via Record<MsgKey,string> on en).
 *  - Dynamic strings use `{placeholder}` tokens, substituted at runtime by `t(key, params)`.
 *  - Components use `const t = useT()` (symmetric with `const T = useTheme()`).
 *  - Defaults to Chinese; localStorage remembers a manual choice (key `sky-editor-locale`).
 *
 *  Scope = GUI text only (including front-end-generated status/error messages). Backend pass-through errors,
 *  exported .txt/.png content, song names, library category names, and Remotion video output are out of scope (see PLAN.md Step 14). */

export type Locale = "zh" | "en";

// ── Chinese dictionary (source of truth; en must have the same keys) ──────────────────────────
const zh = {
  // —— nav / index.tsx ——
  navTitle: "光遇键位",
  tabMain: "键位谱 + 数字谱",
  tabEditor: "光遇编辑器",
  tabEditorDisabledHint: "先在「键位谱+数字谱」选 v2 版本点「编辑此版」",
  themeToDark: "切到暗色",
  themeToLight: "切到浅色",
  themeToDarkAria: "切到暗色主题",
  themeToLightAria: "切到浅色主题",
  localeToggleTitle: "切换到英文",

  // —— score version labels (shared by Step12 VERSIONS/OUT_TABS + Step5 empty state) ——
  verV1: "v1 完整",
  verV2Keep: "v2 简化｜保留 2 键",
  verV2Drop: "v2 简化｜2 键降为 1",
  verV3: "v3 三键位优化",
  tabGrid: "键盘图",

  // —— Step12Page ——
  s12Title: "Sky JSON → 键盘图 + 数字谱",
  s12DescPre: "粘贴 / 拖入 Sky 社区曲谱 JSON 后",
  s12DescBold: "全自动",
  s12DescPost:
    "出：键盘图（光遇 3×5 可视化）+ 数字谱 4 版（v1 完整 / v2 简化保留 2 键 / v2 简化降为 1 / v3 三键位优化）+ 4 版钢琴 wav 审听。光遇物理键 1-15。",
  s12InputTitle: "输入 Sky JSON",
  s12LibraryBtn: "📚 从曲库",
  s12LibraryBtnTitle: "从 Sky1984 曲库选曲（15116 首）· Ctrl+K",
  s12PickFile: "选文件…",
  s12Clear: "清空",
  s12Placeholder:
    "粘贴 Sky JSON 文本，或把 .json / .txt 文件拖到这里…\n" +
    "（粘贴后会自动开跑，无需点按钮）\n\n" +
    '示例：{"name":"...","bpm":120,"songNotes":[{"key":"1Key0","time":0}, ...]}',
  s12PhaseIdle: "● 等待输入",
  s12PhaseParsing: "● 解析 + 数字谱中…",
  s12PhaseSynthing: "● 数字谱已出，wav 合成中…",
  s12PhaseDone: "● 全部完成",
  s12PhaseError: "● 出错（见底部）",
  s12OutputTitle: "输出",
  s12Copy: "复制",
  s12Copied: "✓ 已复制",
  s12DownloadKbImg: "下载键位谱长图",
  s12DownloadScoreImg: "下载数字谱长图",
  s12DownloadAllImg: "下载全部版本长图",
  s12EditBtn: "✏️ 编辑此版",
  s12EditBtnTitle: "把当前版本进编辑器，可改 cell + 试听",
  s12BadgeEvents: "事件数：v1={v1} · keep={keep} · drop={drop} · v3={v3}",
  s12BadgeSame: "⚠ 3 版事件数相同（曲子无 4+ 键且全 2 键协和 → 3 wav 应一致）",
  s12Listen: "试听",
  s12ScorePlaceholder: "(粘贴 JSON 后这里会显示)",
  s12Parsing: "解析 Sky JSON…",
  s12ParseJsonFail: "无法解析 sky2keys 返回的 jsonText",
  s12StatusSynthing:
    "{name} · BPM {bpm} · 原 {events} 事件 · keep -{keep} · drop -{drop} · 合成 wav 中…",
  s12SynthingVer: "合成中 · {label}（{n} 事件）",
  s12StatusDone:
    "{name} · BPM {bpm} · 原 {events} 事件 · keep 削 {keep} · drop 削 {drop} · 全部完成",
  s12FileTooLarge: "文件 {name} 超过 5MB",
  s12FileRead: "已读取 {name} · {kb} KB（即将自动处理）",
  s12FileReadFail: "读取 {name} 失败",
  s12CopyFail: "复制失败：浏览器/Electron 未授权剪贴板",
  s12LibLoaded: "从曲库载入完成，自动处理中…",

  // —— shared ——
  exportImgFail: "导出长图失败：{msg}",
  fnKeyboard: "键位谱", // filename suffix for the keyboard-score image download (follows locale; zh keeps original behavior / en gives ASCII)

  // —— LibraryDrawer ——
  libIndexLoadFail: "索引加载失败：{msg}",
  libSongFetchFail: "曲目获取失败：{msg}",
  libTitle: "Sky1984 曲库",
  libSearchPlaceholder: "搜歌名（如「答案」「Perfect」「ひまわり」）… Esc 关",
  libClose: "✕ 关闭",
  libAll: "全部",
  libLoadingIndex: "载入索引中（首次约 1 秒）…",
  libNoResult: "搜「{q}」无结果",
  libEmpty: "无曲目",
  libShowMore: "显示更多（剩 {n}）",
  libLoadingSong: "载入中…",

  // —— SkyKeypadPopover ——
  keypadAria: "选光遇键",
  keypadTitle: "选光遇键（3×5）",
  keypadCurrent: " · 当前：{k}",
  keypadColumnOps: "整列",
  keypadInsertBefore: "← 插空",
  keypadInsertBeforeTitle: "在此列前插入一空列（加间隔）",
  keypadDeleteCol: "删列",
  keypadDeleteColTitle: "删除此列（减间隔）· 选中列后按 Delete 可连删",
  keypadInsertAfter: "插空 →",
  keypadInsertAfterTitle: "在此列后插入一空列（加间隔）",
  keypadClear: "清空",
  keypadClearTitle: "清空此空（cell 设为 null）",
  keypadCancel: "取消",

  // —— Step5EditorPage: render-phase PHASE_LABEL ——
  phStarting: "准备中",
  phBundling: "打包资源",
  phRendering: "渲染帧",
  phEncoding: "编码视频",
  phDone: "完成",
  phError: "出错",

  // —— Step5EditorPage: RenderBanner ——
  rbReady: "视频已就绪",
  rbFailed: "渲染失败",
  rbFrames: "{cur} / {total} 帧",
  rbRemain: " · 约 {s}s",
  rbElapsed: "耗时 {s}s · {file}",
  rbOpen: "📂 打开",
  rbShowInFolder: "📁 在文件夹中显示",
  rbClose: "关闭",
  rbCancel: "取消",

  // —— Step5EditorPage: editor body ——
  edBack: "← 返回",
  edLoaded: "已载入 {name} · {label} · BPM {bpm} · {bars} 小节 · 点 cell 即可编辑",
  edLoadFail: "载入失败：{msg}",
  edCleared: "已清空 bar {bar} beat {beat} {voice}",
  edFilled: "已填 key {key} 到 bar {bar} beat {beat} {voice}",
  edInsertedBefore: "已在第 {bar} 小节第 {beat} 拍前插入空列",
  edInsertedAfter: "已在第 {bar} 小节第 {beat} 拍后插入空列",
  edDeletedCol: "已删除第 {bar} 小节第 {beat} 拍所在列",
  edSynthing: "合成 wav 中…",
  edEmptyNothing: "谱面是空的，没东西可合成",
  edSynthDone: "合成完成 · {n} 事件 · {s}s",
  edSynthFail: "合成失败: {msg}",
  edExportEmpty: "谱面为空，无法导出长图",
  edOpenFail: "打开失败：{msg}",
  edBpmChanged: "BPM 已改为 {n}（重新点试听听新拍速）",
  edReset: "已重置回原始 {label}",
  edResetFail: "重置失败：{msg}",
  edEmptyPre: "请先在「键位谱 + 数字谱」tab 粘贴 Sky JSON，切到 ",
  edEmptyMid: " 或 ",
  edEmptyPost: "，点「编辑此版」进入。",
  edSourcePrefix: "源：{label} · BPM",
  edBarsSuffix: " · {n} 小节",
  edBpmInputTitle: "可改 ≥1，无上限；改后旧 wav 失效，需重点试听",
  edListenBtn: "🎵 试听",
  edSynthingBtn: "合成中…",
  edExportTxt: "导出 .txt",
  edExportScoreImg: "导出数字谱长图",
  edExportMp4: "🎬 导出 mp4",
  edMp4TitleDisabled: "先点「试听」生成 wav，再出 mp4",
  edMp4TitleEnabled: "把当前谱面 + wav 渲染成视频",
  edResetBtn: "重置",
  edLoading: "载入中…",

  // —— ScoreEditor ——
  scoreEmpty: "(谱面为空)",
} satisfies Record<string, string>;

export type MsgKey = keyof typeof zh;

// ── English dictionary (Record<MsgKey,string> → TS enforces the key set matches zh exactly) ─────────
const en: Record<MsgKey, string> = {
  // —— nav / index.tsx ——
  navTitle: "Sky Keys",
  tabMain: "Keyboard + Score",
  tabEditor: "Sky Editor",
  tabEditorDisabledHint: "First pick a v2 version in “Keyboard + Score” and click “Edit this version”.",
  themeToDark: "Switch to dark",
  themeToLight: "Switch to light",
  themeToDarkAria: "Switch to dark theme",
  themeToLightAria: "Switch to light theme",
  localeToggleTitle: "Switch to Chinese",

  // —— score version labels ——
  verV1: "v1 Full",
  verV2Keep: "v2 Simplified｜keep 2 keys",
  verV2Drop: "v2 Simplified｜2 keys → 1",
  verV3: "v3 Three-key optimized",
  tabGrid: "Keyboard map",

  // —— Step12Page ——
  s12Title: "Sky JSON → Keyboard map + Number score",
  s12DescPre: "Paste / drop a Sky community song JSON and it ",
  s12DescBold: "automatically",
  s12DescPost:
    " generates: a keyboard map (Sky 3×5 visualization) + 4 score versions (v1 full / v2 keep 2 keys / v2 drop to 1 / v3 three-key optimized) + 4 piano wavs to audition. Sky physical keys 1-15.",
  s12InputTitle: "Input Sky JSON",
  s12LibraryBtn: "📚 Library",
  s12LibraryBtnTitle: "Pick from the Sky1984 library (15,116 songs) · Ctrl+K",
  s12PickFile: "Choose file…",
  s12Clear: "Clear",
  s12Placeholder:
    "Paste Sky JSON text, or drop a .json / .txt file here…\n" +
    "(processing starts automatically once pasted — no button needed)\n\n" +
    'Example: {"name":"...","bpm":120,"songNotes":[{"key":"1Key0","time":0}, ...]}',
  s12PhaseIdle: "● Waiting for input",
  s12PhaseParsing: "● Parsing + building score…",
  s12PhaseSynthing: "● Score ready, synthesizing wav…",
  s12PhaseDone: "● All done",
  s12PhaseError: "● Error (see bottom)",
  s12OutputTitle: "Output",
  s12Copy: "Copy",
  s12Copied: "✓ Copied",
  s12DownloadKbImg: "Download keyboard image",
  s12DownloadScoreImg: "Download score image",
  s12DownloadAllImg: "Download all version images",
  s12EditBtn: "✏️ Edit this version",
  s12EditBtnTitle: "Open this version in the editor to edit cells + audition",
  s12BadgeEvents: "Events: v1={v1} · keep={keep} · drop={drop} · v3={v3}",
  s12BadgeSame:
    "⚠ All 3 versions have the same event count (no 4+ key chords and all 2-key pairs consonant → the 3 wavs should match)",
  s12Listen: "Preview",
  s12ScorePlaceholder: "(shows here after you paste JSON)",
  s12Parsing: "Parsing Sky JSON…",
  s12ParseJsonFail: "Failed to parse the jsonText returned by sky2keys",
  s12StatusSynthing:
    "{name} · BPM {bpm} · {events} events · keep -{keep} · drop -{drop} · synthesizing wav…",
  s12SynthingVer: "Synthesizing · {label} ({n} events)",
  s12StatusDone:
    "{name} · BPM {bpm} · {events} events · keep -{keep} · drop -{drop} · all done",
  s12FileTooLarge: "File {name} exceeds 5MB",
  s12FileRead: "Loaded {name} · {kb} KB (auto-processing shortly)",
  s12FileReadFail: "Failed to read {name}",
  s12CopyFail: "Copy failed: clipboard not authorized in browser/Electron",
  s12LibLoaded: "Loaded from library, auto-processing…",

  // —— shared ——
  exportImgFail: "Image export failed: {msg}",
  fnKeyboard: "keyboard",

  // —— LibraryDrawer ——
  libIndexLoadFail: "Index load failed: {msg}",
  libSongFetchFail: "Song fetch failed: {msg}",
  libTitle: "Sky1984 Library",
  libSearchPlaceholder: "Search song name (e.g. “答案”, “Perfect”, “ひまわり”)… Esc to close",
  libClose: "✕ Close",
  libAll: "All",
  libLoadingIndex: "Loading index (≈1s on first open)…",
  libNoResult: "No results for “{q}”",
  libEmpty: "No songs",
  libShowMore: "Show more ({n} left)",
  libLoadingSong: "Loading…",

  // —— SkyKeypadPopover ——
  keypadAria: "Pick a Sky key",
  keypadTitle: "Pick a Sky key (3×5)",
  keypadCurrent: " · current: {k}",
  keypadColumnOps: "Column",
  keypadInsertBefore: "← Insert",
  keypadInsertBeforeTitle: "Insert an empty column before (add spacing)",
  keypadDeleteCol: "Delete col",
  keypadDeleteColTitle: "Delete this column (reduce spacing) · press Delete to keep deleting",
  keypadInsertAfter: "Insert →",
  keypadInsertAfterTitle: "Insert an empty column after (add spacing)",
  keypadClear: "Clear",
  keypadClearTitle: "Clear this cell (set to null)",
  keypadCancel: "Cancel",

  // —— Step5 PHASE_LABEL ——
  phStarting: "Starting",
  phBundling: "Bundling",
  phRendering: "Rendering frames",
  phEncoding: "Encoding video",
  phDone: "Done",
  phError: "Error",

  // —— Step5 RenderBanner ——
  rbReady: "Video ready",
  rbFailed: "Render failed",
  rbFrames: "{cur} / {total} frames",
  rbRemain: " · ~{s}s",
  rbElapsed: "Took {s}s · {file}",
  rbOpen: "📂 Open",
  rbShowInFolder: "📁 Show in folder",
  rbClose: "Close",
  rbCancel: "Cancel",

  // —— Step5 editor body ——
  edBack: "← Back",
  edLoaded: "Loaded {name} · {label} · BPM {bpm} · {bars} bars · click a cell to edit",
  edLoadFail: "Load failed: {msg}",
  edCleared: "Cleared bar {bar} beat {beat} {voice}",
  edFilled: "Filled key {key} into bar {bar} beat {beat} {voice}",
  edInsertedBefore: "Inserted an empty column before bar {bar} beat {beat}",
  edInsertedAfter: "Inserted an empty column after bar {bar} beat {beat}",
  edDeletedCol: "Deleted the column at bar {bar} beat {beat}",
  edSynthing: "Synthesizing wav…",
  edEmptyNothing: "Score is empty, nothing to synthesize",
  edSynthDone: "Synthesis done · {n} events · {s}s",
  edSynthFail: "Synthesis failed: {msg}",
  edExportEmpty: "Score is empty, cannot export image",
  edOpenFail: "Open failed: {msg}",
  edBpmChanged: "BPM changed to {n} (press Preview again to hear the new tempo)",
  edReset: "Reset to original {label}",
  edResetFail: "Reset failed: {msg}",
  edEmptyPre: "First paste Sky JSON in the “Keyboard + Score” tab, switch to ",
  edEmptyMid: " or ",
  edEmptyPost: ", then click “Edit this version”.",
  edSourcePrefix: "Source: {label} · BPM",
  edBarsSuffix: " · {n} bars",
  edBpmInputTitle: "Editable ≥1, no upper limit; old wav is invalidated after a change, press Preview again",
  edListenBtn: "🎵 Preview",
  edSynthingBtn: "Synthesizing…",
  edExportTxt: "Export .txt",
  edExportScoreImg: "Export score image",
  edExportMp4: "🎬 Export mp4",
  edMp4TitleDisabled: "Press “Preview” to generate a wav first, then export mp4",
  edMp4TitleEnabled: "Render the current score + wav into a video",
  edResetBtn: "Reset",
  edLoading: "Loading…",

  // —— ScoreEditor ——
  scoreEmpty: "(score is empty)",
};

/** Both dictionaries (exported for unit-test completeness checks; used indirectly at runtime via useT/translate). */
export const DICTS: Record<Locale, Record<MsgKey, string>> = { zh, en };

export type TParams = Record<string, string | number>;
export type TFunc = (key: MsgKey, params?: TParams) => string;

/** `{placeholder}` → params value; placeholders with no provided value are left as-is (helps spot missing params). */
export function interpolate(template: string, params?: TParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (whole, k) =>
    Object.prototype.hasOwnProperty.call(params, k) ? String(params[k]) : whole,
  );
}

/** Pure-function version of t: given a locale, resolves the string directly (for unit tests + non-component contexts). */
export function translate(locale: Locale, key: MsgKey, params?: TParams): string {
  return interpolate(DICTS[locale][key], params);
}

interface LocaleContextValue {
  locale: Locale;
  setLocale: (l: Locale) => void;
  toggleLocale: () => void;
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: "zh",
  setLocale: () => {},
  toggleLocale: () => {},
});

const LS_KEY = "sky-editor-locale";

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => {
    if (typeof window === "undefined") return "zh";
    const saved = window.localStorage.getItem(LS_KEY);
    return saved === "en" || saved === "zh" ? saved : "zh";
  });

  useEffect(() => {
    if (typeof document !== "undefined") document.documentElement.lang = locale;
    try {
      window.localStorage.setItem(LS_KEY, locale);
    } catch {
      // localStorage unavailable (rare Electron case) → fail silently
    }
  }, [locale]);

  const value = useMemo<LocaleContextValue>(
    () => ({
      locale,
      setLocale: (l: Locale) => setLocaleState(l),
      toggleLocale: () => setLocaleState((l) => (l === "zh" ? "en" : "zh")),
    }),
    [locale],
  );

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

/** Returns `t(key, params?)` (components use `const t = useT()`, symmetric with `const T = useTheme()`). */
export function useT(): TFunc {
  const { locale } = useContext(LocaleContext);
  return useMemo<TFunc>(() => {
    const dict = DICTS[locale];
    return (key, params) => interpolate(dict[key], params);
  }, [locale]);
}

/** Returns the current locale + toggle/set, for the top "中 / EN" locale toggle button. */
export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext);
}
