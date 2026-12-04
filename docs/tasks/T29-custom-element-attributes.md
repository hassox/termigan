---
id: T29
title: Expand termigan-viewer attributes with observedAttributes
priority: P3
status: todo
area: [web]
gateways: []
depends_on: [T03, T24]
files:
  - web/termigan.js
  - types/index.d.ts
  - docs/api.md
---

# T29: Expand `<termigan-viewer>` attributes with `observedAttributes`

## Problem

`TermiganViewerElement` reads only `wasm-url`, `cols`, `rows`, and `font-size` once inside `connectedCallback()`. It does not support `size-mode`, `min-font-size`, `scrollback-cap`, `font-family`, or `expanded`, and ignores attribute updates after connection.

## Acceptance criteria

- Support `size-mode`, `min-font-size`, `scrollback-cap`, `font-family`, and `expanded` attributes on `<termigan-viewer>`.
- Declare `observedAttributes` and react to runtime mutations (`cols`, `rows`, `size-mode`, `font-size`, `min-font-size`, `font-family`, `expanded`) once the viewer instance is ready.
- Update `types/index.d.ts` and `docs/api.md`.

## Process checklist

- [ ] Requirements updated in `docs/requirements/`
- [ ] Failing tests written first
- [ ] Implementation complete
- [ ] `make test` and `make test-pack` pass
- [ ] Public docs, `types/index.d.ts`, and `.agents/brain/` notes updated
