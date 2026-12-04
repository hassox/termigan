# Wave 0 web shell requirements

These requirements specify the web shell and binary frame header changes for Wave 0 Track 5 (T02 JS side, T03, T06, T07, and T08).

## T02: Bounded terminal dimensions (web shell)

- REQ-W0-020: `web/viewport-controller.js` defines explicit upper bounds `MAX_COLS = 1024` and `MAX_ROWS = 512`, matching the Roc core limits.
- REQ-W0-021: Dimension clamping converts values using `Number.isFinite` and `Math.trunc` rather than bitwise `| 0`, so values above `2^31 - 1` clamp to `MAX_COLS` or `MAX_ROWS` instead of wrapping negative.
- REQ-W0-022: `ViewportController` constructor, `ViewportController.setRemoteSize`, `ViewportController.proposeFitSize`, `createTermiganViewer` initial `cols`/`rows`, and `WasmTerminalEngine` creation and `resize` all clamp `cols` to `1..=1024` and `rows` to `2..=512`. Non-finite or blank inputs resolve to the documented fallback (`80`/`24` on creation, previous remote size on `setRemoteSize`, `1`/`2` on `proposeFitSize`).

## T03: SSR and Node import safety

- REQ-W0-030: Importing `web/termigan.js` (and the `"termigan"` package entry point) in Node or SSR runtimes without DOM globals (`HTMLElement`, `customElements`, `window`, `document`) succeeds without throwing.
- REQ-W0-031: When `HTMLElement` is a function (browser environments), `TermiganViewerElement` extends `HTMLElement` and registers as `<termigan-viewer>` when `customElements` is present and the tag is unregistered.
- REQ-W0-032: `types/index.d.ts` accurately reflects the exported `TermiganViewerElement` class.

## T06: WASM module cache eviction and streaming compilation

- REQ-W0-060: When `loadTermiganModule(url)` fails during `fetch`, returns a non-OK HTTP status, or fails during WebAssembly compilation, `url` is evicted from `moduleCache` before the rejection settles to callers so subsequent calls retry cleanly.
- REQ-W0-061: Eviction checks promise identity (`moduleCache.get(url) === promise`) so a stale rejection never deletes a newer cache entry.
- REQ-W0-062: When `typeof WebAssembly.compileStreaming === "function"`, `loadTermiganModule` compiles from the fetched response via `WebAssembly.compileStreaming`. When streaming compilation rejects (for example, due to a non-`application/wasm` MIME type), it falls back to `response.arrayBuffer()` and `WebAssembly.compile` without issuing a second network fetch.
- REQ-W0-063: Streaming compilation uses `response.clone()` when available and cleanly handles mock `fetch` responses that omit `.clone()`.

## T07: WebFont re-measurement, DPR tracking, and `_rowCache` invalidation

- REQ-W0-070: `CanvasRenderer` initializes active `_cellWidth` and `_cellHeight` from its measured `_baseMetrics` and exposes `refreshBaseMetrics()`, which re-measures both `_baseFontSize` and the active `_fontSize` and returns `true` when any cell dimension changed.
- REQ-W0-071: `createTermiganViewer` subscribes to `document.fonts.ready` and `document.fonts` `"loadingdone"` events when `document.fonts` is available. On load completion, if not disposed, it refreshes metrics, updates layout when metrics changed, and schedules a full render so glyphs paint with the loaded font.
- REQ-W0-072: `createTermiganViewer` tracks `window.devicePixelRatio` changes for both inline and expanded viewers via `window.matchMedia("(resolution: <dpr>dppx)")` (re-arming after each change) and inside the `window` `"resize"` handler.
- REQ-W0-073: Whenever `renderer.resizeCanvas(...)` reports `changed === true` (which wipes `_rowCache`), both `syncLayout()` and `flushRender()` force a full WASM frame (`forceFull = true`) before painting, so unchanged rows are never blanked. Cached repaints also schedule a full render instead of painting an empty cache after a DPR change.
- REQ-W0-074: `dispose()` removes the `document.fonts` `"loadingdone"` listener and active `matchMedia` DPR listener, and guards pending `document.fonts.ready` callbacks with `disposed`.

## T08: Mouse wheel, hover (`?1003h`), motion deduplication, and context menu

- REQ-W0-080: `FrameCodec.encode_frame` encodes mouse tracking granularity in reserved header byte 30 (`0` = `Off`, `1` = `Click` `?1000`, `2` = `ButtonMotion` `?1002`, `3` = `AnyMotion` `?1003`) and writes `0` at byte 31, while preserving the 36-byte header and bit 4 (`mouseActive`) in byte 28.
- REQ-W0-081: `decodeFrame` exposes `mouseMode` (`0..3`) alongside `mouseActive`.
- REQ-W0-082: `ViewportController.handleWheel(deltaLines, altScreen, mouseActive = false, shiftKey = false)` forwards wheel lines when `altScreen` is `true` or when `mouseActive` is `true` and `shiftKey` is `false`. On the normal screen, `Shift+wheel` scrolls normal scrollback even while mouse mode is active. Default parameter values preserve existing two-argument callers.
- REQ-W0-083: While `mouseMode === 3` (`AnyMotion` / `?1003h`), no mouse button is held, no selection drag is active, `event.shiftKey` is `false`, and the pointer is inside the canvas bounding rectangle, `mousemove` emits motion events with `button = 3` (which encodes `3 + 32 = 35` in `KeyEncoder.encode_mouse`).
- REQ-W0-084: Consecutive mouse motion events (both button drag and `?1003h` hover) with identical `(col, row, button, mods)` are suppressed. The deduplication key resets on `mousedown`, `mouseup`, `mouseleave`, leaving the canvas bounds during hover, holding `Shift` during hover, `reset()`, and any `mouseMode` transition.
- REQ-W0-085: `contextmenu` on `root` calls `event.preventDefault()` when `mouseActive` is `true` and `event.shiftKey` is `false`, and allows the default browser context menu otherwise. The `contextmenu` and `mouseleave` listeners are removed on `dispose()`.
