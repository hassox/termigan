# State chart: Wave 1 scrollback ring buffer and wrap pad (Gateway G2)

This state chart extends Gateway G2 (`models/TerminalScreen.tla`) for `T12` (fixed-capacity ring-buffer scrollback with monotonic eviction tracking) and the wide-character trailing wrap-pad invariant.

## Ring buffer lifecycle (`core/Scrollback.roc`)

```mermaid
stateDiagram-v2
    [*] --> Empty : "init(cap) -> buf=[], head=0, len=0, evicted=0"
    Empty --> Disabled : "cap = 0"
    Disabled --> Disabled : "push/clear -> unchanged (len=0, head=0, evicted unchanged)"
    Empty --> Growing : "push(row) [cap > 0, len + 1 < cap] -> append, head=0"
    Empty --> Full : "push(row) [cap = 1] -> append, head=0, len=1"
    Growing --> Growing : "push(row) [len + 1 < cap] -> append, head=0"
    Growing --> Full : "push(row) [len + 1 = cap] -> append, head=0, len=cap"
    Full --> Full : "push(row) -> set(head, row), head=(head+1)%cap, evicted+=1"
    Growing --> Empty : "clear -> buf=[], head=0, len=0, evicted+=old_len"
    Full --> Empty : "clear -> buf=[], head=0, len=0, evicted+=cap"
    Growing --> Growing : "from_list [rows.len < cap] -> head=0, len=rows.len"
    Growing --> Full : "from_list [rows.len >= cap] -> head=0, len=cap, evicted+=dropped"
    Full --> Growing : "from_list [rows.len < cap] -> head=0, len=rows.len"
    Full --> Full : "from_list [rows.len >= cap] -> head=0, len=cap, evicted+=dropped"
```

## Wide-character wrap pad states (`Row.WrapPad`)

```mermaid
stateDiagram-v2
    [*] --> UnwrappedNoPad : "Row.blank / blank_with_bg (wrapped=False, wrap_pad=NoPad)"
    UnwrappedNoPad --> WrappedNoPad : "normal auto-wrap or reflow at col=cols"
    UnwrappedNoPad --> WrappedWidePad : "width-2 glyph wraps at col=cols-1 (cols >= 2)"
    WrappedWidePad --> WrappedNoPad : "print_cp / ECH / EL 1 touches col=cols-1"
    WrappedWidePad --> UnwrappedNoPad : "ICH / DCH / EL 0 / EL 2 / resize reflow"
    WrappedNoPad --> UnwrappedNoPad : "ICH / DCH / EL 0 / EL 2 / resize reflow"
```

## Transition summary added to `models/TerminalScreen.tla`

| Action | Screen / Guard | `scrollbackLen'` | `scrollbackHead'` | `evictedCount'` |
|---|---|---|---|---|
| `Init` | Any | `0` | `0` | `0` |
| `PrintChar` (wrap at `scrollBottom`) | Normal, full-height, `MaxScrollback > 0` | `Min(len + 1, MaxScrollback)` | `(head + dropped) % MaxScrollback` | `evicted + dropped` |
| `PrintWideChar` (wrap at `cols - 1`) | `cols >= 2`, sets `hasWidePad'` | same as `PrintChar` when at `scrollBottom` | same | same |
| `LineFeed` (at `scrollBottom`) | Normal, full-height, `MaxScrollback > 0` | `Min(len + 1, MaxScrollback)` | `(head + dropped) % MaxScrollback` | `evicted + dropped` |
| `ScrollUp` (`CSI S`) | Normal, full-height, `MaxScrollback > 0` | `Min(len + k, MaxScrollback)` | `(head + dropped) % MaxScrollback` | `evicted + dropped` |
| `DeleteLine` (`CSI M`) | Any | unchanged | unchanged | unchanged |
| `ClearScrollback` (`CSI 3 J`) | Normal | `0` | `0` | `evicted + len` |
| `ClearScrollback` (`CSI 3 J`) | Alt | unchanged | unchanged | unchanged |
| `Resize` | Normal, `nr < rows`, `MaxScrollback > 0` | `Min(len + (rows - nr), MaxScrollback)` | `0` | `evicted + dropped` |
| `Resize` | Normal, `nr >= rows` | unchanged | `0` | unchanged |
| `Resize` | Alt | unchanged | unchanged | unchanged |
| `EnterAltScreen` / `ExitAltScreen` | Alt transition | preserved | preserved | preserved |
| `Reset` (`ESC c` / `Terminal.reset`) | Any | `0` | `0` | `0` |

## New invariants checked in `TerminalScreen.tla`

- `RingHeadValid`: when `scrollbackLen < MaxScrollback`, `scrollbackHead = 0`; when `MaxScrollback > 0`, `0 <= scrollbackHead < MaxScrollback`; when `MaxScrollback = 0`, `scrollbackHead = 0`.
- `EvictedMonotonic`: `~evictedRegressed` across every non-`Reset` transition, including full-ring wraparound, `CSI 3 J` clear, and normal-screen resize reflow.
- `AltPreservesNormal`: extended so `activeScreen = "Alt"` preserves `scrollbackLen`, `scrollbackHead`, and `evictedCount`.
- `ClearOnAltNeverMutatesScrollback`: `CSI 3 J` while `activeScreen = "Alt"` never changes `scrollbackLen`, `scrollbackHead`, or `evictedCount`.
- `WidePadRequiresMinWidth`: `hasWidePad => cols >= 2`.
