---
id: T06
title: Evict failed WASM fetch cache entries and prefer streaming compile
priority: P1
status: todo
area: [web]
gateways: [G3]
depends_on: []
files:
  - web/wasm-bridge.js
---

# T06: Evict failed WASM fetch cache entries and prefer streaming compile

## Problem

`loadTermiganModule` in `web/wasm-bridge.js` caches the fetch/compile promise permanently in `moduleCache`. A single transient fetch failure poisons that URL until a full page reload. It also calls `arrayBuffer()` + `WebAssembly.compile` instead of preferring `WebAssembly.compileStreaming`.

## Acceptance criteria

- Remove failed promises from `moduleCache` so a subsequent `createTermiganViewer` call retries cleanly.
- Use `WebAssembly.compileStreaming` when supported and fall back to `arrayBuffer()` + `WebAssembly.compile` when response headers disallow streaming compilation.
- Unit tests verify retry after a simulated fetch failure and fallback when streaming compilation rejects.

## Process checklist

- [ ] Requirements updated in `docs/requirements/`
- [ ] Failing tests written first
- [ ] Implementation matches requirements
- [ ] `make test` and `make test-pack` pass
- [ ] `.agents/brain/` notes updated
