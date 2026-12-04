---
id: T22
title: Record OSC 133 shell integration prompt markers
priority: P2
status: todo
area: [core, platform, web]
gateways: [G2]
depends_on: [T12]
files:
  - core/Terminal.roc
  - app/main.roc
  - platform/main.roc
  - platform/host.c
  - web/termigan.js
  - types/index.d.ts
  - docs/api.md
---

# T22: Record OSC 133 shell integration prompt markers

## Problem

Modern shells emit `OSC 133 ; A | B | C | D` semantic prompt markers (prompt start, command input start, command execution start, command finished with exit code). Exposing these markers lets host apps implement jump-to-prompt, copy-command-output, and exit-status indicators without hardcoding shell parsing.

## Acceptance criteria

- Record bounded `OSC 133` marks anchored to monotonic ring-buffer row indices from `T12`, pruning marks evicted from scrollback.
- Expose a host read/event API (`getPromptMarks()` / `onCommandMark(mark)`) with `kind` (`A`/`B`/`C`/`D`), row/col, and optional exit code on `D`.
- Update `types/index.d.ts` and `docs/api.md`.

## Process checklist

- [ ] Requirements updated in `docs/requirements/`
- [ ] State chart updated in `models/`
- [ ] TLA+ models pass `make models`
- [ ] Failing tests written first
- [ ] Implementation matches verified model
- [ ] `make test` and `make test-pack` pass
- [ ] Public docs, `types/index.d.ts`, and `.agents/brain/` notes updated
