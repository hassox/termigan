# State chart: Wave 0 Gateway G2 extensions (`TerminalScreen.tla`)

This state chart extends Gateway G2 (`models/TerminalScreen.tla`) for T02 (bounded terminal dimensions) and T09 (scrollback eviction policy).

## Dimension clamping (T02)

```mermaid
stateDiagram-v2
    [*] --> Normal : "Init(rc, rr) -> cols=Clamp(rc,1,MaxCols), rows=Clamp(rr,2,MaxRows)"
    Normal --> Normal : "Resize(rc, rr) -> clamp before reflow, reset scroll region to 0..rows-1"
    Alt --> Alt : "Resize(rc, rr) -> clamp before alt resize, reset scroll region to 0..rows-1"
    Normal --> Alt : "DECSET 1049 (save cursor, normal grid, scrollback)"
    Alt --> Normal : "DECRST 1049 (restore normal grid, cursor, scrollback)"
```

In production `core/Terminal.roc`, `MaxCols = 1024` and `MaxRows = 512`. `models/TerminalScreen.cfg` checks small bounds (`MaxCols = 3`, `MaxRows = 3`, `MaxScrollback = 3`) so `everystate` exercises `0`, `1`, in-range, and above-max raw inputs, plus full-height (`0..2`), partial top (`0..1`), and partial bottom (`1..2`) scroll regions.

## Upward scroll eviction decision (T09)

```mermaid
stateDiagram-v2
    [*] --> ScrollUpCall
    ScrollUpCall --> CheckPolicy : "count > 0, top <= bottom < rows"
    ScrollUpCall --> NoOp : "count = 0 or invalid bounds"
    CheckPolicy --> DiscardEvicted : "policy = DiscardEvicted (CSI M)"
    CheckPolicy --> CheckScreenAndRegion : "policy = EvictToScrollback (line_feed, CSI S)"
    CheckScreenAndRegion --> EvictToScrollback : "Normal screen, top = 0, bottom = rows - 1, scrollTop = 0, scrollbackCap > 0"
    CheckScreenAndRegion --> DiscardEvicted : "Alt screen, partial region, or scrollbackCap = 0"
    EvictToScrollback --> ShiftRows : "append evicted top rows, trim to scrollbackCap"
    DiscardEvicted --> ShiftRows : "leave scrollback unchanged"
    ShiftRows --> [*] : "shift remaining rows up, blank trailing rows"
```

## Transition summary

| Action | Trigger | `ScrollbackPolicy` | Evicts to scrollback when |
|---|---|---|---|
| `Init` | `Terminal.init` | n/a | Never (`scrollbackLen = 0`); clamps `cols` to `1..MaxCols`, `rows` to `2..MaxRows` |
| `Resize` | `Terminal.resize` | n/a | Normal screen shrink only; clamps `cols` to `1..MaxCols`, `rows` to `2..MaxRows` |
| `PrintChar` (wrap at `scrollBottom`) | Auto-wrap | `EvictToScrollback` | `Normal`, `scrollTop = 0`, `scrollBottom = rows - 1`, `MaxScrollback > 0` |
| `LineFeed` (at `scrollBottom`) | `LF`, `VT`, `FF`, `IND`, `NEL` | `EvictToScrollback` | `Normal`, `scrollTop = 0`, `scrollBottom = rows - 1`, `MaxScrollback > 0` |
| `ScrollUp` | `CSI S` (`SU`) | `EvictToScrollback` | `Normal`, `scrollTop = 0`, `scrollBottom = rows - 1`, `MaxScrollback > 0` |
| `DeleteLine` | `CSI M` (`DL`) | `DiscardEvicted` | Never |

## Invariants checked in `TerminalScreen.tla`

- `TypeOK`: all variables stay within declared finite domains.
- `DimensionsPositive`: `cols >= 1 /\ rows >= 2`.
- `DimensionsInBounds`: `cols >= 1 /\ cols <= MaxCols /\ rows >= 2 /\ rows <= MaxRows`.
- `GridAreaBounded`: `cols * rows <= MaxCols * MaxRows`.
- `CursorInBounds`: `0 <= curRow < rows /\ 0 <= curCol < cols`.
- `ScrollRegionValid`: `0 <= scrollTop < scrollBottom < rows`.
- `ScrollbackBounded`: `0 <= scrollbackLen <= MaxScrollback`.
- `AltPreservesNormal`: `activeScreen = "Alt" => scrollbackLen = savedScrollback`.
- `PartialRegionNeverGrowsScrollback`: upward scroll (`PrintChar` wrap, `LineFeed`, `ScrollUp`) with `scrollTop > 0` or `scrollBottom < rows - 1` never increases `scrollbackLen`.
- `DeleteLineNeverGrowsScrollback`: `DeleteLine` (`CSI M`) never increases `scrollbackLen`.
