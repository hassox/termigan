# AGENTS.md

`CLAUDE.md` is a symlink to this file. Edit `AGENTS.md` as the single source of truth.

## Required reading before writing Roc

Before editing any `.roc` file or changing the Roc build, read:

1. **Steve Howell's Roc agent guide:** https://github.com/showell/roc-apps/blob/master/CLAUDE.md (pinned compiler authority, `roc fmt`, planted-fault testing, allocation awareness, hybrid host architectures, and security habits). Read that document first; when your training memory disagrees with the pinned Roc `0.1.0` compiler or that guide, trust the compiler and the guide.
2. **Vendored Roc 0.1+ skill in this repository:** `.agents/skills/roc/SKILL.md` and its `references/` files.
3. **Architecture and API contracts:** `docs/architecture.md` and `docs/api.md`.

## Project

Termigan is a standalone browser terminal viewer. Its VT engine is pure Roc `0.1.0` compiled to a zero-import WebAssembly binary (`dist/termigan.wasm`, ~117 KB) paired with a thin C99 WASM allocator (`platform/host.c`) and a zero-dependency JavaScript Canvas 2D shell (`web/`).

It is intentionally different from xterm.js. The architecture, state model, mirror/fit viewport scaling, HTML Popover top-layer expansion, and host-first key routing are designed from first principles rather than as a port or compatibility layer.

There is no backwards compatibility requirement. Redesign freely when a better structure exists. Never preserve a bad interface, data shape, or control flow because something already uses it.

## Repository map and gateways

| Layer | Files | Responsibility |
|---|---|---|
| Pure Roc VT core | `core/*.roc`, `app/main.roc` | VT/CSI/SGR/DEC/OSC parser, screen grids, scrollback, reflowing resize, mode-aware key/mouse/paste/wheel encoding, binary dirty-row frame codec |
| Roc WASM platform and C host | `platform/main.roc`, `platform/host.c` | Zero-import `wasm32` target linked via Roc's embedded `wasm-ld`, coalescing free-list allocator, `Box(Terminal)` ownership transfer |
| Browser shell | `web/termigan.js`, `web/wasm-bridge.js`, `web/canvas-renderer.js`, `web/viewport-controller.js`, `web/input-controller.js` | `<canvas>` high-DPR painting, `mirror`/`fit` layout, HTML Popover expansion, hidden `<textarea>` IME/paste/selection, `<termigan-viewer>` custom element |
| Transport adapters | `web/pty-socket.js` | Optional protocol-named helpers (such as `attachPtySocket`) that sit outside `createTermiganViewer` and talk only to the public viewer API |
| Local PTY reference host | `host/pty-server.py`, `host/index.html` | Multi-tab, draggable split-pane demo host with `Ctrl+\`` tmux-style leader navigation (not published to npm) |
| Formal models | `models/*.tla`, `models/*.cfg`, `models/*.md` | Six state charts and TLA+ gateway models verified by `everystate` |
| Tests and types | `tests/*.mjs`, `core/Layer2Tests.roc`, `types/index.d.ts` | Roc tests, Node WASM/unit/pack tests, headless Chrome/Chromium end-to-end suites, TypeScript declarations |
| Packaging and CI | `package.json`, `Makefile`, `scripts/`, `.github/workflows/` | npm bundle allowlist, `ci.yml`, and tag-driven `release.yml` using passwordless npm Trusted Publishing (OIDC) |

Six formally verified gateways live in `models/`:

- **G1 (`models/VtParser.tla`):** Raw byte chunks to VT actions.
- **G2 (`models/TerminalScreen.tla`):** VT actions and reflowing resize to screen grid, cursor, scrollback, and dirty rows.
- **G3 (`models/WasmMemoryBridge.tla`):** Single-owner `Box(Terminal)` handle lifecycle and zero live bytes after `dispose()`.
- **G4 (`models/ViewportDisplay.tla`):** `mirror` vs `fit` sizing, scrollback pinning, and zero-reconnect HTML Popover expansion.
- **G5 (`models/InputRouting.tla`):** Focus, IME composition, host key interception (`shouldHandleKey`), paste, and mode-aware `sendKey`.
- **G6 (`models/PtySocketBridge.tla`):** Non-destructive WebSocket attachment, `OPEN` send gating, read-only mode, post-detach async `Blob` dropping, and idempotent `detach()` without closing the host socket.

## Core principles

- **Gateways first.** Every boundary between components is an explicit gateway. Specify, model, and verify the gateway before any implementation crosses it.
- **State charts for every flow.** Capture user-visible and internal behaviors as state charts. Ambiguous or concurrent flows are illegal until the chart exists and is checked.
- **Formal verification before code.** Express state charts in TLA+ (`.tla` and `.cfg`) and verify them with `everystate` before implementing. Both Roc core boundaries and JS controller or adapter boundaries are modeled.
- **Root-cause only.** Never paper over a problem with a workaround, special case, or temporary flag. Fix the model or structure so the defect cannot occur.
- **Verification is mandatory.** A change is incomplete until its models, formatting checks, unit tests, browser suites, and npm bundle checks pass.
- **No code comments without explicit approval.** Delete narration, banners, commented-out code, and workaround explanations. Encode constraints in types, models, tests, and clear names. Only legal/license headers or constraints explicitly approved by the maintainer may remain.

## Development process (strict sequence)

1. **Collect requirements.** Write concrete, testable statements in `docs/requirements/`. Ambiguity is a bug.
2. **Model using state charts.** Record the chart and its invariants in `models/`.
3. **Formalize and verify.** Translate the chart to TLA+ (`.tla` + `.cfg`) in `models/`, add it to `scripts/verify-models.sh`, run `make models` until `everystate` passes, and record the verification summary in `docs/verification/`.
4. **Write failing tests first.** Encode the verified behavior and invariants in tests that fail on the current code before implementing.
5. **Implement the feature.** Write the Roc, C, or JS code matching the verified model without inventing unmodeled transitions or states.
6. **Re-verify.** Run `make test` and `make test-pack`, confirm zero regressions, and update `docs/architecture.md`, `docs/api.md`, `types/index.d.ts`, and local `.agents/brain/` notes.

Skipping or reordering steps is forbidden. If a later step reveals a flaw, return to the earliest affected step and fix the requirements or model first.

## Project specifications and local brain

Durable technical records live in tracked directories:

- `models/` holds state charts and TLA+ gateway models checked by `make models`.
- `docs/requirements/` holds concrete requirements collected before modeling.
- `docs/decisions/` holds architecture decision records (decision, alternatives, model or evidence, date).
- `docs/verification/` holds `everystate` and test run summaries.
- `docs/architecture.md` and `docs/api.md` hold the component map, gateway inventory, and public API contract.

Ephemeral agent working notes (`inbox/`, `proposals/`, `learnings.md`, `status.md`) live locally in `.agents/brain/` (gitignored) so they stay out of public git history.

### Agent self-improvement rules

- After every completed feature or significant debugging session, update local `.agents/brain/learnings.md` and `.agents/brain/status.md`.
- Review `.agents/brain/inbox/` periodically and promote durable items into `docs/decisions/` or `.agents/brain/learnings.md`.
- Record process improvement proposals in `.agents/brain/proposals/`.
- Use learnings to tighten future TLA+ models with stronger invariants and clearer gateway boundaries.

## Code, Roc 0.1.0, and WASM constraints

- Primary language is Roc `0.1.0` targeting `wasm32`. Keep host glue thin and `createTermiganViewer` transport-free.
- Follow the pinned Roc `0.1.0` compiler behavior verified in this repo:
  - `platform/main.roc` declares `targets: { inputs_dir: "targets/", wasm32: { inputs: ["host.o", app], exports: [...] } }` so Roc links `host.o` with its embedded `wasm-ld`.
  - `roc_realloc(void *ptr, size_t new_size, unsigned int alignment)` takes 3 parameters.
  - Transfer `Box(Terminal)` ownership into and out of Roc entrypoints and allocate/free `List(U8)` buffers inside Roc so `liveBytes()` returns to `0` after `dispose()`.
  - Nominal record updates use `{ ..val, field: next }` without the nominal type prefix, and `List.set` returns `Try(List(a), [OutOfBounds])`.
- Default `wasmUrl` in `web/termigan.js` uses `new URL("../dist/termigan.wasm", import.meta.url)` so bundlers and ESM imports resolve the binary automatically.
- `package.json` uses an explicit `"files"` allowlist (never ship `host/`, `tests/`, `.agents/`, `core/`, `platform/`, `models/`, or internal `docs/` subfolders) and redirects `prepack` build output to stderr (`./scripts/build-wasm.sh >&2`) so `npm pack --json` emits valid JSON.
- Size high-DPR `<canvas>` elements directly via `canvas.style.width` and `canvas.style.height` rather than CSS `transform: scale(...)` so `mirror` mode keeps zero layout overflow (`scrollWidth <= clientWidth`).
- Never add a runtime dependency, feature flag, or compatibility shim without an ADR in `docs/decisions/` showing why the model required it.

## Commands

- Install or check deps: `make install` / `make doctor`
- Check all TLA+ models: `make models` (`scripts/verify-models.sh`)
- Format / check Roc sources: `make fmt` / `make fmt-check`
- Build WASM binary: `make build` (`scripts/build-wasm.sh`)
- Run Roc unit tests: `make test-roc` (`roc test core/Layer2Tests.roc`)
- Run Node WASM tests: `make test-wasm`
- Run Node controller and socket unit tests: `make test-unit`
- Run headless Chrome/Chromium suites: `make test-browser`
- Run full verification suite: `make test` (or `make verify` / `scripts/verify-all.sh`)
- Verify npm package bundle and unpacked WASM execution: `make test-pack`
- Build local npm tarball: `make pack`
- Start local PTY demo host: `make demo` (`python3 host/pty-server.py --host 127.0.0.1 --port 8080 --root .`)
- Clean generated build artifacts: `make clean`

Releases are automated via `.github/workflows/release.yml` on `v*` tags matching `package.json` `"version"` using passwordless npm Trusted Publishing (OIDC) with `--provenance`.

## Done means

- Requirements written and unambiguous in `docs/requirements/`
- State chart(s) exist in `models/` and match the requirements
- TLA+ model(s) pass under `everystate` (`make models`) with the stated invariants
- Tests written first (failing before implementation) and now pass
- Implementation matches the verified model
- `make test` and `make test-pack` pass with zero warnings or regressions
- Public docs (`docs/api.md`, `docs/architecture.md`, `README.md`), `types/index.d.ts`, and local `.agents/brain/` notes updated
- No disallowed comments and no workarounds or temporary patches remain

If any item above is missing, the work is not finished.
