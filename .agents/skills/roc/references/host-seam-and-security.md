# Host seam and service security

## Hybrid architecture boundary

- Roc owns pure domain logic, policy, error wording, and decisions; the host (Zig, Rust, JS/WASM) owns minimal byte/file/stream primitives, I/O, sockets, DOM or canvas rendering, mutable runtime state, and secrets.
- Hosted effects answer **facts**, not verdicts, and return a tag union or `Try` rather than `Bool`.
- Normalize zero-or-one host list results into named tag unions at the boundary (`[Sent(List(U8)), Unsent]`) so raw `List(List(U8))` or `ListWasEmpty` never leaks into pure code.
- Plan destructive work as pure data first (`List(Step)` tag union), then execute step-by-step stopping at the first failure so dry-run preview and execution share one plan.
- Treat `roc_crashed` as fatal in servers. A `crash` means an app invariant failed; stop the process with the message rather than serving after a broken invariant.

## ABI layout and `roc glue`

- **Roc lays out record fields in its own memory order** (by alignment/size sort key, then alphabetically by name — for example, `U64` before `List`), not source declaration order. Never assume source order matches host struct layout.
- Generate host-side readers and bindings with `roc glue` from the platform's type table instead of hand-writing them.
- Where a host mirrors Roc types by hand, assert the layout against `roc glue` output at compile time **field by field** (name and byte offset) and **tag by tag**. A total size assertion misses swapped same-sized fields.
- To avoid mirroring lists of records across the seam, stream items to the host one call at a time (`add!` then `finish!`), and have host replies refer to items by `U64` position instead of copying keys or URLs back.
- Regenerate `roc glue` output and re-verify the seam on every Roc compiler version upgrade.
- **WASM exports:** list every exported entrypoint in the platform's `exports:`, or the compiler silently omits it from the WASM module.

## Security habits for Roc services

- **Secrets never cross the seam.** Keep server signing keys, passwords, and OAuth tokens in the host. Expose hosted sign and verify operations so Roc never holds raw secrets.
- **Decode untrusted input at the boundary into opaque types (`::`).** Validation in the module's constructor is then the only way to build trusted domain values. Funnel host-trusted markup through one module.
- **Bound cost before doing work.** Roc's purity does not prevent denial-of-service loops or memory exhaustion on hostile input:
  - charge parsing and rendering steps to a work budget sized by input length;
  - ask Roc to validate request headers, origin, and size allowance before the host reads the request body;
  - cap total bytes in flight across all connections.
- **Check cross-site GETs as well as writes.** Streams, images, and scripts can be fetched cross-site; validate `Origin` on every method and `Sec-Fetch-Site` on non-navigation GET requests where applicable.
- **Validate Roc outputs in the host.** Purity does not rule out app logic bugs. Reject invalid HTTP status codes, empty header names, or CR, LF, and NUL bytes in header names or values before writing to the wire.
- **Verify every refusal and keep private data out of output.** Prove security refusals (forged tokens, revoked keys, cross-origin requests, unsafe URLs) with planted faults. Never write secrets or private user text to logs, CLI arguments, error pages, or test failure output.

## Sources

- Platforms and packages: `https://www.roc-lang.org/docs/main/langref/platforms/`
- Opaque types and modules: `https://www.roc-lang.org/docs/main/langref/types/` and `https://www.roc-lang.org/docs/main/langref/modules/`
