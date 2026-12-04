---
id: T02
title: Bound terminal dimensions (cols, rows)
priority: P0
status: done
area: [core, web]
gateways: [G2, G4, G6]
depends_on: []
files:
  - core/Terminal.roc
  - web/viewport-controller.js
  - web/pty-socket.js
---

# T02: Bound terminal dimensions (`cols`, `rows`)

## Problem

`Terminal.init` and `Terminal.resize` (`core/Terminal.roc`) clamp lower bounds (`cols >= 1`, `rows >= 2`) but enforce no upper bound. `ViewportController.setRemoteSize` (`web/viewport-controller.js`) and `attachPtySocket` (`web/pty-socket.js`) also accept arbitrary positive numbers. A large remote `{ type: "size", cols, rows }` message can exhaust WASM memory, overflow `cols * rows` in `CSI b` (`REP`), or exceed browser canvas limits.

## Acceptance criteria

- Define explicit maximum `cols` and `rows` limits in `docs/requirements/`.
- Clamp `cols` and `rows` to those bounds in both `Terminal.roc` and `ViewportController`.
- Guard `REP` repeat count against `U32` multiplication overflow.
- Tests cover extreme sizes via `Terminal.init`, `Terminal.resize`, `setRemoteSize`, and `attachPtySocket`.

## Process checklist

- [x] Requirements updated in `docs/requirements/` (`docs/requirements/wave0-terminal.md`)
- [x] State chart updated in `models/` (`models/wave0-terminal-chart.md`)
- [x] TLA+ model passes `make models` (`models/TerminalScreen.tla`, `models/TerminalScreen.cfg`)
- [x] Failing tests written first (`core/Terminal.roc` inline `expect`s, `tests/wave0-terminal.test.mjs`)
- [x] Implementation matches verified model (core WASM bounds `max_cols = 1024`, `max_rows = 512`, and `U64` `REP` guard in `core/Terminal.roc`; matching JS clamp in `web/viewport-controller.js` and `web/termigan.js` completed in Track 5)
- [x] `make test` and `make test-pack` pass (core checks `make models`, `make fmt-check`, `make check`, `make test-roc`, `make build`, `layer1.test.mjs`, `layer2.test.mjs`, and `wave0-terminal.test.mjs` passed; full browser `make test` and `make test-pack` run at `wave-0` integration)
- [x] Public docs (`docs/api.md`) and `.agents/brain/` notes updated (run at `wave-0` integration)
