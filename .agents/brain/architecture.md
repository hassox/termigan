# Termigan architecture and gateway inventory

## Component map

```
Host Page (Layout, Backend Transport, Shortcut Policy, Ownership Policy)
    |
    | Optional Transport Adapters (e.g. G6: web/pty-socket.js)
    |   (talks strictly to Gateway 5 public viewer API)
    v
    | Gateway 5: Host <-> Viewer API (web/termigan.js)
    v
Browser Shell (web/)
    |-- Gateway 2: ViewportController (web/viewport-controller.js)
    |-- Gateway 3: InputController (web/input-controller.js)
    |-- Gateway 4: CanvasRenderer (web/canvas-renderer.js)
    |
    | Gateway 1: WasmBridge (web/wasm-bridge.js) <-> C WASM Host (platform/host.c)
    v
Roc 0.1.0 Platform (platform/main.roc)
    |
    | Pure Function Boundary (Box(Terminal) ownership transfer)
    v
Roc 0.1.0 Pure VT Core (core/)
    |-- VtParser (byte stream -> VT actions)
    |-- TerminalScreen / Grid (normal + alt screens, scrollback, reflow resize, dirty tracking)
    |-- Modes (DEC private modes, cursor, mouse, paste)
    |-- KeyEncoder (mode-aware key, paste, wheel encoder)
    |-- FrameCodec (dirty-row binary projection + selection text extraction)
```

## Gateway inventory

| Gateway | Boundary | Contract | Formal model |
|---|---|---|---|
| G1: VT Parser | Raw `List(U8)` chunks -> VT actions | Bounded state machine, UTF-8 + CSI + SGR + DEC + OSC, zero panics on arbitrary bytes | `.agents/brain/models/VtParser.tla` |
| G2: Terminal Screen | VT actions + `resize(cols, rows)` -> Grid, cursor, scrollback, dirty rows | Positive bounds, valid scroll region, bounded scrollback, alt-screen isolation, reflow resize | `.agents/brain/models/TerminalScreen.tla` |
| G3: WASM Memory Bridge | JS shell <-> C WASM allocator <-> Roc `Box(Terminal)` | Single-owner handle lifecycle, zero use-after-dispose, zero leaks at quiescence, instance isolation | `.agents/brain/models/WasmMemoryBridge.tla` |
| G4: Viewport Display | Host controls + ResizeObserver + wheel + output -> render transform & scroll offset | `mirror` never emits `onResize`, `expanded` never reconnects, valid scrollback pinning, zero outer scrollbars | `.agents/brain/models/ViewportDisplay.tla` |
| G5: Input Routing | DOM focus/IME/keydown/paste/copy + `shouldHandleKey` + `sendKey` -> `onInput(bytes)` | Unfocused never captures, host interceptor runs before encoding, IME blocks keydown, mode-aware `sendKey` | `.agents/brain/models/InputRouting.tla` |
| G6: PTY Socket Bridge | Host `WebSocket` <-> public `TermiganViewer` API (`web/pty-socket.js`) | Non-destructive listeners, `send` only when attached and `OPEN`, read-only never sends, zero viewer/socket effects after idempotent `detach()`, never closes host socket | `.agents/brain/models/PtySocketBridge.tla` |
