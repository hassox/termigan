# Performance, copying, and builds

## Fast iteration versus release builds

- `roc build` defaults to `--opt=speed` (LLVM), which can take minutes on real apps versus ~1 second on `--opt=dev`. Use `--opt=dev` for iteration, tests, experiments, and debug host builds.
- Reserve `--opt=speed` (or `--opt=size`) for release builds and final speed measurements.
- Do not judge CPU speed on `--opt=dev`: the dev backend emits unoptimized stack moves (often ~10x slower than LLVM).
- Screen allocation and copy regressions on `--opt=dev` first because allocation counts are deterministic, then take final release timings once at the end.
- Report compile time and run time separately so a slow LLVM build is not mistaken for slow program execution. Use `roc check --timings` or `roc build --timings` to inspect slow compiler phases.
- **Compile-time evaluation has no step limit.** Pure calls whose arguments are compile-time constants execute during `roc check` and can hang compilation. Tie benchmark or experiment inputs to runtime values.
- Roc honours `TMPDIR`: give parallel builds separate `TMPDIR`s and avoid naming scratch directories `roc-*` in the system temp root. Clear `~/.cache/roc` if repeated trial compiles consume gigabytes.

## Reference counting and avoiding hidden copies

- Roc mutates collections (`List.set`, `List.append`, `Dict.insert`) in place only when their reference count is 1. When shared, Roc silently falls back to an `O(n)` copy with no compiler or runtime warning.
- **Every copy is a use after a consume.** A write takes ownership; anything that still references the old collection afterward forces a full copy:
  - reading (`get`) from the old list or dict after mutating it;
  - capturing the old collection in a closure called later;
  - mutating a container while holding a reference to an item or parent structure that keeps it alive;
  - passing an enclosing record to a helper that reads it while updating one of its fields.
- Read or extract every needed value **before** updating the collection. Note that `--opt=dev` can copy at helper boundaries where `--opt=speed` mutates in place.
- Avoid `List.set(xs, i, v) ?? xs`: keeping `xs` alive in the fallback can force a copy and masks an error. Use `?? crash "index out of bounds"` when the index is invariant-checked, or handle `Err` explicitly.
- Build lists with `List.append` into a pre-allocated accumulator (`List.with_capacity(n)`). Never build a list with `List.concat(acc, [x])` in a loop or recursive concatenation (orders of magnitude slower).
- **Record updates copy the enclosing record.** Move large, rarely-written fields behind a `Box` (or single-element `List`) instead of keeping them inline in a frequently updated record.

## Measuring copies and speed

- To distinguish an in-place `O(1)` write from a hidden `O(n)` copy, fix the number of writes and vary the collection size `N`. Flat time and allocations mean in-place; linear growth in `N` means a copy.
- Benchmark the real production function rather than a copied snippet. If a private helper must be measured, expose and call it directly so benchmarks do not drift.

## Sources

- Compile-time evaluation: `https://www.roc-lang.org/docs/main/langref/compile-time/`
- Builtin `List`, `Dict`, `Box`: `https://www.roc-lang.org/docs/main/List/`, `https://www.roc-lang.org/docs/main/Dict/`, `https://www.roc-lang.org/docs/main/Box/`
