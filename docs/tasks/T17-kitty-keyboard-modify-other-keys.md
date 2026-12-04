---
id: T17
title: Support modified keys and Kitty keyboard protocol
priority: P1
status: todo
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

- [ ] Requirements updated in `docs/requirements/`
- [ ] State chart updated in `models/`
- [ ] TLA+ models (`TerminalScreen.tla`, `InputRouting.tla`) pass `make models`
- [ ] Failing tests written first
- [ ] Implementation matches verified model
- [ ] `make test` and `make test-pack` pass
- [ ] Public docs (`docs/api.md`, `docs/architecture.md`) and `.agents/brain/` notes updated
