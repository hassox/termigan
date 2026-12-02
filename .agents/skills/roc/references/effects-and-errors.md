# Effects, errors, and loops

## Pure and effectful functions

- Pure functions use `->` in type signatures. Top-level constants are pure and evaluated at compile time.
- Effectful functions end in `!` and use `=>` in signatures (`greet! : Str => {}`). Only effectful functions can call other `!` functions.
- Roc has no effect polymorphism. Higher-order functions provide paired pure and effectful versions (`Try.map_ok` and `Try.map_ok!`).

## Error handling with `Try`

- `Try(ok, err)` is the nominal union `[Ok(ok), Err(err)]`.
- Prefer structural tag unions for errors (`[BadNumStr, Overflow]`) so multiple `?` calls combine automatically into one union.
- Postfix `expr?` unwraps `Ok(v)` to `v` or returns `Err(e)` early from the enclosing function.
- Infix `expr ? Tag` (spaces around `?`) wraps `e` as `Tag(e)` before returning `Err`. `expr ? |_| Other` transforms `e` with a lambda.
- **Trailing `?` trap.** Do not return `expr?` directly at the end of a function returning `Try(...)` because `?` unwraps the `Ok` value. Bind `val = expr?` then `Ok(val)`, or call `expr.map_err(...)`.
- Default on error with `expr ?? fallback`. The right side short-circuits and runs only on `Err`.
- Builtin arithmetic (`+`, `-`, `*`, `/`, `//`, `%`) crashes on integer overflow, unsigned underflow, or divide-by-zero. Use `_try`, `_wrap`, or `_saturating` methods (`plus_try`, `times_try`) when failure is recoverable.
- Convert numeric types explicitly: lossless widening uses plain methods (`U8.to_u32`); narrowing or signed/unsigned conversion uses `_try` or `_wrap` (`I32.to_u32_wrap`, `I32.to_u32_try`). Format numbers with `.to_str()` or `Type.to_str`.
- Use `crash "message"` only for unreachable invariants or compile-time constant failures. Box large error payloads (`Box(Details)`) on hot paths because tag unions size to their largest variant.

## Loops, `var`, and iterators

- Declare local mutable bindings with `var $name = init` inside functions only. Never declare `var` at module top level. `var` does not accept an inline type annotation; constrain its type via a typed literal (`0.I32`) or usage.
- Calling a method on a `var` does not mutate it in place unless reassigned (`$items = $items.append(x)`). When `$items` is the sole reference, Roc mutates its buffer in place; pre-allocate with `List.with_capacity(n)`.
- Nested lambdas capture `$name` by value at definition time and cannot reassign it. Pattern bindings in `match` or `for` cannot target a `$var`.
- `for pat in source { ... }` iterates any pure `.iter()` source (`List`, `Dict`, `Set`, ranges `1..<5` and `1..=5`, `.iter_rev()`), including when the loop body calls `!` functions. The pattern must be exhaustive.
- `for! pat in stream { ... }` is strictly for effectful `Stream` sources and is allowed only inside `!` functions.
- `while cond { ... }` repeats while `cond` is `True`. `break` exits the innermost loop, `return` exits the enclosing function, and `continue` is not in 0.1.0.
- Loop bodies hold statements only and evaluate to `{}`. Ignore an unused return value explicitly with `_ = expr`.
- Use `if cond { a } else { b }` for block branches and `if (cond) a else b` for single-expression branches. Omit `else` only when the body evaluates to `{}` (effects, `return`, `break`, `crash`, `var` assignment, `dbg`, `expect`).
- Chain `.iter().keep_if(...).map(...).collect()` (or `.fold(...)`, `.sum()`) to fuse passes without allocating intermediate lists.

## Sources

- Errors and functions: `https://www.roc-lang.org/docs/main/langref/errors/` and `https://www.roc-lang.org/docs/main/langref/functions/`
- Loops and iterators: `https://www.roc-lang.org/docs/main/langref/loops/` and `https://www.roc-lang.org/docs/main/langref/iterators/`
- Pattern matching and `if`: `https://www.roc-lang.org/docs/main/langref/pattern-matching/` and `https://www.roc-lang.org/docs/main/langref/if-else/`
