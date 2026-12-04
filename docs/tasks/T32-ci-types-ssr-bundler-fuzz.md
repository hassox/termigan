---
id: T32
title: Add CI tsc check, SSR and bundler smoke tests, and WASM fuzzer
priority: P1
status: todo
area: [ci, tests]
gateways: []
depends_on: [T02, T03]
files:
  - .github/workflows/ci.yml
  - Makefile
  - tests/pack.test.mjs
  - tests/fuzz-wasm.test.mjs
---

# T32: Add CI `tsc` check, SSR and bundler smoke tests, and WASM fuzzer

## Problem

CI currently runs no TypeScript verification against `types/index.d.ts`, never imports `web/termigan.js` directly in Node, never verifies that a JS bundler resolves `new URL("../dist/termigan.wasm", import.meta.url)`, and does not fuzz `term_write` / `term_resize` with arbitrary byte streams.

## Acceptance criteria

- Type-check `types/index.d.ts` (and a small consumer fixture) in CI.
- Verify direct `import("termigan")` in Node (SSR smoke test) inside `tests/pack.test.mjs`.
- Verify bundling `termigan` with a standard bundler (such as `esbuild` or `vite`) resolves `dist/termigan.wasm`.
- Add a deterministic seeded fuzz/property test feeding random bytes, partial UTF-8, malformed CSI/OSC/DCS sequences, and extreme resizes into `WasmTerminalEngine`, asserting zero WASM traps and `liveBytes() === 0` after `dispose()`.

## Process checklist

- [ ] Tests and CI job added
- [ ] `make test` and `make test-pack` pass
- [ ] `.agents/brain/` notes updated
