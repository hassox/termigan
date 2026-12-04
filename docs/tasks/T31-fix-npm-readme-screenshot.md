---
id: T31
title: Fix broken README screenshot image on npm
priority: P1
status: done
area: [packaging, docs]
gateways: []
depends_on: []
files:
  - README.md
---

# T31: Fix broken README screenshot image on npm

## Problem

`README.md` references `assets/screenshot.png` with a relative path, but `package.json` `"files"` excludes `assets/screenshot.png` (547 KB) to keep the npm tarball compact. The screenshot breaks on the npm package page.

## Acceptance criteria

- Replace the relative `assets/screenshot.png` link in `README.md` with an absolute GitHub raw URL (and verify relative logo/doc links render cleanly on both GitHub and npm).
- Keep `assets/screenshot.png` out of the npm tarball (`make test-pack` still passes).
- Reconcile any minor WASM byte-size wording drift across `README.md`, `docs/architecture.md`, and `AGENTS.md`.

## Process checklist

- [x] `README.md` updated (`assets/screenshot.png` and `assets/logo.svg` use `https://raw.githubusercontent.com/hassox/termigan/master/...`; WASM size wording updated to `~115 KB`; `docs/architecture.md` and `AGENTS.md` size-wording updates deferred to coordinator)
- [x] `make test-pack` passes (`14` files, `assets/screenshot.png` excluded)
- [ ] `.agents/brain/` notes updated (deferred to coordinator due to Wave 0 file ownership)
