# Testing, debugging, and CLI

## Top-level `expect` tests

```roc
expect {
	user = User.from_parts("1", "Ada")?
	user.name() == "Ada"
}
```

- Top-level `expect` statements run under `roc test`. They do not need a `main!` entrypoint.
- Inside a top-level `expect`, `?` fails the test and reports the `Err` value instead of returning from a function.
- `roc test entry.roc` runs expects in `entry.roc`, every module it imports, and path dependencies. It skips expects inside URL dependencies. Exit code 2 means tests passed with compiler warnings.
- In 0.1.0, a failed `expect` prints the expression rather than both evaluated values. When diagnosing a failure, wrap the comparison in a helper that calls `dbg { expected, received }` when unequal.
- Calling a function that returns a closed structural tag-union type alias directly inside `expect` can hit an infinite-type compiler error in 0.1.0; use a nominal tag union (`:=`) or match the value inside `expect { ... }`.

## Inline `expect` and `dbg`

- Inline `expect cond` inside a function checks an assumption in dev builds without crashing, and is stripped from optimized builds.
- Inline `expect` forbids `return`, `?`, outer `break`, and reassigning an outer `var $x`.
- `dbg expr` prints `[dbg] <Str.inspect(expr)>` to stderr. It works inside pure functions (printing at compile time for compile-time constants) and emits a warning on optimized builds.
- `dbg` is a statement in 0.1.0 (`dbg x`), not an expression (`y = dbg x` is unsupported).

## CLI commands (Roc 0.1.0)

| Command | Purpose |
|---|---|
| `roc check [file.roc]` | Type-check without building. Pass `--main=main.roc` to resolve package shorthands for a single module. Supports `--watch`. |
| `roc test [file.roc]` | Run top-level `expect`s. Supports `--main=main.roc`, `--verbose`, `--watch`, `--opt=interpreter`. |
| `roc fmt [path]` | Zero-config formatter. Pass `--check` in CI or `--stdin` for pipes. Updates nightly `roc:` pins, leaves release pins alone. |
| `roc run [file.roc] [args...]` | Build and run an app. `--opt=dev` (default), `interpreter`, `speed`, or `size`. |
| `roc build [file.roc]` | Build binary without running. Supports `--target=<target>` and `--opt=speed\|size`. Note that `--opt=size` defaults to `--specialize=no`; pass `--opt=size --specialize=yes` for minimal `wasm32` binaries, and prefer data tables (`List` + `for`) over large repetitive `match` blocks for size-constrained targets. |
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
