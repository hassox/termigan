# Termigan architecture

Termigan separates terminal emulation from browser presentation and host policy. Pure Roc `0.1.0` code runs VT parsing, grid state, scrollback, line reflow, and byte encoding inside `dist/termigan.wasm`. That WebAssembly binary is 255,493 bytes and declares zero imports. A thin browser shell paints dirty rows onto a `<canvas>` and routes DOM events, while the host page controls transports, layout, and keybindings.

## Four-layer boundary

Each layer communicates across an explicit boundary so terminal state never leaks into DOM code and browser policies never enter the VT engine.

```text
Host Page (host/index.html, host/pty-server.py, or your application)
    |  layout, WebSockets, tabs, split panes, keybinding policy
    v
Browser Shell (web/)
    |-- web/termigan.js             public API, DOM tree, ResizeObserver, Popover overlay
    |-- web/viewport-controller.js  mirror vs fit math, scrollback offset pinning
    |-- web/input-controller.js     focus state, IME gating, shouldHandleKey routing
    |-- web/canvas-renderer.js      2D canvas painting, row cache, DPR and CSS scaling
    |-- web/wasm-bridge.js          WebAssembly module cache, byte staging, frame decoding
    |
    |  23 exported term_* functions over WASM linear memory
    v
C99 Allocator Host and Roc Platform (platform/host.c, platform/main.roc, platform/glue_c_abi.roc)
    |-- roc glue generated ABI header (platform/targets/wasm32/roc_abi.h)
    |-- 27-bin segregated coalescing free-list allocator with overflow traps
    |-- 64-slot Box(Terminal) handle table and List(U8) staging buffers
    |
    |  Box(Terminal) ownership transfer into pure functions
    v
Pure Roc VT Engine (app/main.roc, core/)
    |-- core/Parser.roc             opaque streaming UTF-8, CSI (: subparams), ESC, and OSC parser
    |-- core/Scrollback.roc         opaque O(1) ring-buffer scrollback with monotonic eviction count
    |-- core/Search.roc             bounded logical-line scrollback & grid substring search
    |-- core/Graphemes.roc          opaque bounded grapheme cluster side table
    |-- core/Hyperlinks.roc         opaque OSC 8 link/span table and OSC 52 base64 decoder
    |-- core/PromptMarks.roc        opaque OSC 133 semantic prompt mark buffer
    |-- core/KeyboardProtocol.roc   opaque bounded per-screen Kitty stacks and modifyOtherKeys state
    |-- core/Terminal.roc           opaque normal and alternate screens, tab stops, DECSTR, text extraction
    |-- core/Codepoint.roc          Unicode 16.0 EAW/emoji cell width, DEC special graphics, UTF-8 codec
    |-- core/Style.roc              SGR attribute/color parsing, underline styles/colors, overline
    |-- core/Reflow.roc             logical line unwrap and rewrap across resize
    |-- core/Modes.roc              DEC private modes (incl. reverse video ?5) as closed tag unions
    |-- core/KeyEncoder.roc         mode-aware key, paste, mouse, and wheel encoders
    |-- core/FrameCodec.roc         binary dirty-row frame projection with optional trailing tables
```

### Host page

The host page owns every policy outside a single terminal stream. In the reference host, [host/index.html](../host/index.html) manages tabs, drag-resizable split panes, leader-key sequences, and one WebSocket connection per pane against [host/pty-server.py](../host/pty-server.py). Termigan enforces one viewer per stream, so closing a tab or splitting a pane never touches shared engine state.

### Browser shell in `web/`

The modules in `web/` translate between browser DOM events and binary engine buffers.

- **[web/termigan.js](../web/termigan.js)** mounts `<div class="termigan-root">`, a `<canvas>`, and a hidden `<textarea class="termigan-input">`. It attaches `ResizeObserver`, tracks `document.fonts` load completion and inline/expanded `devicePixelRatio` changes, batches frame flushes with `requestAnimationFrame`, deduplicates mouse drag and `?1003h` hover motion, suppresses `contextmenu` during mouse mode unless `Shift` is held, handles word and line selection, syncs default theme fg/bg RGB colors into WASM, guards `TermiganViewerElement` for SSR/Node imports, and toggles full-window expansion with `popover="manual"` and `showPopover()`.
- **[web/viewport-controller.js](../web/viewport-controller.js)** implements `mirror` and `fit` size policies and clamps grid dimensions to `1..=1024` columns and `2..=512` rows without `| 0` overflow. In `mirror` mode, it keeps the remote columns and rows fixed and lowers the font size down to `minFontSize`. It then applies a CSS scale factor at or below `1` so outer scrollbars never appear, and it never emits `onResize`. It forwards normal-screen wheel events when mouse mode is active unless `Shift` is held, and adjusts `scrollOffset` as new normal-screen scrollback lines arrive so a scrolled-up reader stays pinned to the same lines.
- **[web/input-controller.js](../web/input-controller.js)** tracks three focus states, `unfocused`, `focused`, and `composing`. It enforces IME composition boundaries, suppresses stray `<textarea>` `input` events after host-claimed `keydown` events, and routes platform copy and paste shortcuts before VT encoding.
- **[web/canvas-renderer.js](../web/canvas-renderer.js)** caches decoded row arrays alongside per-row grapheme and sparse underline-color maps, re-measures font metrics on WebFont load (`refreshBaseMetrics`), draws all 128 Box Drawing (`U+2500..U+257F`), 32 Block Elements (`U+2580..U+259F`), and 5 Powerline (`U+E0B0..U+E0B4`) glyphs geometrically snapped to physical device pixels, renders extended underline styles (`4:1..4:5`), `SGR 58` underline colors, overlines (`SGR 53`), `DECSCNM` reverse video (`?5h/l`), hovered `OSC 8` link underlines, and wide/styled/blinking cursors (honoring `prefers-reduced-motion: reduce`). It sizes `<canvas>` via `canvas.style.width` and `canvas.style.height` directly instead of CSS `transform: scale(...)` so `"mirror"` mode keeps zero layout overflow.
- **[web/wasm-bridge.js](../web/wasm-bridge.js)** compiles via `WebAssembly.compileStreaming` (falling back to `arrayBuffer()` + `WebAssembly.compile`), caches `WebAssembly.Module` objects by URL while evicting rejected promises for retry, parses CSS hex/`rgb()`/`rgba()` theme colors, and stages input bytes into linear memory through `term_alloc_in`. After a WebAssembly call returns, it copies `Uint8Array` bytes out from `term_out_ptr()` and releases them with `term_out_free()`.

### C99 allocator host and Roc platform

The WebAssembly binary declares zero host imports and links [platform/host.c](../platform/host.c) with the Roc `0.1.0` object generated from [platform/main.roc](../platform/main.roc) and [app/main.roc](../app/main.roc).

[platform/host.c](../platform/host.c) compiles with `clang --target=wasm32 -Os -fno-builtin` after `roc glue platform/glue_c_abi.roc platform/targets/wasm32 platform/main.roc` generates `platform/targets/wasm32/roc_abi.h` from the compiler's `AbiLayout`. That generated header supplies `RocList`, `StateAndBytes` in Roc's field order, compile-time `_Static_assert` checks on every size, alignment, and field offset, and all 16 `extern roc_*` prototypes. The C host implements a 27-bin power-of-two segregated doubly-linked free-list heap (`free_bitmap` + `__builtin_ctz` jump, bounded same-bin scan, physical `prev`/`next` immediate coalescing, 32-byte `BlockHeader`) from `__heap_base` onward with 16-byte minimum alignment, 3-argument `roc_realloc(ptr, new_size, alignment)`, and checked `uint32_t` arithmetic that traps before growing linear memory on overflow. It grows linear memory in blocks of at least four 64-KiB pages, tracks live allocated bytes for `term_live_bytes()`, traps on out-of-range staged input lengths, and stores up to 64 active terminal handles (`1` through `64`).

### Pure Roc VT engine

All modules in `core/` are pure Roc functions that compile both to WebAssembly through `app/main.roc` and natively under `roc test core/Layer2Tests.roc`:

- **[core/Parser.roc](../core/Parser.roc)** validates UTF-8 bytes using WHATWG §8.1.1 range bounds (`0xE0`, `0xED`, `0xF0`, `0xF4`), emits `U+FFFD` when `ESC` interrupts a partial UTF-8 sequence, parses C0 controls, ESC sequences, CSI parameters capped at 16 parameters with ISO 8613-6 `:` subparameters capped at 8 values per parameter (empty `[]` with zero extra allocations on semicolon-only CSI), and OSC strings capped at 4,096 bytes while preserving `Bel` vs `St` terminators.
- **[core/Terminal.roc](../core/Terminal.roc)** clamps dimensions to `1..=1024` columns and `2..=512` rows, applies parsed actions across the normal grid, scrollback buffer (evicting only on full-height normal-screen scroll up via `ScrollbackPolicy`), and alternate screen, computes `CSI b` (`REP`) repeat bounds in `U64`, stores default theme fg/bg RGB colors across resets, and queues device-attribute, cursor-position, `OSC 10/11 ; ?`, and `DECRQM` replies.
- **[core/Style.roc](../core/Style.roc)** accepts `{ params, subparams }` in `apply_sgr`, supporting both `;` and `:` extended colors (`38:5:n`, `48:5:n`, `38:2:r:g:b`, `38:2:cs:r:g:b`) and underline subparameters (`4:0..4:5`).
- **[core/Reflow.roc](../core/Reflow.roc)** joins scrollback and grid rows on a normal-screen resize. It merges soft-wrapped rows into logical lines, rewraps them to the new column count, and maps the cursor into the new grid.
- **[core/KeyEncoder.roc](../core/KeyEncoder.roc)** encodes VT keys, sanitized bracketed paste payloads (stripping `0x1b` and UTF-8 `[0xc2, 0x9b]` without corrupting valid UTF-8 continuation bytes), SGR or legacy mouse events, and wheel events from active terminal `Modes`.
- **[core/FrameCodec.roc](../core/FrameCodec.roc)** encodes dirty rows and terminal flags into the binary render frame.

## Why Box(Terminal) ownership transfer and binary frames

Two design choices keep the C host small and prevent WebAssembly boundary churn.

### Ownership transfer instead of refcount headers in C

On creation, [platform/main.roc](../platform/main.roc) wraps the pure `Terminal` value with `Box.box`. On each call, `platform/host.c` passes that opaque `Box(Terminal)` pointer back into Roc. Roc calls `st.unbox()`, updates the value, and returns a new boxed pointer. Commands that return bytes return `StateAndBytes`, which matches Roc's `{ out : List(U8), state : Box(Terminal) }`.

Input and output `List(U8)` staging buffers are also allocated and freed inside Roc through `roc_alloc_bytes` and `roc_free_bytes`. C code never reads or writes Roc's internal reference-count headers. Because every `Box(Terminal)` and `List(U8)` keeps a reference count of `1`, Roc reuses allocations in place where possible, and `term_live_bytes()` returns to `0` after `dispose()`.

### Binary dirty-row projection instead of draw callbacks or JSON

As recorded in [decisions/0001-roc-wasm-architecture.md](decisions/0001-roc-wasm-architecture.md), Termigan rejected two common WebAssembly renderer designs:

1. **Hosted canvas draw callbacks.** Importing JS fill and glyph callbacks into Roc would cross the WebAssembly boundary thousands of times when PTY output bursts. It would also tie stream parsing to browser paint timing and break pure `roc test` runs.
2. **JSON state serialization.** Encoding the active screen and up to 10,000 scrollback rows as JSON would allocate and copy megabytes of state on each chunk.

Instead, `FrameCodec.encode_frame` writes one compact little-endian byte array per `requestAnimationFrame` flush, and `decodeFrame` in [web/wasm-bridge.js](../web/wasm-bridge.js) reads it with `DataView`:

- **44-byte header.** The header stores `cols`, `rows`, `cursorRow`, `cursorCol`, `scrollbackLen`, `scrollOffset`, `dirtyRowCount`, a mode flag byte (`28`), `cursorStyle` (`29`), `mouseMode` (`30`: `0` = `Off`, `1` = `Click`, `2` = `ButtonMotion`, `3` = `AnyMotion`), an extended flag byte (`31`: bit `0` = `reverseVideo`, bit `1` = trailing grapheme table, bit `2` = trailing sparse underline color table), `titleSeq` (`32..35`), `bellSeq` (`36..39`), and `evictedCount` (`40..43`). The mode flag byte packs `cursorVisible` (`1`), `altScreen` (`2`), `appCursorKeys` (`4`), `bracketedPaste` (`8`), `mouseActive` (`16`), `sgrMouse` (`32`), `syncOutput` (`64`, `DEC ?2026`), and `focusReporting` (`128`, `DEC ?1004`).
- **Dirty rows and optional trailing tables.** Only dirty rows follow the header unless the viewport is scrolled back or forced full. Each row uses `5 + cols * 16` bytes for a `U32` `rowIndex`, a `U8` wrap flag, and `cols` 16-byte cell records (cells referencing multi-codepoint grapheme clusters set `cp` bit `31`, `0x80000000 | localIdx`). `attrs : U16` packs standard SGR bits `0..7`, overline bit `8` (`256`), underline style bits `9..11` (`0x0e00`), and `OSC 8` hyperlink bit `12` (`4096`). When `extFlags` bits `1` or `2` are set, a length-prefixed UTF-8 grapheme table and/or sparse `(rowIdx: u16, colIdx: u16, kind, r, g, b)` underline-color table follow the dirty rows. `decodeFrame` slices each dirty row directly into an aligned `Uint8Array` backed by `Uint32Array` (with `DataView` fallback on big-endian hosts) and exposes `readCell(row, col)`.

## Formally verified gateway models

Termigan models every component boundary as a state chart and verifies it in TLA+ with `everystate` before implementation crosses the boundary. All six formal models, their `.cfg` configurations, and their state charts live in [models/](../models/state-charts.md) and [PtySocketBridge.md](../models/PtySocketBridge.md). The verification summaries from `everystate 0.4.6` live in [models-2026-12-02.md](verification/models-2026-12-02.md) and [pty-socket-bridge-2026-12-02.md](verification/pty-socket-bridge-2026-12-02.md).

| Gateway | TLA+ model | Generated states | Distinct states | Max depth | Checked invariants |
|---|---|---:|---:|---:|---|
| Gateway 1, VT parser | [models/VtParser.tla](../models/VtParser.tla) | 14,757 | 2,700 | 25 | `TypeOK`, `Utf8Consistency`, `Utf8EscEmitsReplacement`, `SubparamConsistency`, `GroundClearsBuffers`, `NoUnboundedAccumulation` |
| Gateway 2, Terminal screen | [models/TerminalScreen.tla](../models/TerminalScreen.tla) | 19,317,631 | 353,934 | 20 | 18 invariants incl. `DimensionsInBounds`, `GridAreaBounded`, `PartialRegionNeverGrowsScrollback`, `DeleteLineNeverGrowsScrollback`, `RingHeadValid`, `EvictedMonotonic`, `ClearOnAltNeverMutatesScrollback`, `WidePadRequiresMinWidth`, grapheme pool & tab-stop invariants |
| Gateway 3, WASM memory bridge | [models/WasmMemoryBridge.tla](../models/WasmMemoryBridge.tla) | 48,241 | 5,616 | 16 | `TypeOK`, `LiveBoxCountMatchesLifecycle`, `NoLeakedOutputAfterDispose`, plus 7 segregated free-bin, bitmap, coalescing, and overflow-trap invariants |
| Gateway 4, Viewport display | [models/ViewportDisplay.tla](../models/ViewportDisplay.tla) | 25,380,865 | 808,704 | 19 | 14 invariants incl. `DimensionsBounded`, `WipedCacheRequiresFullFrame`, `MouseWheelBlocksNormalScroll`, `ShiftWheelScrollsNormalScreen`, `FontSizesBounded`, `ThemeColorsSynced`, `FontCacheConsistent`, `NonLayoutSettersNeverResize`, `DisposedNeverMutates`, `ScrollOffsetInRange` (incl. `ProgrammaticScroll`, `Refit`, `TouchScroll`, `DragAutoScroll`) |
| Gateway 5, Input routing | [models/InputRouting.tla](../models/InputRouting.tla) | 31,417,385 | 781,057 | 16 | 19 invariants incl. `BracketedPasteSanitized`, `RawPastePreservesBytes` (incl. `ProgrammaticPaste`), `SelectAll`/`ClearSelection`, `TapToFocus`, mouse motion/contextmenu invariants, and 6 Kitty keyboard / `modifyOtherKeys` protocol invariants |
| Gateway 6, PTY socket bridge | [models/PtySocketBridge.tla](../models/PtySocketBridge.tla) | 500 | 99 | 5 | `TypeOK`, `BridgeNeverClosesSocket`, `ListenersMatchState`, `NoEffectWhenDetached`, `SendRequiresOpenAndAttached`, `ReadOnlyNeverSends`, `ResizeDisabledNeverSendsResize` |

Run all six model checks locally with `make models`, which executes [scripts/verify-models.sh](../scripts/verify-models.sh).
