# Sky Score Editor v0.1.0

First public release — an **offline Windows desktop app** that turns
**Sky: Children of the Light** sheet music into a play-along visualization video:
a full-screen, page-turning **numbered-notation (简谱)** score with the current beat
highlighted, set to a synthesized grand-piano track.

## Downloads

| File | Use |
| --- | --- |
| **SkyScoreEditor-0.1.0-portable.exe** (~193 MB) | No install — double-click to run. |
| **SkyScoreEditor-0.1.0-setup.exe** (~194 MB) | Installer with Start-menu + desktop shortcuts. |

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
