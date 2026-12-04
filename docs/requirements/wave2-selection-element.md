# Wave 2 selection stability, clipboard paste, and custom element requirements

These requirements specify Wave 2 Track 1 (`T14` selection stability, wide-character double-click, logical triple-click, and clipboard API paste in `web/termigan.js`, and `T29` `<termigan-viewer>` attributes and `observedAttributes` in `web/termigan.js` and `types/index.d.ts`).

## T14: Selection stability, wide-character double-click, logical triple-click, and paste

- REQ-W2-140: The viewer tracks `lastEvictedCount` from the 44-byte binary frame header (`frame.evictedCount`, bytes `40..43`, `Uint32`). `lastEvictedCount` initializes to `null`, resets to `0` on `viewer.reset()`, resets to `null` on grid resize and on alternate screen entry, and establishes its baseline from `frame.evictedCount` on the first normal-screen frame after initialization, resize, or alternate-screen exit without shifting selection.
- REQ-W2-141: On each normal-screen frame flush with a non-null `lastEvictedCount` (including frames deferred by synchronized output `DEC ?2026h` so evictions are reconciled once per counter advance), the viewer computes the unsigned 32-bit modular delta `evictedDelta = (frame.evictedCount - lastEvictedCount) >>> 0` and updates `lastEvictedCount = frame.evictedCount`.
- REQ-W2-142: When `evictedDelta > 0` on the normal screen and a selection exists:
  - Both `startAbsRow` and `endAbsRow` shift upward by `evictedDelta` (`absRow - evictedDelta`).
  - If `Math.max(startAbsRow, endAbsRow) < 0` (selection fully evicted), the viewer clears `selection` to `null`, ends any active drag (`selecting = false`), and clears the renderer selection.
  - If `Math.min(startAbsRow, endAbsRow) < 0` and `Math.max(startAbsRow, endAbsRow) >= 0` (selection partially evicted), the viewer clamps the evicted endpoint to `{ absRow: 0, col: 0 }`. When not actively dragging (`!selecting`), the viewer normalizes the surviving endpoints so `(startAbsRow, startCol) <= (endAbsRow, endCol)`. When actively dragging (`selecting`), the viewer keeps the anchor in `startAbsRow`/`startCol` and the moving point in `endAbsRow`/`endCol` while guaranteeing both row indices are `>= 0`.
  - When updating the renderer after shifting, the viewer passes `selection` only if `hasActiveSelection()` is `true` and `null` otherwise (so an undragged single-click anchor does not render a selection highlight before movement).
  - Neither `getSelectedText()` nor `CanvasRenderer` ever receives a negative `absRow`.
- REQ-W2-143: On normal-screen `ESC c` (RIS), where `frame.evictedCount` resets to `0` and `frame.scrollbackLen` drops to `0`, active selection is cleared both when `lastEvictedCount > 0` (large unsigned wrap delta clears all in-range rows) and when `prevScrollbackLen - frame.scrollbackLen > evictedDelta` (including `lastEvictedCount === 0` or near-`2^32` wraparound). On `CSI 3 J` (clear scrollback), `evictedDelta` equals the cleared scrollback length, so live-grid selections stay aligned on their lines, scrollback-only selections clear, and mixed selections clamp to `{ absRow: 0, col: 0 }`.
- REQ-W2-144: Whenever `frame.altScreen` changes (`prevAltScreen !== null && prevAltScreen !== frame.altScreen`), the viewer clears `selection`, resets `selecting = false`, clears the renderer selection, and clears `visibleRows` on render so normal-screen selection never bleeds onto the alternate screen and alternate-screen selection never bleeds onto the normal screen.
- REQ-W2-145: When eviction, RIS, or screen-buffer transition alters or clears selection during a painted `flushRender()`, the viewer forces row repaint (`needFull || frame.scrollOffset > 0 || selectionChanged`) so selection highlights never remain stale on clean rows.
- REQ-W2-146: `web/termigan.js` keeps a lightweight `visibleRows` array sized to `currentRows`, populated from `frame.dirtyRows` on painted flushes (without modifying `web/canvas-renderer.js`) and cleared on grid resize, `viewer.reset()`, and screen-buffer transitions.
- REQ-W2-147: Double-click (`event.detail === 2`) calls `selectWordAt(visRow, absRow, col)` and inspects `visibleRows[visRow]` directly by grid column `0..currentCols - 1` using `readCell(row, c)`:
  - If the clicked cell has `width === 0` (continuation half of a wide glyph) and `col > 0`, step left to its lead cell (`width > 0`).
  - Word codepoints match ASCII `[A-Za-z0-9_./:-]` or non-ASCII Unicode letters and numbers (`[\p{L}\p{N}]`, guarding `cp <= 0x10ffff`).
  - When the lead cell is a word codepoint, expand `start` left and `end` right across contiguous word cells, stepping over `width === 0` continuation cells and extending `end` to `lead + 1` whenever the last selected word cell has `width === 2` (within `rowCols - 1`).
  - When the lead cell is whitespace, punctuation, symbol/emoji, or non-word, select that single glyph: `[anchor, anchor + 1]` if `width === 2` (within `rowCols - 1`), else `[anchor, anchor]`.
  - If `visibleRows[visRow]` is absent, select `[clampedCol, clampedCol]`.
- REQ-W2-148: Triple-click (`event.detail >= 3`) expands across contiguous soft-wrapped physical rows within the visible window `0..currentRows - 1`:
  - Walk `startVis` backward from `visRow` while `startVis > 0` and `visibleRows[startVis - 1]?.wrapped === true`.
  - Walk `endVis` forward from `visRow` while `endVis + 1 < currentRows` and `visibleRows[endVis]?.wrapped === true`.
  - Set `selection = { startAbsRow: absRowFromVisible(startVis), startCol: 0, endAbsRow: absRowFromVisible(endVis), endCol: currentCols - 1, dragged: true }`.
- REQ-W2-149: `pasteFromClipboardApi()` checks `disposed` and non-empty `text` after `await navigator.clipboard.readText()`. If `!disposed && text`, it clears active selection (`clearSelection()`) and scrolls to bottom (`viewport.scrollToBottom(); scheduleRender(true);` when `viewport.scrollOffset > 0`) before calling `engine.encodePaste(text)` and emitting `"input"`, matching `onPaste`. If `disposed` is `true`, `text` is empty, or `readText()` rejects, it makes no state changes and emits no `"input"`.

## T29: `<termigan-viewer>` attributes and `observedAttributes`

- REQ-W2-290: On connection, `TermiganViewerElement.connectedCallback()` reads `wasm-url`, `cols`, `rows`, `font-size`, `min-font-size`, `scrollback-cap`, `font-family`, `size-mode`, and `expanded`.
  - `scrollback-cap="0"` passes `scrollbackCap: 0` (does not coerce `0` to `10000`). Absent, blank, negative, or non-finite values omit `scrollbackCap` so `createTermiganViewer` uses its default `10000`.
  - Non-empty trimmed `font-family` passes `fontFamily`; absent or blank values omit `fontFamily`.
  - `min-font-size` parses with `Number(attr) || 6` (matching `font-size`, `cols`, and `rows` conventions and `ViewportController` clamping).
- REQ-W2-291: Once `createTermiganViewer` resolves (and the element is still connected in the same connection generation), `TermiganViewerElement` stores `this._viewer`, applies any initial `size-mode` (`"mirror"` or `"fit"` only) and `expanded` (`attr !== null && attr !== "false"`), and applies any observed attribute mutated while initialization was pending.
- REQ-W2-292: `TermiganViewerElement.observedAttributes` returns `["cols", "rows", "size-mode", "font-size", "min-font-size", "font-family", "expanded"]`.
- REQ-W2-293: `attributeChangedCallback(name, oldValue, newValue)` is a no-op when `oldValue === newValue` or `this._viewer` is `null`. When `this._viewer` is initialized:
  - `"cols"` calls `setRemoteSize(newValue, null)` (preserving current remote rows).
  - `"rows"` calls `setRemoteSize(null, newValue)` (preserving current remote cols).
  - `"size-mode"` calls `setSizeMode(newValue)` only when `newValue === "mirror" || newValue === "fit"` (invalid or removed values are ignored without throwing).
  - `"font-size"` calls `setFontSize(newValue)`.
  - `"min-font-size"` calls `setMinFontSize(newValue)`.
  - `"font-family"` calls `setFontFamily(newValue)` when `newValue !== null`.
  - `"expanded"` calls `setExpanded(newValue !== null && newValue !== "false")`.
- REQ-W2-294: Rapid disconnect and reconnect before an in-flight `createTermiganViewer` resolves disposes the stale viewer instance and resolves the superseded promise to `null`.
- REQ-W2-295: Importing `web/termigan.js` in Node/SSR environments where `HTMLElement` and `customElements` are undefined keeps working via `HTMLElementBase`.
- REQ-W2-296: `types/index.d.ts` declares `observedAttributes`, `connectedCallback`, `disconnectedCallback`, and `attributeChangedCallback` on `TermiganViewerElement`.
