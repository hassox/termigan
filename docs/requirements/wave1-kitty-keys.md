# Wave 1 Keyboard Protocol Requirements (`T17`)

These requirements define Kitty keyboard protocol progressive enhancement and xterm `modifyOtherKeys` support across Gateways `G2` (`core/Terminal.roc`, `core/KeyboardProtocol.roc`) and `G5` (`core/KeyEncoder.roc`, `web/input-controller.js`).

## Protocol State and Sequences (`core/KeyboardProtocol.roc`, `core/Terminal.roc`)

- **REQ-T17-01 (Separate bounded Kitty flag stacks).** `KeyboardProtocol` maintains two independent Kitty flag stacks: `normal_stack` for `Modes.ScreenBuffer.Normal` and `alt_stack` for `Modes.ScreenBuffer.Alternate`. Each stack holds at most `max_stack = 16` `U8` entries. Each entry stores only the low 5 specification bits (`flags & 0x1f`):
  - bit `0` (`1`): disambiguate escape codes
  - bit `1` (`2`): report event types
  - bit `2` (`4`): report alternate keys
  - bit `3` (`8`): report all keys as escape codes
  - bit `4` (`16`): report associated text

  The active flags value for a screen is the top entry of its stack, or `0` when its stack is empty.

- **REQ-T17-02 (Screen buffer isolation).** Kitty stack operations (`push`, `pop`, `set`, `query`) read and update the stack selected by the current `modes.screen` (`Normal` or `Alternate`). Switching between normal and alternate screens activates that screen's stack without modifying the other screen's stack. Re-entering the alternate screen preserves `alt_stack` until modified by Kitty sequences or reset.

- **REQ-T17-03 (Kitty push: `CSI > flags u`).** With `private_prefix == '>'`, `intermediate == 0`, and `final_byte == 'u'`, the terminal masks parameter 0 (default `0` when omitted) with `0x1f` and appends it to the active screen's stack. If the stack already holds `16` entries, the terminal drops the oldest entry before appending so stack length never exceeds `16`.

- **REQ-T17-04 (Kitty pop: `CSI < count u`).** With `private_prefix == '<'`, `intermediate == 0`, and `final_byte == 'u'`, the terminal pops `count` entries from the top of the active screen's stack, where parameter 0 defaults to `1` when omitted or `0`. If `count` is greater than or equal to the stack length, the active stack becomes empty (active flags `0`) without underflow.

- **REQ-T17-05 (Kitty set: `CSI = flags ; mode u`).** With `private_prefix == '='`, `intermediate == 0`, and `final_byte == 'u'`, the terminal masks parameter 0 (default `0`) with `0x1f` and applies parameter 1 (`mode`, default `1` when omitted or `0`) to the current top entry (`base = top ?? 0`):
  - `mode = 1` (`Replace`): `next = masked`
  - `mode = 2` (`BitOr`): `next = base | masked`
  - `mode = 3` (`BitAndNot`): `next = base & (~masked & 0x1f)`
  - Any other `mode` value is ignored and leaves the stack unchanged.

  When the active stack is empty and `mode` is valid (`1`, `2`, or `3`), the terminal pushes `[next]` (depth becomes `1`). When the active stack is non-empty, the terminal replaces the top entry in place (depth is unchanged).

- **REQ-T17-06 (Kitty query: `CSI ? u`).** With `private_prefix == '?'`, `intermediate == 0`, `final_byte == 'u'`, and no parameters, the terminal queues `ESC [ ? <flags> u` into `pending_replies`, where `<flags>` is the decimal active flags value (`0..31`) of the current screen buffer. The query does not mutate stacks, modes, cursor, or grid cells.

- **REQ-T17-07 (SCORC preservation).** Unprefixed `CSI u` (`private_prefix == 0`) continues to execute restore cursor (`SCORC`) and does not touch `KeyboardProtocol`.

- **REQ-T17-08 (`modifyOtherKeys` set: `CSI > 4 ; level m`).** `KeyboardProtocol` tracks a terminal-wide `ModifyOtherKeys` value: `Off` (`0`), `ExceptionsOnly` (`1`), or `AllModified` (`2`). With `private_prefix == '>'`, `intermediate == 0`, `final_byte == 'm'`, `params.len() <= 2`, and parameter 0 equal to `4`, the terminal updates `modify_other_keys` from parameter 1 (default `0` on `CSI > 4 m` or `CSI > 4 ; m`). Values other than `0`, `1`, or `2` are ignored and leave state unchanged. Sequences whose parameter 0 is not `4` are ignored.

- **REQ-T17-09 (`modifyOtherKeys` query: `CSI ? 4 m`).** With `private_prefix == '?'`, `intermediate == 0`, `final_byte == 'm'`, and `params == [4]`, the terminal queues `ESC [ > 4 ; <val> m` (`<val>` in `0`, `1`, `2`) into `pending_replies` without mutating screen or protocol state.

- **REQ-T17-10 (Reset behavior).** `Terminal.init`, `Terminal.reset`, and `ESC c` (`RIS`) clear both `normal_stack` and `alt_stack` to empty and reset `modify_other_keys` to `Off` (`0`).

- **REQ-T17-11 (Intermediate gating).** Sequences with a non-zero `intermediate` byte do not modify or query `KeyboardProtocol`.

## Key Encoding (`core/KeyEncoder.roc`)

- **REQ-T17-12 (Protocol precedence).** `KeyEncoder.encode_key` accepts `{ key, mods, modes, kb_proto }` and selects one encoding tier in strict order:
  1. **Kitty mode** when the active screen's Kitty flags have bit 1 (`0x01`, disambiguate) or bit 8 (`0x08`, report all keys as escape codes) set.
  2. **`modifyOtherKeys` mode** when Kitty mode is inactive and `modify_other_keys` is `ExceptionsOnly` (`1`) or `AllModified` (`2`).
  3. **Legacy mode** otherwise.

  Bits `2`, `4`, and `16` are stored, updated, and reported accurately by `CSI ? u`, but do not independently activate `CSI u` output because the `encode_key(key, mods)` ABI carries press-only key events without physical key codes.

- **REQ-T17-13 (Modifier wire parameter).** The enhanced modifier parameter is `mod_param = 1 + shift(1) + alt(2) + ctrl(4) + meta(8)` (`1..16`), matching `encodeModifiers` bit positions (`shift=1`, `alt=2`, `ctrl=4`, `meta=8`).

- **REQ-T17-14 (Kitty functional key encoding).** In Kitty mode (`disambiguate` or `report_all`):
  - `"Escape"` encodes as `CSI 27 u` when `mod_param == 1` and `CSI 27 ; <mod_param> u` when `mod_param > 1`.
  - `"Enter"` encodes as `CSI 13 ; <mod_param> u` when `mod_param > 1`, `CSI 13 u` when `mod_param == 1` and `report_all` is set, and `[13]` otherwise.
  - `"Tab"` encodes as `CSI 9 ; <mod_param> u` when `mod_param > 1` (including `Shift+Tab` as `CSI 9 ; 2 u`), `CSI 9 u` when `mod_param == 1` and `report_all` is set, and `[9]` otherwise.
  - `"Backspace"` encodes as `CSI 127 ; <mod_param> u` when `mod_param > 1`, `CSI 127 u` when `mod_param == 1` and `report_all` is set, and `[127]` otherwise.
  - Cursor keys (`ArrowUp`, `ArrowDown`, `ArrowRight`, `ArrowLeft`, `Home`, `End`), navigation keys (`Insert`, `Delete`, `PageUp`, `PageDown`), and function keys (`F1`..`F12`) encode via standard CSI/SS3 formats using `mod_param` (respecting `modes.cursor_keys` when unmodified).

- **REQ-T17-15 (Kitty scalar key encoding).** For a single valid Unicode scalar value (1- to 4-byte UTF-8):
  - When `ctrl`, `alt`, or `meta` is set, or when `report_all` is set, encode as `CSI <base_cp> ; <mod_param> u` (or `CSI <base_cp> u` when `mod_param == 1`), where `base_cp` maps ASCII `'A'..'Z'` (`65..90`) to lowercase `'a'..'z'` (`97..122`) whenever any modifier is set (`shift`, `ctrl`, `alt`, or `meta`). Examples:
    - `Ctrl+i` or `Ctrl+I` -> `CSI 105 ; 5 u`
    - `Ctrl+[` -> `CSI 91 ; 5 u`
    - `Ctrl+c` or `Ctrl+C` -> `CSI 99 ; 5 u`
    - `Alt+a` -> `CSI 97 ; 3 u`
    - `Shift+Ctrl+a` or `Shift+Ctrl+A` -> `CSI 97 ; 6 u`
    - `Meta+a` -> `CSI 97 ; 9 u`
    - `Ctrl+Space` -> `CSI 32 ; 5 u`
    - `Ctrl+é` (`U+00E9`) -> `CSI 233 ; 5 u`
  - When only `disambiguate` is set (not `report_all`) and none of `ctrl`, `alt`, or `meta` is set (plain or `Shift`-only text, including `" "` and `"A"`), emit raw UTF-8 bytes unchanged.
  - Empty strings and multi-scalar strings (such as unrecognized key names like `"ContextMenu"`) encode to `[]`.

- **REQ-T17-16 (`modifyOtherKeys` encoding).** When `modify_other_keys` is `ExceptionsOnly` (`1`) or `AllModified` (`2`) and Kitty mode is inactive:
  - `"Enter"` with `mod_param > 1` -> `CSI 27 ; <mod_param> ; 13 ~`; unmodified -> `[13]`.
  - `"Tab"` with `ctrl`, `alt`, or `meta` -> `CSI 27 ; <mod_param> ; 9 ~`; `Shift`-only -> `CSI Z`; unmodified -> `[9]`.
  - `"Backspace"` with `mod_param > 1` -> `CSI 27 ; <mod_param> ; 127 ~`; unmodified -> `[127]`.
  - `"Escape"` with `mod_param > 1` -> `CSI 27 ; <mod_param> ; 27 ~`; unmodified -> `[27]`.
  - In `ExceptionsOnly` (`1`), single ASCII bytes with `ctrl` that have no legacy control mapping (`ctrl_byte` returns `Err(NotCtrl)`, such as `Ctrl+1`) emit `CSI 27 ; <mod_param> ; <cp> ~`; keys with existing legacy mappings (`Ctrl+i`, `Ctrl+[`, `Ctrl+c`, `Alt+a`, `Shift+a`) keep legacy VT output.
  - In `AllModified` (`2`), single ASCII bytes with `ctrl`, `alt`, or `meta` — and `" "` with `shift` — emit `CSI 27 ; <mod_param> ; <cp> ~`, where `<cp>` is the byte's ASCII codepoint (e.g., `Ctrl+i` -> `CSI 27 ; 5 ; 105 ~`, `Ctrl+[` -> `CSI 27 ; 5 ; 91 ~`). Plain and `Shift`-only printable non-space ASCII keys emit their raw byte.
  - Cursor, navigation, function keys, multibyte UTF-8 keys, and unrecognized key names keep legacy VT encoding.

- **REQ-T17-17 (Legacy mode unchanged).** When both Kitty mode (`flags & 9 == 0`) and `modify_other_keys` (`Off`) are inactive, `KeyEncoder.encode_key` produces byte-for-byte identical output to the prior legacy VT encoder.

## Browser Input Routing (`web/input-controller.js`)

- **REQ-T17-18 (Modified special key routing).** When focused, not composing, and not intercepted by the host, `InputController.routeKeyDown` routes modified functional keys (`Shift+Enter`, `Ctrl+Enter`, `Ctrl+Shift+Enter`, `Ctrl+Tab`, `Ctrl+Shift+Tab`, `Shift+Tab`, `Shift+Escape`, `Shift+Backspace`, `Ctrl+Backspace`, `Shift+Space`, `Ctrl+Space`) and `Ctrl`/`Alt` scalar chords (excluding platform copy/paste shortcuts and AltGr characters) to `{ action: "encode_key", keySpec: { key, ctrl, alt, shift, meta } }`.

## Memory Safety

- **REQ-T17-19 (Zero leaks).** All `KeyboardProtocol` stack allocations are owned inside `Box(Terminal)` and freed on `dispose()`, so `liveBytes() === 0` after `dispose()` across push/pop/overflow/set/query sequences on both screen buffers.
