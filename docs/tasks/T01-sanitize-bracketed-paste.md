---
id: T01
title: Sanitize bracketed paste escape sequences
priority: P0
status: done
area: [core]
gateways: [G5]
depends_on: []
files:
  - core/KeyEncoder.roc
---

# T01: Sanitize bracketed paste escape sequences

## Problem

`KeyEncoder.encode_paste` (`core/KeyEncoder.roc`) wraps pasted bytes in `ESC [ 200 ~` and `ESC [ 201 ~` without removing `ESC [ 201 ~` (or `0x9b 201~` / raw `ESC`) from the payload. Pasting crafted text can close bracketed paste early and execute commands in the remote shell.

## Acceptance criteria

- Document the exact paste sanitization rule in `docs/requirements/`.
- Pasting text containing `\x1b[201~` cannot break out of bracketed paste mode.
- Raw paste mode behavior matches the documented rule.
- Roc unit tests and Node WASM tests fail before the fix and pass after.

## Process checklist

- [x] Requirements updated in `docs/requirements/` (`docs/requirements/wave0-paste.md`)
- [x] State chart updated in `models/` (`models/wave0-paste-chart.md`)
- [x] TLA+ model passes `make models` (plus scratch `everystate` verification of the `G5` `InputRouting.tla` snippet and exhaustive `PasteEncoder.tla`; `models/InputRouting.tla` merge deferred to coordinator)
- [x] Failing tests written first (`core/KeyEncoder.roc` `expect` tests and `tests/wave0-paste.test.mjs`)
- [x] Implementation matches verified model (`core/KeyEncoder.roc`)
- [x] `make test` and `make test-pack` pass (`make models`, `make fmt-check`, `make check`, `make test-roc`, `make build`, `make test-wasm`, `make test-unit`, `node tests/wave0-paste.test.mjs`, `make test-pack`; browser suite not run in Track 4)
- [ ] Public docs and `.agents/brain/` notes updated (deferred to coordinator due to Wave 0 file ownership)
