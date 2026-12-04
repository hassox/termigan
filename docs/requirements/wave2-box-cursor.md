# Wave 2 geometric glyphs and cursor requirements

These requirements specify geometric Canvas 2D rendering for box-drawing, block-element, and Powerline glyphs, plus wide, styled, and blinking cursor behavior for Wave 2 Track 2 (`T27`).

## Geometric glyph rendering

- REQ-W2-270: `CanvasRenderer` exposes `_drawGeometricGlyph(ctx, cp, x, y, cw, ch, fg)` returning `true` when `cp` is painted geometrically and `false` otherwise. When returning `false`, it must not mutate `ctx`.
- REQ-W2-271: `_drawGeometricGlyph` snaps all horizontal and vertical edge and stroke coordinates to physical device pixels using `this._dpr` (`snap(v) = Math.round(v * dpr + 1e-9) / dpr`, where `1e-9` prevents IEEE-754 1-ULP half-pixel rounding divergence between `(padX + c * cw) + cw` and `padX + (c + 1) * cw`). Adjacent cells share identical snapped boundaries so borders meet with zero 1 px seams across DPR values and `"mirror"` scale factors.
- REQ-W2-272: Light stroke thickness is `lightT = Math.max(1 / dpr, Math.round(Math.max(1, ch / 12) * dpr) / dpr)`, and heavy stroke thickness is `heavyT = lightT * 2`. Both are exact integer multiples of `1 / dpr`.
- REQ-W2-273: `_drawGeometricGlyph` renders all 128 Box Drawing codepoints (`U+2500..U+257F`):
  - Single light and heavy horizontal and vertical lines (`U+2500..U+2503`), corners, tees, and crosses (`U+250C..U+254B`), half lines (`U+2574..U+257B`), and light/heavy transition lines (`U+257C..U+257F`).
  - Double-dash (`U+254C..U+254F`), triple-dash (`U+2504..U+2507`), and quadruple-dash (`U+2508..U+250B`) light and heavy horizontal and vertical lines with uniform inter-dash spacing across cell boundaries.
  - Double and mixed single/double lines, corners, tees, and crosses (`U+2550..U+256C`), attaching single tee arms to the adjacent outer double rail without crossing the hollow gap between double rails.
  - Rounded corners (`U+256D..U+2570`) drawn with quadratic/arc strokes whose endpoints and stroke thickness match adjacent light horizontal and vertical line centerlines.
  - Diagonals (`U+2571..U+2573`) stroked across snapped cell corners.
- REQ-W2-274: `_drawGeometricGlyph` renders all 32 Block Elements (`U+2580..U+259F`):
  - Upper half (`U+2580`), lower eighths (`U+2581..U+2587`), full block (`U+2588`), left eighths (`U+2589..U+258F`), right half (`U+2590`), upper eighth (`U+2594`), and right eighth (`U+2595`), with minimum thickness `1 / dpr`.
  - Shade blocks (`U+2591`, `U+2592`, `U+2593`) painted at `0.25`, `0.5`, and `0.75` multiplied by the active `ctx.globalAlpha`, restoring `ctx.globalAlpha` before returning.
  - Quadrant blocks (`U+2596..U+259F`) split on snapped cell midpoints.
- REQ-W2-275: `_drawGeometricGlyph` renders Powerline separators (`U+E0B0..U+E0B4`): solid right triangle (`U+E0B0`), thin right chevron (`U+E0B1`), solid left triangle (`U+E0B2`), thin left chevron (`U+E0B3`), and filled right semicircle (`U+E0B4`).
- REQ-W2-276: `_drawGeometricGlyph` must not call `ctx.save()` or `ctx.restore()`, preserving the zero save/restore invariant of `_paintRow`.
- REQ-W2-277: In `CanvasRenderer._paintRow`, narrow printable ASCII batching (`32 <= cp <= 126`, `width === 1`) remains unchanged. Non-ASCII narrow cells in `U+2500..U+259F` or `U+E0B0..U+E0B4` call `_drawGeometricGlyph` instead of `ctx.fillText`, falling back to `ctx.fillText` only if `_drawGeometricGlyph` returns `false`.

## Wide, styled, and blinking cursor

- REQ-W2-278: `CanvasRenderer._paintCursor` reads `cell = readCell(row, meta.cursorCol)` and computes `span = cell && cell.width === 2 ? 2 : 1` and `cursorW = cw * span`. Unfocused hollow rectangle (`strokeRect`), underline (`DECSCUSR` `3` and `4`), and focused block (`DECSCUSR` `0`, `1`, and `2`) cursors use `cursorW`. Bar cursors (`DECSCUSR` `5` and `6`) remain `2` logical pixels wide.
- REQ-W2-279: When a focused block cursor covers a visible non-space cell (`cell && cell.cp > 32 && (cell.attrs & 64) === 0`), `_paintCursor` paints the glyph in `theme.cursorAccent`. If `span === 1` and the codepoint is a geometric glyph, it calls `_drawGeometricGlyph`; otherwise it selects `this._fontCache[((cell.attrs & 1) !== 0 ? 1 : 0) | ((cell.attrs & 4) !== 0 ? 2 : 0)]` and calls `ctx.fillText`. Invisible cells (`(cell.attrs & 64) !== 0`) are not drawn under the block cursor.
- REQ-W2-280: `CanvasRenderer` manages cursor blinking for `DECSCUSR` styles `1` (blinking block), `3` (blinking underline), and `5` (blinking bar) with default interval `530` ms (`_blinkIntervalMs = 530`). Steady styles (`0`, `2`, `4`, `6`) never start a blink timer.
- REQ-W2-281: Blinking is active (`_shouldBlink(meta)`) only when not disposed, `this._focused` is `true`, `meta` is present, `meta.cursorVisible` is `true`, `meta.scrollOffset === 0`, `meta.cursorStyle` is `1`, `3`, or `5`, and `_prefersReducedMotion()` is `false`. `_prefersReducedMotion()` checks `window.matchMedia("(prefers-reduced-motion: reduce)").matches` only when the preceding conditions hold.
- REQ-W2-282: Each active blink interval tick toggles `_cursorBlinkOn` and repaints only `meta.cursorRow` (`_paintRow` followed by `_paintCursor` when `_cursorBlinkOn` is `true`). If `_shouldBlink(meta)` becomes `false` on a tick (for example, `prefers-reduced-motion: reduce` turns on mid-blink), the timer stops, `_cursorBlinkOn` resets to `true`, and the cursor row repaints if the cursor was hidden.
- REQ-W2-283: Frame activity in `renderFrame` (non-empty `dirtyRows`, cursor position change, or change in `cursorStyle`, `cursorVisible`, or `scrollOffset`) resets `_cursorBlinkOn` to `true` and restarts the blink timer phase before painting the cursor so typing and navigation keep the cursor visible.
- REQ-W2-284: `setFocused(false)`, steady cursor styles, hidden cursor, non-zero `scrollOffset`, `prefers-reduced-motion: reduce`, and `dispose()` clear `_blinkTimer` and restore `_cursorBlinkOn = true`. `CanvasRenderer.dispose()` is idempotent and prevents any subsequent blink timer from starting.
