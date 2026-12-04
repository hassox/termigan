# State chart: Wave 2 OSC 8, OSC 52, and OSC 133 protocols (Gateways G2 and G3)

This state chart specifies the bounded state machines added to Gateway G2 (`core/Hyperlinks.roc`, `core/PromptMarks.roc`, `core/Terminal.roc`) and exposed across Gateway G3 (`term_get_hyperlink`, `term_take_osc52`, `term_get_prompt_marks`, `term_take_prompt_marks`) for tasks `T21` and `T22`.

## OSC 8 hyperlink lifecycle (`core/Hyperlinks.roc`)

```mermaid
stateDiagram-v2
    [*] --> Inactive : "init / reset / RIS (active_link_id=0, bit4096=0)"
    Inactive --> Active : "OSC 8 ; params ; valid_uri (len <= 2048, no ctrl) -> reuse or insert (GC/evict if 256)"
    Inactive --> Inactive : "OSC 8 ; params ; empty_or_invalid"
    Active --> Active : "print_cp -> merge/insert span [col, col+w) with bit4096=1"
    Active --> Active : "SGR reset (CSI 0 m) -> re-apply bit4096=1"
    Active --> Active : "OSC 8 ; params ; valid_uri -> switch active_link_id, keep bit4096=1"
    Active --> Inactive : "OSC 8 ; params ; empty (8;;)"
    Active --> Inactive : "OSC 8 ; params ; invalid_or_oversize_uri"
    Active --> Inactive : "enter_alt_screen / exit_alt_screen (clear alt_spans, GC)"
    Active --> Inactive : "reset / RIS (clear entries and spans)"
```

### OSC 8 table GC and span pruning transitions

| Action | Screen / Guard | `entries` (`<= 256`) | `normal_spans` (`<= 4096`) | `alt_spans` (`<= 2048`) |
|---|---|---|---|---|
| `open_link` (existing pair) | Any | unchanged (returns existing `id`) | unchanged | unchanged |
| `open_link` (new pair, `< 256`) | Any | append `{ id, param_id, uri }` | unchanged | unchanged |
| `open_link` (new pair, `== 256`) | Any | GC unreferenced; if still `256`, drop oldest `id` and append | drop spans matching evicted `id` | drop spans matching evicted `id` |
| `print_cp` (`active_link_id != 0`) | Normal / Alt | unchanged | insert/merge `[col, col+w)`, drop oldest if `> 4096` | insert/merge `[col, col+w)`, drop oldest if `> 2048` |
| `print_cp` (`active_link_id == 0`) | Normal / Alt | unchanged | trim/split `[col, col+w)` (no-op if empty) | trim/split `[col, col+w)` (no-op if empty) |
| Full-height evicting scroll-up | Normal, `evicted'` grows | GC unreferenced | drop `abs_row < evicted'` | unchanged |
| Non-evicting scroll-up / down | Any | unchanged | shift rows in `[grid_base+top, grid_base+bottom]` | shift rows in `[top, bottom]` |
| `CSI 2 J` (`EraseDisplay All`) | Normal | GC unreferenced | drop `abs_row >= evicted + sb_len` | unchanged |
| `CSI 2 J` (`EraseDisplay All`) | Alt | GC unreferenced | unchanged | clear to `[]` |
| `CSI 3 J` (`ClearScrollback`) | Normal | GC unreferenced | drop `abs_row < evicted'` | unchanged |
| `CSI 3 J` (`ClearScrollback`) | Alt | unchanged | unchanged | unchanged |
| `enter_alt_screen` / `exit_alt_screen` | Transition | GC unreferenced | unchanged (or pruned on reflow) | clear to `[]` |
| `resize` | Normal | GC unreferenced | drop `abs_row < evicted'` | unchanged |
| `resize` | Alt | GC unreferenced | unchanged | clip to `(rows, cols)` |
| `reset` / `RIS` (`ESC c`) | Any | clear to `[]` | clear to `[]` | clear to `[]` |

## OSC 52 write-only clipboard queue (`core/Hyperlinks.roc`)

```mermaid
stateDiagram-v2
    [*] --> Empty : "init / reset / RIS (len=0)"
    Empty --> Empty : "OSC 52 ; sel ; ? -> ignore (no read, no reply)"
    Empty --> Empty : "OSC 52 invalid b64 / invalid UTF-8 / > 4096 B / bad sel -> ignore"
    Empty --> Queued : "OSC 52 valid write -> append (len=1)"
    Queued --> Queued : "OSC 52 valid write [len < 16] -> append"
    Queued --> Full : "OSC 52 valid write [len + 1 = 16] -> append (len=16)"
    Full --> Full : "OSC 52 valid write -> drop oldest, append (len=16)"
    Queued --> Queued : "OSC 52 ; sel ; ? or invalid -> ignore"
    Full --> Full : "OSC 52 ; sel ; ? or invalid -> ignore"
    Queued --> Empty : "term_take_osc52 / reset / RIS"
    Full --> Empty : "term_take_osc52 / reset / RIS"
```

## OSC 133 shell integration prompt markers (`core/PromptMarks.roc`)

```mermaid
stateDiagram-v2
    [*] --> Empty : "init / reset / RIS (retained=0, pending=0)"
    Empty --> Recording : "Normal screen OSC 133 ; A|B|C|D [; exit] -> append to retained & pending"
    Empty --> Empty : "Alt screen or unknown kind -> ignore"
    Recording --> Recording : "OSC 133 valid -> append bounded at 1024 (drop oldest)"
    Recording --> Recording : "term_get_prompt_marks -> read retained (non-destructive)"
    Recording --> Recording : "term_take_prompt_marks -> drain pending, keep retained"
    Recording --> Recording : "evicted grows -> prune mark.row < evicted from retained & pending"
    Recording --> Empty : "all marks pruned or reset / RIS"
```

## Scratch TLA+ verification summary (`everystate 0.4.6`)

To avoid multiplying independent subsystem variables while checking deeper bounds, three scratch TLA+ models were checked exhaustively with `everystate 0.4.6` before implementation (no repo `.tla` files modified by Track 4):

| Scratch model | Constants | Generated states | Distinct states | Max depth | Checked invariants | Result |
|---|---|---:|---:|---:|---|---|
| `Wave2Osc8.tla` | `MaxLinks=2, MaxLinkId=3, MaxSpans=2, MaxUriLen=2, MaxIdLen=1, MaxScrollback=1, Rows=2, MaxEvicted=2` | 332,218 | 17,028 | 16 | `TypeOK`, `LinkTableBounded`, `UrlAndIdBounded`, `ActiveLinkStyleSynced`, `ActiveLinkValid`, `NoDanglingSpanLinks`, `SpansBounded`, `NormalSpansNotEvicted` | Pass (0 errors) |
| `Wave2Osc52.tla` | `MaxQueue=4, MaxPayload=3, MaxSelection=2` | 57,289 | 682 | 6 | `TypeOK`, `WriteOnlyNeverReads`, `QueueBounded`, `PayloadsBounded` | Pass (0 errors) |
| `Wave2Osc133.tla` | `MaxMarks=3, MaxScrollback=2, Rows=2, MaxEvicted=2` | 14,725 | 2,160 | 9 | `TypeOK`, `MarksBounded`, `MarksPrunedBelowEvicted`, `PendingSubsetOfRetained`, `AltScreenNeverRecordsMarks`, `EvictedNeverRegresses` | Pass (0 errors) |
