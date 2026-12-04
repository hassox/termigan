# Wave 1 modes, bell, and frame header requirements (`T15`, `T19`, `T20`)

This specification uses short, direct statements for the 44-byte frame header contract and the three Track 3 capabilities across Gateways G2, G4, and G5.

## Shared 44-byte `FrameCodec` header

- `REQ-HDR-1`: `FrameCodec` writes a 44-byte little-endian header before dirty row payloads.
- `REQ-HDR-2`: Bytes `0..27` remain `cols`, `rows`, `cursorRow`, `cursorCol`, `scrollbackLen`, `scrollOffset`, and `dirtyRowCount` (`U32` LE each).
- `REQ-HDR-3`: Byte `28` (`mode_flags`) keeps bits `0..5` unchanged (`1` `cursorVisible`, `2` `altScreen`, `4` `appCursorKeys`, `8` `bracketedPaste`, `16` `mouseActive`, `32` `sgrMouse`), adds bit `6` (`64`) for `syncOutput` (`Modes.SyncOutput.Synchronized`), and adds bit `7` (`128`) for `focusReporting` (`Modes.FocusReporting.Enabled`).
- `REQ-HDR-4`: Byte `29` remains `cursorStyle`, byte `30` remains `mouseMode` (`0..3`), byte `31` remains reserved (`0`), and bytes `32..35` remain `titleSeq` (`U32` LE).
- `REQ-HDR-5`: Bytes `36..39` encode `bellSeq` (`U32` LE).
- `REQ-HDR-6`: Bytes `40..43` encode `evictedCount` (`U32` LE), passed into `FrameCodec.encode_frame`. `Terminal.render` passes `0` until Track 2 ring-buffer eviction connects.
- `REQ-HDR-7`: `decodeFrame` in `web/wasm-bridge.js` rejects buffers shorter than 44 bytes with `Truncated frame header: <length>`, reads dirty rows starting at byte offset `44`, and exposes `syncOutput`, `focusReporting`, `bellSeq`, and `evictedCount` on the decoded frame object.

## Synchronized output (`T15`, `DEC ?2026h/l`)

- `REQ-T15-1`: `core/Modes.roc` defines closed tag union `SyncOutput := [Immediate, Synchronized].{ is_eq : _ }` with default `Immediate`.
- `REQ-T15-2`: `CSI ? 2026 h` sets `modes.sync_output` to `Synchronized`. `CSI ? 2026 l` sets `modes.sync_output` to `Immediate`. Both require `intermediate == 0`.
- `REQ-T15-3`: `Terminal.reset` and `ESC c` (`RIS`) reset `modes.sync_output` to `Immediate`.
- `REQ-T15-4`: `DECRQM` (`CSI ? 2026 $ p`) replies `\x1b[?2026;1$y` when `Synchronized` and `\x1b[?2026;2$y` when `Immediate`.
- `REQ-T15-5`: `FrameCodec` sets bit `6` (`64`) of byte `28` when `modes.sync_output` is `Synchronized` and clears it when `Immediate`.
- `REQ-T15-6`: During `flushRender()` in `web/termigan.js`, if `frame.syncOutput` is `true` and the safety timer has not expired (`!syncTimedOut`), the viewer does not paint the frame to the canvas and does not move the textarea cursor. It sets `forceFull = true` so cleared engine dirty flags are not lost when painting resumes.
- `REQ-T15-7`: While painting is deferred, `flushRender()` still updates `lastFrame` metadata (`mouseMode`, `focusReporting`, `syncOutput`, `altScreen`, `scrollbackLen`, and pinned `scrollOffset`), updates viewport scrollback state, and emits `onTitleChange` and `onBell`.
- `REQ-T15-8`: When painting is first deferred for a synchronized block, the viewer starts a single 200 ms safety timer (`SYNC_OUTPUT_TIMEOUT_MS = 200`). Subsequent deferred flushes during the same block do not reset the timer.
- `REQ-T15-9`: When the 200 ms timer fires (and the viewer is not disposed), the viewer sets `syncTimedOut = true` and schedules a full frame render (`forceFull = true`). Subsequent writes while `?2026h` remains open paint immediately instead of blocking again.
- `REQ-T15-10`: When a flush observes `frame.syncOutput === false` (from `CSI ? 2026 l` or `RIS`), the viewer cancels any pending safety timer, clears `syncTimedOut`, and paints the full frame.
- `REQ-T15-11`: `viewer.reset()` cancels any pending safety timer, clears `syncTimedOut`, clears cached `lastFrame.syncOutput`, and schedules a full render.
- `REQ-T15-12`: `viewer.dispose()` cancels any pending safety timer. A late timer callback after disposal is a no-op.

## Focus reporting (`T19`, `DEC ?1004h/l`)

- `REQ-T19-1`: `core/Modes.roc` defines closed tag union `FocusReporting := [Disabled, Enabled].{ is_eq : _ }` with default `Disabled`.
- `REQ-T19-2`: `CSI ? 1004 h` sets `modes.focus_reporting` to `Enabled`. `CSI ? 1004 l` sets `modes.focus_reporting` to `Disabled`. Both require `intermediate == 0`.
- `REQ-T19-3`: `Terminal.reset` and `ESC c` (`RIS`) reset `modes.focus_reporting` to `Disabled`.
- `REQ-T19-4`: `DECRQM` (`CSI ? 1004 $ p`) replies `\x1b[?1004;1$y` when `Enabled` and `\x1b[?1004;2$y` when `Disabled`.
- `REQ-T19-5`: `FrameCodec` sets bit `7` (`128`) of byte `28` when `modes.focus_reporting` is `Enabled` and clears it when `Disabled`.
- `REQ-T19-6`: On textarea focus transitions (`input.onFocus() === true`), the viewer emits `\x1b[I` via `onInput` (after `onFocus`) only when `lastFrame && lastFrame.focusReporting` is `true`.
- `REQ-T19-7`: On textarea blur transitions (`input.onBlur() === true`, including from IME composition), the viewer emits `\x1b[O` via `onInput` (after `onBlur`) only when `lastFrame && lastFrame.focusReporting` is `true`.
- `REQ-T19-8`: Duplicate focus events when already focused and duplicate blur events when already unfocused emit no bytes.
- `REQ-T19-9`: `viewer.reset()` clears cached `lastFrame.focusReporting` immediately so a blur or focus before the next animation frame does not emit a stale focus report.

## Bell callback (`T20`, `BEL` `0x07`)

- `REQ-T20-1`: `Terminal` stores `bell_seq : U32`, initialized to `0` and exposed by `Terminal.bell_seq`.
- `REQ-T20-2`: `execute_c0` increments `bell_seq` by `1` on byte `7` (`0x07`).
- `REQ-T20-3`: `0x07` terminating an OSC sequence (`Parser.State.OscString`) dispatches `OscDispatch` and does not emit `Execute(7)`, so `bell_seq` does not increment.
- `REQ-T20-4`: `Terminal.reset` and `ESC c` (`RIS`) reset `bell_seq` to `0`.
- `REQ-T20-5`: `FrameCodec` writes `bell_seq` into header bytes `36..39` (`U32` LE), and `decodeFrame` exposes it as `bellSeq`.
- `REQ-T20-6`: `createTermiganViewer` exposes `onBell(fn)` returning an unsubscribe function `() => boolean`, matching `onTitleChange`. `types/index.d.ts` declares `onBell(fn: () => void): TermiganUnsubscribe;` on `TermiganViewer`.
- `REQ-T20-7`: At frame flush (including deferred `?2026h` flushes), when `frame.bellSeq !== lastBellSeq`, the viewer updates `lastBellSeq = frame.bellSeq` and calls `onBell` listeners once per flush if `frame.bellSeq > 0`. Multiple `BEL` bytes received before one flush coalesce into one `onBell` callback while `frame.bellSeq` carries the exact count.
- `REQ-T20-8`: `viewer.reset()` resets `lastBellSeq` to `0` and clears cached `lastFrame.bellSeq` to `0`. Neither `viewer.reset()` nor `ESC c` (`RIS`) triggers a spurious `onBell` callback when `bellSeq` returns to `0`.
