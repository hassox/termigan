# Testing, debugging, and CLI

## Top-level `expect` tests

```roc
## Parsing a valid user succeeds and exposes its name.
expect {
	user = User.from_parts("1", "Ada")?
	user.name() == "Ada"
}
```

- Place top-level `expect` statements below the `.{ ... }` block so they call public members qualified (like external callers) and private helpers bare. They run under `roc test` without a `main!` entrypoint.
- Put a `##` doc comment directly before a top-level `expect`: `roc test` prints it above the failing expression as the test's label.
- On happy paths, use `?` for setup steps so `expect` compares decoded values directly and reports any setup `Err`.
- Keep each input beside its expected answer: write one `expect` per case, `.all` for cases sharing an answer, or a list of `(input, expected)` pairs checked with `.all` — never compare `inputs.map(f) == answers` separately. Build test inputs from explicit values, not step counts.
- Compare floats with a tolerance via `(got - want).abs() <= tol` (which returns `False` for `NaN` and infinity). For multi-field assertions, compare multiline `\\` actual and expected strings using `Str.inspect`.
- `roc test entry.roc` runs expects in `entry.roc`, every imported module, and path dependencies (skipping URL dependencies). Read the reported file list and exact test counts instead of trusting a green summary alone.
- Test both sides and boundaries (`cap - 1`, `cap`, `cap + 1`, and every tag of a union). Prove a new test can fail by planting a fault once (prefer changing an input or golden fixture over editing code; if editing code, keep variables used and avoid constant `if False` so warnings do not fail compilation before tests run). Never rewrite a test or golden expectation to match broken code.
- Put large test suites in `<Module>Spec.roc`, and never add a production import solely to test two unrelated modules.
- In 0.1.0, a failed `expect` prints the expression rather than evaluated values (wrap comparisons with `dbg { expected, received }` when diagnosing). Calling a function returning a closed structural tag-union type alias directly inside `expect` can hit an infinite-type error in 0.1.0; use a nominal tag union (`:=`) or match inside `expect { ... }`.

## Compiler verdicts and formatting

- Read diagnostic output, not exit codes or binary existence. Errors head with `✗` (exit 1); warnings head with `●` (exit 2). `roc build` still writes a binary on type errors, which crashes at runtime when reached. Require `0 errors and 0 warnings`.
- Check from an app or test root that imports your changes. Unimported modules are checked only when named directly (`--main=main.roc`). Test uncertain syntax in a scratch file with `roc check`.
- Run `roc fmt` until `roc fmt --check` passes and inspect the diff (some versions need two passes). Use trailing commas to stack collections or calls. Keep compiler-upgrade reformats in separate commits.
- `Overflowed its stack memory` from the default runtime can mean any `SIGSEGV` (including use-after-free), not only deep recursion. Before debugging a suspected compiler bug, test newer nightlies, then reduce to a minimal standalone repro.

## Inline `expect` and `dbg`

- Inline `expect cond` inside a function checks an assumption in dev builds without crashing, and is stripped from optimized builds. Inline `expect` forbids `return`, `?`, outer `break`, and reassigning an outer `var $x`.
- `dbg expr` prints `[dbg] <Str.inspect(expr)>` to stderr. It works inside pure functions (at compile time for constants), emits a warning in optimized builds, and is a statement (`dbg x`), not an expression.

## CLI commands (Roc 0.1.0)

| Command | Purpose |
|---|---|
| `roc check [file.roc]` | Type-check without building. Supports `--main=main.roc`, `--timings`, `--watch`. |
| `roc test [file.roc]` | Run top-level `expect`s. Supports `--main=main.roc`, `--verbose`, `--timings`, `--watch`, `--opt=interpreter`. |
| `roc fmt [path]` | Zero-config formatter. Pass `--check` in CI or `--stdin` for pipes. Updates nightly `roc:` pins, leaves release pins alone. |
| `roc run [file.roc] [args...]` | Build and run an app. `--opt=dev` (default), `interpreter`, `speed`, or `size`. |
| `roc build [file.roc]` | Build binary without running. **Defaults to `--opt=speed` (slow LLVM); pass `--opt=dev` while iterating.** Supports `--target=<target>`, `--timings`, `--opt=size --specialize=yes` (minimal `wasm32`; prefer data tables over large `match` blocks). |
| `roc glue <spec> <out_dir> [platform.roc]` | Generate native host ABI bindings from a platform and glue spec. |
| `roc deps [file.roc]` | Print the full dependency tree without compiling. |
| `roc docs [main.roc]` | Generate API documentation from `##` doc comments. |
| `roc bundle main.roc ...` | Bundle a package into a content-hashed `.tar.zst` archive. |
| `roc bump` | Compare public API against a previous version and report the required semver bump. |
| `roc repl` | Launch interactive REPL. |
| `roc experimental-lsp` | Start the experimental LSP server. |

## Sources

- Statements (`expect`, `dbg`, `crash`): `https://www.roc-lang.org/docs/main/langref/statements/`
- Comments and doc comments: `https://www.roc-lang.org/docs/main/langref/comments-and-docs/`
- Compile-time evaluation: `https://www.roc-lang.org/docs/main/langref/compile-time/`
