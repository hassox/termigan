---
id: T33
title: Add Firefox and WebKit browser CI checks
priority: P2
status: todo
area: [ci, tests]
gateways: []
depends_on: [T32]
files:
  - .github/workflows/ci.yml
  - tests/
---

# T33: Add Firefox and WebKit browser CI checks

## Problem

Browser verification currently runs only in Chromium on Linux. Wheel `deltaMode === 1` (Firefox line mode), HTML Popover styling, `clipboard.readText`, font metrics, and IME composition differ across Gecko and WebKit.

## Acceptance criteria

- Run core browser verification suites on Firefox and WebKit in CI (or separate matrix jobs) alongside Chromium.
- Keep `make test` usable locally without forcing multi-browser downloads unless opted in.
- Document any engine-specific behavior or fixes discovered.

## Process checklist

- [ ] CI matrix and local runner script added
- [ ] All targeted browser suites pass across Chromium, Firefox, and WebKit
- [ ] `.agents/brain/` notes updated
