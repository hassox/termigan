# Gateway state charts

## G1. VT parser (`VtParser.tla`)

```mermaid
stateDiagram-v2
    [*] --> Ground
    Ground --> Utf8Seq : UTF-8 lead byte
    Utf8Seq --> Ground : final continuation or invalid byte
    Ground --> Escape : ESC (0x1B)
    Escape --> EscapeIntermediate : 0x20..0x2F
    Escape --> CsiEntry : '['
    Escape --> OscString : ']'
    Escape --> DcsIgnore : 'P'
    Escape --> Ground : final byte or CAN/SUB
    EscapeIntermediate --> Ground : final byte or CAN/SUB
    CsiEntry --> CsiParam : digit, ';', or private prefix
    CsiEntry --> CsiIntermediate : 0x20..0x2F
    CsiEntry --> Ground : final byte 0x40..0x7E
    CsiParam --> CsiParam : digit or ';' (capped)
    CsiParam --> CsiIntermediate : 0x20..0x2F
    CsiParam --> CsiIgnore : invalid param byte
    CsiParam --> Ground : final byte 0x40..0x7E
    CsiIntermediate --> CsiIgnore : non-intermediate/non-final
    CsiIntermediate --> Ground : final byte 0x40..0x7E
    CsiIgnore --> Ground : final byte 0x40..0x7E
    OscString --> Ground : BEL (0x07) or CAN/SUB
    OscString --> OscEsc : ESC (0x1B)
    OscEsc --> Ground : '\\' (ST)
    OscEsc --> Escape : other byte
    DcsIgnore --> Ground : ESC or CAN/SUB
```

Invariants:
- `TypeOK`: state is valid, parameter count is bounded by `MaxParams`, OSC length is bounded by `MaxOscLen`, UTF-8 remaining count is `0..3`.
- `Utf8Consistency`: `utf8Rem > 0` holds if and only if `state = "Utf8Seq"`.
- `GroundClearsBuffers`: in `Ground`, `paramCount = 0`, `oscLen = 0`, and `utf8Rem = 0`.

## G2. Terminal screen and resize (`TerminalScreen.tla`)

```mermaid
stateDiagram-v2
    [*] --> Normal
    Normal --> Alt : DECSET 1049 (save cursor and normal grid)
    Alt --> Normal : DECRST 1049 (restore normal grid and cursor)
```

Invariants:
- `DimensionsPositive`: `cols >= 1` and `rows >= 1`.
- `CursorInBounds`: `0 <= curRow < rows` and `0 <= curCol < cols`.
- `ScrollRegionValid`: `0 <= scrollTop < scrollBottom < rows`.
- `ScrollbackBounded`: `0 <= scrollbackLen <= MaxScrollback`.
- `AltPreservesNormal`: when `activeScreen = "Alt"`, `savedScrollback = scrollbackLen` and normal grid dimensions stay consistent across writes and scrolls on the alternate screen.

## G3. WASM memory bridge (`WasmMemoryBridge.tla`)

```mermaid
stateDiagram-v2
    [*] --> Alive
    Alive --> InCall : invoke Roc entrypoint
    InCall --> Alive : return ownership and optional output buffer
    Alive --> Disposed : dispose() frees Roc Box and output buffer
    Disposed --> Disposed : post-dispose call rejected safely
```

Invariants:
- `LiveBoxCountMatchesLifecycle`: each instance owns 1 live `Box(Terminal)` while alive and 0 when disposed.
- `OutputBufferBounded`: at most 1 pending output buffer exists per instance and none exists after `dispose()`.
- `InstancesIsolated`: actions on instance 1 never mutate instance 2.

## G4. Viewport display and scrollback (`ViewportDisplay.tla`)

```mermaid
stateDiagram-v2
    [*] --> MirrorInline
    MirrorInline --> FitInline : setSizeMode("fit")
    FitInline --> MirrorInline : setSizeMode("mirror")
    MirrorInline --> MirrorExpanded : setExpanded(true)
    MirrorExpanded --> MirrorInline : setExpanded(false)
    FitInline --> FitExpanded : setExpanded(true)
    FitExpanded --> FitInline : setExpanded(false)
    MirrorExpanded --> FitExpanded : setSizeMode("fit")
    FitExpanded --> MirrorExpanded : setSizeMode("mirror")
```

Invariants:
- `MirrorNeverResizesRemote`: while `sizeMode = "mirror"`, `onResizeCount` never increases.
- `ExpandedNeverReconnects`: `reconnectCount = 0` across all states.
- `ScrollOffsetInRange`: `0 <= scrollOffset <= scrollbackLen`.
- `AltScreenBlocksNormalScroll`: wheel events on `alt` screen do not change `scrollOffset`.
- `MirrorFitsWithoutOuterScroll`: in `mirror` mode, rendered size fits inside the container when above the readable cell floor, and outer scrollbars never appear.

## G5. Input routing and focus (`InputRouting.tla`)

```mermaid
stateDiagram-v2
    [*] --> Unfocused
    Unfocused --> Focused : focus() or click
    Focused --> Unfocused : blur()
    Focused --> Composing : compositionstart
    Composing --> Focused : compositionend (emit text)
    Composing --> Unfocused : blur() (abort composition)
```

Invariants:
- `UnfocusedNeverCaptures`: unfocused `keydown` never sets `lastPrevented` or emits `onInput`.
- `HostInterceptorWins`: when `shouldHandleKey` returns `"host"`, `keydown` never sets `lastPrevented` or emits `onInput`.
- `ComposingBlocksKeydown`: during composition, `keydown` never emits `onInput`.
- `SendKeyMatchesMode`: `sendKey` always emits mode-aware bytes regardless of focus state.
- `PasteMatchesBracketedMode`: paste frames output with `200~`/`201~` if and only if bracketed paste mode is enabled.
