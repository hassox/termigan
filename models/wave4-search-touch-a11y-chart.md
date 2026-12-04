# Wave 4 state charts (`T26`, `T28`, `T30`)

## Scrollback search & highlights (`T26`, Gateways G2 and G4)

```mermaid
stateDiagram-v2
    [*] --> Clear : highlights = [], activeIndex = -1
    Clear --> Active : setSearchHighlights(matches, activeIndex) [matches.length > 0] -> repaint
    Active --> Active : setSearchHighlights(matches, activeIndex) -> repaint (clamped <= 4096)
    Active --> Clear : clearSearchHighlights() / setSearchHighlights([]) / reset() -> repaint
    Active --> Disposed : dispose() -> clear highlights
    Clear --> Disposed : dispose()
```

Invariants:
- `findText` is pure/read-only over `Terminal` state and leaves `liveBytes() == 0` after `dispose()`.
- Returned matches satisfy `count <= min(maxMatches, 4096)`, `startRow <= endRow`, and `(startRow == endRow) => (startCol <= endCol)`.
- Monotonic normal-screen row anchors (`evictedTotal + absRow`) stay stable under scrollback eviction.

## Touch gestures & drag-edge auto-scroll (`T28`, Gateways G4 and G5)

```mermaid
stateDiagram-v2
    [*] --> TouchIdle
    TouchIdle --> TouchTracking : touchstart [1 touch]
    TouchTracking --> TouchScrolling : touchmove [|accumY| >= cellHeight] -> handleWheel
    TouchTracking --> TouchMoved : touchmove [travel >= 8px]
    TouchTracking --> TouchIdle : touchend -> textarea.focus()
    TouchScrolling --> TouchScrolling : touchmove -> handleWheel
    TouchScrolling --> TouchIdle : touchend / touchcancel / multi-touch
    TouchMoved --> TouchIdle : touchend / touchcancel / multi-touch
```

```mermaid
stateDiagram-v2
    [*] --> AutoIdle : timer = 0
    AutoIdle --> AutoScrolling : mousemove [selecting, normal, y < top or y > bottom] -> start 50ms timer (1..4 lines/tick)
    AutoScrolling --> AutoScrolling : tick [scrollLines, extend selection, emit events]
    AutoScrolling --> AutoIdle : mousemove [top <= y <= bottom] / mouseup / blur / clearSelection / reset / altScreen / dispose -> clearInterval
```

## Screen-reader live region (`T30`)

```mermaid
stateDiagram-v2
    [*] --> Disabled : node = null, timer = 0
    Disabled --> Enabled : setScreenReaderMode(true) -> mount visually-hidden role=region aria-live=polite
    Enabled --> Enabled : flushRender -> enqueue changed dirty row text (<= 64 lines), flush every 100ms (<= 4096 chars)
    Enabled --> Disabled : setScreenReaderMode(false) / dispose() -> clearTimeout, remove node, drop buffers
```
