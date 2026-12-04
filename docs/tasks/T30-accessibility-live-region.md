---
id: T30
title: Add opt-in accessibility live output region
priority: P3
status: done
area: [web]
gateways: []
depends_on: [T25]
files:
  - web/termigan.js
  - types/index.d.ts
  - docs/api.md
---

# T30: Add opt-in accessibility live output region

## Problem

Canvas rendering is opaque to screen readers. Only `aria-label="Terminal input"` is present on the hidden `<textarea>`.

## Acceptance criteria

- Add an opt-in option (for example `screenReaderMode: boolean`, plus a runtime setter) that mounts a visually hidden `role="region"` / `aria-live="polite"` container.
- Batch and bound announced output lines so high-throughput streams do not overwhelm DOM/AT performance.
- Incur zero DOM allocation overhead when disabled, and clean up all nodes on `dispose()`.
- Update `types/index.d.ts` and `docs/api.md`.

## Process checklist

- [x] Requirements updated in `docs/requirements/` (`docs/requirements/wave4-search-touch-a11y.md`)
- [x] Failing tests written first (`tests/wave4-touch-a11y.test.mjs`)
- [x] Implementation complete (`web/termigan.js`)
- [x] `make test` and `make test-pack` pass
- [x] Public docs, `types/index.d.ts`, and `.agents/brain/` notes updated
