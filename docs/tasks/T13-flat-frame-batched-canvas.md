---
id: T13
title: Use flat frame buffers and batched Canvas 2D painting
priority: P1
status: todo
area: [web]
gateways: [G3]
depends_on: [T07, T08]
files:
  - web/wasm-bridge.js
  - web/canvas-renderer.js
---

# T13: Use flat frame buffers and batched Canvas 2D painting

## Problem

1. `decodeFrame` in `web/wasm-bridge.js` allocates a new JS object per cell on every dirty row (12,000 objects per full `200x60` frame).
2. `CanvasRenderer._paintRow` in `web/canvas-renderer.js` calls `ctx.save()`, reassigns `ctx.font`, calls `fillText()` for one character, and calls `ctx.restore()` on every non-space cell.

## Acceptance criteria

- Store decoded row cell data in flat typed buffers (for example `Uint8Array` / `DataView` slice per cached row) instead of per-cell JS objects.
- In `_paintRow`, merge contiguous same-color background rectangles.
- Cache the current `ctx.font` string and `ctx.globalAlpha` state without per-cell `ctx.save()`/`ctx.restore()`.
- Batch contiguous same-style narrow ASCII characters into a single `fillText()` call (preserving exact cell grid alignment for wide glyphs and fallback characters).
- All existing browser rendering and visual screenshot checks pass with zero regressions.

## Process checklist

- [ ] Requirements verified in `docs/requirements/`
- [ ] Failing/regression tests written first (including `decodeFrame` contract updates)
- [ ] Implementation complete
- [ ] `make test` and `make test-pack` pass
- [ ] `docs/architecture.md` and `.agents/brain/` notes updated
