# Wave 1 modes, bell, and frame header state charts (`T15`, `T19`, `T20`)

This document captures the state charts and TLA+ invariants for Track 3 (`T15` synchronized output, `T19` focus reporting, and `T20` bell callback) and the shared 44-byte `FrameCodec` header across Gateways G2, G4, and G5.

## 44-byte `FrameCodec` header layout

| Offset | Size | Type | Field | Notes |
|---|---:|---|---|---|
| `0..27` | 28 | 7 x `U32` LE | `cols`, `rows`, `cursorRow`, `cursorCol`, `scrollbackLen`, `scrollOffset`, `dirtyRowCount` | Unchanged |
| `28` | 1 | `U8` | `mode_flags` | Bits `0..5` unchanged; bit `6` (`64`) = `syncOutput`; bit `7` (`128`) = `focusReporting` |
| `29` | 1 | `U8` | `cursorStyle` | `0..6` |
| `30` | 1 | `U8` | `mouseMode` | `0..3` |
| `31` | 1 | `U8` | reserved | Always `0` |
| `32..35` | 4 | `U32` LE | `titleSeq` | Increments on valid OSC `0`/`2` |
| `36..39` | 4 | `U32` LE | `bellSeq` | Increments on C0 `0x07` (`Execute(7)`) only |
| `40..43` | 4 | `U32` LE | `evictedCount` | Passed to `encode_frame`; `0` until Track 2 ring buffer merges |

## T15: Synchronized output (`DEC ?2026h/l`, G2 + G4)

### Engine mode (`core/Modes.roc`, `core/Terminal.roc`)

```mermaid
stateDiagram-v2
    [*] --> Immediate
    Immediate --> Synchronized : CSI ? 2026 h (intermediate == 0)
    Synchronized --> Immediate : CSI ? 2026 l (intermediate == 0)
    Synchronized --> Immediate : reset() / ESC c (RIS)
```

### Browser shell deferred painting (`web/termigan.js`)

```mermaid
stateDiagram-v2
    [*] --> PaintingImmediate
    PaintingImmediate --> DeferredTimerArmed : flushRender [syncOutput && !syncTimedOut] / forceFull=true, start 200ms timer, update metadata & events
    DeferredTimerArmed --> DeferredTimerArmed : flushRender [syncOutput && !syncTimedOut] / forceFull=true, keep existing timer, update metadata & events
    DeferredTimerArmed --> PaintingImmediate : flushRender [!syncOutput] / clear timer, paint full frame, forceFull=false
    DeferredTimerArmed --> TimedOutPainting : 200ms timer fires [!disposed] / syncTimedOut=true, scheduleRender(true)
    TimedOutPainting --> TimedOutPainting : flushRender [syncOutput && syncTimedOut] / paint frame, forceFull=false
    TimedOutPainting --> PaintingImmediate : flushRender [!syncOutput] / syncTimedOut=false, paint frame
    DeferredTimerArmed --> PaintingImmediate : reset() / clear timer, syncTimedOut=false, clear cached flag, scheduleRender(true)
    TimedOutPainting --> PaintingImmediate : reset() / syncTimedOut=false, clear cached flag, scheduleRender(true)
    DeferredTimerArmed --> Disposed : dispose() / clear timer
    TimedOutPainting --> Disposed : dispose()
    PaintingImmediate --> Disposed : dispose()
```

## T19: Focus reporting (`DEC ?1004h/l`, G2 + G5)

```mermaid
stateDiagram-v2
    [*] --> Disabled
    Disabled --> Enabled : CSI ? 1004 h (intermediate == 0)
    Enabled --> Disabled : CSI ? 1004 l (intermediate == 0)
    Enabled --> Disabled : reset() / ESC c (RIS)
```

```mermaid
stateDiagram-v2
    [*] --> Unfocused
    Unfocused --> Focused : textarea focus / emit("focus"); if lastFrame.focusReporting emit("input", ESC [ I)
    Focused --> Focused : textarea focus / no-op
    Focused --> Composing : compositionstart
    Focused --> Unfocused : textarea blur / emit("blur"); if lastFrame.focusReporting emit("input", ESC [ O)
    Composing --> Unfocused : textarea blur / emit("blur"); if lastFrame.focusReporting emit("input", ESC [ O)
    Unfocused --> Unfocused : textarea blur / no-op
```

## T20: Bell callback (`BEL` `0x07`, G1 + G2 -> shell)

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> BellIncremented : Execute(7) / bell_seq = bell_seq + 1
    Idle --> Idle : OscString 0x07 / OscDispatch(Bel), bell_seq unchanged
    BellIncremented --> EmitBell : flushRender [frame.bellSeq != lastBellSeq && frame.bellSeq > 0] / lastBellSeq = frame.bellSeq, emit("bell")
    BellIncremented --> Idle : reset() / bell_seq = 0, lastBellSeq = 0 (no emit)
    BellIncremented --> SuppressZero : ESC c (RIS) then flushRender [frame.bellSeq == 0] / lastBellSeq = 0 (no emit)
    EmitBell --> Idle
    SuppressZero --> Idle
```

## TLA+ invariant snippets for shared gateway integration

Shared files `models/TerminalScreen.tla`, `models/ViewportDisplay.tla`, and `models/InputRouting.tla` are owned by Tracks 2, 4, and 5 during Wave 1. Merge these invariants into those modules at Wave 1 integration:

```tla
\* G2 (TerminalScreen.tla)
DecrqmStatus(active) == IF active THEN 1 ELSE 2

DecrqmModesValid ==
    /\ syncMode \in {"immediate", "synchronized"}
    /\ focusMode \in {"disabled", "enabled"}
    /\ DecrqmStatus(syncMode = "synchronized") \in {1, 2}
    /\ DecrqmStatus(focusMode = "enabled") \in {1, 2}

\* G4 (ViewportDisplay.tla)
NoPartialSyncPaint ==
    canvasConsistent = TRUE

NoLostDirtyRows ==
    ~lostDirty

StaleRowsRequireForceFull ==
    staleRows => forceFull

NoTimerWhenDisposed ==
    disposed => ~syncTimerActive

NoTimerWhenTimedOut ==
    syncTimedOut => ~syncTimerActive

ImmediateFlushClearsSyncState ==
    (lastAction = "flush" /\ syncMode = "immediate") => (~syncTimerActive /\ ~syncTimedOut)

\* G5 (InputRouting.tla)
FocusInRequiresEnabled ==
    (lastEmittedFocus = "in") => (lastFocusMode = "enabled" /\ focused = "focused")

FocusOutRequiresEnabled ==
    (lastEmittedFocus = "out") => (lastFocusMode = "enabled" /\ focused = "unfocused")

\* Shell reset and bell invariants
ResetClearsModesAndTimer ==
    (lastAction = "reset") =>
        /\ syncMode = "immediate"
        /\ focusMode = "disabled"
        /\ bellSeq = 0
        /\ lastBellSeq = 0
        /\ lastFocusMode = "disabled"
        /\ ~syncTimerActive
        /\ ~syncTimedOut

ZeroBellNeverEmits ==
    (lastAction = "flush" /\ bellSeq = 0) => ~lastBellEmitted

OscBelNeverEmits ==
    (lastAction = "osc_bel") => ~lastBellEmitted
```

## Scratch `everystate` verification summary

- Tool: `everystate 0.4.6` (`MaxBell = 2`)
- Spec: scratch `Wave1Modes.tla` / `Wave1Modes.cfg`
- Result: 0 errors, no deadlocks (`DisposedNoop` terminal stutter)
- States generated: `190,374`
- Distinct states: `18,385`
- Max depth: `16`
- Checked invariants: `TypeOK`, `NoPartialSyncPaint`, `NoLostDirtyRows`, `StaleRowsRequireForceFull`, `NoTimerWhenDisposed`, `NoTimerWhenTimedOut`, `ImmediateFlushClearsSyncState`, `FocusInRequiresEnabled`, `FocusOutRequiresEnabled`, `ResetClearsModesAndTimer`, `ZeroBellNeverEmits`, `OscBelNeverEmits`, `DecrqmMatchesModes`
