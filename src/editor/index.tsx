import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Step12Page } from "./Step12Page";
import { Step5EditorPage, type Step5InitData } from "./Step5EditorPage";
import { ThemeProvider, useTheme, useThemeMode } from "./appleTheme";
import { LocaleProvider, useT, useLocale } from "./i18n";

/** Top-level page tabs (since Step 5):
 *  - main       = Sky JSON → keyboard score + numbered score (Steps 1+2+3 merged, the main feature)
 *  - sky-editor = Sky editor (Step 5, entered from main; edit cells + preview + export) */
type Page = "main" | "sky-editor";

const APPLE_FONT =
  '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Helvetica Neue", "Segoe UI", system-ui, sans-serif';

function MainApp() {
  const T = useTheme();
  const t = useT();
  const { mode, toggleMode } = useThemeMode();
  const { locale, toggleLocale } = useLocale();
  const [page, setPage] = useState<Page>("main");
  /** Source data injected when jumping from main to sky-editor; kept in state so it survives switching tabs back and forth. */
  const [step5InitData, setStep5InitData] = useState<Step5InitData | null>(null);

  const handleEditVersion = (data: Step5InitData) => {
    setStep5InitData(data);
    setPage("sky-editor");
  };
  const handleBack = () => setPage("main");

  return (
    <div
      style={{
        height: "100vh",
        display: "grid",
        gridTemplateRows: "auto 1fr",
        overflow: "hidden",
        background: T.bg,
        color: T.text,
        fontFamily: APPLE_FONT,
      }}
    >
      <nav
        style={{
          display: "flex",
          alignItems: "center",
          gap: 4,
          padding: "10px 20px",
          background: T.navBg,
          backdropFilter: "saturate(180%) blur(20px)",
          WebkitBackdropFilter: "saturate(180%) blur(20px)",
          borderBottom: `1px solid ${T.border}`,
          zIndex: 100,
        }}
      >
        <div
          style={{
            fontSize: 14,
            fontWeight: 600,
            color: T.text,
            marginRight: 18,
            letterSpacing: "-0.01em",
          }}
        >
          {t("navTitle")}
        </div>
        <div
          style={{
            display: "inline-flex",
            background: T.surfaceAlt,
            padding: 3,
            borderRadius: 8,
            border: `1px solid ${T.border}`,
          }}
        >
          <PageTab
            active={page === "main"}
            onClick={() => setPage("main")}
            label={t("tabMain")}
          />
          <PageTab
            active={page === "sky-editor"}
            onClick={() => setPage("sky-editor")}
            label={t("tabEditor")}
            disabled={step5InitData === null}
            disabledHint={t("tabEditorDisabledHint")}
          />
        </div>
        <div style={{ flex: 1 }} />
        <button
          onClick={toggleLocale}
          title={t("localeToggleTitle")}
          aria-label={t("localeToggleTitle")}
          style={{
            background: "transparent",
            border: `1px solid ${T.border}`,
            borderRadius: 8,
            padding: "6px 10px",
            fontSize: 13,
            fontWeight: 600,
            lineHeight: 1,
            cursor: "pointer",
            color: T.text,
            marginRight: 8,
            transition: "background 120ms ease, border-color 120ms ease",
          }}
        >
          {locale === "zh" ? "EN" : "中"}
        </button>
        <button
          onClick={toggleMode}
          title={mode === "light" ? t("themeToDark") : t("themeToLight")}
          aria-label={mode === "light" ? t("themeToDarkAria") : t("themeToLightAria")}
          style={{
            background: "transparent",
            border: `1px solid ${T.border}`,
            borderRadius: 8,
            padding: "6px 10px",
            fontSize: 16,
            lineHeight: 1,
            cursor: "pointer",
            color: T.text,
            transition: "background 120ms ease, border-color 120ms ease",
          }}
        >
          {mode === "light" ? "🌙" : "🌞"}
        </button>
      </nav>
      <div style={{ overflow: "auto", minHeight: 0 }}>
        {page === "main" ? (
          <Step12Page onEditVersion={handleEditVersion} />
        ) : (
          <Step5EditorPage initData={step5InitData} onBack={handleBack} />
        )}
      </div>
    </div>
  );
}

function PageTab({
  active,
  onClick,
  label,
  disabled,
  disabledHint,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  disabled?: boolean;
  disabledHint?: string;
}) {
  const T = useTheme();
  return (
    <button
      onClick={disabled ? undefined : onClick}
      title={disabled ? disabledHint : undefined}
      style={{
        background: active ? T.bg : "transparent",
        color: disabled ? T.textTertiary : active ? T.text : T.textSecondary,
        border: "none",
        borderRadius: 6,
        padding: "6px 14px",
        fontSize: 13,
        fontWeight: active ? 600 : 500,
        cursor: disabled ? "not-allowed" : "pointer",
        fontFamily: "inherit",
        boxShadow: active ? "0 1px 2px rgba(0,0,0,0.06), 0 1px 1px rgba(0,0,0,0.04)" : "none",
        transition: "background 120ms ease, color 120ms ease",
      }}
    >
      {label}
    </button>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("missing #root");
createRoot(root).render(
  <ThemeProvider>
    <LocaleProvider>
      <MainApp />
    </LocaleProvider>
  </ThemeProvider>,
);
