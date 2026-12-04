# Wave 1 Parser Requirements (T11)

## T11: Streaming VT parser action dispatch (Gateway G1)

- **REQ-W1-P01 (Scalar step action type).** `core/Parser.roc` defines a closed nominal tag union `Parser.StepActions := [None, One(Parser.Action), Two(Parser.Action, Parser.Action)].{ is_eq : _ }` so a single byte step never allocates a `List(Parser.Action)`.
- **REQ-W1-P02 (Single-byte step entrypoint).** `core/Parser.roc` exposes `Parser.step : Parser, U8 -> { parser : Parser, actions : Parser.StepActions }` as the single source of VT state-machine transitions.
- **REQ-W1-P03 (Action arity bound).** Every transition in `Parser.step` matches `models/VtParser.tla`:
  - `None` for buffering, state entry, `CAN`/`SUB` (`0x18`/`0x1A`), ignored bytes, and `DCS` ignore bytes.
  - `One(action)` for direct `Print`, `Execute`, `EscDispatch`, `CsiDispatch`, `OscDispatch`, `ESC` interrupting `Utf8Seq` (`Print(0xFFFD)`), and a valid UTF-8 lead byte interrupting `Utf8Seq` (`Print(0xFFFD)`).
  - `Two(Print(0xFFFD), replayed)` only when a byte outside `[lower, upper]` (other than `0x18`, `0x1A`, `0x1B`, or a valid UTF-8 lead byte) interrupts `Utf8Seq` and replays in `Ground` to emit an action.
- **REQ-W1-P04 (Single transition definition for `Parser.feed`).** `Parser.feed : Parser, List(U8) -> { parser : Parser, actions : List(Parser.Action) }` remains available for unit tests and delegates every byte to `Parser.step` without duplicating transition logic.
- **REQ-W1-P05 (Direct streaming fold in `Terminal.write`).** `Terminal.write` iterates over input bytes, calls `Parser.step`, and applies `None`, `One`, and `Two` directly to `Terminal` via `apply_step_result` and `apply_action` without allocating an intermediate chunk-wide `List(Parser.Action)`.
- **REQ-W1-P06 (Unique parser ownership during write).** Before entering the byte loop, `Terminal.write` moves `self.parser` into a local `var` and parks `parser: Parser.init` in the working `Terminal` so `self` releases its reference count on `osc_buf`, `params`, `subparams`, and `cur_subparams`. Inside `Parser`, final CSI transitions extract scalar fields before consuming `self` in `finalize_csi`. At the end of `Terminal.write`, the final `$parser` is stored back into the returned `Terminal`.
- **REQ-W1-P07 (Chunk-boundary equivalence including RIS).** Writing any byte stream in one call produces the same grid cells, cursor state, modes, title, and queued replies as writing the same bytes split across arbitrary chunk boundaries, including `ESC c` (`RIS`) followed by a split UTF-8, CSI, or OSC sequence in the same chunk.
- **REQ-W1-P08 (Bounded memory and zero leaks).** Existing parameter (`max_params = 16`), subparameter (`max_subparams = 8`), and OSC (`max_osc_len = 4096`) bounds remain unchanged. Single 64 KiB writes avoid allocating a chunk-sized action list, and `term_live_bytes()` returns `0` after `dispose()`.
