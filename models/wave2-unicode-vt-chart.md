# State chart: Wave 2 Unicode graphemes, tab stops, reverse video, and DECSTR (Gateway G2)

This state chart extends Gateway G2 (`models/TerminalScreen.tla`) for `T16` (bounded grapheme cluster attachment) and `T23` (configurable tab stops, `DECSCNM` reverse video, and `DECSTR` soft reset).

## Grapheme store lifecycle (`core/Graphemes.roc`)

```mermaid
stateDiagram-v2
    [*] --> Empty : "Graphemes.empty (len = 0)"
    Empty --> Active : "attach(id=0) -> id=1, len=1"
    Active --> Active : "attach(id=0) [len + 1 < 4096] -> id=len+1"
    Active --> Active : "attach(id>0) [cluster.len < 16] -> append in place"
    Active --> Active : "attach(id>0) [cluster.len = 16] -> ignore extra cp"
    Active --> Full : "attach(id=0) [len + 1 = 4096] -> id=4096"
    Full --> Full : "attach(id=0) -> id=0 (stop allocating, keep existing)"
    Full --> Full : "attach(id>0) [cluster.len < 16] -> append in place"
    Full --> Full : "attach(id>0) [cluster.len = 16] -> ignore extra cp"
    Active --> Active : "DECSTR (CSI ! p) -> preserved (grid/scrollback live)"
    Full --> Full : "DECSTR (CSI ! p) -> preserved"
    Active --> Empty : "Terminal.reset / RIS (ESC c)"
    Full --> Empty : "Terminal.reset / RIS (ESC c)"
```

## Print dispatch with grapheme attachment (`Terminal.print_cp`)

```mermaid
stateDiagram-v2
    [*] --> Classify : "receive decoded cp"
    Classify --> AttachOrDrop : "width(cp) == 0"
    Classify --> CheckSkinTone : "0x1f3fb <= cp <= 0x1f3ff"
    Classify --> CheckZwj : "other printable cp"
    AttachOrDrop --> AttachPrev : "prev lead cell exists on row"
    AttachOrDrop --> Drop : "col == 0 and !pending_wrap"
    CheckSkinTone --> AttachPrev : "prev lead cell exists and prev.cp >= 0x2600"
    CheckSkinTone --> PrintBase : "no prev cell or prev.cp < 0x2600"
    CheckZwj --> AttachPrev : "cp > 0x20 and prev cluster ends in 0x200d"
    CheckZwj --> PrintBase : "otherwise"
    AttachPrev --> [*] : "keep cursor, pending_wrap, width, last_cp; mark row dirty"
    PrintBase --> [*] : "wrap if needed, clear_wide_overlap, write width 1 or 2, update cursor & last_cp"
    Drop --> [*] : "unchanged"
```

## Reverse video (`DECSCNM`) and soft reset (`DECSTR`)

```mermaid
stateDiagram-v2
    [*] --> NormalVideo : "init / reset / RIS"
    NormalVideo --> ReversedVideo : "CSI ? 5 h -> full_dirty = True"
    ReversedVideo --> NormalVideo : "CSI ? 5 l -> full_dirty = True"
    ReversedVideo --> NormalVideo : "CSI ! p (DECSTR) -> full_dirty = True"
    ReversedVideo --> NormalVideo : "Terminal.reset / RIS"
```

## Tab stop operations (`HTS`, `TBC`, `HT`, `CHT`, `CBT`)

| Sequence | Action | Cursor effect | `tab_stops` length |
|---|---|---|---|
| `ESC H` (`HTS`) | Set stop at `cursor.col` | unchanged | `cols` |
| `CSI g` / `CSI 0 g` (`TBC`) | Clear stop at `cursor.col` | unchanged | `cols` |
| `CSI 3 g` (`TBC`) | Clear all stops | unchanged | `cols` |
| `0x09` (`HT`) / `CSI Ps I` (`CHT`) | Advance `Ps` (default 1) stops | `col` moved right, clamped to `cols - 1`, `pending_wrap = False` | `cols` |
| `CSI Ps Z` (`CBT`) | Retreat `Ps` (default 1) stops | `col` moved left, clamped to `0`, `pending_wrap = False` | `cols` |
| `Terminal.resize` | Truncate or extend with `col % 8 == 0` | clamped to new bounds | `next_cols` |
| `CSI ! p` (`DECSTR`) | Restore default `col % 8 == 0` stops | `pending_wrap = False`, `(row, col)` preserved | `cols` |

## Transitions and invariants added to `models/TerminalScreen.tla`

- **Variables:** `graphemeCount \in 0..MaxGraphemes`, `tabStopsLen \in 1..MaxCols`, `reverseVideo \in BOOLEAN`, `decstrViolated \in BOOLEAN`.
- **Actions:** `AttachGrapheme`, `TabForward`, `TabBackward`, `ToggleTabStop`, `ToggleReverseVideo`, `SoftReset`.
- **Invariants:**
  - `GraphemesBounded`: `0 <= graphemeCount <= MaxGraphemes`.
  - `TabStopsMatchCols`: `tabStopsLen = cols`.
  - `SoftResetPreservesScreenAndScrollback`: `~decstrViolated` (soft reset never alters `activeScreen`, `scrollbackLen`, `scrollbackHead`, `evictedCount`, `graphemeCount`, `curRow`, or `curCol`, while resetting `scrollTop`, `scrollBottom`, `pendingWrap`, `reverseVideo`, and `tabStopsLen`).
