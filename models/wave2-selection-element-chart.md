# Wave 2 selection stability, clipboard paste, and custom element state charts

This document records the state charts, invariants, and scratch `everystate` verification counts for Wave 2 Track 1 (`T14` selection eviction stability, wide-character double-click, logical triple-click, and clipboard API paste in `web/termigan.js`, and `T29` `<termigan-viewer>` attribute lifecycle and `observedAttributes`).

## T14: Selection eviction and screen-buffer reconciliation

```mermaid
stateDiagram-v2
    [*] --> BaselineUnset : init (lastEvictedCount = null, selection = null)
    BaselineUnset --> NormalTracking : normal flush [lastEvictedCount = frame.evictedCount]
    BaselineUnset --> AltScreen : alt flush [clear selection, lastEvictedCount = null]
    NormalTracking --> AltScreen : alt flush [prevAltScreen != altScreen -> clear selection, selecting = false, lastEvictedCount = null]
    AltScreen --> NormalTracking : normal flush [prevAltScreen != altScreen -> clear selection, selecting = false, lastEvictedCount = frame.evictedCount]
    AltScreen --> AltScreen : alt flush [no eviction shift]
    NormalTracking --> NormalTracking : normal flush [prevScrollbackLen - frame.scrollbackLen > delta -> clear selection (RIS)]
    NormalTracking --> NormalTracking : normal flush [delta > 0, max(sRow', eRow') < 0 -> clear selection, selecting = false]
    NormalTracking --> NormalTracking : normal flush [delta > 0, min < 0 <= max -> clamp evicted endpoint to (0, 0), normalize if !selecting]
    NormalTracking --> NormalTracking : normal flush [delta > 0, min >= 0 -> shift both rows by -delta, normalize if !selecting]
    NormalTracking --> NormalTracking : reset() [clear selection, clear visibleRows, lastEvictedCount = 0]
    AltScreen --> NormalTracking : reset() [clear selection, clear visibleRows, lastEvictedCount = 0]
    NormalTracking --> BaselineUnset : gridChanged resize [clear selection, clear visibleRows, lastEvictedCount = null]
    AltScreen --> BaselineUnset : gridChanged resize [clear selection, clear visibleRows, lastEvictedCount = null]
```

Notes:
- Reconciliation runs on `probeFrame` in `flushRender()` before any `syncOutput` (`DEC ?2026h`) early return so each advance of `frame.evictedCount` applies once and `altScreen` transitions are not masked by deferred frames.
- Unsigned 32-bit modular delta uses `const evictedDelta = (frame.evictedCount - lastEvictedCount) >>> 0`.
- When updating `renderer.setSelection(...)`, pass `selection` only when `hasActiveSelection()` is `true`; pass `null` for an undragged click anchor.
- When reconciliation changes selection during a painted `flushRender()`, force row repaint (`needFull || frame.scrollOffset > 0 || selectionChanged`).

## T14: Wide-character grid-column double-click (`selectWordAt`)

```mermaid
stateDiagram-v2
    [*] --> LookupRow : double-click (visRow, absRow, col)
    LookupRow --> FallbackSingle : visibleRows[visRow] absent [col..col]
    LookupRow --> ResolveAnchor : row present [clamp col to 0..rowCols-1]
    ResolveAnchor --> ResolveAnchor : cell.width == 0 and anchor > 0 [anchor -= 1]
    ResolveAnchor --> ExpandWord : cell.width > 0 and isWordCp(cell.cp)
    ResolveAnchor --> SelectGlyph : whitespace, punctuation, symbol, or width == 0
    ExpandWord --> ExpandWord : step left via leadColAt(start - 1) while isWordCp
    ExpandWord --> ExpandWord : step right across continuations and word cells via cellSpanEnd
    ExpandWord --> CommitSelection : start..end (includes width == 2 continuation cell)
    SelectGlyph --> CommitSelection : anchor..cellSpanEnd(anchor)
    FallbackSingle --> CommitSelection
```

## T14: Logical soft-wrapped line triple-click (`selectLogicalLineAt`)

```mermaid
stateDiagram-v2
    [*] --> ClampRow : triple-click (visRow) [startVis = endVis = clamp(visRow, 0, currentRows - 1)]
    ClampRow --> WalkBackward
    WalkBackward --> WalkBackward : startVis > 0 and visibleRows[startVis - 1].wrapped == true [startVis -= 1]
    WalkBackward --> WalkForward : startVis == 0 or prevRow missing or !prevRow.wrapped
    WalkForward --> WalkForward : endVis + 1 < currentRows and visibleRows[endVis].wrapped == true [endVis += 1]
    WalkForward --> CommitSelection : absRow(startVis):0 .. absRow(endVis):(currentCols - 1)
```

## T14: Async clipboard API paste (`pasteFromClipboardApi`)

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> AwaitingClipboard : paste_clipboard shortcut [navigator.clipboard.readText()]
    AwaitingClipboard --> Idle : rejected [no state change, no emit]
    AwaitingClipboard --> Idle : resolved empty or disposed == true [no state change, no emit]
    AwaitingClipboard --> EmitPaste : resolved non-empty and !disposed [clearSelection(), scrollToBottom() if scrollOffset > 0]
    EmitPaste --> Idle : encodePaste(text) -> emit("input", bytes) if non-empty
```

## T29: `<termigan-viewer>` attribute lifecycle and `observedAttributes`

```mermaid
stateDiagram-v2
    [*] --> Disconnected
    Disconnected --> Connecting : connectedCallback() [gen++, snapshot initial attrs, createTermiganViewer]
    Connecting --> Connecting : attributeChangedCallback [viewer is null -> no-op; reconciled on resolve]
    Connecting --> Disconnected : disconnectedCallback() [_disconnected = true, _readyPromise = null]
    Connecting --> Ready : createTermiganViewer resolves [still connected & same gen -> sync changed attrs, size-mode, expanded]
    Connecting --> StaleDisposed : createTermiganViewer resolves [disconnected or gen mismatch -> v.dispose(), resolve null]
    Ready --> Ready : attributeChangedCallback(name, old, next) [old != next -> dispatch setter; ignore invalid size-mode]
    Ready --> Disconnected : disconnectedCallback() [viewer.dispose(), viewer = null, _readyPromise = null]
```

## Scratch `everystate` verification summary

Verified with `everystate 0.4.6` (Rust BFS model checker) using scratch models outside `models/*.tla`:

1. **`Wave2SelectionEviction.tla`** (`ScrollbackCap = 2`, `Rows = 2`, `Cols = 2`, `Mod = 6`, covering forward/backward selection, active drag vs idle selection, undragged click anchor, modular eviction wrap-around, `CSI 3 J`, `ToggleAlt`, `ToggleSync`, `Ris`, `ViewerReset`, `ViewerResize`, `StartPaste`/`ResolvePasteNonEmpty`/`ResolvePasteEmpty`, and `Dispose`):
   - **Result:** PASS (0 errors)
   - **States generated:** `8,751,883`
   - **Distinct states:** `1,498,214`
   - **Queue remaining:** `0`
   - **Search depth:** `24`
   - **Elapsed:** `04s`
   - **Invariants verified:** `TypeOK`, `SelectionNeverNegative`, `SelectionInViewerBounds`, `NormalizedAfterIdleShift`, `NoSelectingWithoutSelection`, `RendererMatchesActiveSelection`, `SelectionTracksOracleWhenFlushed`, `PasteNeverEmitsWhenDisposed`, `PasteClearsSelectionAndScroll`, `ScrollOffsetBounded`.
2. **`Wave2LogicalAndWide.tla`** (`Rows = 4`, `Cols = 5`, exhaustive over all `2^4 = 16` `wrapped` patterns × 4 clicked rows × all valid 5-cell rows of narrow/wide word, non-word, and continuation cells × 5 clicked columns):
   - **Result:** PASS (0 errors)
   - **States generated:** `76,800`
   - **Distinct states:** `38,400`
   - **Queue remaining:** `0`
   - **Search depth:** `1`
   - **Elapsed:** `01s`
   - **Invariants verified:** `LogicalBoundsValid`, `LogicalContiguousInside`, `LogicalMaximal`, `LogicalIdempotent`, `WideBoundsValid`, `NeverStartsOnContinuation`, `NeverSplitsTrailingWide`, `LeadAndContinuationIdentical`, `WordRunExact`.
