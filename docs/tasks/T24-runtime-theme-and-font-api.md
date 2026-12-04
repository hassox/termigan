---
id: T24
title: Add runtime setTheme, setFontSize, setMinFontSize, setFontFamily, and boldIsBright
priority: P2
status: done
area: [web]
gateways: [G4]
depends_on: [T07]
files:
  - web/canvas-renderer.js
  - web/viewport-controller.js
  - web/termigan.js
  - types/index.d.ts
  - docs/api.md
---

# T24: Add runtime `setTheme`, `setFontSize`, `setMinFontSize`, `setFontFamily`, and `boldIsBright`

## Problem

`theme`, `fontSize`, `minFontSize`, and `fontFamily` are currently accepted only inside `createTermiganViewer(...)`. Switching dark/light mode or zooming font size requires destroying and recreating the viewer and loses scrollback. In addition, `CanvasRenderer._resolveColor` forces bold ANSI colors 0..7 to bright 8..15 unconditionally.

## Acceptance criteria

- Add `setTheme(theme)`, `setFontSize(px)`, `setMinFontSize(px)`, and `setFontFamily(family)` methods on the viewer instance.
- Add configurable `boldIsBright` option (and setter if grouped) so modern palettes can separate bold weight from bright palette index.
- Re-measure `baseMetrics`, run `syncLayout()`, emit `onResize` when in `"fit"` mode and dimensions change, and schedule a full repaint without resetting terminal state.
- If `T18` (`OSC 10/11`) is present, sync updated default fg/bg RGB colors into WASM.
- Update `types/index.d.ts` and `docs/api.md`.

## Process checklist

- [x] Requirements updated in `docs/requirements/` (`docs/requirements/wave1-canvas-api.md`)
- [x] State chart and `ViewportDisplay.tla` checked with `make models` (`models/wave1-canvas-api-chart.md`, `models/ViewportDisplay.tla`, `models/ViewportDisplay.cfg`)
- [x] Failing tests written first (`tests/wave1-canvas-api.test.mjs`)
- [x] Implementation matches verified model (`web/canvas-renderer.js`, `web/viewport-controller.js`, `web/termigan.js`, `types/index.d.ts`)
- [ ] `make test` and `make test-pack` pass (verified Track 4 subset: `make models`, `make build`, `make test-wasm`, `make test-unit`, `tests/wave1-canvas-api.test.mjs`, `tests/bench-wasm.mjs`; full integration `make test` / `make test-pack` owned by wave-1 coordinator)
- [ ] Public docs, `types/index.d.ts`, and `.agents/brain/` notes updated (`types/index.d.ts` updated; `docs/api.md` and `.agents/brain/` owned by wave-1 coordinator)
