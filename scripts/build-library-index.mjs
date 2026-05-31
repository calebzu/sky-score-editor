/**
 * Step 7: scan all .txt under song-library/Songs/ and build public/library-index.json.
 *
 * Usage: node scripts/build-library-index.mjs
 *
 * Input:  song-library/Songs/<category>/[sublevel/]<songName>.txt (Sky1984 official layout)
 * Output: public/library-index.json
 *   {
 *     generatedAt: ISO,
 *     source: GitHub URL,
 *     total: N,
 *     errors: M,                // number of JSON.parse failures
 *     entries: [{ path, filename, category, sublevel, sizeBytes, name }, ...]
 *   }
 *
 * Fields:
 *   - path     = "Chinese/A/Aiyue..txt" forward-slash path relative to Songs/ (for downstream URL encoding)
 *   - filename = "Aiyue."  bare filename without the .txt suffix (matched alongside name during search)
 *   - category = "Chinese" top-level category (one of 35)
 *   - sublevel = "A" second-level category (only A-Z under Chinese; null for other categories)
 *   - name     = "Aiyue." the root[0].name field inside the JSON (occasionally differs from filename); falls back to filename on parse failure
 *
 * Performance: ~15000 files, serial readFile + JSON.parse, ~30-60s (acceptable for a one-off script).
 * Index size: ~1.5MB (~300KB gzipped) — committed to git.
 */

import { readdir, stat, readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve, dirname, sep } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, "..");
const SONGS_DIR = resolve(PROJECT_ROOT, "song-library", "Songs");
const OUT_FILE = resolve(PROJECT_ROOT, "public", "library-index.json");

/** Recursively walk dir and collect absolute paths of all .txt files. */
async function walk(dir) {
  const out = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (err) {
    throw new Error(`cannot read directory ${dir}: ${err.message} (is song-library/ cloned?)`);
  }
  for (const ent of entries) {
    const full = resolve(dir, ent.name);
    if (ent.isDirectory()) {
      const nested = await walk(full);
      out.push(...nested);
    } else if (ent.isFile() && ent.name.endsWith(".txt")) {
      out.push(full);
    }
  }
  return out;
}

/** Absolute path → forward-slash path relative to Songs/.
 *  e.g. D:\...\song-library\Songs\Chinese\A\Aiyue..txt → Chinese/A/Aiyue..txt */
function toRelPath(absPath) {
  const rel = absPath.slice(SONGS_DIR.length + 1);
  return rel.split(sep).join("/");
}

/** Parse a single .txt into an index entry. On JSON.parse failure, name falls back to filename. */
function parseEntry(absPath, sizeBytes, text) {
  const rel = toRelPath(absPath);
  const parts = rel.split("/");
  const filename = parts[parts.length - 1].replace(/\.txt$/, "");
  const category = parts[0];
  // Under Chinese the second-level directory is the pinyin initial (A-Z); other categories have no second level
  const sublevel = parts.length >= 3 ? parts[1] : null;

  let name = filename;
  let parseOk = true;
  try {
    const json = JSON.parse(text);
    // The Sky JSON top level may be an array [{name, columns, ...}] or an object {name, songNotes, ...}
    const root = Array.isArray(json) ? json[0] : json;
    if (root && typeof root.name === "string" && root.name.length > 0) {
      name = root.name;
    }
  } catch {
    parseOk = false;
  }
  return { entry: { path: rel, filename, category, sublevel, sizeBytes, name }, parseOk };
}

async function main() {
  const startedAt = Date.now();
  process.stdout.write(`[index] walking ${SONGS_DIR}…\n`);
  const files = await walk(SONGS_DIR);
  process.stdout.write(`[index] found ${files.length} .txt files, parsing…\n`);

  const entries = [];
  let errors = 0;
  let lastLogged = 0;
  for (const f of files) {
    try {
      const [text, st] = await Promise.all([readFile(f, "utf-8"), stat(f)]);
      const { entry, parseOk } = parseEntry(f, st.size, text);
      if (!parseOk) errors++;
      entries.push(entry);
    } catch (err) {
      errors++;
    }
    // Log progress every 1000 files
    if (entries.length - lastLogged >= 1000) {
      lastLogged = entries.length;
      process.stdout.write(`[index]   ${entries.length} / ${files.length}…\n`);
    }
  }

  entries.sort((a, b) => a.path.localeCompare(b.path));

  const output = {
    generatedAt: new Date().toISOString(),
    source: "https://github.com/Ai-Vonie/Sky1984-Sheets-Collection",
    total: entries.length,
    errors,
    entries,
  };

  const json = JSON.stringify(output);
  await mkdir(dirname(OUT_FILE), { recursive: true });
  await writeFile(OUT_FILE, json, "utf-8");

  const sizeMB = (Buffer.byteLength(json, "utf-8") / 1024 / 1024).toFixed(2);
  const tookSec = ((Date.now() - startedAt) / 1000).toFixed(1);

  // Brief per-category stats
  const counts = {};
  for (const e of entries) counts[e.category] = (counts[e.category] || 0) + 1;
  const topCats = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([k, v]) => `${k}=${v}`)
    .join(" ");

  process.stdout.write(`[index] ✓ wrote ${OUT_FILE}\n`);
  process.stdout.write(`[index]   ${entries.length} entries · ${errors} parse errors · ${sizeMB} MB · ${tookSec}s\n`);
  process.stdout.write(`[index]   top cats: ${topCats}\n`);
}

main().catch((err) => {
  process.stderr.write(`[index] FAILED: ${err.message}\n`);
  process.exit(1);
});
