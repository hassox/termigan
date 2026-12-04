---
id: T02
title: Bound terminal dimensions (cols, rows)
priority: P0
status: todo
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

- [ ] Requirements updated in `docs/requirements/`
- [ ] State chart updated in `models/`
- [ ] TLA+ model passes `make models`
- [ ] Failing tests written first
- [ ] Implementation matches verified model
- [ ] `make test` and `make test-pack` pass
- [ ] Public docs (`docs/api.md`) and `.agents/brain/` notes updated
