---
id: T35
title: Host static GitHub Pages interactive playground
priority: P3
status: done
area: [docs, ci]
gateways: []
depends_on: [T24]
files:
  - playground/index.html
  - .github/workflows/pages.yml
  - README.md
---

# T35: Host static GitHub Pages interactive playground

## Problem

Evaluating Termigan currently requires cloning the repository and starting the local Python PTY host. Because `dist/termigan.wasm` is 114 KB with zero imports, a static browser page can replay recorded VT sessions with no backend.

## Acceptance criteria

- Build a zero-dependency static playground demonstrating:
  - `"mirror"` tile scaling (for example a 200x60 grid in a narrow pane)
  - `"fit"` mode live reflow on drag resize
  - HTML Popover `setExpanded(true)` zoom
  - Recorded ANSI 256/truecolor, box-drawing, and `vim` alternate-screen playback
  - Live theme and font size controls (using `T24`)
- Deploy automatically via GitHub Pages workflow and link it from `README.md`.
- Keep `playground/` excluded from the npm tarball.

## Process checklist

- [x] Playground built and tested locally in Chromium
- [x] GitHub Pages workflow configured
- [x] `README.md` linked and `make test-pack` passes
- [ ] `.agents/brain/` notes updated
