---
id: T03
title: Guard TermiganViewerElement for SSR and Node imports
priority: P0
status: todo
area: [web]
gateways: []
depends_on: []
files:
  - web/termigan.js
  - types/index.d.ts
---

# T03: Guard `TermiganViewerElement` for SSR and Node imports

## Problem

`web/termigan.js` guards `customElements.define(...)` with `typeof customElements !== "undefined"`, but declares `export class TermiganViewerElement extends HTMLElement` unconditionally at module top level. Importing `"termigan"` in Node or SSR frameworks throws `ReferenceError: HTMLElement is not defined`.

## Acceptance criteria

- Importing `web/termigan.js` in Node (with no DOM globals) succeeds without throwing.
- In browser environments, `TermiganViewerElement` still extends `HTMLElement` and registers `<termigan-viewer>`.
- `types/index.d.ts` remains accurate.
- Unit and pack tests verify direct `import("termigan")` in Node.

## Process checklist

- [ ] Requirements updated in `docs/requirements/`
- [ ] Failing tests written first
- [ ] Implementation matches requirements
- [ ] `make test` and `make test-pack` pass
- [ ] Public docs and `.agents/brain/` notes updated
