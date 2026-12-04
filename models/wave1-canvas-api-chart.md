# Wave 1 canvas and runtime API state charts

This document records the state charts and invariants for Wave 1 Track 4 (`T13` flat frame decoding and batched painting across G3/canvas, and `T24` runtime appearance and typography configuration in G4 `models/ViewportDisplay.tla`).

## T13: Flat frame buffer projection and three-pass row paint

```mermaid
stateDiagram-v2
    [*] --> ReadHeader : decodeFrame(bytes)
    ReadHeader --> RejectTruncated : byteLength < 36
    ReadHeader --> SliceRow : header valid (36 bytes)
    SliceRow --> RejectTruncated : offset + 5 + cols * 16 > byteLength
    SliceRow --> BuildLittleEndianRow : host is little-endian (u32 = Uint32Array(data.buffer))
    SliceRow --> BuildDataViewRow : host is big-endian (view = DataView(data.buffer))
    BuildLittleEndianRow --> SliceRow : more dirty rows
    BuildDataViewRow --> SliceRow : more dirty rows
    BuildLittleEndianRow --> FrameReady : all rows sliced
    BuildDataViewRow --> FrameReady : all rows sliced
```

```mermaid
stateDiagram-v2
    [*] --> ClearRow : _paintRow(rowIndex, rowData, meta)
    ClearRow --> Pass1BackgroundAndSelection : rowData present
    ClearRow --> Done : rowData absent
    Pass1BackgroundAndSelection --> Pass2GlyphRuns : flush merged bg and selection fillRects
    Pass2GlyphRuns --> Pass2GlyphRuns : batch contiguous printable narrow ASCII (32..126, trim outer spaces)
    Pass2GlyphRuns --> Pass2GlyphRuns : paint wide (width=2) or non-ASCII (>126) at exact cell x
    Pass2GlyphRuns --> ResetAlpha : flush final ASCII run
    ResetAlpha --> Pass3Decorations : row has underline or strike (globalAlpha = 1)
    ResetAlpha --> Done : no decorations
    Pass3Decorations --> Done : flush merged underline and strike fillRects
```

T13 guarantees:
- Each decoded row owns an independent `Uint8Array` copy starting at `byteOffset = 0` with `byteLength = cols * 16`, so `Uint32Array` alignment (`byteOffset % 4 === 0`) always holds.
- `_paintRow` issues zero `ctx.save()` and zero `ctx.restore()` calls, restores `ctx.globalAlpha = 1` before returning or drawing decorations, and emits merged spans without overflowing the right row edge.

## T24: G4 extension for runtime theme, font, `boldIsBright`, and disposal (`ViewportDisplay.tla`)

```mermaid
stateDiagram-v2
    [*] --> Active
    Active --> Active : SetTheme [sync engine colors & root bg, forceFull=TRUE, keep scrollback, no onResize]
    Active --> Active : SetBoldIsBright [toggle flag, forceFull=TRUE, keep scrollback, no onResize]
    Active --> Active : SetMinFontSize(raw) [if raw > 0 clamp >= 4, forceFull=TRUE, mirror invalidates cache, no onResize]
    Active --> Active : SetFontSize(raw) [if raw > 0 clamp >= 4, rebuild fontCache, wipe rowCache, forceFull=TRUE, onResize iff fit]
    Active --> Active : SetFontFamily(str) [if non-empty, rebuild fontCache, wipe rowCache, forceFull=TRUE, onResize iff fit]
    Active --> Active : FlushRender [restore rowCacheValid, clear forceFull]
    Active --> Disposed : Dispose
    Disposed --> Disposed : Any setter [no-op, state unchanged]
```

Additional G4 invariants verified in `models/ViewportDisplay.tla`:
- `FontSizesBounded`: `baseFont >= MinFontSize`, `minFont >= MinFontSize`, and effective mirror font floor `Min(minFont, baseFont) <= baseFont`.
- `ThemeColorsSynced`: renderer theme, `root.style.background`, and WASM `engine.setDefaultColors` stay synchronized (`themeSynced = TRUE`).
- `FontCacheConsistent`: the 4-entry CSS font cache matches `(fontSize, fontFamily)` (`fontCacheValid = TRUE`).
- `NonLayoutSettersNeverResize`: `SetTheme`, `SetMinFontSize`, and `SetBoldIsBright` never emit `onResize` (`lastResizeSource \notin {"theme", "minFont", "boldIsBright"}`).
- `DisposedNeverMutates`: after `Dispose`, calling any runtime setter leaves all viewer state unchanged (`postDisposeMutation = FALSE`).
- Existing `MirrorNeverEmitsResize`, `WipedCacheRequiresFullFrame`, `ScrollOffsetInRange`, and `ExpandedNeverReconnects` hold across all new runtime setters (scrollback length and offset are never dropped by appearance/font updates).
