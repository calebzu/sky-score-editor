# Sky Score Editor v0.1.1

An **offline Windows desktop app** that turns
**Sky: Children of the Light** sheet music into a play-along visualization video:
a full-screen, page-turning **numbered-notation (简谱)** score with the current beat
highlighted, set to a synthesized grand-piano track.

## What's new in 0.1.1

- **Keyboard column delete.** With a cell selected, press **Delete** (or **Backspace**) to delete
  that column; hold it down to delete consecutively (the cursor stays put and eats forward).
  **Esc** closes the keypad popover. The popover's "Delete col" button still works as before.
- **Faster consecutive deletes.** Held-Delete is now coalesced to one re-render per frame, and bars
  before the deletion point are skipped during re-render — no more jank when deleting long stretches.
- **BPM upper limit removed.** The editor BPM field accepts any positive value (previously capped at
  400). The grid BPM is a column rate (for `columns`-variant songs it is musicBPM×4, often above 400),
  so the old cap rejected legitimate songs. Audio synthesis is unaffected by BPM magnitude.

## Downloads

| File | Use |
| --- | --- |
| **SkyScoreEditor-0.1.1-portable.exe** (~193 MB) | No install — double-click to run. |
| **SkyScoreEditor-0.1.1-setup.exe** (~194 MB) | Installer with Start-menu + desktop shortcuts. |

> The builds are **not code-signed**, so Windows SmartScreen may warn on first launch —
> click **More info → Run anyway**. Everything runs **offline**; no Chrome download is
> needed (a Chrome Headless Shell is bundled for rendering).

## What's inside

- Edit a numbered-notation score, or import a Sky community sheet and convert it to playable keys.
- Simplify dense parts to Sky's three-finger limit (max three keys at once).
- Synthesize a real grand-piano track (Salamander Grand Piano samples, CC-BY 3.0).
- Render a 1280×720 MP4 with a page-turning score and a smooth, beat-locked playhead.
- Your songs and videos live in `%APPDATA%\Sky Score Editor\` and survive reinstalls.

## Notes

- Windows x64 only in this release.
- Source code is MIT-licensed; bundled components keep their own licenses
  (see `NOTICE.md` — notably Remotion and the CC-BY piano samples).

Built for the Sky (光遇) community. Not affiliated with thatgamecompany.
