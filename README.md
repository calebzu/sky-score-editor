# Sky Score Editor

Turn **Sky: Children of the Light** sheet music into a play-along **video** — a
full-screen, page-turning **numbered-notation (简谱)** score with the current beat
highlighted, set to a synthesized grand-piano track. Everything runs **offline**.

把**光遇**的曲谱做成「弹奏可视化视频」：翻页式数字简谱 + 当前拍高亮 + 真钢琴音色，全程离线、一键导出 MP4。

> ### 🎹 在线版（免安装，打开就能用）→ **https://skyscore.dpdns.org**
> ### 🎹 Try it online (no install needed) → **https://skyscore.dpdns.org**

![app icon](build/icon.png)

**[中文说明](#中文) ｜ [English](#english) ｜ [下载 / Download (日本語 · 한국어 · Tiếng Việt)](#其他语言下载--download-in-other-languages)**

---

## 中文

### 这是什么
一个把光遇曲谱（数字简谱 `.txt`）变成「跟弹视频」的小工具：满屏翻页的简谱、当前小节高亮、平滑的节拍指示，配上合成的钢琴音色——画面和声音共用一条时间线，永远对得上拍。免费做给喜欢光遇的人用。

### 给小白：怎么下载使用（Windows）
1. 打开本仓库的 **[Releases](../../releases)** 页面。
2. 下载其中一个：
   - `SkyScoreEditor-<版本>-portable.exe` —— **免安装**，双击就能跑。
   - `SkyScoreEditor-<版本>-setup.exe` —— 安装版（开始菜单 + 桌面快捷方式）。
3. 软件**没有做数字签名**，所以第一次打开 Windows SmartScreen 可能弹警告 —— 点 **「更多信息」→「仍要运行」** 即可。
4. 你编辑的曲子和导出的视频都存在 `%APPDATA%\Sky Score Editor\`，重装也不会丢。

> 不想下载？直接用**[在线版](https://skyscore.dpdns.org)**。

### 简谱格式速览
曲谱是纯 `.txt`，一个 header + 一行 `---` + 谱身：

```
name: 小星星
bpm: 120
beatsPerBar: 4
---
1 1 5 5 6 6 5 - |
4 4 3 3 2 2 1 - |
```

`1`–`7` 是音阶（do=1，每个默认一拍）；高音加上点 `'`，最高音两点 `''`（光遇没有低音，不要写下点 `,`）；`5_` 八分音符、`5__` 十六分、`5.` 附点；`-` 延长一拍；`0` 休止；`(1 3 5)` 和弦；`|` 小节线（仅视觉）。完整规则见下方英文 [The numbered-notation format](#the-numbered-notation-format)。

### 有问题怎么办
欢迎到 **[Issues](../../issues)** 提问题或报 bug。

---

## English

### What it does

- **Edit** a numbered-notation score in a grid editor, or **import** a Sky community
  sheet (the in-app library / pasted JSON) and convert it to playable key events.
- **Simplify** dense parts to Sky's three-finger reality (max three keys at once).
- **Synthesize** a real grand-piano track from the score (Salamander samples).
- **Render** a 1280×720 MP4: the score scrolls page by page (3 rows per page), the
  current bar sits on a soft highlight bar, and a smooth playhead tracks the beat —
  audio and visuals share one timeline, so they always stay in sync.

> Prefer the browser? Use the **[online version](https://skyscore.dpdns.org)** — no install.

### Download & run (Windows)

Grab a Windows build from the [**Releases**](../../releases) page:

| File | What it is |
| --- | --- |
| `SkyScoreEditor-<version>-portable.exe` | No install — double-click to run. |
| `SkyScoreEditor-<version>-setup.exe` | Installer (Start-menu + desktop shortcut). |

The builds are **not code-signed**, so Windows SmartScreen may warn on first launch.
Click **More info → Run anyway**. Your edited songs and rendered videos are written to
`%APPDATA%\Sky Score Editor\` and survive reinstalls.

### The numbered-notation format

Scores are plain `.txt` files with a header and a body separated by a line of `---`:

```
name: Twinkle Twinkle
bpm: 120
beatsPerBar: 4
---
1 1 5 5 6 6 5 - |
4 4 3 3 2 2 1 - |
```

**Token rules**

- `1`–`7` — scale degrees, one beat each (movable-do, `1` = do).
- **Octave dots (3 tiers — Sky has no low register):**
  - no dot → Sky keys 1–7 (middle),
  - one dot `'` → keys 8–14 (high),
  - two dots `''` → key 15 (top `do`).
  Never write a *low* dot `,` — Sky can't play below the middle octave.
- **Duration suffixes:** `5_` eighth (½ beat), `5__` sixteenth (¼), `5.` dotted (×1.5);
  combinable, e.g. `5_.` = ¾ beat.
- `-` — tie/extend the previous note by one beat (`5 - - -` = a 4-beat note).
- `0` — rest (one beat; suffixes allowed, e.g. `0_`).
- `(1 3 5)` — chord (notes on the same beat; suffix allowed: `(1 3 5)_`).
- `{a b c}` — triplet / tuplet, splitting one beat evenly.
- `|` — bar line (visual only); `#` — comment (but `#1`–`#7` are sharps).

Sky has only **15 white keys** (two octaves, C4–C6). Accidentals (`#`/`b`) can't be
played, so a Sky score should stick to `1–7` plus octave dots; the parser keeps `#`/`b`
only for generality.

### Build from source

Requires Node.js + npm.

```bash
npm install        # install dependencies
npm test           # run the parser/converter/editor unit tests (vitest)
npm run desktop    # launch the Electron app (dev)
npm run dist       # build the Windows portable + installer into release/
```

Notes for building the installers:

- **China network / GitHub flakiness:** electron-builder downloads its NSIS toolchain
  from GitHub, which is unreliable here. Point it at a mirror:

  ```bash
  set ELECTRON_BUILDER_BINARIES_MIRROR=https://registry.npmmirror.com/-/binary/electron-builder-binaries/
  ```

- **Offline rendering:** the build bundles Remotion's **Chrome Headless Shell** as an
  extra resource and points the renderer at it (`--browser-executable`), so neither the
  build machine nor the end user ever downloads Chrome. `npm run desktop` will download
  it once on first render if it isn't already cached under `node_modules/.remotion/`.

### How it works

The parse layer is decoupled from the render layer:

- `src/parser/` — pure functions: text score → `Timeline` (no Remotion/React imports, unit-tested).
- `src/SkyScore.tsx`, `src/components/` — Remotion composition that draws the `Timeline` frame by frame.
- `scripts/synth.mjs` — synthesizes the `.wav` from the score (Salamander piano samples, pitch-shifted).
- `scripts/editor-server.mjs` — a tiny zero-dependency HTTP backend the editor talks to (save / synth / render / library proxy).
- `electron/main.cjs` — boots the backend and the editor window; in packaged builds it
  redirects all writes to a user-writable folder and serves the bundled Chrome.

### Troubleshooting

- **SmartScreen blocks the app** → the build is unsigned; choose **More info → Run anyway**.
- **App opens then nothing happens / closes instantly** → make sure
  `ELECTRON_RUN_AS_NODE` is *not* set in your environment (some dev tools export it
  globally; it forces Electron into Node-only mode). Launching from Explorer is fine.
- **Where are my videos?** → `%APPDATA%\Sky Score Editor\out\`. Edited songs are in
  `%APPDATA%\Sky Score Editor\public\songs\`.

### Questions & bugs

Please open a **[GitHub issue](../../issues)** — that's the best way to reach me.

### License & credits

- Source code: **MIT** — see [LICENSE](LICENSE).
- Piano samples: **Salamander Grand Piano** by Alexander Holm, **CC-BY 3.0**.
- Rendering: **Remotion** (its own license — free for individuals / small teams).
- Full third-party attributions: [NOTICE.md](NOTICE.md).

### Acknowledgments

Made for **Kuro**, who loves Sky — this whole thing started as a gift for you. 💛

Built for the Sky (光遇) community. Not affiliated with thatgamecompany.

---

## 其他语言下载 / Download in other languages

Quick download guide for non-Chinese / non-English speakers. Full details are in [Releases](../../releases).

**日本語** — [Releases](../../releases) ページから Windows 版をダウンロード →
`portable`（インストール不要）をダブルクリック → SmartScreen の警告が出たら
**「詳細情報」→「実行」** をクリック。ブラウザ版もあります → https://skyscore.dpdns.org

**한국어** — [Releases](../../releases) 페이지에서 Windows 버전 다운로드 →
`portable`(설치 불필요) 버전을 더블클릭 → SmartScreen 경고가 뜨면
**'추가 정보' → '실행'** 을 클릭하세요. 웹 버전도 있습니다 → https://skyscore.dpdns.org

**Tiếng Việt** — Tải bản Windows từ trang [Releases](../../releases) → nhấp đúp vào bản
`portable` (không cần cài đặt) → nếu SmartScreen cảnh báo, chọn
**"More info" → "Run anyway"**. Cũng có bản web → https://skyscore.dpdns.org
