---
id: T21
title: Expose OSC 8 hyperlinks and OSC 52 clipboard host callbacks
priority: P2
status: todo
area: [core, web]
gateways: [G1, G2, G5]
depends_on: [T11, T13]
files:
  - core/Parser.roc
  - core/Terminal.roc
  - core/FrameCodec.roc
  - web/canvas-renderer.js
  - web/termigan.js
  - types/index.d.ts
  - docs/api.md
---

# T21: Expose OSC 8 hyperlinks and OSC 52 clipboard host callbacks

## Problem

Remote shells, compilers, `ls --hyperlink`, git tools, `vim`, and `tmux` emit OSC 8 hyperlinks and OSC 52 clipboard writes. Currently `apply_osc` silently ignores both.

## Acceptance criteria

- Store bounded OSC 8 hyperlink tables and link IDs on cells; garbage-collect unreferenced links on reset/eviction so memory stays bounded and returns to `0` on `dispose()`.
- Highlight hovered OSC 8 links when modifier (`Cmd` on macOS, `Ctrl` elsewhere) is held and emit `onLinkClick({ url, id, event })` without opening windows directly.
- Parse bounded OSC 52 write payloads (base64 decode size-capped) and emit `onClipboardWrite({ selection, text })` so the host decides clipboard permission policy.
- Never allow untrusted OSC 52 reads from the system clipboard automatically.

## Process checklist

- [ ] Requirements updated in `docs/requirements/`
- [ ] State chart updated in `models/`
- [ ] TLA+ models pass `make models`
- [ ] Failing tests written first
- [ ] Implementation matches verified model
- [ ] `make test` and `make test-pack` pass
- [ ] Public docs, `types/index.d.ts`, and `.agents/brain/` notes updated
