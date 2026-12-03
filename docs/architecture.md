# Termigan architecture

Termigan separates terminal emulation from browser presentation and host policy. Pure Roc `0.1.0` code runs VT parsing, grid state, scrollback, line reflow, and byte encoding inside `dist/termigan.wasm`. That WebAssembly binary is 114,581 bytes and declares zero imports. A thin browser shell paints dirty rows onto a `<canvas>` and routes DOM events, while the host page controls transports, layout, and keybindings.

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
    |  17 exported term_* functions over WASM linear memory
    v
C99 Allocator Host and Roc Platform (platform/host.c, platform/main.roc, platform/glue_c_abi.roc)
    |-- roc glue generated ABI header (platform/targets/wasm32/roc_abi.h)
    |-- coalescing free-list allocator (roc_alloc, roc_realloc, roc_dealloc)
    |-- 64-slot Box(Terminal) handle table and List(U8) staging buffers
    |
    |  Box(Terminal) ownership transfer into pure functions
    v
Pure Roc VT Engine (app/main.roc, core/)
    |-- core/Parser.roc             opaque bounded UTF-8, CSI, ESC, and OSC parser
    |-- core/Terminal.roc           opaque normal and alternate screens, scrollback, text extraction
    |-- core/Codepoint.roc          cell width, DEC special graphics, and UTF-8 encoding
    |-- core/Style.roc              SGR attribute/color parsing and bit flags
    |-- core/Reflow.roc             logical line unwrap and rewrap across resize
    |-- core/Modes.roc              DEC private modes modeled as closed tag unions
    |-- core/KeyEncoder.roc         mode-aware key, paste, mouse, and wheel encoders
    |-- core/FrameCodec.roc         binary dirty-row frame projection
```

### Host page

The host page owns every policy outside a single terminal stream. In the reference host, [host/index.html](../host/index.html) manages tabs, drag-resizable split panes, leader-key sequences, and one WebSocket connection per pane against [host/pty-server.py](../host/pty-server.py). Termigan enforces one viewer per stream, so closing a tab or splitting a pane never touches shared engine state.

### Browser shell in `web/`

The modules in `web/` translate between browser DOM events and binary engine buffers.

- **[web/termigan.js](../web/termigan.js)** mounts `<div class="termigan-root">`, a `<canvas>`, and a hidden `<textarea class="termigan-input">`. It attaches `ResizeObserver`, batches frame flushes with `requestAnimationFrame`, handles word and line selection, and toggles full-window expansion with `popover="manual"` and `showPopover()`.
- **[web/viewport-controller.js](../web/viewport-controller.js)** implements `mirror` and `fit` size policies. In `mirror` mode, it keeps the remote columns and rows fixed and lowers the font size down to `minFontSize`. It then applies a CSS scale factor at or below `1` so outer scrollbars never appear, and it never emits `onResize`. It also adjusts `scrollOffset` as new normal-screen scrollback lines arrive so a scrolled-up reader stays pinned to the same lines.
- **[web/input-controller.js](../web/input-controller.js)** tracks three focus states, `unfocused`, `focused`, and `composing`. It enforces IME composition boundaries, suppresses stray `<textarea>` `input` events after host-claimed `keydown` events, and routes platform copy and paste shortcuts before VT encoding.
- **[web/canvas-renderer.js](../web/canvas-renderer.js)** caches decoded row arrays and repaints only dirty rows, cursor rows, and selection changes. CSS `transform: scale(...)` keeps the canvas's unscaled layout box and triggers parent scrollbars. Instead, `CanvasRenderer` sets `canvas.style.width` and `canvas.style.height` directly and keeps full device-pixel-ratio resolution on the canvas bitmap.
- **[web/wasm-bridge.js](../web/wasm-bridge.js)** compiles and caches `WebAssembly.Module` objects by URL and stages input bytes into linear memory through `term_alloc_in`. After a WebAssembly call returns, it copies `Uint8Array` bytes out from `term_out_ptr()` and releases them with `term_out_free()`.

### C99 allocator host and Roc platform

The WebAssembly binary declares zero host imports and links [platform/host.c](../platform/host.c) with the Roc `0.1.0` object generated from [platform/main.roc](../platform/main.roc) and [app/main.roc](../app/main.roc).

[platform/host.c](../platform/host.c) compiles with `clang --target=wasm32 -Os -fno-builtin` after `roc glue platform/glue_c_abi.roc platform/targets/wasm32 platform/main.roc` generates `platform/targets/wasm32/roc_abi.h` from the compiler's `AbiLayout`. That generated header supplies `RocList`, `StateAndBytes` in Roc's field order, compile-time `_Static_assert` checks on every size, alignment, and field offset, and all 15 `extern roc_*` prototypes. The C host implements a coalescing free-list heap from `__heap_base` onward with 16-byte minimum alignment and 3-argument `roc_realloc(ptr, new_size, alignment)`, grows linear memory in blocks of at least four 64-KiB pages, tracks live allocated bytes for `term_live_bytes()`, traps on out-of-range staged input lengths, and stores up to 64 active terminal handles (`1` through `64`).

### Pure Roc VT engine

All modules in `core/` are pure Roc functions that compile both to WebAssembly through `app/main.roc` and natively under `roc test core/Layer2Tests.roc`:

- **[core/Parser.roc](../core/Parser.roc)** parses UTF-8 bytes, C0 controls, ESC sequences, CSI parameters capped at 16 parameters, and OSC strings capped at 4,096 bytes.
- **[core/Terminal.roc](../core/Terminal.roc)** applies parsed actions across the normal grid, scrollback buffer, and alternate screen. It also tracks DEC private modes, queues device-attribute and cursor-position replies, and extracts unwrapped text for selection copy.
- **[core/Reflow.roc](../core/Reflow.roc)** joins scrollback and grid rows on a normal-screen resize. It merges soft-wrapped rows into logical lines, rewraps them to the new column count, and maps the cursor into the new grid.
- **[core/KeyEncoder.roc](../core/KeyEncoder.roc)** encodes VT keys, bracketed paste payloads, SGR or legacy mouse events, and wheel events from active terminal `Modes`.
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

- **36-byte header.** The header stores `cols`, `rows`, `cursorRow`, `cursorCol`, `scrollbackLen`, `scrollOffset`, `dirtyRowCount`, a mode flag byte, `cursorStyle`, two reserved bytes, and `titleSeq`. The mode flag byte packs `cursorVisible`, `altScreen`, `appCursorKeys`, `bracketedPaste`, `mouseActive`, and `sgrMouse`.
- **Dirty rows.** Only dirty rows follow the header unless the viewport is scrolled back or forced full. Each row uses `5 + cols * 16` bytes for a `U32` `rowIndex`, a `U8` wrap flag, and `cols` 16-byte cell records. Each cell record packs `cp`, a 4-byte foreground color, a 4-byte background color, `U16` attributes, `U8` width, and one padding byte.

## Formally verified gateway models

Termigan models every component boundary as a state chart and verifies it in TLA+ with `everystate` before implementation crosses the boundary. All six formal models, their `.cfg` configurations, and their state charts live in [models/](../models/state-charts.md) and [PtySocketBridge.md](../models/PtySocketBridge.md). The verification summaries from `everystate 0.4.6` live in [models-2026-12-02.md](verification/models-2026-12-02.md) and [pty-socket-bridge-2026-12-02.md](verification/pty-socket-bridge-2026-12-02.md).

| Gateway | TLA+ model | Generated states | Distinct states | Max depth | Checked invariants |
|---|---|---:|---:|---:|---|
| Gateway 1, VT parser | [models/VtParser.tla](../models/VtParser.tla) | 701 | 160 | 12 | `TypeOK`, `Utf8Consistency`, `GroundClearsBuffers`, `NoUnboundedAccumulation` |
| Gateway 2, Terminal screen | [models/TerminalScreen.tla](../models/TerminalScreen.tla) | 469,281 | 30,240 | 19 | `TypeOK`, `DimensionsPositive`, `CursorInBounds`, `ScrollRegionValid`, `ScrollbackBounded`, `AltPreservesNormal` |
| Gateway 3, WASM memory bridge | [models/WasmMemoryBridge.tla](../models/WasmMemoryBridge.tla) | 577 | 144 | 9 | `TypeOK`, `LiveBoxCountMatchesLifecycle`, `NoLeakedOutputAfterDispose` |
| Gateway 4, Viewport display | [models/ViewportDisplay.tla](../models/ViewportDisplay.tla) | 13,159 | 1,548 | 14 | `TypeOK`, `ScrollOffsetInRange`, `ExpandedNeverReconnects`, `MirrorNeverEmitsResize`, `AltScreenBlocksNormalScroll` |
| Gateway 5, Input routing | [models/InputRouting.tla](../models/InputRouting.tla) | 5,052 | 401 | 8 | `TypeOK`, `UnfocusedNeverCaptures`, `HostInterceptorWins`, `ComposingBlocksKeydown`, `SendKeyMatchesMode`, `PasteMatchesBracketedMode` |
| Gateway 6, PTY socket bridge | [models/PtySocketBridge.tla](../models/PtySocketBridge.tla) | 500 | 99 | 5 | `TypeOK`, `BridgeNeverClosesSocket`, `ListenersMatchState`, `NoEffectWhenDetached`, `SendRequiresOpenAndAttached`, `ReadOnlyNeverSends`, `ResizeDisabledNeverSendsResize` |

Run all six model checks locally with `make models`, which executes [scripts/verify-models.sh](../scripts/verify-models.sh).
