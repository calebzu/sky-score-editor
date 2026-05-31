# Third-Party Notices

Sky Score Editor's own source code is licensed under the MIT License (see
[LICENSE](LICENSE)). It bundles and builds on the following third-party
components, each under its own license.

## Audio samples — Salamander Grand Piano (CC-BY 3.0)

The piano sound is synthesized from the **Salamander Grand Piano** sample set by
**Alexander Holm**, licensed under the
[Creative Commons Attribution 3.0](https://creativecommons.org/licenses/by/3.0/)
license. The samples live in `public/samples/piano/`.

> Salamander Grand Piano — © Alexander Holm, CC-BY 3.0.

If you redistribute this project or its rendered output, keep this attribution.

## Rendering — Remotion

Video rendering uses **[Remotion](https://www.remotion.dev/)**. Remotion is
**not** MIT-licensed: it is free for individuals and for companies of up to three
people, and requires a company license for larger organizations. Review the
[Remotion license](https://github.com/remotion-dev/remotion/blob/main/LICENSE.md)
before using this project commercially. The Windows builds bundle Remotion and a
**Chrome Headless Shell** (used by Remotion to render frames) so rendering works
fully offline.

## Runtime — Electron & Chromium

The desktop app is built on **[Electron](https://www.electronjs.org/)** (MIT) and
ships the **Chromium** runtime (BSD-3-Clause and other licenses; see
`LICENSES.chromium.html` inside a build). The bundled Chrome Headless Shell is
distributed by the Chromium project under its own license.

## Libraries

- **React** / **React DOM** — MIT
- **Vite**, **Vitest**, **electron-builder** (build-time only) — MIT

## Community song sheets (not bundled)

The optional in-app song library fetches Sky community sheets at runtime from the
[Sky1984 Sheets Collection](https://github.com/Ai-Vonie/Sky1984-Sheets-Collection),
whose data collection (all sheet `.txt` / JSON files) is released into the **public
domain** under [The Unlicense](https://unlicense.org/) (see that repository's LICENSE).
The sheet *contents* are fetched at runtime and are **not** bundled here; this project
only ships a generated *index* of that collection (`public/library-index.json`) for
offline search, derived from the public-domain data. The bundled sample songs
(`public/songs/demo.txt`, `twinkle.txt`) are original / public-domain melodies.
