---
id: T04
title: Reject overlong UTF-8, surrogates, and emit U+FFFD on ESC
priority: P0
status: done
area: [core]
gateways: [G1]
depends_on: []
files:
  - core/Parser.roc
---

# T04: Reject overlong UTF-8, surrogates, and emit `U+FFFD` on `ESC`

## Problem

`Parser.roc` checks `next_cp > 0x10ffff` when completing a multibyte UTF-8 sequence, but accepts overlong encodings (for example `[0xe0, 0x80, 0xaf]`) and UTF-16 surrogate codepoints (`U+D800..U+DFFF`). In addition, receiving `0x1b` (`ESC`) while in `Utf8Seq` drops the incomplete sequence without emitting `U+FFFD`.

## Acceptance criteria

- Reject overlong 2-, 3-, and 4-byte UTF-8 sequences and emit `U+FFFD` per WHATWG UTF-8 rules.
- Reject surrogate codepoints (`0xD800..0xDFFF`) and emit `U+FFFD`.
- Emit `U+FFFD` before entering `Escape` when `0x1b` interrupts `Utf8Seq`.
- `VtParser.tla` matches the updated transition and invariants.
- Roc unit tests cover valid boundaries, overlong encodings, surrogates, and `ESC` interruption.

## Process checklist

- [x] Requirements updated in `docs/requirements/` (`docs/requirements/wave0-parser.md`)
- [x] State chart updated in `models/` (`models/wave0-parser-chart.md`)
- [x] TLA+ model passes `make models` (`models/VtParser.tla`, `models/VtParser.cfg`)
- [x] Failing tests written first
- [x] Implementation matches verified model
- [ ] `make test` and `make test-pack` pass (Track 1 verified `models`, `fmt-check`, `check`, `test-roc`, `build`, `test-wasm`, `tests/wave0-parser.test.mjs`; browser and pack checks run by coordinator after merge)
- [ ] `.agents/brain/` notes updated (owned by coordinator after merge)
