# Platforms, apps, and packages

## Architecture boundary

- Every Roc application runs on one platform that provides all I/O and memory management.
- Builtin modules (`Bool`, `Box`, `Crypto`, `Dict`, `Encoding`, `Hasher`, `Iter`, `List`, `Num`, `Set`, `Sort`, `Str`, `Stream`, `Try`) contain pure functions and data structures with zero I/O.
- Keep pure domain decisions in Roc and I/O, runtime state, and secrets in a thin host. Open `references/host-seam-and-security.md` when authoring a platform, custom host, or network service.

## Application headers

```roc
app [main!] {
	pf: platform "https://.../platform/1.0.0/<hash>.tar.zst",
	json: "https://.../json/2.1.0/<hash>.tar.zst",
	util: "../util/main.roc",
	roc: "0.1.0",
}
```

- List platform-required entrypoints inside `[...]`. Entrypoints mirror the platform's `requires` names and may be a pure record of effectful callbacks (`app [main]` with `main = { init!: ..., update!: ... }`) or a `[Model, program]` pair rather than `app [main!]`. Mark the single platform dependency with `platform`.
- Omit the platform entry (`app [main!] { roc: "0.1.0" }` or no header at all) to use the built-in Echo Platform. It provides unqualified `echo! : Str => {}` and requires `main! : List(Str) => Try({}, [Exit(I8), ..])` (write `main! = |_args| { ... Ok({}) }`). Use it for scripts and standalone tests, not production apps.
- The optional `roc: "0.1.0"` entry pins the expected compiler version (`roc version` format). `roc` is reserved and cannot be used as a package shorthand.

## Package headers

```roc
package [Parser, Encoder] {
	util: "../util/main.roc",
	roc: "0.1.0",
}
```

- Put the package header in `main.roc` and list exposed type modules inside `[...]`. Unlisted modules stay private to the package.
- A platform-specific package may declare `pf: platform "..."`, which must match the consuming app's exact platform URL and hash (or exact path). Only the app provides platform entrypoints.

## Imports and file embeds

- Imports are top-level only and import types only.
- Use `/` for subdirectories and `.` for nested types or package shorthands:
  - `import User` (same directory)
  - `import Src/Widget as Widget`, `import ./Internal/Parser`, `import ../Shared/Codec`, `import /Public/Api`
  - `import Url.ParseErr` (nested type inside `Url.roc`)
  - `import json.Parser exposing [decode]` (from package shorthand `json`)
- Expose a subdirectory module cleanly from a package by writing `import Src/Widget as Widget` in `main.roc` and listing `Widget` in `package [Widget]`.
- Embed static files at compile time with `import "config.json" as text : Str` (UTF-8 checked) or `import "icon.png" as bytes : List(U8)`.

## Dependencies and compiler pins

- URL packages are content-hashed `.tar.zst` bundles over HTTPS (HTTP allowed on `localhost`). Run `roc bundle main.roc ...` to produce one.
- Prefer local path dependencies (`util: "../util/main.roc"`) for sibling packages during development before publishing a bundle.
- Pin the compiler version per repo (`roc: "0.1.0"`). Put compiler pin upgrades in their own commit with any `roc fmt` layout diffs and regenerated `roc glue` output; do not mix them with behavior changes.
- Inspect resolved dependencies with `roc deps main.roc`.
- Override any URL or path dependency for one command without editing headers via `--replace-dep OLD NEW` (pass the full URL or path from `roc deps`, never the shorthand).

## Sources

- Platforms and packages: `https://www.roc-lang.org/docs/main/langref/platforms/` and `https://www.roc-lang.org/docs/main/langref/packages/`
- Modules and imports: `https://www.roc-lang.org/docs/main/langref/modules/`
