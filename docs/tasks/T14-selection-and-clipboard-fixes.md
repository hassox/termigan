---
id: T14
title: Fix selection stability, wide-char double-click, logical triple-click, and paste
priority: P1
status: done
area: [core, web]
gateways: [G2, G5]
depends_on: [T12, T13]
files:
  - core/FrameCodec.roc
  - web/wasm-bridge.js
  - web/termigan.js
---

# T14: Fix selection stability, wide-char double-click, logical triple-click, and paste

## Problem

- `selection` in `web/termigan.js` stores raw `absRow`, which drifts to wrong lines once scrollback hits `scrollbackCap` and evicts row 0.
- `selectWordAt` indexes text returned by `engine.getText` (which strips width-0 continuation cells) with grid column numbers, misaligning double-click selection after wide CJK or emoji glyphs.
- Triple-click selects only one physical row instead of the full soft-wrapped logical line.
- `pasteFromClipboardApi` does not clear selection or scroll to bottom before emitting bytes, unlike `onPaste`.

## Acceptance criteria

- Export scrollback eviction count in the binary frame header and shift or clear active selection when rows are evicted.
- Select words by grid column directly so wide characters preserve accurate column boundaries.
- Expand triple-click selection across contiguous `wrapped` rows belonging to the same logical line.
- Clear active selection and scroll to bottom in `pasteFromClipboardApi`.

## Process checklist

- [x] Requirements updated in `docs/requirements/`
- [x] State chart updated in `models/`
- [x] TLA+ models pass `make models` (scratch `Wave2SelectionEviction.tla` and `Wave2LogicalAndWide.tla` verified via `everystate`; `models/*.tla` deferred to Wave 2 merge)
- [x] Failing tests written first
- [x] Implementation matches verified model
- [x] `make build`, `make test-unit`, `node tests/wave2-selection-element.test.mjs`, and `make test-pack` pass
- [ ] `docs/architecture.md` and `.agents/brain/` notes updated (deferred to Wave 2 coordinator merge per track file ownership)
