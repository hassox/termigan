---
name: roc
description: Write, edit, review, and debug idiomatic Roc 0.1+ code. Use when working with .roc files, Roc apps, packages, platforms, type modules, or the roc CLI (roc check, roc test, roc fmt, roc build).
paths: ["**/*.roc"]
---

# Roc 0.1+

Target Roc 0.1+ (the Zig compiler). Never emit pre-0.1 syntax from training memory (`\x ->`, `when ... is`, `Task`, `Result`, `implements`, `List.walk`, `Bool.true`, `\(x)`, `{ r & a: 1 }`, `[LT, EQ, GT]`, or `X(v)` instead of `X.(v)`). Trust the installed compiler and official docs over memory; test uncertain syntax in a scratch file with `roc check`. Open `references/syntax-delta.md` first before writing or reviewing `.roc` code.

## Verification loop

Run the compiler after every edit. Read the diagnostic report, not only the exit code or whether a binary appeared.

- `roc fmt <path>` until `roc fmt --check <path>` passes (zero-config formatter; let its layout win)
- `roc check <entry.roc>` from a root that imports your changes (pass `--main=main.roc` for an unimported module). Require `0 errors and 0 warnings` (`✗` error, `●` warning; `roc build` still writes a binary on type errors)
- `roc test <entry.roc>` and check the reported file paths and exact test counts
- Pass `--opt=dev` to `roc build` during iteration (`roc build` defaults to slow LLVM `--opt=speed`)

## Core idioms

| Area | Rule |
|---|---|
| Pattern matching | Use `match value { Pat => body }`. Cover closed tag unions explicitly (use `A \| B` or `if` guards) instead of adding catch-all `_`. |
| Pure and effectful | Pure functions use `->` and run at compile time for top-level constants. Effectful functions end in `!`, use `=>`, and can only be called from other `!` functions. |
| Errors | Return `Try(ok, err)` with narrow in-place error tags (never `Bool`, generic `[Some, None]`, or shared error aliases on returns). Propagate with `?`, map with `? Tag` or `? \|e\| ...`, default with `??`. Never discard a `Try` or use bogus `??` placeholders; use `?? crash "reason"` for unreachable invariants. |
| Local state | Use `var $name = init` and `$name = next` inside functions with `for` or `while`. Never put `var` at top level. |
| Dispatch | Call value methods with dot syntax (`items.len()`, `xs.map(f)`). Keep module calls for constructors, function values, bare numerals (`I64.to_str(n)`), and symmetric ops (`F64.max(a, b)`). Use `\|>` only for standalone functions in scope. |
| Domain modeling | Model closed sets as tag unions (not `Bool` or magic strings), validated values and state machines as opaque types (`::`), config with defaulted `:=` records (`??`), and 3+ or same-typed neighbor args as a record. |
| Type modules | Every `.roc` file is a module. A capitalized `Name.roc` exports one nominal type (`Name :=` or opaque `Name ::`) and its `.{ ... }` items. Top-level helpers stay private. |
| Builtin names | Check builtins before writing helpers. Use `Try`, `True`, `False`, `and`, `or`, `!`, `[Before, Same, After]` (`List.sort_with`), `List.fold`, `List.keep_if`, `List.drop_if`, `Str.count_utf8_bytes`, `Str.is_empty`, `Str.inspect`. |
| Not in 0.1.0 | No `list[i]` subscript syntax (use `.get(i)`), no `continue`, no alias modules, no `..[]` closed tag unions. |

## Topic references

Read `references/syntax-delta.md` before your first `.roc` edit in a session, then open other reference files only as needed.

| File | Open when |
|---|---|
| `references/syntax-delta.md` | Writing or reviewing any `.roc` file to avoid pre-0.1 and foreign-language syntax traps. |
| `references/types-and-modules.md` | Defining nominal or opaque types, config records, record builders, open records, `where` clauses, well-known methods, or `.roc` modules. |
| `references/effects-and-errors.md` | Writing `!` functions, `Try` error flows, `?` or `??`, cleanup brackets, `for` or `for!` or `while` loops, or `Iter` pipelines. |
| `references/idioms-and-naming.md` | Naming functions, tags, and errors, choosing method versus module calls, working with text/bytes/builtins, or structuring expressions and modules. |
| `references/platforms-and-apps.md` | Writing `app` or `package` headers, imports, file embeds, URL or path dependencies, compiler pins, or `--replace-dep`. |
| `references/testing-and-cli.md` | Writing `expect` tests, reading compiler verdicts, formatting, using `dbg`, or running `roc` CLI subcommands. |
| `references/performance-and-builds.md` | Optimizing hot loops, avoiding hidden reference-counting copies, diagnosing slow compiles, or choosing `--opt` modes. |
| `references/host-seam-and-security.md` | Building a platform, custom host (Zig, JS, WASM), `roc glue` ABI seam, or network-facing Roc service. |

## Live documentation

Consult official docs (or `src/build/roc/Builtin.roc` at the compiler commit) for API signatures instead of guessing.

- Docs hub: `https://www.roc-lang.org/docs/main/`
- Language reference: `https://www.roc-lang.org/docs/main/langref/`
- Builtin modules (`Bool`, `Box`, `Crypto`, `Dict`, `Encoding`, `Hasher`, `Iter`, `List`, `Num`, `Set`, `Sort`, `Str`, `Stream`, `Try`): `https://www.roc-lang.org/docs/main/<Module>/`
- All syntax in one file: `https://www.roc-lang.org/examples/AllSyntax/README.html`
- Cross-language name map: `https://www.roc-lang.org/different-names`
- Official examples and tutorial: `https://www.roc-lang.org/examples/` and `https://www.roc-lang.org/tutorial/`
