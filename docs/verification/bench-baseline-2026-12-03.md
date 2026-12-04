# WASM benchmark and VT conformance baseline (2026-12-03)

Pre-optimization baseline captured on `wave-0` (`baf61bc`) before `T10`–`T13` land.

## Environment

- **Base commit:** `baf61bc` (`wave-0`)
- **Kernel / OS:** `Linux 7.3.6-29-omarchy aarch64`
- **CPU:** 20 cores (`Cortex-X925` / `Cortex-A725`, `aarch64`)
- **Node.js:** `v26.13.1`
- **Build:** `make build` -> `dist/termigan.wasm` (`114,581` bytes, 0 errors, 0 warnings, 3.6 s)

## Benchmark summary (`tests/bench-wasm.mjs`)

Run commands:

```bash
node tests/bench-wasm.mjs
node tests/bench-wasm.mjs --json
```

### Table run output

```text
Termigan WASM Benchmark (arm64 linux, Node v26.13.1, wasm 114581 B)
Benchmark                            | Elapsed  | Rate / Detail                                                      | Peak WASM Mem
-------------------------------------+----------+--------------------------------------------------------------------+--------------
Plain ASCII 2 MiB (80x24, cap=1000)  | 357.1 ms | 5.60 MB/s                                                          | 9.56 MiB
SGR colored 2 MiB (80x24, cap=1000)  | 283.6 ms | 7.05 MB/s                                                          | 9.56 MiB
Scrollback empty (2000 lines)        | 25.0 ms  | 12.5 us/line                                                       | 10.81 MiB
Scrollback prefill (10024 lines)     | 197.6 ms | 10000 rows live=12.84 MiB                                          | 21.38 MiB
Scrollback evict @10000 (2000 lines) | 63.8 ms  | 31.9 us/line (2.55x)                                               | 21.69 MiB
Resize reflow (2000 x 110c lines)    | 227.4 ms | 80x24->40x24: 153.0ms, 40x24->120x36: 4.7ms, 120x36->80x24: 69.6ms | 19.56 MiB
Render dirty 1-row 80x24 (500x)      | 5.5 ms   | 11.0 us/op (wasm 5.7 + decode 5.3)                                 | 8.31 MiB
Render full 200x60 (100x)            | 102.7 ms | 1026.8 us/op (wasm 615.3 + decode 411.5)                           | 9.06 MiB
Max peak WASM linear memory: 21.69 MiB (22740992 B)
Post-dispose liveBytes() === 0: PASS
Total wall time: 1374.3 ms
```

### Structured JSON run output

Captured immediately after the table run (`2026-12-04T04:03:20.270Z`, total wall time `1339.289 ms`):

| Benchmark | Workload | Elapsed (ms) | Rate / per-op | Live before dispose (B) | Peak WASM linear memory (B) | Live after dispose (B) |
|---|---|---:|---|---:|---:|---:|
| `plain_ascii_throughput` | `2,097,152` B (`80x24`, `cap=1000`, 4 KiB chunks) | 357.181 | `5.599 MB/s` | 1,369,504 | 10,027,008 | 0 |
| `sgr_colored_throughput` | `2,097,216` B (`80x24`, `cap=1000`, 4 KiB chunks) | 280.989 | `7.118 MB/s` | 1,369,504 | 10,027,008 | 0 |
| `scrollback_10k_eviction` (empty) | `2,000` lines (`160,000` B, empty scrollback) | 24.659 | `12.33 us/line` (`6.188 MB/s`) | 2,672,672 | 11,337,728 | 0 |
| `scrollback_10k_eviction` (prefill) | `10,024` lines (`10,000` rows stored, uncapped) | 194.477 | `10,000` rows stored | 13,468,448 | 22,413,312 | — |
| `scrollback_10k_eviction` (evict) | `2,000` lines (`160,000` B, at `10,000` rows, uncapped) | 61.334 | `30.667 us/line` (`2.488 MB/s`, `2.49x`) | 13,473,504 | 22,740,992 | 0 |
| `resize_reflow_latency` | `2,000` lines x `110` body chars (`3,977` initial scrollback rows) | 226.960 | `80x24->40x24`: `152.742 ms` (`5,977` sb), `40x24->120x36`: `4.682 ms` (`1,965` sb), `120x36->80x24`: `69.537 ms` (`3,977` sb) | 5,313,648 | 20,512,768 | 0 |
| `frame_render_and_decode` (dirty 1-row) | `500` iters, `80x24`, `1,321` B frame (`1` dirty row) | 4.468 | `8.936 us/op` (`wasm 5.598` + `decode 3.339`) | — | 8,716,288 | 0 |
| `frame_render_and_decode` (full `200x60`) | `100` iters, `200x60`, `192,336` B frame (`60` dirty rows) | 93.213 | `932.13 us/op` (`wasm 624.36` + `decode 307.77`) | 598,016 | 9,502,720 | 0 |

### Baseline observations for `T10`–`T13`

- **Scrollback eviction (`T10`, `T12`):** Writing 2,000 lines when 10,000 scrollback rows are full costs `30.7`–`31.9 us/line` (`2.49 MB/s`), compared to `12.3`–`12.5 us/line` (`6.19 MB/s`) into empty scrollback — a `2.49x`–`2.55x` slowdown.
- **Allocator scan on reflow (`T10`):** Narrowing `80x24 -> 40x24` takes `152.7`–`153.0 ms` (expanding 3,977 rows to 5,977 rows), and `120x36 -> 80x24` takes `69.5`–`69.6 ms`, while widening `40x24 -> 120x36` (shrinking row count from 5,977 to 1,965) takes `4.7 ms`.
- **Parser & dispatch throughput (`T11`):** Plain ASCII runs at `5.60 MB/s` (`26,214` line feeds in 2 MiB); SGR-colored output runs at `7.05`–`7.12 MB/s` (fewer cell writes and line scrolls per byte).
- **Frame encoding and decoding (`T13`):** Full `200x60` (`12,000` cells, `192,336` B) spends `615.3`–`624.4 us/op` in WASM encoding/copying and `307.8`–`411.5 us/op` in JS `decodeFrame` allocating per-cell objects.
- **Memory & cleanup:** A single `80x24` pane with 10,000 full scrollback rows holds `13,468,448` B (`12.84 MiB`) live allocated bytes inside `22,413,312` B (`21.38 MiB`) WASM linear memory (`22,740,992` B / `21.69 MiB` peak during eviction). Every benchmark asserts `liveBytes() === 0` after `dispose()`.

## VT conformance regression suite (`tests/conformance-vt.test.mjs`)

Run command:

```bash
node tests/conformance-vt.test.mjs
```

Result: **`37/37` cases passed across `17` groups** (every case disposes its engine and asserts `liveBytes() === 0`).

| Group | Cases | Coverage |
|---|---:|---|
| `cursor` | 5 | `CUP`/`HVP` defaults, zero-as-one, clamping, `CUU`/`CUD`/`CUF`/`CUB` screen and scroll-margin stops, `CNL`/`CPL`/`CHA`/`HPA`/`VPA` |
| `controls` | 1 | C0 `CR`, `LF`, `VT`, `FF`, `BS`, `HT` (8-col stops) and `ESC` `IND`/`NEL`/`RI`/`RIS` |
| `margins` | 2 | `DECSTBM` region scrolling and invalid-bound rejection, `DECOM` (`?6h`/`?6l`) origin offset and clamping |
| `wrap` | 3 | `DECAWM` pending-wrap hold/wrap, pending-wrap clearing on `BS`/`CR`/`LF`/`CUP`, `?7l` no-wrap last-column overwrite |
| `edit` | 4 | `ICH`/`DCH`/`ECH` shift/erase/wrap flags, `IL`/`DL` inside and outside margins, BCE background fill, `REP` repeat/wrap/clamp |
| `erase` | 3 | `ED` `0`/`1`/`2`, `ED` `3` normal scrollback clear and alt-screen ignore, `EL` `0`/`1`/`2` and wrap flags |
| `scroll` | 2 | `SU`/`SD` region scrolling and full-height `SU` scrollback push, `scrollbackCap` eviction order and viewport offset clamping |
| `save` | 1 | `DECSC`/`DECRC` via `ESC 7/8`, `CSI s/u`, and `DEC ?1048h/l` (cursor, style, post-resize clamp) |
| `modes` | 2 | `IRM` (`CSI 4 h/l`) narrow/wide insert, `DECSCUSR` (`0`–`6` and default) and multi-param DEC private modes |
| `charset` | 1 | DEC Special Graphics via `ESC ( 0`/`B`, `ESC ) 0`/`B`, and `SO`/`SI` (`0x0e`/`0x0f`) |
| `wide` | 2 | Wide CJK width-2/0 layout, partial and shifted overwrite cleanup, last-col wrap, `ICH`/`DCH` overlap, even/odd resize reflow |
| `altscreen` | 3 | `DEC ?1049h/l` save/restore/scrollback preservation, `?1049h` -> `resize` -> `?1049l` reflow, `?47h/l` and `?1047h/l` normal grid preservation |
| `replies` | 1 | `DA1` (`CSI c`, `0c`, `1c`), `DA2` (`CSI > c`), `DSR` (`CSI 5 n`), `CPR` (`CSI 6 n`), reply queue drain |
| `sgr` | 2 | SGR attribute bits (`1`–`9`), resets (`22`–`29`, `m`), 16-color, bright, 256-color, truecolor, defaults (`39`/`49`), truncated extended params |
| `osc` | 1 | `OSC 0`/`2` titles with BEL and ST (including UTF-8), `OSC 8` hyperlink pass-through without cell corruption |
| `parser` | 3 | Oversized OSC cap (4,096 B payload / 4,094 B title), 16-param CSI cap, `DCS` ignore, `CAN`/`SUB` abort, embedded C0, byte-by-byte UTF-8/CSI/OSC chunking, invalid UTF-8 lead/continuation/truncation |
| `render` | 1 | Dirty-row tracking (`0` when clean, single row on edit) and logical `getText` extraction (forward and reversed) |

### Compatibility notes

- The suite intentionally avoids asserting pre-fix behaviors changed in parallel Wave 0 tasks (`T01` bracketed paste sanitization, `T02` upper `cols`/`rows` caps, `T04` overlong/surrogate UTF-8 and `ESC`-interrupted UTF-8, `T05` colon SGR subparameters, `T08` mouse wheel/hover fixes, `T09` `CSI M` and partial-region scrollback exclusion, `T18` `OSC 10/11` and `DECRQM` queries).
- **Observed reflow quirk (`core/Reflow.roc`):** When wide CJK glyphs wrap at an odd column width (`10 -> 5`), `pad_row` appends a plain blank space at column `4` (`wrapped = True`). Unwrapping that row back to width `10` preserves the blank pad cell as a literal space (`"中界 日本"`). The suite verifies exact round-trip reflow at even width (`10 -> 4 -> 10`) and non-splitting wrap at odd width (`10 -> 5`).

## Existing Node suite check

- `node tests/layer1.test.mjs`: passed (`afterDisposeMem: 0`)
- `node tests/layer2.test.mjs`: passed
- `node tests/layer3-viewport.test.mjs`: passed
- `node tests/layer4-input.test.mjs`: passed
- `node tests/pty-socket.test.mjs`: passed
