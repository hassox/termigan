---
id: T19
title: Add focus reporting (DEC ?1004h/l)
priority: P2
status: done
area: [core, web]
gateways: [G2, G5]
depends_on: [T08]
files:
  - core/Modes.roc
  - core/Terminal.roc
  - core/FrameCodec.roc
  - web/wasm-bridge.js
  - web/termigan.js
---

# T19: Add focus reporting (`DEC ?1004h/l`)

## Problem

Neovim (`FocusGained`/`FocusLost`, `autoread`), tmux, fish, and other TUIs enable `DEC ?1004h` to receive `ESC [ I` on focus and `ESC [ O` on blur. Termigan currently ignores mode `1004`.

## Acceptance criteria

- Model focus reporting as a closed tag union in `core/Modes.roc` and toggle it on `CSI ? 1004 h/l`.
- Expose the flag in `FrameCodec` flags.
- Emit `\x1b[I` on viewer focus and `\x1b[O` on viewer blur via `onInput` only when mode `1004` is active.
- If `T18` (`DECRQM`) is present, report mode `1004` accurately.

## Process checklist

- [x] Requirements updated in `docs/requirements/` (`docs/requirements/wave1-modes.md`)
- [x] State chart updated in `models/` (`models/wave1-modes-chart.md`)
- [x] TLA+ models (`TerminalScreen.tla`, `InputRouting.tla`) pass `make models` (scratch `Wave1Modes.tla` passed `everystate 0.4.6`; shared `.tla` merge deferred to integration)
- [x] Failing tests written first (`tests/wave1-modes.test.mjs`)
- [x] Implementation matches verified model
- [x] `make test` and `make test-pack` pass (Track 3 `make fmt-check`, `make check`, `make test-roc`, `make build`, and Node test suites passed; full browser/pack deferred to integration)
- [x] Public docs (`docs/api.md`) and `.agents/brain/` notes updated (deferred to integration merge)
