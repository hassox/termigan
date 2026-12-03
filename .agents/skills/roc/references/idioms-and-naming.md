# Idioms, naming, text, and structure

## Naming conventions

- **Bool functions:** ask positive questions with `is_*`, `has_*`, `can_*`, or `should_*` (avoid bare adjectives or negative names like `not_*` or `is_not_*`).
- **Pure functions versus effects:** name pure functions as a noun for their return value (`escaped_text`, `tree_shapes`) or a verb describing what happens to their argument (`plus`, `clamp`). Avoid pretend-effect verbs (`draw_tree`), bare past participles (`escaped`, `refused`), or `get_` prefixes (`speed`, not `get_speed`). Name `!` effects as imperative verbs (`append_message!`, `serve_file!`), never nouns or states.
- **Tag tense by role:** commands are imperative (`[Pin, Unpin]`), events are past tense (`[Added, Removed]`), and states are nouns or adjectives (`[Online, Offline]`).
- **Conversions and pairs:** name inverse conversions `from_<noun>` and `to_<noun>` (and mirrored I/O pairs such as `read_message` and `write_message`). Name recursive worker helpers for what they add (`count_from`, `html_onto`, `walk_with`), not `_acc`, `_helper`, or `_inner`.
- **Error tags:** wrapper tags name the source (`Author(id, fault)`); leaf tags name the fault (`BadHead`).
- **Specific names:** avoid abbreviations (`position`, not `pos`), generic container words (`Entry`, `Item`, `Data`, `Info`), and single-letter fields or top-level values (except standard coordinate/channel/triangle sets like `{ x, y }` or `{ r, g, b, a }`, and one-line lambda args). Name ignored parameters descriptively with `_` (`|_arguments|`). Use 2+ word method names in `where` clauses so they do not match unrelated types.

## Method versus module calls

- Call a value's own functions as methods (`messages.last()`, `count.to_str()`) so chains read left to right.
- Keep module-qualified calls when:
  - passing a function as a value (`xs.map(Str.trim)`);
  - the first argument is not the module's type (`Str.from_utf8(bytes)`, `Str.join_with(pieces, sep)`);
  - the operation is symmetric (`F64.max(a, b)`, `min`, `compare`, `concat`, `map2`, `bitwise_*`) or context-first;
  - the argument is an unconstrained numeral (`I64.to_str(steps)` prints `"10"`, while `steps.to_str()` defaults to `Dec` and prints `"10.0"`);
  - calling constructors, helpers inside the same module, or the right side of `|>`.

## Text, bytes, and builtins

- **Decode UTF-8 once at the boundary.** Past the door, work in `Str` (`split_on`, `Str.join_with`, interpolation); keep `List(U8)` for raw bytes and boundary parsing (with character literals such as `'_'` and `c - 'A' + 'a'`). Refuse invalid UTF-8 with `Try`; use `Str.from_utf8_lossy` only when lossy display is intentional (it emits one `U+FFFD` per invalid run).
- Build strings with `"${a}/${b}"` interpolation and `\\` multiline strings for markup or CSS (no `\"` escaping, keeps `${...}`). Use `List.join([a, b, c])` instead of chained `.concat` calls, `Str.inspect` for debug output, `Str.count_utf8_bytes` for size limits, and hex literals (`0x1C5A22`) for colors.
- **Check `Builtin.roc` before writing helpers** and delete local helpers when builtins catch up. Commonly overlooked builtins include `List.split_on`, `split_first`, `split_last`, `starts_with`, `ends_with`, `map_try`, `append_if_ok`, `join_map`, `chunks_of`, `find_first`, `find_last`, `max`, `fold_until`, `fold_with_index`, `I64.div_floor_by`, `I64.mod_by`, `Str.with_ascii_lowercased`, and `Str.replace_each`.

## Structure, readability, and floats

- **One home per rule; avoid premature fragmentation.** Funnel a shared resource (such as file primitives) through one module, keep a coherent flow readable without scattering tiny 2-line single-caller helpers across modules, and never let a lower module import a higher-layer type.
- Omit redundant parentheses or braces on single-expression bodies (`|o| if (o.is_rush) 900 else 400`, not `|o| (if ...)` or `else { if ... }`).
- Write deeply nested calls left to right using method chains, `|>`, or named intermediate steps for state transitions (`activated = game.activate(card)`).
- Preserve floating-point operation order during refactors (`fold_rev` stays right-nested; `+ step` accumulation stays additive rather than `i * step`). For dense math on unit wrapper types, unwrap once, compute in plain floats, and wrap once.

## Sources

- Naming and strings: `https://www.roc-lang.org/docs/main/langref/naming/` and `https://www.roc-lang.org/docs/main/langref/strings/`
- Builtins: `https://www.roc-lang.org/docs/main/List/` and `https://www.roc-lang.org/docs/main/Str/`
