---
id: T19
title: Add focus reporting (DEC ?1004h/l)
priority: P2
status: todo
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

- [ ] Requirements updated in `docs/requirements/`
- [ ] State chart updated in `models/`
- [ ] TLA+ models (`TerminalScreen.tla`, `InputRouting.tla`) pass `make models`
- [ ] Failing tests written first
- [ ] Implementation matches verified model
- [ ] `make test` and `make test-pack` pass
- [ ] Public docs (`docs/api.md`) and `.agents/brain/` notes updated
