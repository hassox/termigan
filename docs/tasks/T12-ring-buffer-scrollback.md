---
id: T12
title: Replace O(n) scrollback drop_first with ring buffer
priority: P1
status: done
area: [core]
gateways: [G2]
depends_on: [T09]
files:
  - core/Scrollback.roc
  - core/Terminal.roc
  - core/Reflow.roc
---

# T12: Replace O(n) scrollback `drop_first` with ring buffer

## Problem

Once normal-screen scrollback reaches `scrollback_cap` (default 10,000), `scroll_region_up` in `core/Terminal.roc` calls `$scrollback.drop_first(...)` on every newline, shifting the entire list. It also exposes no monotonic eviction count, so callers cannot track when row indices shift.

## Acceptance criteria

- Introduce a bounded opaque `Scrollback` ring buffer (O(1) push and eviction with in-place slot reuse at refcount 1).
- Track a monotonic evicted-row counter (`evicted_count : U64` or `U32` wrap-safe sequence) incremented whenever the ring overwrites the oldest row.
- Support `Reflow.reflow_normal`, `visible_rows_for_offset`, `extract_text`, and `CSI 3 J` (clear scrollback) cleanly.
- Maintain `term_live_bytes() == 0` after `term_destroy`.

## Process checklist

- [x] Requirements updated in `docs/requirements/`
- [x] State chart updated in `models/`
- [x] `TerminalScreen.tla` passes `make models`
- [x] Failing/stress tests written first
- [x] Implementation matches verified model
- [x] `make test` and `make test-pack` pass
- [x] `docs/architecture.md` and `.agents/brain/` notes updated
