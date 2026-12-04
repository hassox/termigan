# Wave 0 Parser Requirements (T04 and T05)

## T04: Strict UTF-8 validation and ESC interruption (Gateway G1)

- **REQ-W0-01 (Lead-byte continuation bounds).** `core/Parser.roc` assigns continuation byte bounds `[lower, upper]` when entering `Utf8Seq` per WHATWG Encoding Standard §8.1.1:
  - `0xC2..0xDF`: `remaining = 1`, `lower = 0x80`, `upper = 0xBF` (decodes `U+0080..U+07FF`).
  - `0xE0`: `remaining = 2`, `lower = 0xA0`, `upper = 0xBF` (rejects overlong `< U+0800`; decodes `U+0800..U+0FFF`).
  - `0xE1..0xEC`, `0xEE..0xEF`: `remaining = 2`, `lower = 0x80`, `upper = 0xBF`.
  - `0xED`: `remaining = 2`, `lower = 0x80`, `upper = 0x9F` (rejects UTF-16 surrogates `U+D800..U+DFFF`; decodes `U+D000..U+D7FF`).
  - `0xF0`: `remaining = 3`, `lower = 0x90`, `upper = 0xBF` (rejects overlong `< U+10000`; decodes `U+10000..U+3FFFF`).
  - `0xF1..0xF3`: `remaining = 3`, `lower = 0x80`, `upper = 0xBF`.
  - `0xF4`: `remaining = 3`, `lower = 0x80`, `upper = 0x8F` (rejects `> U+10FFFF`; decodes `U+100000..U+10FFFF`).
  - All other high bytes (`0x80..0xC1`, `0xF5..0xFF`) in `Ground` emit `Print(0xFFFD)` immediately and stay in `Ground`.
- **REQ-W0-02 (Continuation bound reset).** When a valid continuation byte arrives with `remaining > 1`, `Parser` updates `codepoint = codepoint * 64 + (byte - 0x80)`, decrements `remaining`, and resets `lower = 0x80` and `upper = 0xBF` for subsequent continuation bytes.
- **REQ-W0-03 (Invalid continuation replay).** When a byte outside `[lower, upper]` arrives in `Utf8Seq` (other than `0x18`, `0x1A`, or `0x1B`), `Parser` emits `Print(0xFFFD)` and replays the byte in `Ground`. Replaying a valid UTF-8 lead byte enters `Utf8Seq` for that lead byte. Replaying an invalid lead byte emits a second `Print(0xFFFD)` and stays in `Ground`. Replaying ASCII emits the corresponding `Print` or `Execute` action and stays in `Ground`.
- **REQ-W0-04 (ESC interrupts `Utf8Seq`).** When `0x1B` (`ESC`) arrives while in `Utf8Seq`, `Parser` emits `Print(0xFFFD)` and transitions to `Escape` with cleared buffers so the following escape sequence parses normally.
- **REQ-W0-05 (Scalar value guarantee).** Every `Print(cp)` action emitted from a completed `Utf8Seq` is a valid Unicode scalar value (`0x0080 <= cp <= 0xD7FF` or `0xE000 <= cp <= 0x10FFFF`). Validation holds identically across arbitrary chunk boundaries.

## T05: Colon-separated CSI and SGR subparameters (Gateways G1 and G2)

- **REQ-W0-06 (CSI colon parsing).** `Parser` accepts `:` (`0x3A`) in `CsiEntry` and `CsiParam` without transitioning to `CsiIgnore`. `CsiDispatch` keeps `params : List(U32)` capped at `max_params = 16` and adds `subparams : List({ param_index : U8, values : List(U32) })`.
- **REQ-W0-07 (Zero extra allocation on semicolon-only CSI).** When a CSI sequence contains no `:` byte, `subparams` is `[]` and `Parser` allocates no subparameter lists.
- **REQ-W0-08 (Leading, empty, and trailing colons).** Omitted primary parameters and omitted subparameters default to `0`:
  - `CSI :2m` yields `params = [0]`, `subparams = [{ param_index: 0, values: [2] }]`.
  - `CSI 38:2::255:0:128m` yields `params = [38]`, `subparams = [{ param_index: 0, values: [2, 0, 255, 0, 128] }]`.
  - `CSI 4:m` yields `params = [4]`, `subparams = [{ param_index: 0, values: [0] }]`.
  - Subparameter digit accumulation saturates at `999999`, matching primary parameter accumulation.
- **REQ-W0-09 (Strict memory bounds).** Each parameter stores at most `max_subparams = 8` subparameter `U32` values. Parameters at or beyond `max_params = 16` discard both their primary value and their subparameters without appending to `cur_subparams` or `subparams`. Total stored subparameter values never exceed `max_params * max_subparams` (`128`).
- **REQ-W0-10 (Colon SGR decoding).** `Style.apply_sgr` accepts `{ params, subparams }` and supports:
  - `38:5:n` and `48:5:n` (when `values.len() >= 2`): sets foreground or background to `Color.Indexed(n.to_u8_wrap())`.
  - `38:2:cs:r:g:b` (when `values.len() >= 5`): sets foreground or background to `Color.Rgb(r, g, b)` from indices 2, 3, and 4, ignoring trailing ISO 8613-6 fields.
  - `38:2:r:g:b` (when `values.len() == 4`): sets foreground or background to `Color.Rgb(r, g, b)` from indices 1, 2, and 3.
  - `4:0`: clears `underline_bit`.
  - `4:1` through `4:5`: sets `underline_bit`.
  - `4:n` for `n > 5`: leaves `underline_bit` unchanged.
- **REQ-W0-11 (Isolation of truncated or unsupported colon SGR).** When SGR `38` or `48` has colon subparameters that are truncated (such as `38:2`, `38:2:10:20`, or `38:5`) or use an unsupported color space selector, `Style.apply_sgr` ignores that parameter without modifying `fg`/`bg` and without consuming following semicolon-separated parameters.
- **REQ-W0-12 (Semicolon SGR compatibility and mixing).** Existing `;`-separated SGR sequences behave unchanged and mix cleanly with colon-separated parameters in the same CSI sequence (such as `1;4:3;38:2::255:100:0;48;5;200m`). Unsupported colon SGR codes (such as `58:2::r:g:b`) are ignored without discarding the rest of the sequence.
