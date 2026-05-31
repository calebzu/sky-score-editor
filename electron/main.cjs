/**
 * Electron main process: emulates the "packaged .exe" desktop experience.
 *
 * Dev: start vite (:5175) + editor-server (:5174); BrowserWindow loads the vite URL.
 * Packaged (future): vite build emits dist-editor/, BrowserWindow loads file://,
 *   editor-server still runs as a child_process on :5174.
 *
 * Key Windows note: every child process uses process.execPath (Electron's embedded Node) +
 * require.resolve to locate the .js entry directly, avoiding any dependency on npx.cmd / node.exe on PATH.
 * This way a future .exe build needs no user-installed Node.
 */

// Important: if ELECTRON_RUN_AS_NODE=1 lingers in the environment, Electron starts in Node-only mode and
// require("electron") returns a path string instead of the GUI module, leaving app and friends undefined.
// `npm run desktop` already clears it via `set ELECTRON_RUN_AS_NODE=` in cmd; this is a safety check.
if (!process.versions.electron || process.type !== "browser") {
  console.error("[main] Not running as the Electron main process. process.type =", process.type);
  console.error("[main] Likely cause: ELECTRON_RUN_AS_NODE=1 lingering in the environment. Launch with `npm run desktop`.");
  process.exit(1);
}

const { app, BrowserWindow, shell, ipcMain } = require("electron");
const { spawn } = require("node:child_process");
const fsp = require("node:fs/promises");
const path = require("node:path");
const waitOn = require("wait-on");

const PROJECT_ROOT = path.resolve(__dirname, "..");
const IS_DEV = !app.isPackaged;
const VITE_PORT = 5175;
const API_PORT = 5174;

// Writable dirs. When packaged, PROJECT_ROOT is read-only (resources/app, e.g. under Program Files),
// so every runtime write (rendered mp4, synthesized wav, edited/saved songs, render scratch, library
// cache) must go to userData. In dev we keep writing inside the project tree (behavior unchanged).
// These are handed to editor-server.mjs via env (SKY_OUT_DIR / SKY_PUBLIC_DIR), and Remotion serves
// PUBLIC_DIR as its --public-dir so staticFile() reads back the songs/_render.* we just wrote.
const OUT_DIR = IS_DEV
  ? path.resolve(PROJECT_ROOT, "out")
  : path.join(app.getPath("userData"), "out");
const PUBLIC_DIR = IS_DEV
  ? path.resolve(PROJECT_ROOT, "public")
  : path.join(app.getPath("userData"), "public");

// Hand the writable locations to editor-server.mjs. Only set when packaged — when unset the server
// falls back to the project tree, preserving the dev experience (`npm run editor` / `npm run desktop`).
if (!IS_DEV) {
  process.env.SKY_OUT_DIR = OUT_DIR;
  process.env.SKY_PUBLIC_DIR = PUBLIC_DIR;
  // Chrome Headless Shell shipped via electron-builder extraResources (see package.json "build").
  // editor-server passes this to Remotion as --browser-executable so render never downloads Chrome.
  process.env.SKY_BROWSER_EXECUTABLE = path.join(
    process.resourcesPath,
    "chrome-headless-shell",
    "win64",
    "chrome-headless-shell-win64",
    "chrome-headless-shell.exe",
  );
}

/** Security: a path forwarded from preload via IPC must reside under PROJECT_ROOT/out/,
 *  preventing an XSS'd renderer from calling shell.openPath("C:\\Windows\\System32\\...") */
function isPathInsideOut(p) {
  try {
    const abs = path.resolve(p);
    return abs === OUT_DIR || abs.startsWith(OUT_DIR + path.sep);
  } catch {
    return false;
  }
}

// IPC: open file / reveal in folder. preload already restricts the channel names.
ipcMain.handle("shell:openPath", async (_event, p) => {
  if (typeof p !== "string" || !isPathInsideOut(p)) {
    return `Path out of bounds: ${p}`;
  }
  // shell.openPath returns an error-description string, "" = success
  return await shell.openPath(p);
});
ipcMain.handle("shell:showItemInFolder", async (_event, p) => {
  if (typeof p !== "string" || !isPathInsideOut(p)) return;
  shell.showItemInFolder(p);
});

let mainWindow = null;
const childProcs = [];

function spawnNodeScript(scriptPath, args = []) {
  // Run .mjs / .js via process.execPath (Electron's bundled Node runtime)
  // shell: false avoids command injection; stdio: "pipe" forwards child logs to the Electron main-process console
  const proc = spawn(process.execPath, [scriptPath, ...args], {
    cwd: PROJECT_ROOT,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, // key: make the Electron binary run in Node mode
    stdio: ["ignore", "pipe", "pipe"],
    shell: false,
  });
  const tag = path.basename(scriptPath);
  proc.stdout?.on("data", (d) => process.stdout.write(`[${tag}] ${d}`));
  proc.stderr?.on("data", (d) => process.stderr.write(`[${tag}] ${d}`));
  proc.on("exit", (code) => {
    console.log(`[${tag}] exited code=${code}`);
  });
  childProcs.push(proc);
  return proc;
}

/** First-run setup for packaged builds: create the writable dirs and seed the bundled sample songs
 *  (demo / twinkle .txt) into userData so the editor's song list isn't empty on a clean install.
 *  Existing files are never overwritten (the user owns their copy). No-op in dev. */
async function seedWritableDirs() {
  if (IS_DEV) return;
  const userSongs = path.join(PUBLIC_DIR, "songs");
  await fsp.mkdir(OUT_DIR, { recursive: true });
  await fsp.mkdir(userSongs, { recursive: true });
  const bundledSongs = path.join(PROJECT_ROOT, "public", "songs");
  try {
    for (const f of await fsp.readdir(bundledSongs)) {
      if (!f.endsWith(".txt")) continue;
      const dest = path.join(userSongs, f);
      try {
        await fsp.access(dest); // already present → keep the user's copy
      } catch {
        await fsp.copyFile(path.join(bundledSongs, f), dest);
      }
    }
  } catch (err) {
    console.warn("[main] seed songs skipped:", err.message);
  }
}

async function startServices() {
  const serverPath = path.join(PROJECT_ROOT, "scripts", "editor-server.mjs");
  spawnNodeScript(serverPath);
  console.log(`[main] editor-server starting :${API_PORT}`);

  if (IS_DEV) {
    // Dev mode: start the vite dev server.
    // Build the vite/bin/vite.js physical path directly -- vite 8 changed package.json exports
    // and no longer exposes ./bin/vite.js (require.resolve refuses it), but the physical file still exists.
    const vitePath = path.join(PROJECT_ROOT, "node_modules", "vite", "bin", "vite.js");
    const configPath = path.join(PROJECT_ROOT, "vite.config.editor.ts");
    spawnNodeScript(vitePath, ["-c", configPath]);
    console.log(`[main] vite dev starting :${VITE_PORT}`);
  }

  // Wait for both services before opening the window (avoids a blank screen).
  // Use the http-get:// protocol to force a GET request -- editor-server.mjs only routes GET, HEAD falls back to 404.
  const targets = [`http-get://localhost:${API_PORT}/api/health`];
  if (IS_DEV) targets.push(`http-get://localhost:${VITE_PORT}/editor.html`);
  await waitOn({ resources: targets, timeout: 30000, interval: 200 });
  console.log(`[main] services ready`);
}

async function createWindow() {
  console.log("[main] Creating BrowserWindow...");
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    title: "Sky Score Editor",
    backgroundColor: "#0b1026",
    autoHideMenuBar: true,
    show: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      // Note: sandbox: true restricts which modules preload can require. Per Electron docs,
      // contextBridge + ipcRenderer remain available under sandbox (whitelisted), so keeping it true is safer.
      sandbox: true,
      preload: path.join(__dirname, "preload.js"),
    },
  });
  console.log("[main] BrowserWindow created");

  // Intercept window.open / external links -> open in the system browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.on("close", () => console.log("[main] window closed"));
  mainWindow.webContents.on("did-fail-load", (_e, code, desc, url) =>
    console.error(`[main] loadURL failed code=${code} desc=${desc} url=${url}`),
  );
  mainWindow.webContents.on("did-finish-load", () =>
    console.log("[main] page load complete"),
  );

  const url = IS_DEV
    ? `http://localhost:${VITE_PORT}/editor.html`
    : `file://${path.join(PROJECT_ROOT, "dist-editor", "editor.html")}`;
  console.log(`[main] loadURL: ${url}`);
  await mainWindow.loadURL(url);
  console.log("[main] loadURL returned");

  if (IS_DEV) {
    mainWindow.webContents.openDevTools({ mode: "detach" });
  }
}

function killChildren() {
  for (const p of childProcs) {
    try {
      if (!p.killed) p.kill("SIGTERM");
    } catch {
      // ignore
    }
  }
}

app.whenReady().then(async () => {
  try {
    await seedWritableDirs();
    await startServices();
    await createWindow();
  } catch (err) {
    console.error("[main] startup failed:", err);
    app.quit();
  }
});

app.on("window-all-closed", () => {
  killChildren();
  app.quit();
});

app.on("before-quit", killChildren);

process.on("SIGINT", () => {
  killChildren();
  process.exit(0);
});
