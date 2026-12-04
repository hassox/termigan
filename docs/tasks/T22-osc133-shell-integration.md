---
id: T22
title: Record OSC 133 shell integration prompt markers
priority: P2
status: done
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

- [x] Requirements updated in `docs/requirements/` (`docs/requirements/wave2-osc.md`)
- [x] State chart updated in `models/` (`models/wave2-osc-chart.md`)
- [x] TLA+ models pass `make models` (scratch `Wave2Osc133.tla` verified with `everystate 0.4.6`; repo `.tla` untouched by Track 4)
- [x] Failing tests written first (`tests/wave2-osc.test.mjs`)
- [x] Implementation matches verified model (`core/PromptMarks.roc`, `core/Terminal.roc`, `app/main.roc`, `platform/main.roc`, `platform/host.c`)
- [ ] `make test` and `make test-pack` pass (Track 4 verified `fmt-check`, `check`, `test-roc`, `build`, strict `clang -Wall -Wextra -Werror`, `test-wasm`, `tests/wave2-osc.test.mjs`; full `make test` and `make test-pack` run during Wave 2 merge)
- [ ] Public docs, `types/index.d.ts`, and `.agents/brain/` notes updated (coordinator wires `web/` and `types/index.d.ts` during Wave 2 merge using Track 4 snippets)
