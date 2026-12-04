---
id: T01
title: Sanitize bracketed paste escape sequences
priority: P0
status: todo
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

- [ ] Requirements updated in `docs/requirements/`
- [ ] State chart updated in `models/`
- [ ] TLA+ model passes `make models`
- [ ] Failing tests written first
- [ ] Implementation matches verified model
- [ ] `make test` and `make test-pack` pass
- [ ] Public docs and `.agents/brain/` notes updated
