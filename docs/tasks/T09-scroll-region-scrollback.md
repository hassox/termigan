---
id: T09
title: Restrict scrollback eviction to full-height scroll up
priority: P1
status: todo
area: [core]
gateways: [G2]
depends_on: []
files:
  - core/Terminal.roc
---

# T09: Restrict scrollback eviction to full-height scroll up

## Problem

`scroll_region_up` in `core/Terminal.roc` pushes evicted lines into scrollback whenever `top == 0` and `bottom == parked.scroll_bottom` and `parked.scroll_top == 0`, even if `scroll_bottom < rows - 1` (a partial top scroll region above a pinned status bar) or when invoked by `CSI M` (delete line).

## Acceptance criteria

- Push evicted rows to scrollback only on the normal screen when `scrollback_cap > 0`, `top == 0`, `bottom == rows - 1`, `scroll_top == 0`, and the trigger is scroll up (`line_feed` / `IND` / `NEL` / `CSI S`), not `CSI M` (delete line).
- Update `TerminalScreen.tla` if the scrollback push rule changes.
- Roc unit tests verify partial scroll regions and `CSI M` do not append to scrollback.

## Process checklist

- [ ] Requirements updated in `docs/requirements/`
- [ ] State chart updated in `models/`
- [ ] TLA+ model passes `make models`
- [ ] Failing tests written first
- [ ] Implementation matches verified model
- [ ] `make test` and `make test-pack` pass
- [ ] `.agents/brain/` notes updated
