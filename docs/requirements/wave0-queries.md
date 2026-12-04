# Wave 0 queries requirements (`T18`)

- `REQ-T18-1`: `Parser.Action.OscDispatch` preserves whether the OSC sequence ended with `BEL` (`0x07`) or `ST` (`ESC \`) via the closed tag union `Parser.OscTerminator := [Bel, St]`.
- `REQ-T18-2`: `Terminal` stores configurable 8-bit default foreground and background RGB colors, initialized to the viewer defaults (`#e6edf3` foreground, `#0f1117` background) and preserved across `reset()` and `ESC c` (`RIS`).
- `REQ-T18-3`: `term_set_default_colors` (and `WasmTerminalEngine.setDefaultColors`) updates `default_fg` and `default_bg` from the active host theme without altering screen cells, cursor, modes, or scrollback.
- `REQ-T18-4`: `OSC 10 ; ?` queues `ESC ] 10;rgb:rrrr/gggg/bbbb` and `OSC 11 ; ?` queues `ESC ] 11;rgb:rrrr/gggg/bbbb`, where each 8-bit channel `hh` repeats as `hhhh` (lowercase hex), followed by the same terminator (`BEL` or `ST`) used by the query.
- `REQ-T18-5`: Non-`?` `OSC 10` / `OSC 11` payloads queue no reply and leave screen state unchanged.
- `REQ-T18-6`: Private `DECRQM` (`CSI ? Ps $ p`) queues `CSI ? Ps ; Pm $ y` with `Pm = 1` (set), `Pm = 2` (reset), or `Pm = 0` (unrecognized) matching live `Modes` state (`1`, `6`, `7`, `25`, `47`, `1000`, `1002`, `1003`, `1006`, `1047`, `1048`, `1049`, `2004`).
- `REQ-T18-7`: ANSI `DECRQM` (`CSI Ps $ p`) queues `CSI Ps ; Pm $ y` with `Pm = 1` (set) or `Pm = 2` (reset) for mode `4` (`IRM`) and `Pm = 0` for unrecognized modes.
- `REQ-T18-8`: `CSI ? Ps h/l` only toggles private modes when `intermediate == 0`.
- `REQ-T18-9`: Color and mode queries do not mutate grid cells, cursor position, scroll region, scrollback, or active modes, and drain synchronously through `takeReplies()` -> `onInput`.
