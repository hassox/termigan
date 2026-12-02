# Types and modules

## Type modules

- Name every type module after its single exported nominal type (`User.roc` defines `User :=` or `User ::`). Type aliases (`:`) cannot be module types in 0.1.0.
- Only the module type and items inside its `.{ ... }` block are public. Put private helpers and private types at the top level outside `.{ ... }`.
- A nominal type's backing definition can reference nested types declared inside its own `.{ ... }` block using the qualified name (`Foo := { k : Foo.Kind }.{ Kind := [A, B] }`, exposed externally as `Foo.Kind`; unqualified `Kind` works only on the file's primary module type).
- For a namespace of functions with no data, define a void module using the empty tag union: `Util :: [].{ ... }`.
- For mutually recursive exported types, nest both inside one void module (`Ast :: [].{ Expr := ..., Stmt := ... }`). Cyclic imports between files are disallowed.
- Inside a `.{ ... }` block, every member name is in scope throughout the block regardless of order. Avoid naming parameters the same as methods to prevent shadowing warnings (write `|User.{ id: user_id, .. }|`).

## Nominal and opaque types

- Transparent nominal type (`:=`) creates a distinct type whose backing shape callers can construct, match, access (`.field`), and update (`{ ..val, field: v }`).
- Opaque nominal type (`::`) hides its backing shape outside its defining module. Callers cannot construct, match, access fields, or update it directly and must use its `.{ ... }` methods.
- Construct with `Type.(val)` for primitives or tuples, `Type.{ a: 1 }` for records, and `Type.Tag` for tag unions. For records and tags, the `Type.` prefix is optional when the expected type is known. Numbers and strings require `Type.(val)` unless `from_numeral` or `from_quote` is defined.
- Destructure with `|Type.(val)|`, `|Type.{ field, .. }|`, or tag patterns directly (`Red => ...`).

## Records and tag unions

- Closed record: `{ name : Str }`. Open record: `{ name : Str, .. }` or `{ name : Str, ..others }`.
- Update existing fields with `{ ..person, age: 31 }` (field must exist with the same type). Remove a field with `{ secret: _, ..rest } = person`.
- Nominal record defaulted field (`port : U16 ?? 8080`) reads normally via `.port`. Optional field (`email ?: Str`) reads via `.?email`, returning `Try(Str, [MissingField])`, and chains (`a.?b.c`).
- Structural tag unions (`[Red, Green]`, `[Red, ..]`, `[Red, ..others]`) cannot be recursive. Use nominal tag unions for recursion (`Tree(a) := [Leaf(a), Node(Tree(a), Tree(a))]`), passing type parameters unchanged (no polymorphic recursion).
- Empty tag union `[]` has no values. `Try(U64, [])` makes `Ok(n) = res` exhaustive.

## Static dispatch, `where`, and derived methods

- Structural types get equality, hashing, parsing, and encoding automatically. Nominal types opt in inside `.{ ... }` with no body for six methods only: `is_eq : _`, `to_hash : _`, `parser_for : _`, `encoder_for : _`, `map : _`, `map! : _`.
- Define custom `to_inspect : T -> Str` (no `where` clause, plain type vars) to control `Str.inspect` and `dbg`.
- Constrain generic functions with `where [a.to_str : a -> Str]`. Group constraints with a where alias `a.Showable : where [a.to_str : a -> Str]`, usable only inside `where [...]`.
- To call a zero-value static method on a type variable `t`, bind an uppercase alias inside the body (`T : t`) and call `T.default()`.
- Operators desugar to left-operand methods (`plus`, `minus`, `times`, `div_by`, `div_trunc_by`, `rem_by`, `is_eq`, `is_lt`, `is_lte`, `is_gt`, `is_gte`, `negate`, `not`, `range_exclusive_to`, `range_inclusive_to`).
- Only functions are generalized. Non-function values and `var $x` are monomorphic (`empty : List(a)` fails; write `empty : () -> List(a)`).

## Sources

- Types and modules: `https://www.roc-lang.org/docs/main/langref/types/` and `https://www.roc-lang.org/docs/main/langref/modules/`
- Static dispatch: `https://www.roc-lang.org/docs/main/langref/static-dispatch/`
- Records and tag unions: `https://www.roc-lang.org/docs/main/langref/records/` and `https://www.roc-lang.org/docs/main/langref/tag-unions/`
