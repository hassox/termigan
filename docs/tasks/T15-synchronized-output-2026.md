---
id: T15
title: Add synchronized output (DEC ?2026h/l)
priority: P1
status: done
area: [core, web]
gateways: [G2, G4]
depends_on: [T08]
files:
  - core/Modes.roc
  - core/Terminal.roc
  - core/FrameCodec.roc
  - web/wasm-bridge.js
  - web/termigan.js
---

# T15: Add synchronized output (`DEC ?2026h/l`)

## Problem

Modern TUIs (Neovim, Helix, tmux, lazygit, fish, ratatui, Bubble Tea) wrap screen updates in `CSI ? 2026 h` ... `CSI ? 2026 l` to prevent partial frames from appearing mid-draw. Termigan currently ignores mode `2026` and can paint half-updated screens.

## Acceptance criteria

- Model synchronized output as a closed tag union field in `core/Modes.roc`.
- Handle `CSI ? 2026 h` and `CSI ? 2026 l` in `core/Terminal.roc` (and reset it on `reset()` / `RIS`).
- Expose the active state in `FrameCodec` flags (or dedicated query) so `web/termigan.js` defers painting while active.
- Enforce a bounded timeout (for example 200 ms) so an unclosed `?2026h` cannot freeze the screen permanently; cancel the timer on `dispose()`.
- If `T18` (`DECRQM`) is present, report mode `2026` accurately.

## Process checklist

- [x] Requirements updated in `docs/requirements/` (`docs/requirements/wave1-modes.md`)
- [x] State chart updated in `models/` (`models/wave1-modes-chart.md`)
- [ ] TLA+ models (`TerminalScreen.tla`, `ViewportDisplay.tla`) pass `make models` (scratch `Wave1Modes.tla` passed `everystate 0.4.6`; shared `.tla` merge deferred to integration)
- [x] Failing tests written first (`tests/wave1-modes.test.mjs`)
- [x] Implementation matches verified model
- [ ] `make test` and `make test-pack` pass (Track 3 `make fmt-check`, `make check`, `make test-roc`, `make build`, and Node test suites passed; full browser/pack deferred to integration)
- [ ] Public docs and `.agents/brain/` notes updated (deferred to integration merge)
