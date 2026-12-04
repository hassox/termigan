---
id: T26
title: Add pure-Roc scrollback search and canvas match highlights
priority: P2
status: done
area: [core, platform, web]
gateways: [G2, G4]
depends_on: [T12, T13, T25]
files:
  - core/Terminal.roc
  - app/main.roc
  - platform/main.roc
  - platform/host.c
  - web/wasm-bridge.js
  - web/canvas-renderer.js
  - web/termigan.js
  - types/index.d.ts
  - docs/api.md
---

# T26: Add pure-Roc scrollback search and canvas match highlights

## Problem

With up to 10,000 lines of scrollback, there is no way for a host app to search terminal history or highlight matches on the canvas.

## Acceptance criteria

- Implement bounded pure-Roc search across scrollback and active screen (joining soft-wrapped logical lines, plain and case-insensitive matching) returning monotonic row/col ranges.
- Expose host search and highlight methods (`findText(query, options)`, `setSearchHighlights(matches, activeIndex)`, `clearSearchHighlights()`) while keeping search bar UI in the host.
- Add optional theme colors for match and active-match highlights in `DEFAULT_THEME`.
- Maintain `term_live_bytes() == 0` after `dispose()`.

## Process checklist

- [x] Requirements updated in `docs/requirements/` (`docs/requirements/wave4-search-touch-a11y.md`)
- [x] State chart updated in `models/` (`models/wave4-search-touch-a11y-chart.md`)
- [x] TLA+ models pass `make models`
- [x] Failing tests written first (`tests/wave4-search.test.mjs`)
- [x] Implementation matches verified model (`core/Search.roc`, `core/Terminal.roc`, `app/main.roc`, `platform/main.roc`, `platform/host.c`, `web/wasm-bridge.js`, `web/canvas-renderer.js`, `web/termigan.js`)
- [x] `make test` and `make test-pack` pass
- [x] Public docs, `types/index.d.ts`, and `.agents/brain/` notes updated
