# Wave 0 terminal core requirements (Gateway G2)

These requirements cover tasks T02 (bounded terminal dimensions, core side) and T09 (full-height scrollback eviction) in `core/Terminal.roc`.

## T02: Bounded terminal dimensions

- **REQ-T02-1 (Dimension constants).** `core/Terminal.roc` defines `max_cols : U32 = 1024` and `max_rows : U32 = 512`. These bounds match `MAX_COLS` and `MAX_ROWS` in the web shell (Track 5). The maximum grid area is `1024 * 512 = 524,288` cells, which fits in `U32` without overflow and supports 800-column stress workloads.
- **REQ-T02-2 (Initialization clamping).** `Terminal.init` clamps `cols` to `1..=1024` and `rows` to `2..=512`. `scroll_top` starts at `0`, and `scroll_bottom` starts at `clamped_rows - 1`.
- **REQ-T02-3 (Resize clamping).** `Terminal.resize` clamps `cols` to `1..=1024` and `rows` to `2..=512` before comparing against current dimensions, running normal-screen reflow, or resizing the alternate screen. If the clamped `(cols, rows)` equal the current `(cols, rows)`, `Terminal.resize` returns the terminal unchanged.
- **REQ-T02-4 (REP overflow safety).** `CSI b` (`REP`) computes `cols * rows` in `U64` arithmetic and caps the product at `0xffff_ffff` before converting to `U32`. It then clamps the requested repeat count to `1..=(cols * rows)`. Multiplication cannot overflow `U32`.

## T09: Full-height scrollback eviction

- **REQ-T09-1 (Explicit policy type).** Upward scroll eviction uses the closed nominal tag union `ScrollbackPolicy := [EvictToScrollback, DiscardEvicted]`. Boolean flags are disallowed.
- **REQ-T09-2 (Eviction condition).** `scroll_region_up` appends evicted top rows to `scrollback` (dropping oldest rows when length exceeds `scrollback_cap`) if and only if all conditions hold:
  1. `policy` is `ScrollbackPolicy.EvictToScrollback`.
  2. The active screen is `Normal` (`!modes.is_alt_screen()`).
  3. `top == 0`.
  4. `bottom == rows - 1`.
  5. `scroll_top == 0`.
  6. `scrollback_cap > 0`.
- **REQ-T09-3 (Scroll-up triggers).** `line_feed` (invoked by `LF`, `VT`, `FF`, `ESC D` (`IND`), `ESC E` (`NEL`), and auto-wrap) and `CSI S` (`SU`) pass `ScrollbackPolicy.EvictToScrollback`.
- **REQ-T09-4 (Delete line exclusion).** `CSI M` (`DL`, delete line) passes `ScrollbackPolicy.DiscardEvicted`. `CSI M` never appends rows to `scrollback`, even when `cursor.row == 0`, `scroll_top == 0`, and `scroll_bottom == rows - 1` on the normal screen.
- **REQ-T09-5 (Partial scroll region exclusion).** When `scroll_top > 0` or `scroll_bottom < rows - 1` (including a top-anchored partial region above a pinned bottom status bar), upward scroll discards evicted rows and leaves `scrollback` unchanged.
