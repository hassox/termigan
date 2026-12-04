---
id: T28
title: Add touch scrolling, tap-to-focus, and selection drag-edge auto-scroll
priority: P3
status: done
area: [web]
gateways: [G4, G5]
depends_on: [T14, T25]
files:
  - web/termigan.js
---

# T28: Add touch scrolling, tap-to-focus, and selection drag-edge auto-scroll

## Problem

`web/termigan.js` only binds mouse and wheel listeners. On phones and tablets, vertical touch swipe cannot scroll scrollback, and tap-to-focus is fragile. On desktop, dragging a text selection past the top or bottom edge of the canvas does not scroll the viewport.

## Acceptance criteria

- Support touch vertical scrollback gestures (and alt-screen wheel forwarding when appropriate).
- Focus the hidden `<textarea>` reliably on tap so the on-screen keyboard opens.
- Auto-scroll scrollback at a bounded rate when dragging a mouse selection above or below the canvas; clear timers/intervals on `mouseup` and `dispose()`.

## Process checklist

- [x] Requirements updated in `docs/requirements/` (`docs/requirements/wave4-search-touch-a11y.md`)
- [x] State chart updated in `models/` (`models/wave4-search-touch-a11y-chart.md`)
- [x] TLA+ models pass `make models` (`ViewportDisplay.tla`, `InputRouting.tla`)
- [x] Failing tests written first (`tests/wave4-touch-a11y.test.mjs`)
- [x] Implementation matches verified model (`web/termigan.js`)
- [x] `make test` and `make test-pack` pass
- [x] `.agents/brain/` notes updated
