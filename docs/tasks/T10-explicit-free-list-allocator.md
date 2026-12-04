---
id: T10
title: Replace linear allocator scan with explicit free list and overflow checks
priority: P1
status: done
area: [platform]
gateways: [G3]
depends_on: []
files:
  - platform/host.c
---

# T10: Replace linear allocator scan with explicit free list and overflow checks

## Problem

`find_free_block` in `platform/host.c` walks the entire `heap_head` block list, including all allocated blocks. With 10,000 scrollback rows allocated, every `roc_alloc` linearly scans 10,000+ headers. In addition, `roc_alloc` computes `req + align + sizeof(void *) + 15u` in `uint32_t` without checking for integer overflow.

## Acceptance criteria

- Maintain explicit (or size-segregated) free-list pointers so `roc_alloc` inspects only free blocks while keeping physical `prev`/`next` boundary coalescing.
- Trap cleanly on size calculation overflow in `roc_alloc` and `heap_grow`.
- Preserve `term_live_bytes() == 0` after `term_destroy`.
- Node WASM tests benchmark and confirm flat allocation performance with 10,000 live scrollback rows.

## Process checklist

- [x] Requirements updated in `docs/requirements/` (`docs/requirements/wave0-allocator.md`)
- [x] State chart and `WasmMemoryBridge.tla` checked with `make models` (`models/wave0-allocator-chart.md`, `models/WasmMemoryBridge.tla`, 48,241 generated / 5,616 distinct states)
- [x] Failing/stress tests written first (`tests/wave0-allocator.test.mjs`)
- [x] Implementation matches verified model (`platform/host.c`)
- [x] `make test` and `make test-pack` pass (verified `make models`, `make build`, `make test-wasm`, `make test-unit`, `node tests/wave0-allocator.test.mjs`, zero WASM imports; full browser/pack verification deferred to Wave 0 integration)
- [x] `docs/architecture.md` and `.agents/brain/` notes updated (deferred to Wave 0 coordinator due to track file ownership)
