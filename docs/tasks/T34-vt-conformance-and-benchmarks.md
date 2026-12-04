---
id: T34
title: Add VT conformance checks and performance benchmark harness
priority: P2
status: done
area: [tests, docs]
gateways: []
depends_on: []
files:
  - tests/bench-wasm.mjs
  - tests/conformance-vt.test.mjs
  - docs/verification/bench-baseline-2026-12-03.md
---

# T34: Add VT conformance checks and performance benchmark harness

## Problem

There is no repeatable benchmark tracking throughput (MB/s), allocator overhead at 10,000 scrollback rows, reflow latency, or per-pane memory, and no automated VT conformance baseline (`esctest2` / `vttest` cases). Running a baseline first enables before/after verification for `T10`–`T13`.

## Acceptance criteria

- Add a repeatable Node/browser benchmark script measuring ASCII/SGR throughput, steady-state 10,000-line scrollback eviction cost, resize reflow latency, and peak WASM linear memory per viewer.
- Record baseline numbers in `docs/verification/` before `T10`–`T13`, then update after those tasks finish.
- Add automated VT conformance regression checks mapped to `esctest2` / `vttest` expectations.

## Process checklist

- [x] Benchmark and conformance scripts added (`tests/bench-wasm.mjs`, `tests/conformance-vt.test.mjs`)
- [x] Baseline results recorded in `docs/verification/bench-baseline-2026-12-03.md`
- [x] Node WASM and unit regression suites pass (`layer1`, `layer2`, `layer3-viewport`, `layer4-input`, `pty-socket`, `conformance-vt`); full `make test` deferred to wave merge
- [ ] `.agents/brain/` notes updated (deferred to coordinator; excluded from Track 6 file ownership)
