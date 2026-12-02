# AGENTS.md

## Project

Termigan is a browser-based terminal viewer. Primary implementation is Roc compiled to WASM. It is intentionally different from xterm.js: the architecture, state model, and rendering pipeline are designed from first principles rather than as a port or compatibility layer.

There is no backwards compatibility requirement. Redesign freely when a better structure exists. Never preserve a bad interface, data shape, or control flow because something already uses it.

## Core principles

- Gateways first. Every boundary between components (parser, state machine, renderer, input handler, WASM host bridge, etc.) is an explicit gateway. The gateway is specified, modeled, and verified before any implementation crosses it.
- State charts for every flow. All user-visible and internal behaviors are captured as state charts. Ambiguous or concurrent flows are illegal until the chart exists and is checked.
- Formal verification before code. State charts are expressed in TLA+ and checked with the `everystate` CLI (Rust TLA+ model checker). Implementation may not begin until the relevant models pass.
- Root-cause only. Never paper over a problem with a workaround, special case, or temporary flag. Find the actual source and change the model or structure so the problem cannot occur.
- Verification is mandatory. A change is not done until its models, tests, and invariants have been re-checked. Unverified code is incomplete.
- Minimal comments. Follow the comment-sicko standard: delete narration, banners, commented-out code, and explanations of workarounds. The only surviving comments are:
  - Legal/license headers
  - Non-obvious behavior forced by an external protocol, browser API, or WASM host that we cannot reshape
  - Doc comments that define a public API contract
  - Issue/RFC links that capture a constraint the code cannot express
  Surprises in our own code are not allowed to hide behind comments. Rename, extract, type, or restructure until the behavior is obvious.

## Development process (strict sequence)

1. Collect requirements. Write them in `.agents/brain/requirements/` as concrete, testable statements. Ambiguity is a bug.
2. Model using state charts. Produce the chart (and any concurrent/parallel charts). Record the chart and its invariants in `.agents/brain/models/`.
3. Formalize and verify. Translate the chart(s) into TLA+ (`.tla` + `.cfg`). Run `everystate` until it reports success with the intended invariants. Store the command, output summary, and any counterexample traces in `.agents/brain/verification/`.
4. Implement tests. Write failing tests that encode the verified behavior and the invariants. Tests should fail on the current code. (it is acceptable if the behaviour is merely being formalized that was implicit previously)
5. Implement the feature. Write the Roc (or host) code that makes the tests pass. The implementation must match the verified model; do not invent new transitions or states.
6. Re-verify. Re-run the models and the full relevant test suite. Update the brain with the outcome.

Skipping or reordering steps is forbidden. If a later step reveals a problem, return to the earliest affected step and correct the model or requirements first.

## Project brain

The agent maintains a living project brain at `.agents/brain/`. Prefer Markdown; use HTML only when interactive diagrams or rendered state charts are genuinely clearer.

Required structure:

- `inbox/` — Raw observations, user notes, failure modes, ideas. Process and archive items; do not leave them forever.
- `decisions/` — Recorded decisions. Each file states the decision, the alternatives considered, the model or evidence that justified it, and the date.
- proposals/ - Record proposals to update procedure.
- `models/` — State chart descriptions, TLA+ sources, and links to verification runs.
- `verification/` — Summaries of `everystate` runs, test results, and any failed invariants.
- `requirements/` — Concrete requirements collected before modeling.
- `learnings.md` — Patterns that worked, patterns that failed, and proposed process improvements. Update after every non-trivial feature.
- `status.md` — Current focus, open models, blocked items, and next required step.
- `architecture.md` — High-level component map and gateway inventory. Update when gateways change.

### Agent self-improvement rules

- After every completed feature or significant debugging session, update `learnings.md` and `status.md`.
- Periodically review `inbox/` and promote durable items into `decisions/` or `learnings.md`.
- When a process step repeatedly produces friction or missed bugs, propose a concrete change to this AGENTS.md and record the proposal in `proposals/`.
- Use learnings to tighten future models (stronger invariants, better state partitioning, clearer gateways).
- Do not accumulate unprocessed notes. The brain is a tool for improvement, not a dump.

## Code and structure standards

- Primary language: Roc, targeting WASM. Host glue (if any) is the thinnest possible bridge.
- No comments except the comment-sicko exceptions listed above.
- Prefer types, modules, and pure functions that make illegal states unrepresentable over defensive checks or comments.
- Gateways are explicit modules or interfaces with documented (in the model) contracts. Implementation details do not leak across gateways.
- Tests live next to the code they verify and must be able to fail independently of the implementation.
- Never add a dependency, feature flag, or compatibility shim without a decision record that shows why the model required it.

## Commands (update as the project solidifies)

- Install/check deps: `make install` (or `make doctor`)
- Model check: `make models` (`scripts/verify-models.sh`)
- Build WASM: `make build` (`scripts/build-wasm.sh`)
- Run Roc tests: `make test-roc` (`roc test core/Layer2Tests.roc`)
- Run full test suite: `make test` (or `make verify` / `scripts/verify-all.sh`)
- Run local PTY demo host: `make demo` (`python3 host/pty-server.py --port 8080 --root .`)

When a command is established, add the exact invocation here and in `status.md`.

## Done means

- Requirements written and unambiguous
- State chart(s) exist and match the requirements
- TLA+ model(s) pass under `everystate` with the stated invariants
- Tests written first and now pass
- Implementation matches the model
- Brain updated (`learnings.md`, `status.md`, relevant `decisions/` or `verification/`)
- No new comments outside the allowed set
- No workarounds or temporary patches remain

If any of the above is missing, the work is not finished.
