---
id: T08
title: Fix mouse wheel, hover (?1003h), motion dedup, and right-click menu
priority: P1
status: todo
area: [core, web]
gateways: [G2, G4, G5]
depends_on: []
files:
  - core/FrameCodec.roc
  - web/wasm-bridge.js
  - web/viewport-controller.js
  - web/termigan.js
---

# T08: Fix mouse wheel, hover (`?1003h`), motion dedup, and right-click menu

## Problem

- `ViewportController.handleWheel` only forwards wheel events on `altScreen` and ignores `mouseActive` on the normal screen, breaking inline mouse-aware TUIs.
- `FrameCodec.roc` packs mouse tracking into a single `mouseActive` bit, discarding the distinction between `Click` (`1000`), `ButtonMotion` (`1002`), and `AnyMotion` (`1003`).
- `onWindowMouseMove` only emits motion when `mouseButtonDown >= 0`, so `?1003h` hover events never fire.
- Sub-cell mouse movements emit duplicate motion packets for the same `(col, row)`.
- Right-clicking inside a mouse-aware TUI triggers the browser context menu.

## Acceptance criteria

- Encode mouse tracking granularity (`off`, `click`, `button_motion`, `any_motion`) in the binary frame header.
- Forward normal-screen wheel events to the engine when mouse mode is active unless `Shift` is held (where `Shift+wheel` scrolls normal scrollback).
- Emit motion events without a pressed button when `AnyMotion` (`?1003h`) is active (using pointer coordinates inside the canvas).
- Deduplicate consecutive motion packets targeting the same `(col, row)` and button/modifier state.
- Call `preventDefault()` on `contextmenu` when `mouseActive` and `!event.shiftKey`.

## Process checklist

- [ ] Requirements updated in `docs/requirements/`
- [ ] State chart updated in `models/`
- [ ] TLA+ models (`ViewportDisplay.tla`, `InputRouting.tla`) pass `make models`
- [ ] Failing tests written first
- [ ] Implementation matches verified model
- [ ] `make test` and `make test-pack` pass
- [ ] Public docs (`docs/architecture.md`, `docs/api.md`) and `.agents/brain/` notes updated
