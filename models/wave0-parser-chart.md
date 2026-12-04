# State chart: Wave 0 VT Parser updates (Gateway G1, `VtParser.tla`)

This state chart extends Gateway G1 for T04 (WHATWG strict UTF-8 bounds and `ESC` replacement emission) and T05 (bounded ISO 8613-6 `:` CSI subparameters).

## Diagram

```mermaid
stateDiagram-v2
    [*] --> Ground
    Ground --> Utf8Seq : lead 0xC2..0xF4 (sets utf8Rem and utf8Bound)
    Utf8Seq --> Utf8Seq : valid byte in bound, utf8Rem > 1 (utf8Rem - 1, bound = Std)
    Utf8Seq --> Ground : valid byte in bound, utf8Rem = 1 (emit scalar)
    Utf8Seq --> Ground : byte outside bound, replay non-lead (emit U+FFFD + replayed)
    Utf8Seq --> Utf8Seq : byte outside bound, replay UTF-8 lead (emit U+FFFD, new rem/bound)
    Utf8Seq --> Escape : ESC 0x1B (emit U+FFFD, clear buffers)
    Utf8Seq --> Ground : CAN/SUB 0x18/0x1A (clear buffers)
    Ground --> Escape : ESC 0x1B
    Escape --> EscapeIntermediate : 0x20..0x2F
    Escape --> CsiEntry : '['
    Escape --> OscString : ']'
    Escape --> DcsIgnore : 'P', 'X', '^', '_'
    Escape --> Ground : final byte or CAN/SUB
    EscapeIntermediate --> Ground : final byte or CAN/SUB
    CsiEntry --> CsiParam : digit, ';', ':', or private prefix '<'..'?'
    CsiEntry --> CsiIntermediate : 0x20..0x2F
    CsiEntry --> CsiIgnore : invalid byte
    CsiEntry --> Ground : final byte 0x40..0x7E
    CsiParam --> CsiParam : digit (accumulates cur_param or cur_subparam)
    CsiParam --> CsiParam : ':' (starts or appends subparam, capped at MaxSubparams when paramCount < MaxParams)
    CsiParam --> CsiParam : ';' (commits param and optional subparam group up to MaxParams, clears inSubparam)
    CsiParam --> CsiIntermediate : 0x20..0x2F (retains active param/subparam until final byte)
    CsiParam --> CsiIgnore : invalid param byte
    CsiParam --> Ground : final byte 0x40..0x7E (finalizes and emits CsiDispatch)
    CsiIntermediate --> CsiIgnore : non-intermediate/non-final
    CsiIntermediate --> Ground : final byte 0x40..0x7E (finalizes and emits CsiDispatch)
    CsiIgnore --> Ground : final byte 0x40..0x7E (drops sequence)
    OscString --> Ground : BEL 0x07 or CAN/SUB
    OscString --> OscEsc : ESC 0x1B
    OscEsc --> Ground : '\\' (ST)
    OscEsc --> Escape : other byte
    DcsIgnore --> Ground : CAN/SUB
    DcsIgnore --> Escape : ESC 0x1B
```

## UTF-8 continuation bound classes (`utf8Bound`)

| Lead bytes | `utf8Rem` | `utf8Bound` | Allowed next byte | Rejected encodings |
|---|---:|---|---|---|
| `0xC2..0xDF` | `1` | `"Std"` | `0x80..0xBF` | `0xC0`, `0xC1` rejected in `Ground` |
| `0xE0` | `2` | `"E0"` | `0xA0..0xBF` | Overlong 3-byte `< U+0800` |
| `0xE1..0xEC`, `0xEE..0xEF` | `2` | `"Std"` | `0x80..0xBF` | Non-continuation bytes |
| `0xED` | `2` | `"ED"` | `0x80..0x9F` | UTF-16 surrogates `U+D800..U+DFFF` |
| `0xF0` | `3` | `"F0"` | `0x90..0xBF` | Overlong 4-byte `< U+10000` |
| `0xF1..0xF3` | `3` | `"Std"` | `0x80..0xBF` | Non-continuation bytes |
| `0xF4` | `3` | `"F4"` | `0x80..0x8F` | Out-of-range `> U+10FFFF` |

After accepting the first continuation byte with `utf8Rem > 1`, `utf8Bound` resets to `"Std"` (`0x80..0xBF`).

## Invariants checked in `VtParser.tla`

- `TypeOK`: all state variables stay within their finite domains (`paramCount \in 0..MaxParams`, `subparamGroupCount \in 0..MaxParams`, `curSubparamCount \in 0..MaxSubparams`, `totalSubparams \in 0..(MaxParams * MaxSubparams)`, `oscLen \in 0..MaxOscLen`, `utf8Rem \in 0..3`, `utf8Bound`, `inSubparam`, `lastEffect`, `emittedActions`).
- `Utf8Consistency`: `(utf8Rem > 0) <=> (state = "Utf8Seq")`, `(utf8Bound /= "None") <=> (state = "Utf8Seq")`, `utf8Bound \in {"E0", "ED"} => utf8Rem = 2`, `utf8Bound \in {"F0", "F4"} => utf8Rem = 3`, and `utf8Rem = 1 => utf8Bound = "Std"`.
- `Utf8EscEmitsReplacement`: whenever the previous transition was `ESC` interrupting `Utf8Seq` (`lastEffect = "utf8_esc_replacement"`), `state = "Escape"`, all buffers are cleared, and `emittedActions > 0`.
- `SubparamConsistency`: outside `CsiParam`, `CsiIntermediate`, and `CsiIgnore`, all subparameter state is cleared; `~inSubparam => curSubparamCount = 0`; `curSubparamCount > 0 => (inSubparam /\ paramCount < MaxParams)`; `subparamGroupCount <= paramCount`; and `totalSubparams <= subparamGroupCount * MaxSubparams`.
- `GroundClearsBuffers`: in `Ground`, `paramCount`, `subparamGroupCount`, `curSubparamCount`, `totalSubparams`, `oscLen`, and `utf8Rem` are `0`, `inSubparam = FALSE`, and `utf8Bound = "None"`.
- `NoUnboundedAccumulation`: `paramCount <= MaxParams`, `subparamGroupCount <= MaxParams`, `curSubparamCount <= MaxSubparams`, `totalSubparams + curSubparamCount <= MaxParams * MaxSubparams`, and `oscLen <= MaxOscLen`.
