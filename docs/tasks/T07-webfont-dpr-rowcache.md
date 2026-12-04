---
id: T07
title: Re-measure WebFonts, track DPR changes, and fix _rowCache blanking
priority: P1
status: done
area: [web]
gateways: [G4]
depends_on: []
files:
  - web/canvas-renderer.js
  - web/termigan.js
---

# T07: Re-measure WebFonts, track DPR changes, and fix `_rowCache` blanking

## Problem

1. `CanvasRenderer` measures `fontFamily` once during construction and never re-measures when async `@font-face` fonts finish loading.
2. `onWindowResize` in `web/termigan.js` only runs `syncLayout()` when `expanded` is true, so browser zoom or moving a window between 1x and 2x displays leaves the canvas scaled at the old DPR.
3. `CanvasRenderer.resizeCanvas` resets `this._rowCache = new Array(rows)` whenever `dpr` changes without triggering a full engine frame, which can blank non-dirty rows.

## Acceptance criteria

- Subscribe to `document.fonts` completion/loading events (and clean up on `dispose()`) to refresh `baseMetrics` and re-run `syncLayout()`.
- Detect `window.devicePixelRatio` changes for both inline and expanded viewers (and clean up listeners on `dispose()`).
- Whenever `resizeCanvas` wipes `_rowCache`, force a full frame render from WASM before painting.
- Tests verify font-load re-measurement and DPR change repaint without blank rows.

## Process checklist

- [x] Requirements updated in `docs/requirements/`
- [x] State chart updated in `models/` (if viewport transitions change)
- [x] TLA+ model passes `make models`
- [x] Failing tests written first
- [x] Implementation matches verified model
- [x] `make models`, `make fmt-check`, `make check`, `make test-roc`, `make build`, `make test-wasm`, `make test-unit`, `tests/wave0-web.test.mjs`, and `make test-pack` pass (`make test-browser` deferred to integration)
- [x] `.agents/brain/` notes updated (deferred to integration merge)
