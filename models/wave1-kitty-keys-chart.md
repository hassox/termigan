# State chart: Gateway G5 keyboard protocols (`T17`)

This chart specifies the state machine and key encoding precedence for Kitty keyboard protocol progressive enhancement and xterm `modifyOtherKeys`, refining Gateway `G5` ([InputRouting.tla](InputRouting.tla)) and `core/KeyboardProtocol.roc`. It satisfies `REQ-T17-01` through `REQ-T17-19` in [docs/requirements/wave1-kitty-keys.md](../docs/requirements/wave1-kitty-keys.md).

## Protocol stack lifecycle (per screen buffer)

`KeyboardProtocol` stores two independent bounded stacks (`normal_stack` and `alt_stack`, each capped at `max_stack = 16` entries masked to `0x1f`) and one terminal-wide `modify_other_keys` level (`Off` = `0`, `ExceptionsOnly` = `1`, `AllModified` = `2`). All stack mutations target the stack selected by `modes.screen`.

```mermaid
stateDiagram-v2
    [*] --> Empty : init / reset / RIS
    Empty --> Partial : CSI > f u / push (f & 0x1f)
    Empty --> Partial : CSI = f ; m u [m in 1..3] / push next
    Empty --> Empty : CSI < n u / clamp empty
    Empty --> Empty : CSI ? u / reply CSI ? 0 u
    Partial --> Partial : CSI > f u [len < 16] / append (f & 0x1f)
    Partial --> Full : CSI > f u [len == 15] / append (f & 0x1f)
    Partial --> Partial : CSI = f ; m u [m in 1..3] / replace top
    Partial --> Partial : CSI < n u [n < len] / drop_last n
    Partial --> Empty : CSI < n u [n >= len] / clear
    Partial --> Partial : CSI ? u / reply CSI ? top u
    Full --> Full : CSI > f u / drop oldest, append (f & 0x1f)
    Full --> Full : CSI = f ; m u [m in 1..3] / replace top
    Full --> Partial : CSI < n u [0 < n < 16] / drop_last n
    Full --> Empty : CSI < n u [n >= 16] / clear
    Full --> Full : CSI ? u / reply CSI ? top u
    Partial --> Empty : reset / RIS
    Full --> Empty : reset / RIS
```

## `modifyOtherKeys` lifecycle

```mermaid
stateDiagram-v2
    [*] --> Off : init / reset / RIS
    Off --> Off : CSI > 4 m or CSI > 4 ; 0 m
    Off --> ExceptionsOnly : CSI > 4 ; 1 m
    Off --> AllModified : CSI > 4 ; 2 m
    ExceptionsOnly --> Off : CSI > 4 m or CSI > 4 ; 0 m or reset
    ExceptionsOnly --> AllModified : CSI > 4 ; 2 m
    AllModified --> Off : CSI > 4 m or CSI > 4 ; 0 m or reset
    AllModified --> ExceptionsOnly : CSI > 4 ; 1 m
```

Queries (`CSI ? 4 m`) emit `CSI > 4 ; <val> m` (`0`, `1`, or `2`) without changing state. Values outside `0..2`, parameter `0 /= 4`, `params.len() > 2`, and sequences with `intermediate /= 0` are ignored.

## Key encoding precedence (`KeyEncoder.encode_key`)

```mermaid
stateDiagram-v2
    [*] --> CheckKitty : encode_key(key, mods, modes, kb_proto)
    CheckKitty --> KittyMode : (active_flags & 0x09) != 0
    CheckKitty --> CheckMok : (active_flags & 0x09) == 0
    CheckMok --> MokLevel1 : modify_other_keys == ExceptionsOnly
    CheckMok --> MokLevel2 : modify_other_keys == AllModified
    CheckMok --> LegacyMode : modify_other_keys == Off
    KittyMode --> [*] : CSI u / CSI-SS3 / raw UTF-8
    MokLevel1 --> [*] : CSI 27;mod;cp~ for exceptions / legacy
    MokLevel2 --> [*] : CSI 27;mod;cp~ for modified ASCII / legacy
    LegacyMode --> [*] : unchanged VT bytes
```

## CSI dispatch table (`core/Terminal.roc`)

| Prefix | Intermediate | Final | Params | Action |
|---|---|---|---|---|
| `>` | `0` | `u` | `[flags?]` (default `0`) | Push `flags & 0x1f` onto active screen stack (drop oldest at depth `16`) |
| `<` | `0` | `u` | `[count?]` (default `1`, `0 -> 1`) | Pop `min(count, len)` entries from active screen stack |
| `=` | `0` | `u` | `[flags?, mode?]` (defaults `0`, `1`; `0 -> 1`) | Update top (or push if empty) with `1` Replace, `2` OR, `3` AND NOT; ignore other modes |
| `?` | `0` | `u` | `[]` | Queue `CSI ? <active_flags> u` |
| `>` | `0` | `m` | `[4]` or `[4, level]` (default `0`) | Set `modify_other_keys` when `level in 0..2`; ignore otherwise |
| `?` | `0` | `m` | `[4]` | Queue `CSI > 4 ; <level> m` |
| `0` | `0` | `u` | any | Existing `SCORC` restore cursor (unchanged) |

## Checked invariants

In [InputRouting.tla](InputRouting.tla) (added alongside all 13 existing G5 invariants):

- `KeyProtocolMatchesActiveMode`: `keydown_terminal` and `send_key` encode with `EffectiveKeyProtocol`.
- `KittyOverridesModifyOtherKeys`: active Kitty flags beat active `modifyOtherKeys`.
- `LegacyWhenProtocolsOff`: inactive Kitty and `modifyOtherKeys = 0` always encode as `"legacy"`.
- `KittyQueryMatchesActiveScreen`: `CSI ? u` emits a reply without `preventDefault()` matching the active screen's Kitty flags.
- `ModifyOtherKeysQueryMatchesMode`: `CSI ? 4 m` emits a reply without `preventDefault()` matching `modifyOtherKeys`.
- `ResetClearsKeyboardProtocols`: reset clears both `kittyNormal`, `kittyAlt`, and `modifyOtherKeys` to `0`.

In companion bounded-stack spec `KeyboardProtocolStack.tla` (`MaxStack = 2`, `RawInputs = {0, 1, 8, 33}`):

- `StacksBounded`: `Len(normalStack) <= MaxStack /\ Len(altStack) <= MaxStack`.
- `EntriesMaskedTo5Bits`: every entry in both stacks is in `0..31`.
- `MokValid`: `modifyOtherKeys \in 0..2`.
- `PushSetsTop`: push places `raw % 32` on top of the active stack (including after dropping oldest at capacity).
- `OtherScreenUntouched`: push, pop, set, and query on one screen never modify the opposite screen's stack.
- `QueryMatchesTop` / `QueryMatchesMok`: queries reflect exact live state.
- `ResetEmptiesAll`: reset empties both stacks and sets `modifyOtherKeys = 0`.

## Verification evidence (`everystate 0.4.6`)

- `models/InputRouting.tla` (`models/InputRouting.cfg`, 19 invariants): `25,877,796` states generated, `720,577` distinct states, max depth `16`, `0` errors (`02s`).
- Scratch `KeyboardProtocolStack.tla` (`MaxStack = 2`, 8 invariants): `504,097` states generated, `15,753` distinct states, max depth `13`, `0` errors (`00s`).
