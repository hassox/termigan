# Wave 0 Paste Sanitization Requirements (T01)

These requirements refine `REQ-031` in [termigan.md](termigan.md) for Gateway `G5` (`core/KeyEncoder.roc`).

## Requirements

- **REQ-031a (Line-ending normalization).** In both `Bracketed` and `Raw` paste modes, `KeyEncoder.encode_paste` normalizes line endings in one left-to-right pass over the input bytes:
  - `CR` (`0x0d`) emits `0x0d` and marks the previous input byte as `CR`.
  - `LF` (`0x0a`) emits `0x0d` only when the immediately preceding input byte was not `0x0d`; it always clears the previous-`CR` flag.
  - Any other byte (including bytes stripped in `Bracketed` mode) clears the previous-`CR` flag. For example, `0x0d 0x1b 0x0a` in `Bracketed` mode emits `0x0d 0x0d`, not a single `0x0d`.
  - No `0x0a` byte appears in the output of `KeyEncoder.encode_paste` in either mode.

- **REQ-031b (Bracketed paste framing).** When DEC private mode `2004` is active (`Modes.PasteMode.Bracketed`), `KeyEncoder.encode_paste` prefixes the normalized and sanitized inner payload with `ESC [ 200 ~` (`[0x1b, 0x5b, 0x32, 0x30, 0x30, 0x7e]`) and appends `ESC [ 201 ~` (`[0x1b, 0x5b, 0x32, 0x30, 0x31, 0x7e]`). Empty input and input containing only stripped bytes emit `ESC [ 200 ~ ESC [ 201 ~`.

- **REQ-031c (Bracketed paste escape sanitization).** When `Modes.PasteMode.Bracketed` is active, `KeyEncoder.encode_paste` strips from the inner payload:
  1. Every `ESC` byte (`0x1b`).
  2. Every UTF-8 C1 `CSI` sequence (`U+009B`, bytes `[0xc2, 0x9b]`).
  3. Any `[0xc2, 0x9b]` pair that would become adjacent in the output after removing an intervening `0x1b` (for example `[0xc2, 0x1b, 0x9b]`) or an inner `[0xc2, 0x9b]` (for example `[0xc2, 0xc2, 0x9b, 0x9b]`).

  Invariant: the inner payload strictly between the outer `ESC [ 200 ~` and `ESC [ 201 ~` contains zero `0x1b` bytes and zero adjacent `[0xc2, 0x9b]` byte pairs. This blocks:
  - Early bracket termination via `\x1b[201~` or `\u009b201~`.
  - Nested bracket open markers via `\x1b[200~` or `\u009b200~`.
  - Arbitrary raw escape injection (CSI, OSC, DCS, or lone `ESC`).
  - Split-chunk breakout across separate `encode_paste` calls (for example `...\x1b[20` followed by `1~cmd\r`), because no inner payload contains `0x1b` or `[0xc2, 0x9b]`.

- **REQ-031d (UTF-8 safety in Bracketed mode).** `KeyEncoder.encode_paste` must never strip standalone `0x9b` bytes or `0xc2` bytes followed by a byte other than `0x9b`.
  - `0x1b` (`< 0x80`) never appears inside a valid multibyte UTF-8 sequence.
  - `0xc2` never appears as a UTF-8 continuation byte (`0x80..0xbf`), so `[0xc2, 0x9b]` encodes only `U+009B` in valid UTF-8.
  - Every valid UTF-8 character other than `U+001B` and `U+009B` passes through unchanged, including:
    - 2-byte characters containing `0x9b`, such as `ě` (`U+011B`, `[0xc4, 0x9b]`).
    - 2-byte characters starting with `0xc2`, such as NBSP (`U+00A0`, `[0xc2, 0xa0]`) and `©` (`U+00A9`, `[0xc2, 0xa9]`).
    - 3-byte CJK characters containing `0x9b`, such as `丛` (`U+4E1B`, `[0xe4, 0xb8, 0x9b]`).
    - 4-byte emoji characters containing `0x9b`, such as `😛` (`U+1F61B`, `[0xf0, 0x9f, 0x98, 0x9b]`).
  - Malformed lone trailing `0xc2` (`[0xc2]`) and malformed lone `0x9b` (`[0x9b]`) are left unchanged because neither completes `[0xc2, 0x9b]`.

- **REQ-031e (Raw paste mode behavior).** When DEC private mode `2004` is inactive (`Modes.PasteMode.Raw`), `KeyEncoder.encode_paste` applies `REQ-031a` line-ending normalization and leaves all non-newline bytes untouched, including `0x1b` and `[0xc2, 0x9b]`, without adding bracket markers. This matches `REQ-031`: without mode `2004`, no bracket delimiter exists to break out of.

- **REQ-031f (Single-byte 8-bit C1 `0x9b`).** Browser paste input arrives as UTF-16 `string` data encoded to valid UTF-8 by `TextEncoder`, where `U+009B` is always `[0xc2, 0x9b]`. Stripping raw single-byte `0x9b` would corrupt valid UTF-8 continuation bytes such as `ě` (`[0xc4, 0x9b]`), so standalone `0x9b` bytes are intentionally preserved.
