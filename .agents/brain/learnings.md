# Learnings

- 2026-12-02: In Roc 0.1.0, `roc build --target=wasm32` uses an embedded `wasm-ld` linker when a platform defines `targets: { inputs_dir: "targets/", wasm32: { inputs: ["host.o", app], exports: [...] } }`.
- 2026-12-02: Roc 0.1.0 `wasm32` expects `roc_realloc(ptr, new_size, alignment)` with 3 parameters, not 4.
- 2026-12-02: Transferring `Box(State)` ownership into and out of Roc entrypoints and allocating/freeing `List(U8)` buffers inside Roc avoids touching internal Roc refcount headers from C and achieved 0 live bytes after `dispose()`.
- 2026-12-02: In Roc 0.1.0, nominal record updates use `{ ..val, field: next }` without the nominal type prefix, and `List.set` returns `Try(List(a), [OutOfBounds])`.
- 2026-12-02: Scaling a high-DPR `<canvas>` via CSS `transform: scale(...)` keeps its unscaled layout box and causes `scrollWidth > clientWidth`; sizing `canvas.style.width` and `canvas.style.height` directly keeps zero layout overflow while preserving full DPR backing resolution.
- 2026-12-02: Toggling HTML Popover (`setAttribute("popover", "manual")` + `showPopover()` on expand; `hidePopover()` + `removeAttribute("popover")` on collapse) promotes the exact same live DOM node to the CSS Top Layer without UA `display: none` when collapsed and without losing terminal state or focus.
- 2026-12-02: Visual screenshot inspection of real Chromium output caught a 0.5px right-margin selection overhang in `CanvasRenderer._paintRow` that unit assertions did not detect.
- 2026-12-02: Protocol-specific transport adapters (`attachPtySocket` in `web/pty-socket.js`) keep `createTermiganViewer` transport-free while letting host apps own `WebSocket` creation, lifecycle listeners, and socket closing. Modeling in-flight `Blob.arrayBuffer()` reads in `PtySocketBridge.tla` enforced post-detach guards against late async writes.
