---
id: T18
title: Reply to OSC 10/11 color queries and DECRQM mode queries
priority: P1
status: done
area: [core, platform, web]
gateways: [G2, G5]
depends_on: []
files:
  - core/Terminal.roc
  - app/main.roc
  - platform/main.roc
  - platform/host.c
  - web/wasm-bridge.js
  - web/termigan.js
---

# T18: Reply to `OSC 10/11 ; ?` color queries and `DECRQM` mode queries

## Problem

Modern TUIs (Neovim, Helix, delta, lazygit, Bubble Tea) send `OSC 10 ; ?` / `OSC 11 ; ?` to detect dark vs light themes and `DECRQM` (`CSI ? Ps $ p`) to query DEC private mode support. Without replies, apps pause 100–500 ms waiting for timeouts or choose low-contrast colors.

## Acceptance criteria

- Add a clean WASM entrypoint to configure default foreground/background RGB colors from the active theme at viewer creation (reusable later by `T24` `setTheme`).
- Reply to `OSC 10 ; ?` and `OSC 11 ; ?` with standard `rgb:rrrr/gggg/bbbb` terminated with the request's terminator (`BEL` or `ST`).
- Reply to `DECRQM` (`CSI ? Ps $ p` and `CSI Ps $ p`) with `1` (set), `2` (reset), or `0` (not recognized) for every tracked mode.
- Drain replies through the existing `takeReplies()` -> `onInput` path.

## Process checklist

- [x] Requirements updated in `docs/requirements/` (`docs/requirements/wave0-queries.md`)
- [x] State chart updated in `models/` (`models/wave0-queries-chart.md`)
- [x] TLA+ models pass `make models`
- [x] Failing tests written first (`tests/wave0-queries.test.mjs`)
- [x] Implementation matches verified model
- [x] `make test` and `make test-pack` pass
- [x] Public docs (`docs/api.md`, `docs/architecture.md`) and `.agents/brain/` notes updated
