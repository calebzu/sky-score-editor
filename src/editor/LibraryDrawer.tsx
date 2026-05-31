import { useEffect, useMemo, useState, useRef } from "react";
import { loadLibraryIndex, loadLibrarySong, type LibraryEntry, type LibraryIndex } from "./api";
import { useTheme, btnGhostStyle, btnPrimaryStyle } from "./appleTheme";
import { useT } from "./i18n";

/**
 * Step 7: Sky1984 library bottom drawer.
 *
 * Usage:
 *   <LibraryDrawer open={libraryOpen} onClose={...} onPick={(jsonText) => setInputText(jsonText)} />
 *
 * Behavior:
 *   - When open=true, slides up from the bottom (80% of viewport height)
 *   - Lazy-loads the index (loadLibraryIndex) on first open, reused on subsequent opens
 *   - Search: lowercase indexOf across filename + name, live-matched (~10ms for 15k entries)
 *   - Left sidebar: "All" + 35 categories with counts; Chinese expands into an A-Z sublevel
 *   - Right main area: filtered song list, showing the first 200 + a "Show more (X)" button by default
 *   - Selecting a song → loadLibrarySong → onPick(jsonText) → auto onClose
 *   - Close paths: Esc / click overlay / click X / auto after selecting
 */

interface LibraryDrawerProps {
  open: boolean;
  onClose: () => void;
  /** Callback fired after a song is selected and fetched, passing the raw Sky JSON text. */
  onPick: (jsonText: string) => void;
}

const INITIAL_LIST_LIMIT = 200;
const LIST_PAGE_SIZE = 200;

export function LibraryDrawer({ open, onClose, onPick }: LibraryDrawerProps) {
  const T = useTheme();
  const t = useT();
  const [index, setIndex] = useState<LibraryIndex | null>(null);
  const [loadingIndex, setLoadingIndex] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  /** Selected top-level category. null = all. */
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  /** Selected sublevel (A-Z) under Chinese. null = all of Chinese. Only meaningful when activeCategory==="Chinese". */
  const [activeSublevel, setActiveSublevel] = useState<string | null>(null);
  /** Which song is currently being fetched (loading state). */
  const [picking, setPicking] = useState<string | null>(null);
  /** List display limit (for "Show more"). Reset when query / category changes. */
  const [listLimit, setListLimit] = useState(INITIAL_LIST_LIMIT);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // ─── Data loading: fetch the index on first open ───
  useEffect(() => {
    if (!open || index !== null || loadingIndex) return;
    setLoadingIndex(true);
    setError("");
    loadLibraryIndex()
      .then((idx) => {
        setIndex(idx);
        setLoadingIndex(false);
      })
      .catch((err) => {
        setError(t("libIndexLoadFail", { msg: err.message }));
        setLoadingIndex(false);
      });
  }, [open, index, loadingIndex]);

  // ─── Esc to close ───
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // ─── Focus the search box on open (after the slide animation) ───
  useEffect(() => {
    if (open) {
      const t = setTimeout(() => searchInputRef.current?.focus(), 200);
      return () => clearTimeout(t);
    }
  }, [open]);

  // ─── Category stats: used by the sidebar ───
  const categoryStats = useMemo(() => {
    if (!index) return { total: 0, byCategory: [] as { name: string; count: number }[], chineseSublevels: [] as { name: string; count: number }[] };
    const byCat: Record<string, number> = {};
    const chineseSub: Record<string, number> = {};
    for (const e of index.entries) {
      byCat[e.category] = (byCat[e.category] || 0) + 1;
      if (e.category === "Chinese" && e.sublevel) {
        chineseSub[e.sublevel] = (chineseSub[e.sublevel] || 0) + 1;
      }
    }
    return {
      total: index.entries.length,
      byCategory: Object.entries(byCat)
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      chineseSublevels: Object.entries(chineseSub)
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }, [index]);

  // ─── Filter: category + sublevel + search ───
  const filtered = useMemo(() => {
    if (!index) return [] as LibraryEntry[];
    const q = query.trim().toLowerCase();
    let arr = index.entries;
    if (activeCategory !== null) {
      arr = arr.filter((e) => e.category === activeCategory);
      if (activeCategory === "Chinese" && activeSublevel !== null) {
        arr = arr.filter((e) => e.sublevel === activeSublevel);
      }
    }
    if (q.length > 0) {
      arr = arr.filter(
        (e) => e.filename.toLowerCase().includes(q) || e.name.toLowerCase().includes(q),
      );
    }
    return arr;
  }, [index, activeCategory, activeSublevel, query]);

  // Reset listLimit when category / query changes
  useEffect(() => {
    setListLimit(INITIAL_LIST_LIMIT);
  }, [activeCategory, activeSublevel, query]);

  const visibleList = useMemo(() => filtered.slice(0, listLimit), [filtered, listLimit]);

  // ─── Select: fetch JSON + onPick + onClose ───
  const handlePick = async (entry: LibraryEntry) => {
    if (picking) return;
    setPicking(entry.path);
    setError("");
    try {
      const jsonText = await loadLibrarySong(entry.path);
      onPick(jsonText);
      // Close + reset state after selecting (keep the index cache)
      setPicking(null);
      onClose();
    } catch (err) {
      setError(t("libSongFetchFail", { msg: (err as Error).message }));
      setPicking(null);
    }
  };

  if (!open) return null;

  return (
    <>
      {/* overlay */}
      <div
        onClick={onClose}
        style={{
          position: "fixed",
          inset: 0,
          background: "rgba(0,0,0,0.4)",
          backdropFilter: "blur(2px)",
          WebkitBackdropFilter: "blur(2px)",
          zIndex: 200,
          animation: "fadeIn 200ms ease-out",
        }}
      />
      {/* drawer body: bottom 80vh, slide-up */}
      <div
        style={{
          position: "fixed",
          left: 0,
          right: 0,
          bottom: 0,
          height: "80vh",
          background: T.bg,
          color: T.text,
          fontFamily: T.font,
          zIndex: 201,
          borderTopLeftRadius: 14,
          borderTopRightRadius: 14,
          boxShadow: "0 -10px 40px rgba(0,0,0,0.25)",
          display: "grid",
          gridTemplateRows: "auto 1fr",
          overflow: "hidden",
          animation: "slideUp 220ms cubic-bezier(0.32, 0.72, 0, 1)",
        }}
      >
        {/* top toolbar */}
        <div
          style={{
            padding: "14px 24px",
            borderBottom: `1px solid ${T.border}`,
            display: "flex",
            alignItems: "center",
            gap: 14,
            background: T.surface,
          }}
        >
          <span style={{ fontSize: 20 }}>📚</span>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, letterSpacing: "-0.01em" }}>
            {t("libTitle")}
            {index && (
              <span style={{ marginLeft: 8, fontSize: 12, color: T.textTertiary, fontWeight: 400 }}>
                {filtered.length} / {categoryStats.total}
              </span>
            )}
          </h3>
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("libSearchPlaceholder")}
            style={{
              flex: 1,
              maxWidth: 520,
              background: T.surfaceAlt,
              color: T.text,
              border: `1px solid ${T.border}`,
              borderRadius: 8,
              padding: "8px 14px",
              fontSize: 14,
              fontFamily: T.font,
              outline: "none",
            }}
          />
          <div style={{ flex: 1 }} />
          <button onClick={onClose} style={btnGhostStyle(T)}>
            {t("libClose")}
          </button>
        </div>

        {/* main area: left sidebar + right list */}
        <div style={{ display: "grid", gridTemplateColumns: "200px 1fr", overflow: "hidden" }}>
          {/* left sidebar */}
          <div
            style={{
              borderRight: `1px solid ${T.border}`,
              overflow: "auto",
              background: T.surfaceAlt,
              padding: "10px 0",
              fontSize: 13,
            }}
          >
            <CategoryItem
              T={T}
              label={t("libAll")}
              count={categoryStats.total}
              active={activeCategory === null}
              onClick={() => {
                setActiveCategory(null);
                setActiveSublevel(null);
              }}
            />
            {categoryStats.byCategory.map((c) => (
              <div key={c.name}>
                <CategoryItem
                  T={T}
                  label={c.name}
                  count={c.count}
                  active={activeCategory === c.name && activeSublevel === null}
                  onClick={() => {
                    setActiveCategory(c.name);
                    setActiveSublevel(null);
                  }}
                />
                {/* expand sublevel when Chinese is selected */}
                {c.name === "Chinese" && activeCategory === "Chinese" && (
                  <div style={{ paddingLeft: 16, borderLeft: `2px solid ${T.accent}33`, marginLeft: 12 }}>
                    {categoryStats.chineseSublevels.map((sub) => (
                      <CategoryItem
                        key={sub.name}
                        T={T}
                        label={sub.name}
                        count={sub.count}
                        small
                        active={activeSublevel === sub.name}
                        onClick={() => setActiveSublevel(sub.name)}
                      />
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* right main area: list / loading / error */}
          <div style={{ overflow: "auto", padding: "10px 16px" }}>
            {loadingIndex && (
              <div style={{ padding: 30, color: T.textSecondary }}>{t("libLoadingIndex")}</div>
            )}
            {error && (
              <div
                style={{
                  margin: "10px 0",
                  padding: 12,
                  background: T.blueSoft,
                  border: `1px solid ${T.red}`,
                  borderRadius: 8,
                  color: T.red,
                  fontSize: 13,
                  fontFamily: T.fontMono,
                }}
              >
                ⚠️ {error}
              </div>
            )}
            {!loadingIndex && !error && filtered.length === 0 && (
              <div style={{ padding: 30, color: T.textSecondary, textAlign: "center" }}>
                {query ? t("libNoResult", { q: query }) : t("libEmpty")}
              </div>
            )}
            {visibleList.map((entry) => (
              <SongRow
                key={entry.path}
                T={T}
                entry={entry}
                picking={picking === entry.path}
                pickingOther={picking !== null && picking !== entry.path}
                onClick={() => handlePick(entry)}
              />
            ))}
            {visibleList.length < filtered.length && (
              <div style={{ padding: 16, textAlign: "center" }}>
                <button
                  onClick={() => setListLimit((n) => n + LIST_PAGE_SIZE)}
                  style={btnPrimaryStyle(T)}
                >
                  {t("libShowMore", { n: filtered.length - visibleList.length })}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
      {/* inject animation keyframes */}
      <style>{`
        @keyframes slideUp { from { transform: translateY(100%); } to { transform: translateY(0); } }
        @keyframes fadeIn  { from { opacity: 0; } to { opacity: 1; } }
      `}</style>
    </>
  );
}

// ─── Sub-components ───

function CategoryItem({
  T,
  label,
  count,
  active,
  onClick,
  small,
}: {
  T: ReturnType<typeof useTheme>;
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
  small?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        width: "100%",
        padding: small ? "5px 14px 5px 8px" : "7px 14px",
        background: active ? T.accent : "transparent",
        color: active ? "#fff" : T.text,
        border: "none",
        cursor: "pointer",
        fontSize: small ? 12 : 13,
        fontWeight: active ? 600 : 500,
        textAlign: "left",
        fontFamily: "inherit",
        transition: "background 100ms ease",
      }}
      onMouseEnter={(e) => {
        if (!active) e.currentTarget.style.background = T.surface;
      }}
      onMouseLeave={(e) => {
        if (!active) e.currentTarget.style.background = "transparent";
      }}
    >
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
      <span style={{ fontSize: 11, color: active ? "#ffffffcc" : T.textTertiary, fontFamily: T.fontMono }}>
        {count}
      </span>
    </button>
  );
}

function SongRow({
  T,
  entry,
  picking,
  pickingOther,
  onClick,
}: {
  T: ReturnType<typeof useTheme>;
  entry: LibraryEntry;
  picking: boolean;
  pickingOther: boolean;
  onClick: () => void;
}) {
  const t = useT();
  const sizeKB = (entry.sizeBytes / 1024).toFixed(0);
  const showName = entry.name !== entry.filename;
  return (
    <button
      onClick={onClick}
      disabled={pickingOther}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        width: "100%",
        padding: "10px 14px",
        margin: "2px 0",
        background: picking ? T.blueSoft : "transparent",
        color: T.text,
        border: `1px solid transparent`,
        borderRadius: 8,
        cursor: pickingOther ? "wait" : "pointer",
        fontSize: 13,
        textAlign: "left",
        fontFamily: "inherit",
        opacity: pickingOther ? 0.5 : 1,
        transition: "background 80ms ease, border-color 80ms ease",
      }}
      onMouseEnter={(e) => {
        if (!pickingOther && !picking) {
          e.currentTarget.style.background = T.surfaceAlt;
        }
      }}
      onMouseLeave={(e) => {
        if (!pickingOther && !picking) {
          e.currentTarget.style.background = "transparent";
        }
      }}
    >
      <span
        style={{
          display: "inline-block",
          minWidth: 70,
          fontSize: 10,
          fontFamily: T.fontMono,
          color: T.textTertiary,
          background: T.surfaceAlt,
          padding: "2px 6px",
          borderRadius: 4,
          textAlign: "center",
        }}
      >
        {entry.category}
        {entry.sublevel ? `/${entry.sublevel}` : ""}
      </span>
      <div style={{ flex: 1, overflow: "hidden" }}>
        <div style={{ fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {entry.filename}
        </div>
        {showName && (
          <div
            style={{
              fontSize: 11,
              color: T.textTertiary,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            JSON name: {entry.name}
          </div>
        )}
      </div>
      <span style={{ fontSize: 11, color: T.textTertiary, fontFamily: T.fontMono, minWidth: 50, textAlign: "right" }}>
        {picking ? t("libLoadingSong") : `${sizeKB} KB`}
      </span>
    </button>
  );
}
