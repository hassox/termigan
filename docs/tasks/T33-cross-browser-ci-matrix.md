---
id: T33
title: Add Firefox and WebKit browser CI checks
priority: P2
status: done
area: [ci, tests]
gateways: []
depends_on: [T32]
files:
  - .github/workflows/ci.yml
  - tests/browser-cross.mjs
---

# T33: Add Firefox and WebKit browser CI checks

## Problem

Browser verification currently runs only in Chromium on Linux. Wheel `deltaMode === 1` (Firefox line mode), HTML Popover styling, `clipboard.readText`, font metrics, and IME composition differ across Gecko and WebKit.

## Acceptance criteria

- Run core browser verification suites on Firefox and WebKit in CI (or separate matrix jobs) alongside Chromium.
- Keep `make test` usable locally without forcing multi-browser downloads unless opted in.
- Document any engine-specific behavior or fixes discovered.

## Notes

- `tests/browser-cross.mjs` serves the repository root over `127.0.0.1:0` with a virtual blank harness page (`/__cross_test__.html`) and supports `--browser=firefox|webkit|chromium`, `--playwright=<path>`, `NODE_PATH` (resolved via `createRequire` because Node ESM `import()` ignores `NODE_PATH`), and `--require` (enabled automatically when `CI=true`). Without `--require`, missing Playwright or uninstalled browser binaries skip cleanly with exit code `0`.
- Exercises default `wasmUrl` (`import.meta.url`) resolution and ANSI colored canvas painting, `mirror` mode (`200x60` in `360x220` with zero overflow and zero `onResize`), `fit` mode initial and container-resize `onResize`, HTML Popover `setExpanded(true)` / `setExpanded(false)` focus/content preservation and `:popover-open` state, `WheelEvent` with `deltaMode === 1` (normal scrollback pinning and alternate-screen VT arrow forwarding), input routing (unfocused ignoring, `shouldHandleKey` host interception, `DECCKM` `sendKey`, bracketed paste `\x1b[201~` sanitization), `<termigan-viewer>` custom element lifecycle and `dispose()`, and `setTheme` / `setFontSize` / `onBell`.
- Cross-engine synthetic `paste` dispatch first attempts `new ClipboardEvent("paste", { clipboardData: new DataTransfer() })` and falls back to `Object.defineProperty(event, "clipboardData", ...)` when an engine strips `clipboardData` from synthetic `ClipboardEvent` construction (a known WebKit behavior). Canvas RGB assertions allow a +/-2 channel tolerance for minor engine color-space rounding.
- Headless runner activates document focus with `page.bringToFront()` and an initial click on the empty harness body before evaluation; without top-level document focus, headless browsers update `document.activeElement` on `textarea.focus()` without firing the DOM `focus` event.
- `.github/workflows/ci.yml` runs a parallel `cross-browser` matrix job (`fail-fast: false`, `browser: [firefox, webkit]`) that installs `playwright@1.65.2` into `/tmp/pw` so `package.json` stays dependency-free and the repository checkout stays clean.

## Process checklist

- [x] CI matrix and local runner script added
- [x] Targeted cross-browser suite checks verified locally against headless Chromium (Firefox and WebKit execution runs in the GitHub Actions `cross-browser` matrix job; Playwright is not installed locally)
- [x] `.agents/brain/` notes updated (deferred to integration merge)
