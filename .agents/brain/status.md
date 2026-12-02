# Status

Current focus: Layer 1 Roc WASM vertical slice (tests first, then Roc core, C free-list WASM host, build script, Canvas renderer, and Chromium echo test).

## Toolchain commands

- Model check: `scripts/verify-models.sh`
- Roc tests: `roc test core/main.roc`
- Build WASM: `scripts/build-wasm.sh`

## Open models

None. All 5 gateway models pass under `everystate 0.4.6`.

## Next required step

Write failing Roc unit tests and Node/Chromium vertical-slice tests for Layer 1, then implement Layer 1.
