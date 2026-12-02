---
name: roc
description: Write, edit, review, and debug idiomatic Roc 0.1+ code. Use when working with .roc files, Roc apps, packages, platforms, type modules, or the roc CLI (roc check, roc test, roc fmt, roc build).
paths: ["**/*.roc"]
---

# Roc 0.1+

Target Roc 0.1+ (the Zig compiler). Never emit pre-0.1 syntax from training memory (`when ... is`, `Task`, `Result`, `implements`, `List.walk`, `Bool.true`, `\(x)`, `{ r & a: 1 }`). Open `references/syntax-delta.md` first before writing or reviewing `.roc` code.

## Verification loop

Run the compiler after every edit. Do not guess types, builtins, or formatting.

- `roc check <entry.roc>` (pass `--main=main.roc` when checking a single type module that imports packages)
- `roc test <entry.roc>`
- `roc fmt <path>` (zero-config formatter; run `roc fmt --check <path>` before finishing)

## Core idioms

| Area | Rule |
|---|---|
| Pattern matching | Use `match value { Pat => body }`. Cover closed tag unions explicitly instead of adding catch-all `_`. |
| Pure and effectful | Pure functions use `->` and run at compile time for top-level constants. Effectful functions end in `!`, use `=>`, and can only be called from other `!` functions. |
| Errors | Return `Try(ok, err)` with structural error tags (`[BadInput, NotFound]`). Propagate with `?`, map with `? Tag` or `? \|e\| ...`, default with `??`. Reserve `crash` for unreachable bugs. |
| Local state | Use `var $name = init` and `$name = next` inside functions with `for` or `while`. Never put `var` at top level. |
| Dispatch | Call type methods with dot syntax (`items.len()`, `s.trim()`). Use `\|>` only for standalone functions in scope. |
| Type modules | Every `.roc` file is a module. A capitalized `Name.roc` exports one nominal type (`Name :=` or opaque `Name ::`) and its `.{ ... }` items. Top-level helpers stay private. |
| Builtin names | Use `Try`, `True`, `False`, `and`, `or`, `!`, `List.fold`, `List.keep_if`, `List.drop_if`, `Str.inspect`. |
| Not in 0.1.0 | No `list[i]` subscript syntax (use `.get(i)`), no `continue`, no alias modules, no `..[]` closed tag unions. |

## Topic references

Read `references/syntax-delta.md` before your first `.roc` edit in a session, then open other reference files only as needed.

| File | Open when |
|---|---|
| `references/syntax-delta.md` | Writing or reviewing any `.roc` file to avoid pre-0.1 and foreign-language syntax traps. |
| `references/types-and-modules.md` | Defining nominal or opaque types, records, tag unions, `where` clauses, derived methods, or `.roc` modules. |
| `references/effects-and-errors.md` | Writing `!` functions, `Try` error flows, `?` or `??`, `for` or `for!` or `while` loops, or `Iter` pipelines. |
| `references/platforms-and-apps.md` | Writing `app` or `package` headers, imports, file embeds, URL or path dependencies, or `--replace-dep`. |
| `references/testing-and-cli.md` | Writing `expect` tests, using `dbg`, or running `roc` CLI subcommands. |

## Live documentation

Consult official docs for API signatures and edge cases instead of guessing.

- Docs hub: `https://www.roc-lang.org/docs/main/`
- Language reference: `https://www.roc-lang.org/docs/main/langref/`
- Builtin modules (`Bool`, `Box`, `Crypto`, `Dict`, `Encoding`, `Hasher`, `Iter`, `List`, `Num`, `Set`, `Sort`, `Str`, `Stream`, `Try`): `https://www.roc-lang.org/docs/main/<Module>/`
- All syntax in one file: `https://www.roc-lang.org/examples/AllSyntax/README.html`
- Cross-language name map: `https://www.roc-lang.org/different-names`
- Official examples and tutorial: `https://www.roc-lang.org/examples/` and `https://www.roc-lang.org/tutorial/`
