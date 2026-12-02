# Roc 0.1+ syntax delta

Most LLM training data reflects pre-0.1 Roc from the old Rust compiler. Use the right column only.

## Pre-0.1 versus 0.1+

| Never write (pre-0.1) | Write (Roc 0.1+) |
|---|---|
| `when x is A -> b` | `match x { A => b }` |
| `Result a e`, `Task a e` | `Try(a, e)` and effectful `!` functions with `=>` |
| `List U64`, `Dict Str U64` | `List(U64)`, `Dict(Str, U64)` |
| `Bool.true`, `Bool.false` | `True`, `False` (or `Bool.True`, `Bool.False`) |
| `&&`, `\|\|` | `and`, `or` (`\|\|` is a zero-argument lambda) |
| `"\(x)"` | `"${x}"` (value must be `Str`; use `.to_str()` or `Str.inspect(x)`) |
| `"""multiline"""` | Prefix every line with `\\` |
| `5u64`, `1.5f64` | `5.U64`, `1.5.F64` (unconstrained literals default to `Dec`) |
| `{ r & age: 31 }` | `{ ..r, age: 31 }` |
| `List.walk`, `List.walk_backwards` | `List.fold`, `List.fold_rev` |
| `implements` abilities | `where [a.method : ...]` static dispatch |
| `module [foo]` file header | Capitalized `Foo.roc` exporting `Foo :=` or `Foo ::` |
| `try fn!` or `Task.await!` | `fn!()?` |
| `.tar.br` bundle URLs | `.tar.zst` bundle URLs |
| `Dict.empty {}` | `Dict.empty()` |

## Language traps

| Trap | Rule |
|---|---|
| Single-field record shorthand | `{ x }` is a block evaluating to `x`. Write `{ x, }` with a trailing comma for a one-field record. |
| Record colon spacing | Type annotations use spaces (`{ x : U64 }`). Record literals attach the colon to the key (`{ x: 1 }`). |
| Currying | Roc has no automatic currying or partial application. Wrap explicitly with a lambda (`\|b\| f(1, b)`). |
| Subscript syntax | `list[i]` and `dict[k]` are not implemented in 0.1.0. Call `list.get(i)` or `dict.get(k)`. |
| Chained comparisons | `a < b < c` is a type error. Write `a < b and b < c`. |
| Pipe precedence | `\|>` binds tighter than binary operators (`1 + 2 \|> f` parses as `1 + f(2)`). The right side must be a function name. |
| Unused and shadowed names | Both trigger compiler warnings. Prefix intentionally unused bindings with `_name` or use `_`. |
| String capture patterns | Match substrings with `"users/${id}" => ...` (`${_}` ignores). Adjacent captures (`"${a}${b}"`) are invalid. |
| Comments | `#` starts a line comment; `##` starts a doc comment. There is no block comment syntax. |

## Sources

- All syntax in one file: `https://www.roc-lang.org/examples/AllSyntax/README.html`
- Cross-language name map: `https://www.roc-lang.org/different-names`
- Naming and operators: `https://www.roc-lang.org/docs/main/langref/naming/` and `https://www.roc-lang.org/docs/main/langref/operators/`
