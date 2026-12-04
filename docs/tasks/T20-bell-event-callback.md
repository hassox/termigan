---
id: T20
title: Emit onBell callback for BEL (0x07)
priority: P2
status: todo
area: [core, web]
gateways: [G2]
depends_on: [T08]
files:
  - core/Terminal.roc
  - core/FrameCodec.roc
  - web/wasm-bridge.js
  - web/termigan.js
  - types/index.d.ts
  - docs/api.md
---

# T20: Emit `onBell` callback for `BEL` (`0x07`)

## Problem

`REQ-011` in `docs/requirements/termigan.md` lists `\x07` (`BEL`), but `execute_c0` in `core/Terminal.roc` ignores `7` and the viewer exposes no `onBell` subscription.

## Acceptance criteria

- Increment a `bell_seq` counter in `Terminal` when C0 `0x07` executes (not when `0x07` terminates an OSC string).
- Export `bell_seq` in the `FrameCodec` header.
- Add `viewer.onBell(fn)` returning an unsubscribe function, matching `onTitleChange`.
- Update `types/index.d.ts` and `docs/api.md`.

## Process checklist

- [ ] Requirements updated in `docs/requirements/`
- [ ] State chart and TLA+ models checked with `make models`
- [ ] Failing tests written first
- [ ] Implementation matches verified model
- [ ] `make test` and `make test-pack` pass
- [ ] Public docs, `types/index.d.ts`, and `.agents/brain/` notes updated
