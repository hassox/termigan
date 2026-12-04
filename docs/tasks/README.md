# Termigan task backlog

This directory tracks post-`v0.1.2` tasks. Each task lives in its own file (`TXX-<slug>.md`) so parallel branches or workers can update task status without merge conflicts. This directory is internal documentation and is excluded from the npm package by the explicit `"files"` allowlist in `package.json`.

## Task file format

Each task file uses YAML frontmatter as its single source of truth:

- `id`: Stable identifier (`T01`..`T35`).
- `title`: Short imperative task summary.
- `priority`:
  - `P0`: Security issue, crash/OOM vector, or silent data/render corruption.
  - `P1`: High-impact bug, core performance bottleneck, key modern TUI protocol, or critical CI/packaging gap.
  - `P2`: Secondary VT feature, host API expansion, visual polish, or extended verification.
  - `P3`: Nice-to-have UX, accessibility, custom element expansion, or hosted playground.
- `status`: `todo`, `in_progress`, `blocked`, `done`, or `dropped`.
- `area`: Affected layers (`core`, `platform`, `web`, `tests`, `ci`, `packaging`, `docs`).
- `gateways`: Affected formal gateway models (`G1`..`G6`), or `[]`.
- `depends_on`: Direct blocking task IDs. No higher-priority task depends on a lower-priority task.
- `files`: Primary files expected to change (used to avoid edit conflicts when scheduling parallel work).

When implementing any task that crosses a gateway, follow the strict sequence in `AGENTS.md`: requirements -> state chart -> TLA+ verification (`make models`) -> failing tests -> implementation -> `make test` and `make test-pack`.

## Priority summary

| Priority | Count | Tasks |
|---|---:|---|
| `P0` | 5 | `T01`–`T05` |
| `P1` | 15 | `T06`–`T18`, `T31`, `T32` |
| `P2` | 11 | `T19`–`T27`, `T33`, `T34` |
| `P3` | 4 | `T28`–`T30`, `T35` |

## All tasks

| ID | Priority | Status | Wave | Area | Gateways | Depends on | Task |
|---|---|---|---:|---|---|---|---|
| [T01](T01-sanitize-bracketed-paste.md) | P0 | done | 0 | core | G5 | — | Sanitize bracketed paste escape sequences |
| [T02](T02-bound-terminal-dimensions.md) | P0 | done | 0 | core, web | G2, G4, G6 | — | Bound terminal dimensions (`cols`, `rows`) |
| [T03](T03-ssr-guard-custom-element.md) | P0 | done | 0 | web | — | — | Guard `TermiganViewerElement` for SSR and Node imports |
| [T04](T04-strict-utf8-validation.md) | P0 | done | 0 | core | G1 | — | Reject overlong UTF-8, surrogates, and emit `U+FFFD` on `ESC` |
| [T05](T05-colon-sgr-subparameters.md) | P0 | done | 0 | core | G1, G2 | — | Parse colon-separated CSI and SGR subparameters |
| [T06](T06-wasm-cache-eviction-streaming.md) | P1 | done | 0 | web | G3 | — | Evict failed WASM fetch cache entries and prefer streaming compile |
| [T07](T07-webfont-dpr-rowcache.md) | P1 | done | 0 | web | G4 | — | Re-measure WebFonts, track DPR changes, and fix `_rowCache` blanking |
| [T08](T08-mouse-wheel-hover-contextmenu.md) | P1 | done | 0 | core, web | G2, G4, G5 | — | Fix mouse wheel, hover (`?1003h`), motion dedup, and right-click menu |
| [T09](T09-scroll-region-scrollback.md) | P1 | done | 0 | core | G2 | — | Restrict scrollback eviction to full-height scroll up |
| [T10](T10-explicit-free-list-allocator.md) | P1 | done | 0 | platform | G3 | — | Replace linear allocator scan with explicit free list and overflow checks |
| [T11](T11-streaming-parser-dispatch.md) | P1 | done | 1 | core | G1 | `T04`, `T05` | Stream VT parser actions directly without per-byte list allocations |
| [T12](T12-ring-buffer-scrollback.md) | P1 | done | 1 | core | G2 | `T09` | Replace O(n) scrollback `drop_first` with ring buffer |
| [T13](T13-flat-frame-batched-canvas.md) | P1 | done | 1 | web | G3 | `T07`, `T08` | Use flat frame buffers and batched Canvas 2D painting |
| [T14](T14-selection-and-clipboard-fixes.md) | P1 | done | 2 | core, web | G2, G5 | `T12`, `T13` | Fix selection stability, wide-char double-click, logical triple-click, and paste |
| [T15](T15-synchronized-output-2026.md) | P1 | done | 1 | core, web | G2, G4 | `T08` | Add synchronized output (`DEC ?2026h/l`) |
| [T16](T16-unicode-width-graphemes.md) | P1 | done | 2 | core, web | G2 | `T04`, `T13` | Update Unicode widths and preserve combining marks and grapheme clusters |
| [T17](T17-kitty-keyboard-modify-other-keys.md) | P1 | done | 1 | core, web | G2, G5 | `T01` | Support modified keys and Kitty keyboard protocol |
| [T18](T18-osc-color-and-decrqm-queries.md) | P1 | done | 0 | core, platform, web | G2, G5 | — | Reply to `OSC 10/11 ; ?` color queries and `DECRQM` mode queries |
| [T19](T19-focus-reporting-1004.md) | P2 | done | 1 | core, web | G2, G5 | `T08` | Add focus reporting (`DEC ?1004h/l`) |
| [T20](T20-bell-event-callback.md) | P2 | done | 1 | core, web | G2 | `T08` | Emit `onBell` callback for `BEL` (`0x07`) |
| [T21](T21-osc8-hyperlinks-osc52-clipboard.md) | P2 | done | 2 | core, web | G1, G2, G5 | `T11`, `T13` | Expose OSC 8 hyperlinks and OSC 52 clipboard host callbacks |
| [T22](T22-osc133-shell-integration.md) | P2 | done | 2 | core, platform, web | G2 | `T12` | Record OSC 133 shell integration prompt markers |
| [T23](T23-classic-vt-and-extended-sgr.md) | P2 | done | 2 | core, web | G2 | `T05`, `T13` | Add custom tab stops, `DECSTR`, reverse video, and extended SGR underlines |
| [T24](T24-runtime-theme-and-font-api.md) | P2 | done | 1 | web | G4 | `T07` | Add runtime `setTheme`, `setFontSize`, `setMinFontSize`, `setFontFamily`, and `boldIsBright` |
| [T25](T25-scroll-buffer-selection-apis.md) | P2 | done | 3 | web | G4, G5 | `T14` | Add scroll, buffer, paste, and selection host APIs |
| [T26](T26-scrollback-search-highlights.md) | P2 | done | 4 | core, platform, web | G2, G4 | `T12`, `T13`, `T25` | Add pure-Roc scrollback search and canvas match highlights |
| [T27](T27-geometric-box-drawing-and-cursor.md) | P2 | done | 2 | web | — | `T13` | Draw geometric box-drawing and block glyphs and fix wide, styled, and blinking cursor |
| [T28](T28-touch-and-drag-autoscroll.md) | P3 | done | 4 | web | G4, G5 | `T14`, `T25` | Add touch scrolling, tap-to-focus, and selection drag-edge auto-scroll |
| [T29](T29-custom-element-attributes.md) | P3 | done | 2 | web | — | `T03`, `T24` | Expand `<termigan-viewer>` attributes with `observedAttributes` |
| [T30](T30-accessibility-live-region.md) | P3 | done | 4 | web | — | `T25` | Add opt-in accessibility live output region |
| [T31](T31-fix-npm-readme-screenshot.md) | P1 | done | 0 | packaging, docs | — | — | Fix broken README screenshot image on npm |
| [T32](T32-ci-types-ssr-bundler-fuzz.md) | P1 | done | 1 | ci, tests | — | `T02`, `T03` | Add CI `tsc` check, SSR and bundler smoke tests, and WASM fuzzer |
| [T33](T33-cross-browser-ci-matrix.md) | P2 | done | 2 | ci, tests | — | `T32` | Add Firefox and WebKit browser CI checks |
| [T34](T34-vt-conformance-and-benchmarks.md) | P2 | done | 0 | tests, docs | — | — | Add VT conformance checks and performance benchmark harness |
| [T35](T35-github-pages-playground.md) | P3 | done | 2 | docs, ci | — | `T24` | Host static GitHub Pages interactive playground |

## Execution waves (by blocking dependency depth)

- **Wave 0 (complete — 13/13 merged in PR #1):** `T01`, `T02`, `T03`, `T04`, `T05`, `T06`, `T07`, `T08`, `T09`, `T10`, `T18`, `T31`, `T34`
- **Wave 1 (complete — 9/9 merged in PR #2):** `T11`, `T12`, `T13`, `T15`, `T17`, `T19`, `T20`, `T24`, `T32`
- **Wave 2 (complete — 9/9 merged in PR #3):** `T14`, `T16`, `T21`, `T22`, `T23`, `T27`, `T29`, `T33`, `T35`
- **Wave 3 (complete — 1/1 merged in PR #4):** `T25`
- **Wave 4 (complete — 3/3 done on `wave-4`; all 35/35 tasks complete):** `T26`, `T28`, `T30`

## Conflict-free parallel tracks for Wave 0

Tasks inside Wave 0 have no blocking dependencies, but some edit the same files. Grouping by primary file ownership gives eight parallel tracks with zero edit conflicts:

| Track | Owns | Sequence inside track |
|---|---|---|
| A | `core/KeyEncoder.roc` | `T01` (then Wave 1: `T17`) |
| B | `platform/host.c` | `T10` |
| C | `core/Parser.roc`, `core/Style.roc` | `T04` -> `T05` (then Wave 1: `T11`) |
| D | `core/Terminal.roc` | `T02` -> `T09` -> `T18` (then Wave 1: `T12`) |
| E | `web/wasm-bridge.js` | `T06` |
| F | `web/termigan.js`, `web/canvas-renderer.js` | `T03` -> `T07` -> `T08` (then Wave 1: `T13`) |
| G | `README.md` | `T31` |
| H | `tests/bench-wasm.mjs`, `docs/verification/` | `T34` (capture baseline before `T10`–`T13`) |

Note: `T02` also touches `web/viewport-controller.js` and `web/pty-socket.js`; `T08` also touches `web/viewport-controller.js` and `web/wasm-bridge.js`. Start `T02`, `T06`, and `T03` first in tracks D, E, and F so `T08` merges after `T02` and `T06`.

## Dependency graph

```mermaid
flowchart LR
  T01["T01 P0 Paste sanitize"] --> T17["T17 P1 Kitty keys"]

  T02["T02 P0 Bound size"] --> T32["T32 P1 CI tsc/SSR/fuzz"]
  T03["T03 P0 SSR guard"] --> T32
  T03 --> T29["T29 P3 Element attrs"]
  T32 --> T33["T33 P2 Cross-browser CI"]

  T04["T04 P0 Strict UTF-8"] --> T11["T11 P1 Streaming parser"]
  T04 --> T16["T16 P1 Unicode/graphemes"]
  T05["T05 P0 Colon SGR"] --> T11
  T05 --> T23["T23 P2 Classic VT/SGR"]

  T09["T09 P1 Scroll region eviction"] --> T12["T12 P1 Ring scrollback"]
  T12 --> T14["T14 P1 Selection fixes"]
  T12 --> T22["T22 P2 OSC 133 marks"]
  T12 --> T26["T26 P2 Search highlights"]

  T07["T07 P1 Font/DPR/cache"] --> T13["T13 P1 Batched canvas"]
  T07 --> T24["T24 P2 Runtime theme/font"]
  T24 --> T29
  T24 --> T35["T35 P3 Pages playground"]

  T08["T08 P1 Mouse wheel/hover"] --> T13
  T08 --> T15["T15 P1 Sync output 2026"]
  T08 --> T19["T19 P2 Focus events 1004"]
  T08 --> T20["T20 P2 onBell callback"]

  T11 --> T21["T21 P2 OSC 8 and 52"]
  T13 --> T14
  T13 --> T16
  T13 --> T21
  T13 --> T23
  T13 --> T26
  T13 --> T27["T27 P2 Box-drawing/cursor"]

  T14 --> T25["T25 P2 Host APIs"]
  T14 --> T28["T28 P3 Touch/autoscroll"]
  T25 --> T26
  T25 --> T28
  T25 --> T30["T30 P3 A11y live region"]

  T06["T06 P1 WASM cache"]
  T10["T10 P1 Free-list alloc"]
  T18["T18 P1 OSC 10/11 + DECRQM"]
  T31["T31 P1 npm screenshot"]
  T34["T34 P2 Conformance/bench"]
```

## Critical path

The longest dependency chain is five steps:

`T07` or `T08` -> `T13` (batched canvas) -> `T14` (selection stability) -> `T25` (host APIs) -> `T26` (search highlights) / `T28` (touch/autoscroll) / `T30` (a11y).
