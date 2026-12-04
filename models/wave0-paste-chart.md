# State chart: Gateway G5 paste encoding and sanitization (T01)

This chart refines Gateway `G5` (`models/InputRouting.tla`) for `KeyEncoder.encode_paste` (`core/KeyEncoder.roc`). It satisfies `REQ-031a` through `REQ-031f` in [docs/requirements/wave0-paste.md](../docs/requirements/wave0-paste.md).

`models/InputRouting.tla` is owned by Track 5 during Wave 0, so the exact TLA+ snippet for integration is recorded below rather than editing `models/InputRouting.tla` directly.

## Outer framing flow

```mermaid
stateDiagram-v2
    [*] --> EncodeRaw : paste_mode == Raw
    [*] --> EmitOpen : paste_mode == Bracketed
    EmitOpen --> EncodeBracketed : emit ESC [ 200 ~
    EncodeBracketed --> EmitClose : end of input
    EmitClose --> [*] : emit ESC [ 201 ~
    EncodeRaw --> [*] : end of input
```

## Byte encoder states

`KeyEncoder.encode_paste` tracks two orthogonal values while scanning `bytes` left to right:

- `prev_cr : Bool` — `True` only when the immediately preceding input byte was `0x0d` (`CR`).
- `out : List(U8)` — emitted inner payload bytes; in `Bracketed` mode, a trailing `0xc2` run (`out.last() == Ok(0xc2)`) tracks unmatched `0xc2` bytes available to cancel a following `0x9b`.

```mermaid
stateDiagram-v2
    [*] --> Ground
    Ground --> AfterCr : 0x0d / emit 0x0d
    Ground --> Ground : 0x0a / emit 0x0d
    Ground --> Ground : 0x1b [Bracketed] / drop
    Ground --> Ground : 0x1b [Raw] / emit 0x1b
    Ground --> TailC2 : 0xc2 [Bracketed] / emit 0xc2
    Ground --> Ground : other byte (incl. 0x9b, 0xc4) / emit byte

    AfterCr --> AfterCr : 0x0d / emit 0x0d
    AfterCr --> Ground : 0x0a / drop
    AfterCr --> Ground : 0x1b [Bracketed] / drop
    AfterCr --> Ground : 0x1b [Raw] / emit 0x1b
    AfterCr --> TailC2 : 0xc2 [Bracketed] / emit 0xc2
    AfterCr --> Ground : other byte / emit byte

    TailC2 --> TailC2 : 0xc2 [Bracketed] / emit 0xc2 (depth + 1)
    TailC2 --> TailC2 : 0x1b [Bracketed] / drop (keep depth)
    TailC2 --> TailC2 : 0x9b [Bracketed, depth > 1] / drop_last 0xc2 (depth - 1)
    TailC2 --> Ground : 0x9b [Bracketed, depth == 1] / drop_last 0xc2
    TailC2 --> AfterCr : 0x0d / emit 0x0d (depth = 0)
    TailC2 --> Ground : 0x0a / emit 0x0d (depth = 0)
    TailC2 --> Ground : other byte (e.g. 0xa0, 0xa9) / emit byte (depth = 0)
```

## Transition table

| Mode | Input byte | Condition | Output mutation | Next `prev_cr` |
|---|---|---|---|---|
| `Raw`, `Bracketed` | `0x0d` | always | append `0x0d` | `True` |
| `Raw`, `Bracketed` | `0x0a` | `prev_cr == True` | none | `False` |
| `Raw`, `Bracketed` | `0x0a` | `prev_cr == False` | append `0x0d` | `False` |
| `Bracketed` | `0x1b` | always | none (drop) | `False` |
| `Bracketed` | `0x9b` | `out.last() == Ok(0xc2)` | `drop_last(1)` (drop `[0xc2, 0x9b]`) | `False` |
| `Bracketed` | `0x9b` | `out.last() /= Ok(0xc2)` | append `0x9b` | `False` |
| `Bracketed` | other | always | append byte | `False` |
| `Raw` | other (incl. `0x1b`, `0x9b`, `0xc2`) | always | append byte | `False` |

## Safety invariants

- `NoLfInOutput`: `0x0a` never appears in `out` for either mode.
- `NoEscInBracketed`: in `Bracketed` mode, `0x1b` never appears in the inner payload `out`.
- `NoUtf8CsiInBracketed`: in `Bracketed` mode, no index `i` has `out[i] = 0xc2` and `out[i + 1] = 0x9b`, even when input contains `[0xc2, 0x1b, 0x9b]` or `[0xc2, 0xc2, 0x9b, 0x9b]`.
- `Utf8ContinuationSafe`: standalone `0x9b` preceded by any byte other than `0xc2` (such as `ě` `[0xc4, 0x9b]`, `丛` `[0xe4, 0xb8, 0x9b]`, `😛` `[0xf0, 0x9f, 0x98, 0x9b]`) is preserved verbatim.
- `NonCsiC2Preserved`: `[0xc2, b]` with `b /= 0x9b` (such as `©` `[0xc2, 0xa9]` and NBSP `[0xc2, 0xa0]`) preserves both bytes.
- `RawPreservesNonNewlineBytes`: in `Raw` mode, every byte other than `0x0a` passes through unchanged.

## Exact `G5` (`models/InputRouting.tla`) integration snippet

Add `lastPasteSanitized` and `lastPastePayloadUnsafe` to `VARIABLES`, `vars`, `Init` (both `FALSE`), and the `UNCHANGED` tuples of all non-`Paste` actions, then replace `Paste`, extend `TypeOK`, and add the two invariants below:

```tla
Paste ==
    \E rawHasEscape \in BOOLEAN :
        /\ focusState = "focused"
        /\ lastEvent' = "paste"
        /\ lastPrevented' = TRUE
        /\ lastEmitted' = TRUE
        /\ lastPasteBracketed' = bracketedPaste
        /\ lastPasteSanitized' = bracketedPaste
        /\ lastPastePayloadUnsafe' = (~bracketedPaste /\ rawHasEscape)
        /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, lastAppCursorEncoded>>
```

```tla
BracketedPasteSanitized ==
    (lastEvent = "paste" /\ lastPasteBracketed) => (lastPasteSanitized /\ ~lastPastePayloadUnsafe)

RawPastePreservesBytes ==
    (lastEvent = "paste" /\ ~lastPasteBracketed) => ~lastPasteSanitized
```

Add to `models/InputRouting.cfg` under `INVARIANTS`:

```tla
    BracketedPasteSanitized
    RawPastePreservesBytes
```

## Scratch verification evidence (`everystate 0.4.6`)

Checked on scratch copies without modifying `models/InputRouting.tla`:

- Modified `InputRouting.tla` + `InputRouting.cfg`: 7,836 states generated, 601 distinct states, max depth 8, 0 errors.
- Exhaustive byte-level `PasteEncoder.tla` over `{"CR", "LF", "ESC", "C2", "9B", "C4", "A"}` (`MaxSteps = 4`, both `Raw` and `Bracketed`): 6,196 states generated, 2,990 distinct states, max depth 5, 0 errors (`NoLfInOutput`, `NoEscInBracketed`, `NoUtf8CsiInBracketed`).
