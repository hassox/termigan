---
id: T27
title: Draw geometric box-drawing and block glyphs and fix wide, styled, and blinking cursor
priority: P2
status: done
area: [web]
gateways: []
depends_on: [T13]
files:
  - web/canvas-renderer.js
---

# T27: Draw geometric box-drawing and block glyphs and fix wide, styled, and blinking cursor

## Problem

- Painting Unicode box-drawing (`U+2500..U+257F`) and block elements (`U+2580..U+259F`) via `fillText` leaves 1 px seams between borders, especially when scaled in `"mirror"` mode.
- `_paintCursor` ignores wide cells (`width === 2`), draws the character under a block cursor with fixed weight `400` and normal slant, and does not blink for `DECSCUSR` styles `1`, `3`, and `5`.

## Acceptance criteria

- Render common Box Drawing (`U+2500..U+257F`), Block Elements (`U+2580..U+259F`), and Powerline separators (`U+E0B0..U+E0B4`) geometrically snapped to physical device pixels.
- Size block, underline, and unfocused hollow cursors to `cellWidth * 2` on wide (`width === 2`) cells, and paint the covered glyph using its bold/italic style.
- Blink cursor styles `1`, `3`, and `5` while focused, disabling blink when `prefers-reduced-motion: reduce` is set, and stop timers on blur or `dispose()`.
- Verify visually in headless Chromium screenshots at multiple `"mirror"` scales.

## Process checklist

- [x] Requirements updated in `docs/requirements/`
- [x] Failing/visual tests written first
- [x] Implementation complete
- [ ] `make test` and `make test-pack` pass
- [ ] `.agents/brain/` notes updated
