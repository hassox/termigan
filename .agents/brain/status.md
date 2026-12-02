# Status

Current focus: Final verification, `roc fmt`, Comment Sicko audit, and audit-trail review across Layers 1 through 5.

## Toolchain commands

- Model check: `scripts/verify-models.sh`
- Roc format check: `roc fmt --check core platform app`
- Roc tests: `roc test core/Layer2Tests.roc`
- Build WASM: `scripts/build-wasm.sh`
- Full verification suite: `scripts/verify-all.sh`
- Local PTY demo host: `python3 host/pty-server.py --port 8080 --root .`

## Open models

None. All 5 gateway models pass under `everystate 0.4.6`.

## Completed layers

- Layer 1: Roc 0.1.0 WASM vertical slice, free-list C allocator, Canvas renderer, Chromium echo verification.
- Layer 2: Full VT/CSI/SGR/DEC/OSC engine, wide characters, DEC line drawing, logical text extraction, reflowing resize.
- Layer 3: `mirror` auto-scaling with zero outer scrollbars, `fit` measurement, scrollback pinning, HTML Popover `expanded` overlay.
- Layer 4: Hidden `<textarea>` IME/dead-key/bracketed-paste input, mouse selection and copy, `shouldHandleKey`, `sendKey`, `<termigan-viewer>`, multi-instance isolation.
- Layer 5: External local PTY WebSocket host (`host/pty-server.py`, `host/index.html`) verified with real `bash`, `vim`, and multi-pane layouts in Chromium.
