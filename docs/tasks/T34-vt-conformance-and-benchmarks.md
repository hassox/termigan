---
id: T34
title: Add VT conformance checks and performance benchmark harness
priority: P2
status: todo
area: [tests, docs]
gateways: []
depends_on: []
files:
  - tests/bench-wasm.mjs
  - docs/verification/
---

# T34: Add VT conformance checks and performance benchmark harness

## Problem

There is no repeatable benchmark tracking throughput (MB/s), allocator overhead at 10,000 scrollback rows, reflow latency, or per-pane memory, and no automated VT conformance baseline (`esctest2` / `vttest` cases). Running a baseline first enables before/after verification for `T10`–`T13`.

## Acceptance criteria

- Add a repeatable Node/browser benchmark script measuring ASCII/SGR throughput, steady-state 10,000-line scrollback eviction cost, resize reflow latency, and peak WASM linear memory per viewer.
- Record baseline numbers in `docs/verification/` before `T10`–`T13`, then update after those tasks finish.
- Add automated VT conformance regression checks mapped to `esctest2` / `vttest` expectations.

## Process checklist

- [ ] Benchmark and conformance scripts added
- [ ] Baseline results recorded in `docs/verification/`
- [ ] `make test` still passes with zero regressions
- [ ] `.agents/brain/` notes updated
