# Decision 0001: Pure Roc Box state and binary frame codec over WASM

Date: 2026-12-02

## Decision

Compile the pure Roc 0.1.0 VT terminal core into a standalone `wasm32` module with a minimal C99 platform host (`platform/host.c`) that provides a coalescing free-list linear-memory allocator (`roc_alloc`, `roc_realloc`, `roc_dealloc`) and stores opaque `Box(Terminal)` pointers inside a 64-slot handle table (returning integer handles `1..64`). Exchange byte streams and dirty-row render frames through compact binary `List(U8)` buffers allocated and freed inside Roc.

## Alternatives considered

1. **Hosted canvas draw callbacks**: Roc calls imported JS draw functions directly during `write()`.
   - Rejected because bursts of PTY output would cause thousands of WASM-to-JS crossings per frame, mix parsing with paint timing, and break pure `roc test` execution.
2. **JSON state serialization across WASM**: Serialize and deserialize the entire terminal state on every call.
   - Rejected because resizing or streaming high-throughput output would allocate and copy the full grid and 10,000-line scrollback buffer on every chunk.
3. **Manual C refcount manipulation for Roc types**: Mutate Roc list headers directly in C.
   - Rejected because Roc's internal refcount header layout is compiler-internal. Allocating and freeing `List(U8)` via Roc entrypoints (`roc_alloc_bytes`, `roc_free_bytes`) and transferring `Box(Terminal)` ownership in and out keeps refcounting 100% inside Roc and preserves refcount-1 in-place mutation.

## Evidence

Scratch probe (`app3.roc` with a bump allocator) verified the Roc 0.1.0 `wasm32` `Box` + `List(U8)` ABI in 139 ms (4,088-byte zero-import binary). Production `dist/termigan.wasm` (117 KB, 0 imports) with the coalescing free-list allocator achieves 0 live bytes after `dispose()` in `tests/layer1.test.mjs` and `tests/layer2.test.mjs`.
