---
id: T25
title: Add scroll, buffer, paste, and selection host APIs
priority: P2
status: done
area: [web]
gateways: [G4, G5]
depends_on: [T14]
files:
  - web/viewport-controller.js
  - web/termigan.js
  - types/index.d.ts
  - docs/api.md
---

# T25: Add scroll, buffer, paste, and selection host APIs

## Problem

Hosts currently have only `scrollToBottom()` for scrolling and `getSelectedText()` for reading terminal text. They cannot bind keyboard scrollback (`Shift+PageUp`/`Shift+PageDown`), display a "Jump to bottom" indicator, export terminal output, programmatically select or clear text, trigger bracketed paste from UI controls, or force a layout sync after visibility changes.

## Acceptance criteria

- Add `scrollLines(delta)`, `scrollPages(delta)`, `scrollToTop()`, `scrollToOffset(offset)`, and `onScroll({ scrollOffset, scrollbackLen })`.
- Add `getBufferText()` and `getText({ startRow, startCol, endRow, endCol })`.
- Add `selectAll()`, `clearSelection()`, and `onSelectionChange(hasSelectionOrText)`.
- Add `paste(text)` honoring bracketed paste mode, mirroring `sendKey`.
- Add `refit()` to re-measure and sync layout on demand.
- Update `types/index.d.ts` and `docs/api.md`.

## Process checklist

- [x] Requirements updated in `docs/requirements/` (`docs/requirements/wave3-host-apis.md`)
- [x] State chart updated in `models/` (`models/wave3-host-apis-chart.md`)
- [x] TLA+ models (`ViewportDisplay.tla`, `InputRouting.tla`) pass `make models`
- [x] Failing tests written first (`tests/wave3-host-apis.test.mjs`)
- [x] Implementation matches verified model
- [x] `make test` and `make test-pack` pass
- [x] Public docs, `types/index.d.ts`, and `.agents/brain/` notes updated
