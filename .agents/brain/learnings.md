# Learnings

- 2026-12-02: In Roc 0.1.0, `roc build --target=wasm32` uses an embedded `wasm-ld` linker when a platform defines `targets: { inputs_dir: "targets/", wasm32: { inputs: ["host.o", app], exports: [...] } }`.
- 2026-12-02: Roc 0.1.0 `wasm32` expects `roc_realloc(ptr, new_size, alignment)` with 3 parameters, not 4.
- 2026-12-02: Transferring `Box(State)` ownership into and out of Roc entrypoints and allocating/freeing `List(U8)` buffers inside Roc avoids touching internal Roc refcount headers from C.
