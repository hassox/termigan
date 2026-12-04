# Wave 3 host APIs state charts (`T25`)

## Programmatic scroll & `onScroll` (Gateway G4)

```mermaid
stateDiagram-v2
    [*] --> Bottom : scrollOffset = 0, scrollbackLen = 0
    Bottom --> Scrolled : scrollLines(-n) / scrollPages(-p) / scrollToTop / scrollToOffset(k > 0) [normal, scrollbackLen > 0] -> emit onScroll
    Scrolled --> Scrolled : scrollLines / scrollPages / scrollToOffset [clamped in 1..scrollbackLen, changed] -> emit onScroll
    Scrolled --> Bottom : scrollLines(+n) / scrollToOffset(0) / scrollToBottom / reset / paste / key input -> emit onScroll
    Bottom --> Bottom : AppendScrollback [normal, scrollbackLen changed] -> emit onScroll
    Scrolled --> Scrolled : AppendScrollback [normal, offset pinned +delta] -> emit onScroll
    Scrolled --> Scrolled : altScreen == true -> programmatic scroll is no-op
    Bottom --> Disposed : dispose() -> all scroll methods are no-op
    Scrolled --> Disposed : dispose() -> all scroll methods are no-op
```

Invariants:
- `0 <= scrollOffset <= scrollbackLen` (`ScrollOffsetInRange`)
- Programmatic scroll methods never mutate `scrollOffset` when `disposed` or `activeScreen == "alt"` (`DisposedNeverMutates`, `AltScreenBlocksNormalScroll`).
- `onScroll` fires only when `(scrollOffset, scrollbackLen)` differs from the last emitted pair.
- `refit()` never emits `onResize` in `"mirror"` mode (`MirrorNeverEmitsResize`).

## Selection & programmatic `paste(text)` (Gateway G5)

```mermaid
stateDiagram-v2
    [*] --> Empty : hasSelection = false
    Empty --> Active : drag / dblclick / tripleclick / selectAll() -> emit onSelectionChange(true)
    Active --> Active : drag / dblclick / tripleclick / selectAll() / eviction shift [bounds changed] -> emit onSelectionChange(true)
    Active --> Empty : clearSelection() / click without drag / copy / typing / paste(text) / resize / reset / alt-screen / full eviction -> emit onSelectionChange(false)
    Empty --> Empty : paste(text) [any focusState] -> encodePaste (sanitized if bracketed) -> emit input
```

Invariants:
- `paste(text)` works regardless of `focusState` and satisfies `PasteMatchesBracketedMode`, `BracketedPasteSanitized`, and `RawPastePreservesBytes`.
- `paste(text)` clears any active selection before emitting `"input"`.
- `onSelectionChange` never emits duplicate events for identical normalized bounds or repeated `false` clears.
