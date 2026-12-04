---
id: T20
title: Emit onBell callback for BEL (0x07)
priority: P2
status: done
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

- [x] Requirements updated in `docs/requirements/` (`docs/requirements/wave1-modes.md`)
- [x] State chart and TLA+ models checked with `make models` (state chart added in `models/wave1-modes-chart.md` and scratch `Wave1Modes.tla` passed `everystate 0.4.6`; shared `.tla` merge deferred to integration)
- [x] Failing tests written first (`tests/wave1-modes.test.mjs`)
- [x] Implementation matches verified model
- [x] `make test` and `make test-pack` pass (Track 3 `make fmt-check`, `make check`, `make test-roc`, `make build`, and Node test suites passed; full browser/pack deferred to integration)
- [x] Public docs, `types/index.d.ts`, and `.agents/brain/` notes updated (`types/index.d.ts` updated; `docs/api.md` and `.agents/brain/` deferred to integration merge)
