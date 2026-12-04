---
id: T05
title: Parse colon-separated CSI and SGR subparameters
priority: P0
status: done
area: [core]
gateways: [G1, G2]
depends_on: []
files:
  - core/Parser.roc
  - core/Style.roc
---

# T05: Parse colon-separated CSI and SGR subparameters

## Problem

`Parser.roc` treats `:` (`0x3a`) inside `CsiEntry`/`CsiParam` as invalid and jumps to `CsiIgnore`, discarding the entire CSI sequence. Modern editors and TUIs (Neovim, Helix, tmux, delta) emit ISO 8613-6 colon syntax such as `CSI 38:2::r:g:bm`, `CSI 38:5:nm`, and `CSI 4:3m`, often bundled with other SGR parameters.

## Acceptance criteria

- Parse bounded `:` subparameters in `Parser.roc` without entering `CsiIgnore`.
- Support colon forms for `38:5:n`, `48:5:n`, `38:2:cs:r:g:b`, `38:2:r:g:b`, `48:2:cs:r:g:b`, `48:2:r:g:b`, and `4:0` (underline off) / `4:1..4:5` (underline on) in `Style.roc`.
- Keep total parameter and subparameter storage strictly bounded in `VtParser.tla`.
- Preserve full compatibility with `;`-separated SGR sequences.

## Process checklist

- [x] Requirements updated in `docs/requirements/` (`docs/requirements/wave0-parser.md`)
- [x] State chart updated in `models/` (`models/wave0-parser-chart.md`)
- [x] TLA+ model passes `make models` (`models/VtParser.tla`, `models/VtParser.cfg`)
- [x] Failing tests written first
- [x] Implementation matches verified model
- [ ] `make test` and `make test-pack` pass (Track 1 verified `models`, `fmt-check`, `check`, `test-roc`, `build`, `test-wasm`, `tests/wave0-parser.test.mjs`; browser and pack checks run by coordinator after merge)
- [ ] `.agents/brain/` notes updated (owned by coordinator after merge)
