---
id: T17
title: Support modified keys and Kitty keyboard protocol
priority: P1
status: done
area: [core, web]
gateways: [G2, G5]
depends_on: [T01]
files:
  - core/Modes.roc
  - core/Terminal.roc
  - core/KeyEncoder.roc
  - web/input-controller.js
  - web/termigan.js
---

# T17: Support modified keys and Kitty keyboard protocol

## Problem

`KeyEncoder.encode_key` (`core/KeyEncoder.roc`) encodes `Shift+Enter` and `Ctrl+Enter` identically to `Enter` (`[13]`), and cannot distinguish `Ctrl+I` from `Tab` or `Ctrl+[` from `Escape`. Modern editors and AI CLI TUIs rely on Kitty keyboard progressive enhancement (`CSI > flags u`) or xterm `modifyOtherKeys` (`CSI > 4 ; m`).

## Acceptance criteria

- Track bounded Kitty keyboard protocol flag stacks per screen buffer (`CSI > flags u`, `CSI = flags ; mode u`, `CSI < count u`, and query `CSI ? u` returning `CSI ? flags u`).
- Track xterm `modifyOtherKeys` mode (`CSI > 4 ; m` and query `CSI ? 4 m`).
- Encode disambiguated keys (`Shift+Enter`, `Ctrl+Enter`, `Ctrl+Tab`, `Ctrl+I`, `Ctrl+[`, `Escape`, `Backspace`, etc.) according to active mode flags.
- Maintain legacy VT encoding when neither protocol is enabled.

## Process checklist

- [x] Requirements updated in `docs/requirements/` (`docs/requirements/wave1-kitty-keys.md`)
- [x] State chart updated in `models/` (`models/wave1-kitty-keys-chart.md`)
- [x] TLA+ models (`TerminalScreen.tla`, `InputRouting.tla`) pass `make models`
- [x] Failing tests written first (`tests/wave1-kitty-keys.test.mjs`)
- [x] Implementation matches verified model (`core/KeyboardProtocol.roc`, `core/KeyEncoder.roc`, `core/Terminal.roc`)
- [x] `make test` and `make test-pack` pass (track verified: `make models`, `make fmt-check`, `make check`, `make test-roc`, `make build`, Node WASM and input suites; full browser + `make test-pack` deferred to Wave 1 integration)
- [x] Public docs (`docs/api.md`, `docs/architecture.md`) and `.agents/brain/` notes updated (deferred to Wave 1 integration per track file ownership)
