/**
 * Electron preload: exposes a safe shell API to the renderer within the contextIsolation sandbox.
 *
 * The renderer (src/editor/**) calls `window.electronAPI.openFile(path)` /
 * `window.electronAPI.showInFolder(path)` to launch the system default player / file explorer.
 *
 * Security contract: path must be an absolute path within the range the main process allows -- the main
 * process's ipcMain.handle does the bounds check internally (only PROJECT_ROOT/out/ is allowed). preload
 * holds no policy, it is just the bridge.
 */

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("electronAPI", {
  /** Open a file with the system default app (mp4 -> default player). Returns Promise<string>: "" = OK, non-empty = error description. */
  openFile: (path) => ipcRenderer.invoke("shell:openPath", path),
  /** Reveal and select the file in the file explorer (Windows) / Finder (macOS). No return value. */
  showInFolder: (path) => ipcRenderer.invoke("shell:showItemInFolder", path),
  /** Flag: the renderer can check `window.electronAPI.isElectron === true` to detect the desktop environment (absent in the browser build). */
  isElectron: true,
});
