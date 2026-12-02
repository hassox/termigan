# Termigan requirements

## Scope and boundaries

- REQ-001: Termigan renders one VT terminal stream per viewer instance. It has no session, window, split, tab, or backend transport logic.
- REQ-002: The viewer operates only on raw VT byte streams, `(cols, rows)` grid dimensions, and structured keyboard or paste input.
- REQ-003: The host page owns layout, multi-instance composition, PTY ownership policy, webpage shortcuts, leader chords, and backend connections.
- REQ-004: Multiple viewer instances on one page share zero mutable terminal state, focus state, scrollback state, or sizing state.
- REQ-005: The Roc core compiles to WebAssembly (`wasm32`) and loads in Chrome with zero runtime dependencies outside the browser.

## VT parser and terminal core

- REQ-010: The parser processes arbitrary chunked UTF-8 byte streams without losing partial multibyte characters or split escape sequences across `write(bytes)` calls.
- REQ-011: The core supports printable ASCII and UTF-8 characters (including wide CJK/emoji width handling where representable in monospace cells), plus control characters `\r`, `\n`, `\b`, `\t`, `\x07` (BEL), `\x0b`, `\x0c`, `\x0e`, `\x0f`.
- REQ-012: The core supports CSI sequences for cursor movement (`A`, `B`, `C`, `D`, `E`, `F`, `G`, `H`, `f`, `d`), erase display and line (`J`, `K`, `X`), insert and delete lines and characters (`L`, `M`, `@`, `P`), scroll up and down (`S`, `T`), scroll region (`r`), cursor save and restore (`s`, `u`, ESC `7`, ESC `8`), reverse index (ESC `M`), index (ESC `D`), next line (ESC `E`), and cursor style (DECSCUSR `Ps SP q`).
- REQ-013: The core supports SGR attributes (`m`): reset (`0`), bold (`1`), dim (`2`), italic (`3`), underline (`4`), inverse (`7`), invisible (`8`), strikethrough (`9`), attribute resets (`22`, `23`, `24`, `27`, `28`, `29`), 16-color foreground (`30..37`, `90..97`, default `39`), 16-color background (`40..47`, `100..107`, default `49`), 256-color (`38;5;n`, `48;5;n`), and 24-bit truecolor (`38;2;r;g;b`, `48;2;r;g;b`).
- REQ-014: The core supports DEC private modes (`?h` / `?l`): application cursor keys (`1`), origin mode (`6`), auto-wrap (`7`), cursor visibility (`25`), mouse tracking (`1000`, `1002`, `1003`, `1006`), alternate screen buffer with cursor save and restore (`1049`, plus `47` and `1047`), and bracketed paste (`2004`).
- REQ-015: The core supports OSC sequences terminated by BEL (`\x07`) or ST (`\x1b\\`), including window title (`0` and `2`) emitting `onTitleChange(title)` and OSC `8` hyperlinks without corrupting screen cells.
- REQ-016: The core responds cleanly to device queries where interactive shells expect them (CPR `CSI 6 n` and primary DA `CSI c` via `onInput` reply bytes when emitted).
- REQ-017: The normal screen tracks a fixed-capacity scrollback buffer (default 10,000 lines, configurable) and per-row soft-wrap flags.
- REQ-018: `resize(cols, rows)` resizes the grid with zero memory corruption, reflows soft-wrapped normal-screen logical lines across width changes, preserves scrollback order, clamps cursor and scroll region within bounds, and resizes the alternate screen without mutating saved normal-screen scrollback.
- REQ-019: `reset()` restores default grid cells, cursor, modes, parser state, scrollback, and style cleanly.
- REQ-020: Render projection returns visible rows, cells, styles, cursor state, active screen flag, and scrollback bounds for any valid viewport scroll offset, tracking dirty rows so the browser paints only changed rows when possible.

## Key and paste encoding

- REQ-030: The Roc key encoder translates `{ key, ctrl, alt, shift, meta }` into VT byte sequences using the terminal's active modes (legacy control bytes `Ctrl+A`..`Ctrl+Z`, `Ctrl+Space`, `Ctrl+[`, `Ctrl+]`, `Ctrl+\\`, `Ctrl+^`, `Ctrl+_`, `Tab`, `Shift+Tab`, `Enter`, `Escape`, `Backspace`, arrows, Home, End, Insert, Delete, PageUp, PageDown, F1..F12, modified CSI keys, `Alt+<key>` ESC prefix, application cursor keys mode `1`).
- REQ-031: The Roc paste encoder wraps pasted text in `\x1b[200~` and `\x1b[201~` when bracketed paste mode (`2004`) is active, and emits raw UTF-8 bytes otherwise (normalizing `\r\n` and `\n` to `\r` for PTY semantics).

## Display, sizing, scrollback, and overlay

- REQ-040: The viewer root sets `overflow: hidden` and never produces outer browser scrollbars.
- REQ-041: `mirror` mode (default) renders the remote PTY grid set by `setRemoteSize(cols, rows)`, scales cell metrics down to a readable floor and up to base font size to fit inside the container, and never emits `onResize`.
- REQ-042: `fit` mode (explicit via `setSizeMode("fit")`) renders at base font size, measures the container to compute `(cols, rows)`, resizes the local grid, and emits `onResize(cols, rows)`.
- REQ-043: `proposeFitSize()` returns `{ cols, rows }` that fit the container at base font size without modifying grid state or emitting `onResize`.
- REQ-044: `setExpanded(true)` promotes the same live terminal element into a full-viewport overlay without unmounting, reconnecting, or losing scrollback, and emits `onExpandedChange(true)`. `setExpanded(false)` returns it inline and emits `onExpandedChange(false)`.
- REQ-045: Wheel scrolling and an internal scrollbar control normal-screen scrollback. New output stays pinned at the bottom when `scrollOffset == 0` and preserves reading position when `scrollOffset > 0`.
- REQ-046: On the alternate screen, wheel scrolling does not scroll normal scrollback; it translates to mouse wheel reporting (when mouse mode is active) or Up/Down cursor sequences.
- REQ-047: `scrollToBottom()` jumps the viewport to `scrollOffset == 0` and schedules repaint.

## Input routing, IME, selection, and clipboard

- REQ-050: When unfocused, the viewer does not capture keyboard events or call `preventDefault()`.
- REQ-051: When focused, `shouldHandleKey(event)` runs before VT encoding. Returning `"host"` leaves the event untouched for the host or browser. Returning `"terminal"` (or when no interceptor is set) prevents default and encodes via Roc.
- REQ-052: `keydown` ignores events while `event.isComposing` is true. A hidden `<textarea>` handles printable text, dead keys, IME composition, mobile input, and paste events.
- REQ-053: Text selection highlights cells on the canvas and extracts logical text (joining soft-wrapped lines). Copy uses `Cmd+C` on macOS (keeping `Ctrl+C` as `0x03`) and `Ctrl+Shift+C` or `Ctrl+C` with active selection on Linux and Windows (sending `0x03` when no selection exists).
- REQ-054: `sendKey(keySpec)` runs the active mode-aware Roc key encoder and emits `onInput(bytes)`, enabling host remaps for browser-reserved chords such as `Ctrl+W`.
- REQ-055: Clicking or calling `focus()` focuses the viewer and emits `onFocus()`. Blurring emits `onBlur()`.
- REQ-056: `dispose()` frees WASM state, disconnects observers, removes listeners, and cleans up DOM nodes safely.
