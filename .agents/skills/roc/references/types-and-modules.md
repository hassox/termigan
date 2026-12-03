# Types and modules

## Type modules

- Name every type module after its single exported nominal type (`User.roc` defines `User :=` or `User ::`). Type aliases (`:`) cannot be module types in 0.1.0. A module holding one type should be that type (`Point := ...`), not `Point :: [].{ Point := ... }`.
- Only the module type and items inside its `.{ ... }` block are public. Put private helpers and private types at the top level outside `.{ ... }`. Helpers outside reference public items qualified (`Util.public_fn`).
- A nominal type's backing definition can reference nested types declared inside its own `.{ ... }` block using the qualified name (`Foo := { k : Foo.Kind }.{ Kind := [A, B] }`, exposed externally as `Foo.Kind`; unqualified `Kind` works only on the file's primary module type).
- For a namespace of functions with no data, define a void module using the empty tag union: `Util :: [].{ ... }`.
- For mutually recursive exported types, nest both inside one void module (`Ast :: [].{ Expr := ..., Stmt := ... }`). Cyclic imports between files are disallowed.
- Inside a `.{ ... }` block, every member name is in scope throughout the block regardless of order. Avoid naming parameters the same as methods to prevent shadowing warnings (write `|User.{ id: user_id, .. }|`).

## Nominal and opaque types

- Default to opaque (`::`) for validated values, state machines, and structured output builders (`JsonOut`, `Html`) so the module's constructors and transitions are the only way in. Keep only source fields in an opaque type, never derived copies beside them.
- Use transparent nominal (`:=`) for unchecked closed sets (`Conifer := [Red, Gold]`) or data carriers whose backing shape callers should construct, match, access (`.field`), and update (`{ ..val, field: v }`).
- Construct with `Type.(val)` for primitives or tuples, `Type.{ a: 1 }` for records, and `Type.Tag` for tag unions. For records and tags, the `Type.` prefix is optional when the expected type is known. Numbers and strings require `Type.(val)` unless `from_numeral` or `from_quote` is defined. Plain `Type(val)` without the dot builds a structural tag, not the nominal type.
- Destructure with `|Type.(val)|`, `|Type.{ field, .. }|`, or tag patterns directly (`Red => ...`).

## Records, configuration, builders, and tag unions

- Closed record: `{ name : Str }`. Open record: `{ name : Str, .. }` or `{ name : Str, ..others }`. Use open records (`Parcel(others) : { weight_grams : U64, ..others }`) when a lower module reads or updates part of a higher-layer record without importing the higher type.
- Update existing fields with `{ ..person, age: 31 }` (field must exist with the same type). Remove a field with `{ secret: _, ..rest } = person`.
- Group 3+ arguments — or 2 adjacent arguments of the same type — into a record parameter so callers cannot swap them and signatures stay formattable. Use records, not tuples, in function signatures (keep tuples for short local pairs and test tables).
- **Configuration records:** model options as a `:=` record with defaulted fields (`width : Length ?? Auto`, `padding : U32 ?? 8`). In 0.1.0, `??` defaults work only in a `:=` backing record (not aliases, inline annotations, or nested records). Use `??` unless presence itself matters (such as JSON); only then use optional `?:` (read via `.?email`, returning `Try(Str, [MissingField])`, chainable `a.?b.c`). Use a tag (`Auto`, `Inherit`) instead of `0` or `""` for "platform decides".
- **Record builders:** combine 2+ independent applicative values (validators, decoders, parsers) with `{ a: fa, b: fb }.T`, which desugars to `T.map2` and can accumulate all failures. Use a `?` block when later steps depend on earlier results.
- Model closed sets as tag unions instead of `Bool`, magic numbers, or `"0"`/`"1"` strings. Structural tag unions (`[Red, Green]`, `[Red, ..]`, `[Red, ..others]`) cannot be recursive; use nominal tag unions for recursion (`Tree(a) := [Leaf(a), Node(Tree(a), Tree(a))]`) with unchanged type parameters. Empty `[]` has no values.

## Annotations, static dispatch, and well-known methods

- Annotate every top-level function (`main!` and helpers). Use `_` in internal annotations for inferred plumbing (such as merged `?` error rows), and spell out public API types.
- Structural types get equality, hashing, parsing, and encoding automatically. Nominal and opaque types opt in inside `.{ ... }` with no body for six methods only: `is_eq : _`, `to_hash : _`, `parser_for : _`, `encoder_for : _`, `map : _`, `map! : _`. Any hand-written `is_eq` on a map/set key must also provide a matching `to_hash`.
- Well-known method roles: `to_inspect : T -> Str` (no `where`, plain type vars) for `Str.inspect`/`dbg`; `to_str` only when a type has one clear user-facing string (otherwise named methods, and `encoder_for` for serialization); `iter` on collections, `next` only on iterators; compile-time literal hooks (`from_numeral`, `from_quote`, `from_interpolation`) only for lossless, context-free conversions (an `Err` becomes a compile error).
- Constrain generics with `where [a.scenery_sprite : ...]` (use descriptive 2+ word method names so `where` does not match unrelated types). Group constraints with `a.Showable : where [a.to_str : a -> Str]`, usable only inside `where [...]`. Call a static method on type variable `t` via an uppercase local alias (`T : t`, then `T.default()`).
- Operators desugar to left-operand methods (`plus`, `minus`, `times`, `div_by`, `div_trunc_by`, `rem_by`, `is_eq`, `is_lt`, `is_lte`, `is_gt`, `is_gte`, `negate`, `not`, `range_exclusive_to`, `range_inclusive_to`).
- Only functions are generalized: a non-generic zero-arg value is a constant (`empty : Cart`, not `{} -> Cart`), while a generic value or `var $x` is monomorphic (`empty : List(a)` fails; write `empty : () -> List(a)`).

## Sources

- Types and modules: `https://www.roc-lang.org/docs/main/langref/types/` and `https://www.roc-lang.org/docs/main/langref/modules/`
- Static dispatch: `https://www.roc-lang.org/docs/main/langref/static-dispatch/`
- Records and tag unions: `https://www.roc-lang.org/docs/main/langref/records/` and `https://www.roc-lang.org/docs/main/langref/tag-unions/`
