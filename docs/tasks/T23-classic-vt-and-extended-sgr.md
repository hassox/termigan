---
id: T23
title: Add custom tab stops, DECSTR, reverse video, and extended SGR underlines
priority: P2
status: done
area: [core, web]
gateways: [G2]
depends_on: [T05, T13]
files:
  - core/Terminal.roc
  - core/Style.roc
  - core/FrameCodec.roc
  - web/canvas-renderer.js
---

# T23: Add custom tab stops, `DECSTR`, reverse video, and extended SGR underlines

## Problem

Several common VT and SGR features used by editors, spellcheckers, and ncurses apps are missing:

- Tab stops are hardcoded every 8 columns (`HTS` `ESC H`, `TBC` `CSI g`, `CHT` `CSI I`, `CBT` `CSI Z` are unsupported).
- Soft reset (`DECSTR` `CSI ! p`) and reverse video (`DECSCNM` `CSI ? 5 h/l`) are unsupported.
- Extended underline styles (`SGR 4:0..4:5`, `SGR 21` double underline), underline color (`SGR 58`/`59`), and overline (`SGR 53`/`55`) are not rendered distinctly.

## Acceptance criteria

- Implement configurable tab stops initialized every 8 columns, updated on resize, with `ESC H`, `CSI 0/3 g`, `CSI I`, and `CSI Z`.
- Implement `DECSTR` (`CSI ! p`) resetting modes/style/scroll region without clearing scrollback.
- Implement `DECSCNM` (`?5h/l`) inverting default fg/bg display colors.
- Encode and render single, double, curly, dotted, and dashed underlines, underline color (`58`/`59`), and overline (`53`/`55`).

## Process checklist

- [x] Requirements updated in `docs/requirements/`
- [x] State chart updated in `models/`
- [x] `TerminalScreen.tla` passes `make models`
- [x] Failing tests written first
- [x] Implementation matches verified model
- [x] `make test` and `make test-pack` pass
- [x] Public docs and `.agents/brain/` notes updated
