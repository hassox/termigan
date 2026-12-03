# Effects, errors, and loops

## Pure and effectful functions

- Pure functions use `->` in type signatures. Top-level constants are pure and evaluated at compile time. Keep pure decisions outside `!` functions so `expect` tests cover them directly.
- Effectful functions end in `!` and use `=>` in signatures (`greet! : Str => {}`). Only effectful functions can call other `!` functions.
- Roc has no effect polymorphism. Higher-order functions provide paired pure and effectful versions (`Try.map_ok` and `Try.map_ok!`).
- **Paired cleanup (opaque-handle bracket):** when action B must always follow action A, have action A require an opaque handle (`Revoker :: ...`) that only a `with_cleanup!` bracket creates. Run cleanup unconditionally after the callback returns (`?` or `return` exits only the callback), and fix the callback's return type (not generic `Try(a, e)`) so the handle cannot escape.
- **Unconditional cleanup in a block:** bind `result = work!()`, run `cleaned = cleanup!()`, then check `result?` and `cleaned?` so an early `?` never skips cleanup.

## Error handling with `Try`

- `Try(ok, err)` is the nominal union `[Ok(ok), Err(err)]`. A fallible function returns `Try`, never `Bool` (`Try({}, [Failed])` for succeed-or-fail effects).
- **Narrow in-place error tags:** list only the error tags a function can return (not a shared "kitchen-sink" error alias on return types, which forces callers to handle impossible errors). Output unions widen automatically into caller handlers; reserve error aliases for handler inputs. If an argument tag decides which errors can occur, split the function per tag.
- **No generic optionals:** avoid `[Some(x), None]` or `Try(x, [None])` and 0-or-1-element lists. Name absence by why (`Try(Message, [NoMessage])`, `[Won(Seat), StillPlaying]`).
- Postfix `expr?` unwraps `Ok(v)` to `v` or returns `Err(e)` early from the enclosing function. Infix `expr ? Tag` (spaces around `?`) wraps `e` as `Tag(e)`; `expr ? |_| Other` transforms `e` with a lambda.
- **Trailing `?` trap:** do not return `expr?` directly at the end of a function returning `Try(...)`. Bind `val = expr?` then `Ok(val)`, or call `expr.map_err(...)`.
- Never silently discard a `Try` (`_ = save!(...)` or `_ => {}`) and avoid irrefutable `Ok(v) = res` unwrapping (use `?` or `match`).
- Default on error with `expr ?? fallback` (short-circuits on `Ok`). For workflows with a boundary fallback, write a fallible core using `?` and a one-line wrapper (`core(req) ?? fallback()`). In CLIs, let structured errors bubble to `main!` and format user-facing text in one place.
- **No placeholder fallbacks:** do not quiet the type checker with fabricated defaults (`?? "bogus"`, `?? "?"`, `?? 0`, or `List.set(xs, i, v) ?? xs`). Use `?? crash "reason"` for unreachable invariants, or return a tag union or `Try` when absence is valid.
- Separate cache failures from truth failures (a failed cache read or write is a rebuildable miss, never a failure of an already-committed request). In multi-entry feeds or batches, skip and count damaged entries instead of failing the whole list.
- Builtin arithmetic (`+`, `-`, `*`, `/`, `//`, `%`) crashes on integer overflow, unsigned underflow, or divide-by-zero. Use `_try`, `_wrap`, or `_saturating` methods (`plus_try`, `times_try`) when failure is recoverable.
- Convert numeric types explicitly: lossless widening uses plain methods (`U8.to_u32`); narrowing or signed/unsigned conversion uses `_try` or `_wrap` (`I32.to_u32_wrap`, `I32.to_u32_try`). Format numbers with `.to_str()` or `Type.to_str`.
- `crash` is a keyword (`crash "message"`, not `crash("message")`). Use it only for unreachable invariants or compile-time constant failures. Box large error payloads (`Box(Details)`) on hot paths because tag unions size to their largest variant.

## Control flow, loops, `var`, and iterators

- Cover closed tag unions explicitly in `match` without `_`; share bodies with alternation (`A(_) | B(_) => ...`) or guards (`Cones if tall => ...`). Match list shapes (`[first, second, ..]`) instead of indexing and defaulting. Keep `if` chains when branches test unrelated conditions.
- Declare local mutable bindings with `var $name = init` inside functions only (never at top level; no inline `: Type` annotation — constrain via typed literals like `0.I32` or usage).
- Reassign mutated collections (`$items = $items.append(x)`). Pre-allocate with `List.with_capacity(n)` and avoid `List.concat(acc, [x])` in loops (see `references/performance-and-builds.md` for copy rules). Nested lambdas capture `$name` by value and cannot reassign it; `match` and `for` patterns cannot bind `$var`.
- `for pat in source { ... }` iterates any pure `.iter()` source (`List`, `Dict`, `Set`, ranges `1..<5` and `1..=5`, `.iter_rev()`), including when the body calls `!` functions. Pattern must be exhaustive.
- `for! pat in stream { ... }` is strictly for effectful `Stream` sources inside `!` functions.
- `while cond { ... }` repeats while `cond` is `True`. `break` exits the innermost loop, `return` exits the enclosing function, and `continue` is not in 0.1.0. Loop bodies hold statements and evaluate to `{}` (ignore non-`Try` unused values with `_ = expr`).
- Use `if cond { a } else { b }` for block branches and `if (cond) a else b` for single-expression branches. Omit `else` only when the body evaluates to `{}` (effects, `return`, `break`, `crash`, `var` assignment, `dbg`, `expect`).
- Chain `.iter().keep_if(...).map(...).collect()` (or `.fold(...)`, `.sum()`) to fuse passes without allocating intermediate lists.

## Sources

- Errors and functions: `https://www.roc-lang.org/docs/main/langref/errors/` and `https://www.roc-lang.org/docs/main/langref/functions/`
- Loops and iterators: `https://www.roc-lang.org/docs/main/langref/loops/` and `https://www.roc-lang.org/docs/main/langref/iterators/`
- Pattern matching and `if`: `https://www.roc-lang.org/docs/main/langref/pattern-matching/` and `https://www.roc-lang.org/docs/main/langref/if-else/`
