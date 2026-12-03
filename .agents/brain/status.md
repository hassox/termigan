# Status

Current focus: npm package and GitHub Actions CI/Release setup complete and ready for push and release tagging.

## Toolchain commands

- Install/check deps: `make install` / `make doctor`
- Model check: `make models`
- Roc format check: `make fmt-check`
- Roc tests: `make test-roc`
- Build WASM: `make build`
- Full verification suite: `make test` (or `make verify`)
- Verify npm bundle: `make test-pack`
- Build local npm tarball: `make pack`
- Local PTY demo host: `make demo`

## Open models

None. All 5 gateway models pass under `everystate 0.4.6`.

## Completed layers

- Layer 1: Roc 0.1.0 WASM vertical slice, free-list C allocator, Canvas renderer, Chromium echo verification.
- Layer 2: Full VT/CSI/SGR/DEC/OSC engine, wide characters, DEC line drawing, logical text extraction, reflowing resize.
- Layer 3: `mirror` auto-scaling with zero outer scrollbars, `fit` measurement, scrollback pinning, HTML Popover `expanded` overlay.
- Layer 4: Hidden `<textarea>` IME/dead-key/bracketed-paste input, mouse selection and copy, `shouldHandleKey`, `sendKey`, `<termigan-viewer>`, multi-instance isolation.
- Layer 5: External local PTY WebSocket host (`host/pty-server.py`, `host/index.html`) verified with real `bash`, `vim`, and multi-pane layouts in Chromium.
