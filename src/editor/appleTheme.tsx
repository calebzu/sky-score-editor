import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

/** Apple-style minimal design tokens.
 *  light = white background + Apple system blue/orange/red; dark = deep-black background + Apple dark system colors.
 *  Injected globally via ThemeContext; components read the current T with `const T = useTheme()`. */

export type Theme = {
  bg: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  borderStrong: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  accent: string;
  accentHover: string;
  orange: string;
  red: string;
  redSoft: string;
  blueSoft: string;
  navBg: string; // semi-transparent background for the top nav
  /** ScoreEditor note color for all three voices (per product decision: all voices share one color, no blue/orange/black distinction). */
  noteColor: string;
  radius: number;
  radiusSm: number;
  font: string;
  fontMono: string;
};

export const lightT: Theme = {
  bg: "#ffffff",
  surface: "#fafafa",
  surfaceAlt: "#f5f5f7",
  border: "#e5e5ea",
  borderStrong: "#d2d2d7",
  text: "#1d1d1f",
  textSecondary: "#6e6e73",
  textTertiary: "#86868b",
  accent: "#0071e3",
  accentHover: "#0077ed",
  orange: "#ff9500",
  red: "#ff3b30",
  redSoft: "#fff5f4",
  blueSoft: "#f0f7ff",
  navBg: "rgba(255,255,255,0.85)",
  noteColor: "#0071e3", // light theme: all three voices unified blue
  radius: 10,
  radiusSm: 8,
  font: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Helvetica Neue", "Segoe UI", system-ui, sans-serif',
  fontMono: '"SF Mono", "JetBrains Mono", Menlo, Consolas, "Courier New", monospace',
};

export const darkT: Theme = {
  bg: "#18181a",
  surface: "#1f1f22",
  surfaceAlt: "#2c2c2e",
  border: "#38383a",
  borderStrong: "#48484a",
  text: "#ffffff",
  textSecondary: "#a1a1a6",
  textTertiary: "#636366",
  accent: "#0a84ff", // Apple dark system blue
  accentHover: "#409cff",
  orange: "#ff9f0a",
  red: "#ff453a",
  redSoft: "rgba(255,69,58,0.15)",
  blueSoft: "rgba(10,132,255,0.15)",
  navBg: "rgba(28,28,30,0.85)",
  noteColor: "#ffffff", // dark theme: all three voices unified white
  // shared fields (same as lightT; font/fontMono are theme-independent, radius is fixed)
  radius: 10,
  radiusSm: 8,
  font: lightT.font,
  fontMono: lightT.fontMono,
};

export type ThemeMode = "light" | "dark";

interface ThemeContextValue {
  mode: ThemeMode;
  setMode: (m: ThemeMode) => void;
  toggleMode: () => void;
  T: Theme;
}

const ThemeContext = createContext<ThemeContextValue>({
  mode: "light",
  setMode: () => {},
  toggleMode: () => {},
  T: lightT,
});

const LS_KEY = "sky-editor-theme";

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(() => {
    if (typeof window === "undefined") return "light";
    const saved = window.localStorage.getItem(LS_KEY);
    return saved === "dark" || saved === "light" ? saved : "light";
  });

  // sync to documentElement.dataset.theme so editor.html CSS vars follow
  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.dataset.theme = mode;
    try {
      window.localStorage.setItem(LS_KEY, mode);
    } catch {
      // localStorage unavailable (rare Electron case) → fail silently
    }
  }, [mode]);

  const setMode = (m: ThemeMode) => setModeState(m);
  const toggleMode = () => setModeState((m) => (m === "light" ? "dark" : "light"));

  const value = useMemo<ThemeContextValue>(
    () => ({
      mode,
      setMode,
      toggleMode,
      T: mode === "dark" ? darkT : lightT,
    }),
    [mode],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/** Returns the current Theme (components read T tokens with `const T = useTheme()`). */
export function useTheme(): Theme {
  return useContext(ThemeContext).T;
}

/** Returns the current mode + toggle, for the top 🌞/🌙 toggle button. */
export function useThemeMode(): { mode: ThemeMode; toggleMode: () => void; setMode: (m: ThemeMode) => void } {
  const { mode, toggleMode, setMode } = useContext(ThemeContext);
  return { mode, toggleMode, setMode };
}

// ---------- Shared styles / components (caller passes in T obtained via const T = useTheme()) ----------

export function btnPrimaryStyle(T: Theme, disabled = false): CSSProperties {
  return {
    background: T.accent,
    color: "#fff",
    border: "none",
    borderRadius: T.radiusSm,
    padding: "8px 18px",
    fontSize: 13.5,
    fontWeight: 500,
    fontFamily: T.font,
    cursor: disabled ? "not-allowed" : "pointer",
    opacity: disabled ? 0.4 : 1,
    transition: "background 120ms ease, opacity 120ms ease",
  };
}

export function btnSecondaryStyle(T: Theme, disabled = false): CSSProperties {
  return {
    background: T.bg,
    color: T.accent,
    border: `1px solid ${T.accent}`,
    borderRadius: T.radiusSm,
    padding: "7px 14px",
    fontSize: 13,
    fontWeight: 500,
    fontFamily: T.font,
    cursor: disabled ? "not-allowed" : "pointer",
    opacity: disabled ? 0.4 : 1,
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    transition: "background 120ms ease, opacity 120ms ease",
  };
}

export function btnGhostStyle(T: Theme, disabled = false): CSSProperties {
  return {
    background: "transparent",
    color: T.textSecondary,
    border: "none",
    borderRadius: T.radiusSm,
    padding: "7px 12px",
    fontSize: 13,
    fontWeight: 500,
    fontFamily: T.font,
    cursor: disabled ? "not-allowed" : "pointer",
    opacity: disabled ? 0.4 : 1,
    transition: "background 120ms ease, color 120ms ease, opacity 120ms ease",
  };
}

export function segmentStyle(T: Theme, active: boolean, disabled: boolean): CSSProperties {
  return {
    background: active ? T.bg : "transparent",
    color: active ? T.text : T.textSecondary,
    border: "none",
    borderRadius: 6,
    padding: "6px 14px",
    fontSize: 13,
    fontWeight: active ? 600 : 500,
    fontFamily: T.font,
    cursor: disabled ? "not-allowed" : "pointer",
    opacity: disabled ? 0.4 : 1,
    boxShadow: active ? "0 1px 2px rgba(0,0,0,0.06), 0 1px 1px rgba(0,0,0,0.04)" : "none",
    transition: "background 120ms ease, color 120ms ease, opacity 120ms ease",
  };
}

/** Generic card container (white/dark background + border + rounded corners). Uses useTheme internally; caller does not pass T. */
export function Card({ children }: { children: ReactNode }) {
  const T = useTheme();
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 12,
        padding: 20,
        background: T.bg,
        border: `1px solid ${T.border}`,
        borderRadius: 14,
      }}
    >
      {children}
    </div>
  );
}

/** Card header. */
export function CardHeader({ title, right }: { title: string; right?: ReactNode }) {
  const T = useTheme();
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
      <span style={{ fontSize: 13, fontWeight: 600, color: T.textSecondary, letterSpacing: "0.02em" }}>
        {title}
      </span>
      {right}
    </div>
  );
}

/** Status bar / error bar. */
export function StatusBar({ status, error }: { status: string; error: string }) {
  const T = useTheme();
  if (!status && !error) return null;
  return (
    <div
      style={{
        padding: "12px 16px",
        borderRadius: T.radius,
        background: error ? T.redSoft : T.blueSoft,
        color: error ? T.red : T.accent,
        border: `1px solid ${error ? T.red + "44" : T.accent + "44"}`,
        fontSize: 13.5,
        fontFamily: T.font,
        lineHeight: 1.5,
      }}
    >
      {error || status}
    </div>
  );
}
