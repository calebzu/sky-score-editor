/**
 * TypeScript wrapper for the Electron preload bridge. Degrades automatically in the browser build (no preload).
 *
 * Usage:
 *   import { openFile, showInFolder, isElectron } from "./electronShell";
 *   await openFile("out/demo.mp4");
 *
 * Preload lives in electron/preload.js; under sandbox it exposes window.electronAPI via contextBridge.
 */

interface ElectronAPI {
  openFile: (path: string) => Promise<string>; // "" = OK, non-empty = error description
  showInFolder: (path: string) => Promise<void>;
  isElectron: true;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

export const isElectron: boolean = typeof window !== "undefined" && Boolean(window.electronAPI?.isElectron);

/** Open a file with the system default app. Electron: shell.openPath. Browser: open the file:// URL in a new tab. */
export async function openFile(absolutePath: string): Promise<string> {
  if (window.electronAPI) {
    return await window.electronAPI.openFile(absolutePath);
  }
  // Browser fallback (usually blocked by sandbox; kept only as an escape hatch)
  const url = `file:///${absolutePath.replace(/\\/g, "/")}`;
  window.open(url, "_blank");
  return "";
}

/** Reveal and select a file in its folder. Electron only; the browser has no equivalent capability. */
export async function showInFolder(absolutePath: string): Promise<void> {
  if (window.electronAPI) {
    return await window.electronAPI.showInFolder(absolutePath);
  }
  // The browser can't do this, so prompt the user to do it manually
  // eslint-disable-next-line no-alert
  alert(`Please open this path manually:\n${absolutePath}`);
}
