# Wave 3 host APIs requirements (`T25`, Gateways G4 and G5)

These requirements cover task `T25` (scroll, buffer extraction, selection, programmatic paste, and manual refit host APIs).

## Scrollback control and events (G4)

- **REQ-T25-1 (`scrollLines(delta)`).** Truncates finite numeric `delta` via `Math.trunc(delta)`. Negative `delta` scrolls up into older scrollback (`scrollOffset` increases); positive `delta` scrolls down toward the live bottom (`scrollOffset` decreases), matching `WheelEvent.deltaY` and `xterm.js`. Clamps `scrollOffset` to `0..=scrollbackLen` without 32-bit bitwise overflow. Non-finite values, `0`, `disposed`, and active alternate screen are no-ops. Schedules a full render and emits `onScroll` only when `scrollOffset` changes.
- **REQ-T25-2 (`scrollPages(delta)`).** Equivalent to `scrollLines(Math.trunc(delta) * currentRows)` for finite `delta`. Negative `delta` scrolls up pages; positive `delta` scrolls down pages. No-op after `dispose()`, on non-finite or zero `delta`, or on the alternate screen.
- **REQ-T25-3 (`scrollToTop()`).** Sets `scrollOffset` to `scrollbackLen` on the normal screen. Schedules a full render and emits `onScroll` only when `scrollOffset` changes. No-op after `dispose()` or on the alternate screen.
- **REQ-T25-4 (`scrollToOffset(offset)`).** Rejects `null`, `""`, booleans, and non-finite numbers. Truncates finite numeric `offset` and clamps to `0..=scrollbackLen` without 32-bit bitwise overflow. No-op after `dispose()` or on the alternate screen. Schedules a full render and emits `onScroll` only when `scrollOffset` changes.
- **REQ-T25-5 (`onScroll(fn)`).** Registers `fn({ scrollOffset, scrollbackLen })` and returns an unsubscribe function. Emits whenever `scrollOffset` or `scrollbackLen` changes from the last emitted snapshot (covering `scrollLines`, `scrollPages`, `scrollToTop`, `scrollToOffset`, `scrollToBottom`, wheel scrolling, scrollbar dragging, key/input/paste auto-scroll, `reset()`, and frame-flush scrollback updates). Deduplicates unchanged snapshots.

## Buffer text extraction

- **REQ-T25-6 (`getBufferText()`).** Returns the entire live buffer text (scrollback plus active screen on the normal screen; active screen only on the alternate screen) via `engine.getText(0, 0, 0xffffffff, 0xffffffff)`, joining soft-wrapped logical lines without newlines, preserving grapheme clusters, and trimming trailing spaces on unwrapped lines. Works synchronously after `write()` before `requestAnimationFrame` flushes. Returns `""` after `dispose()`.
- **REQ-T25-7 (`getText(range)`).** Accepts `{ startRow, startCol, endRow, endCol }`. Truncates non-negative finite integers (invalid or negative bounds clamp to `0`, non-object returns `""`), delegates to `engine.getText`, and relies on `Terminal.extract_text` clamping and start/end normalization. Returns `""` after `dispose()`.

## Selection APIs and events (G5)

- **REQ-T25-8 (`selectAll()`).** Selects the full active buffer (`startAbsRow = 0, startCol = 0` through `endAbsRow = totalRows - 1, endCol = currentCols - 1`, where `totalRows` is `currentRows` on alternate screen and `viewport.scrollbackLen + currentRows` on normal screen), sets `renderer.setSelection(selection)`, repaints cached rows, and triggers `onSelectionChange`. No-op after `dispose()`.
- **REQ-T25-9 (`clearSelection()`).** Clears any active mouse or programmatic selection, updates `renderer.setSelection(null)`, repaints cached rows, and triggers `onSelectionChange(false)` if a selection was active. No-op after `dispose()`.
- **REQ-T25-10 (`onSelectionChange(fn)`).** Registers `fn(hasSelection)` (`boolean`) and returns an unsubscribe function. Emits whenever active selection presence or normalized bounds change (including drag updates, double-click, triple-click, `selectAll()`, `clearSelection()`, copy-clear, typing/paste clear, resize clear, `reset()`, alt-screen clear, and scrollback eviction shifts/clears). Does not emit duplicate `false` values or redundant callbacks when selection bounds are unchanged.

## Programmatic paste and layout refit (G4, G5)

- **REQ-T25-11 (`paste(text)`).** Mirrors `sendKey(keySpec)` by working whether or not the viewer has focus. Ignores `disposed`, non-string values, and empty strings. Clears any active selection, scrolls to bottom if `scrollOffset > 0` (emitting `onScroll` and scheduling a full render), encodes `text` via `engine.encodePaste(text)` (normalizing line endings to `\r` and sanitizing `0x1b` and UTF-8 `[0xc2, 0x9b]` when bracketed paste mode is active), and emits `"input"` when encoded bytes are non-empty.
- **REQ-T25-12 (`refit()`).** Re-measures base font metrics via `renderer.refreshBaseMetrics()`, runs `syncLayout()` to reconcile container dimensions (emitting `onResize` only in `"fit"` mode if grid dimensions changed), and schedules a full repaint if font metrics changed. No-op after `dispose()`.
