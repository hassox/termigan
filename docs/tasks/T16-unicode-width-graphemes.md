---
id: T16
title: Update Unicode widths and preserve combining marks and grapheme clusters
priority: P1
status: todo
area: [core, web]
gateways: [G2]
depends_on: [T04, T13]
files:
  - core/Codepoint.roc
  - core/Cell.roc
  - core/Terminal.roc
  - core/FrameCodec.roc
  - web/wasm-bridge.js
  - web/canvas-renderer.js
---

# T16: Update Unicode widths and preserve combining marks and grapheme clusters

## Problem

1. `print_cp` (`core/Terminal.roc`) discards every codepoint with `width == 0`, stripping combining diacritics (NFD macOS filenames, Vietnamese, Indic/Thai/Arabic) and variation selectors (`U+FE0F`).
2. `Codepoint.width` (`core/Codepoint.roc`) uses a small hand-written range table that reports width 1 for common emoji such as `✅` (`U+2705`), `❌` (`U+274C`), `⚡` (`U+26A1`), `⭐` (`U+2B50`), `⏳` (`U+23F3`), and `0x1FA00..0x1FAFF`.
3. ZWJ emoji sequences split across separate cells.

## Acceptance criteria

- Update `Codepoint.width` tables to match current Unicode East Asian Width and Emoji presentation properties (generated or explicitly verified table).
- Store bounded trailing combining codepoints / grapheme clusters attached to the preceding cell (without increasing common ASCII cell fast-path cost unnecessarily).
- Preserve grapheme clusters across `Reflow`, `extract_text`, `FrameCodec`, and `CanvasRenderer`.
- Ensure `term_live_bytes() == 0` after `dispose()` with grapheme overflow storage active.

## Process checklist

- [ ] Requirements updated in `docs/requirements/`
- [ ] State chart updated in `models/`
- [ ] `TerminalScreen.tla` passes `make models`
- [ ] Failing tests written first
- [ ] Implementation matches verified model
- [ ] `make test` and `make test-pack` pass
- [ ] `docs/architecture.md` and `.agents/brain/` notes updated
