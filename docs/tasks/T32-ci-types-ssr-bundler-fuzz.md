---
id: T32
title: Add CI tsc check, SSR and bundler smoke tests, and WASM fuzzer
priority: P1
status: done
area: [ci, tests]
gateways: []
depends_on: [T02, T03]
files:
  - .github/workflows/ci.yml
  - tests/types-check.ts
  - tests/bundler-smoke.mjs
  - tests/fuzz-wasm.test.mjs
---

# T32: Add CI `tsc` check, SSR and bundler smoke tests, and WASM fuzzer

## Problem

CI currently runs no TypeScript verification against `types/index.d.ts`, never imports `web/termigan.js` directly in Node, never verifies that a JS bundler resolves `new URL("../dist/termigan.wasm", import.meta.url)`, and does not fuzz `term_write` / `term_resize` with arbitrary byte streams.

## Acceptance criteria

- Type-check `types/index.d.ts` (and a small consumer fixture) in CI.
- Verify direct `import("termigan")` in Node (SSR smoke test) inside `tests/pack.test.mjs` (already implemented in Wave 0 `T03`).
- Verify bundling `termigan` with a standard bundler (such as `esbuild` or `vite`) resolves `dist/termigan.wasm`.
- Add a deterministic seeded fuzz/property test feeding random bytes, partial UTF-8, malformed CSI/OSC/DCS sequences, and extreme resizes into `WasmTerminalEngine`, asserting zero WASM traps and `liveBytes() === 0` after `dispose()`.

## Notes

- `tests/types-check.ts` exercises all public exports from `types/index.d.ts` through the `termigan` package self-reference without modifying `package.json` or `types/index.d.ts`.
- `tests/pack.test.mjs` already asserts `typeof globalThis.HTMLElement === "undefined"` and imports the unpacked `web/termigan.js` directly in Node (Wave 0 `T03`).
- `tests/bundler-smoke.mjs` packs or unpacks a tarball in `os.tmpdir()`, bundles a consumer with `esbuild`, checks SSR `import()` of the bundle, verifies `new URL("../dist/termigan.wasm", import.meta.url)` resolution, and verifies the `termigan/wasm` subpath emits an identical zero-import `.wasm` asset.
- `tests/fuzz-wasm.test.mjs` runs 10,000 deterministic seeded operations by default (`--seed=N --iters=M`), inspects only decoded frame header fields (`cols`, `rows`, `cursorRow`, `cursorCol`, `scrollbackLen`, `scrollOffset`, `dirtyRows.length`), and asserts `liveBytes() === 0` after every `dispose()`.
- Follow-up finding: fuzzing uncovered `U32` overflow traps (`RuntimeError: unreachable`) in `core/KeyEncoder.roc` lines 98 (`encode_sgr_mouse` when `col` or `row` is `0xffffffff`) and 103-104 (`encode_legacy_mouse` when `col` or `row` is `>= 0xffffffdf`). Mouse and wheel coordinates in `tests/fuzz-wasm.test.mjs` stay within `0..65535` until `core/KeyEncoder.roc` is fixed.

## Process checklist

- [x] Tests and CI job added (`Makefile` and `scripts/verify-all.sh` wiring deferred to coordinator merge)
- [x] `make build`, `tests/fuzz-wasm.test.mjs`, `tsc --noEmit`, `tests/bundler-smoke.mjs`, and `ci.yml` YAML validation pass (`make test` and `make test-pack` deferred to integration merge)
- [x] `.agents/brain/` notes updated (deferred to integration merge)
