# Wave 0 web shell state charts

This document extends the state charts for Gateways G4 (`models/ViewportDisplay.tla`) and G5 (`models/InputRouting.tla`) and records the WASM module cache lifecycle (T06).

## G4 extension: dimensions, row cache invalidation, and mouse wheel (`ViewportDisplay.tla`)

### Row cache invalidation lifecycle (T07)

```mermaid
stateDiagram-v2
    [*] --> CacheValid
    CacheValid --> CacheWipedPendingFull : DprChange (inline or expanded)
    CacheValid --> CacheWipedPendingFull : FontMetricsChange
    CacheWipedPendingFull --> CacheWipedPendingFull : DprChange / FontMetricsChange
    CacheWipedPendingFull --> CacheValid : FlushRender (forceFull = TRUE)
```

### Wheel routing decision (T08)

```mermaid
stateDiagram-v2
    [*] --> WheelEvent
    WheelEvent --> ForwardToEngine : activeScreen = alt
    WheelEvent --> ForwardToEngine : activeScreen = normal and mouseActive and not shift
    WheelEvent --> ScrollNormalBuffer : activeScreen = normal and (not mouseActive or shift)
```

Additional G4 invariants verified in `models/ViewportDisplay.tla`:
- `DimensionsBounded`: `1 <= remoteCols <= MaxCols` and `2 <= remoteRows <= MaxRows` after every `SetRemoteSize` clamp.
- `WipedCacheRequiresFullFrame`: whenever `~rowCacheValid`, `forceFull = TRUE`.
- `MouseWheelBlocksNormalScroll`: wheel events with `mouseActive /\ ~shift` set `lastWheelForwarded = TRUE` and never mutate `scrollOffset`.
- `ShiftWheelScrollsNormalScreen`: wheel events on the normal screen with `shift = TRUE` never forward (`lastWheelForwarded = FALSE`).

## G5 extension: mouse granularity, hover, motion dedup, and context menu (`InputRouting.tla`)

```mermaid
stateDiagram-v2
    [*] --> Off
    Off --> Click : DECSET 1000 (byte 30 = 1)
    Off --> ButtonMotion : DECSET 1002 (byte 30 = 2)
    Off --> AnyMotion : DECSET 1003 (byte 30 = 3)
    Click --> ButtonMotion : DECSET 1002
    Click --> AnyMotion : DECSET 1003
    ButtonMotion --> AnyMotion : DECSET 1003
    AnyMotion --> Off : DECRST (byte 30 = 0)
    ButtonMotion --> Off : DECRST (byte 30 = 0)
    Click --> Off : DECRST (byte 30 = 0)
```

```mermaid
stateDiagram-v2
    [*] --> IdleNoKey
    IdleNoKey --> Dragging : mousedown (mouseMode != off, not shift) [clear key]
    Dragging --> Dragging : mousemove new key [emit drag, store key]
    Dragging --> Dragging : mousemove same key [suppress duplicate]
    Dragging --> IdleNoKey : mouseup [emit release, clear key]
    IdleNoKey --> Hovering : mousemove inside canvas (AnyMotion, not shift) [emit btn=3, store key]
    Hovering --> Hovering : mousemove new key inside [emit btn=3, store key]
    Hovering --> Hovering : mousemove same key inside [suppress duplicate]
    Hovering --> IdleNoKey : mouseleave / outside canvas / shift / mode change [clear key]
```

Additional G5 invariants verified in `models/InputRouting.tla`:
- `DuplicateMotionNeverEmits`: consecutive motion events with the same cell/button/modifier key never emit input bytes.
- `HoverRequiresAnyMotion`: unpressed hover motion emits only when `mouseMode = "any_motion"` and `~mouseButtonDown`.
- `DragMotionRequiresMotionMode`: pressed drag motion emits only when `mouseMode \in {"button_motion", "any_motion"}` and `mouseButtonDown`.
- `ContextMenuSuppressedOnlyInMouseMode`: `contextmenu` calls `preventDefault()` only when `mouseMode /= "off"` and `~shift`.
- `ContextMenuAllowedNeverPrevented`: allowed `contextmenu` events (`mouseMode = "off"` or `shift = TRUE`) never call `preventDefault()`.

## T06 WASM module cache entry lifecycle (`web/wasm-bridge.js`)

```mermaid
stateDiagram-v2
    [*] --> Absent
    Absent --> Pending : loadTermiganModule(url) [insert promise]
    Pending --> Pending : concurrent loadTermiganModule(url) [reuse promise]
    Pending --> Ready : compileStreaming or arrayBuffer+compile resolves
    Pending --> Absent : fetch or compile rejects [evict if identity matches]
    Ready --> Ready : loadTermiganModule(url) [reuse resolved promise]
```
