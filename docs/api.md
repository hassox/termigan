# Termigan API reference

The browser API is exported from `"termigan"` ([web/termigan.js](../web/termigan.js)), with TypeScript declarations in [types/index.d.ts](../types/index.d.ts). That module is safe to import in Node and SSR environments with no DOM globals. It exports `createTermiganViewer`, `attachPtySocket`, and `TermiganViewerElement` (extending `HTMLElement` when defined), and registers the `<termigan-viewer>` custom element when `customElements` is available. The package also exports `"termigan/wasm"` pointing to `dist/termigan.wasm`.

## createTermiganViewer(container, options)

```js
const viewer = await createTermiganViewer(container, options);
```

Creates one terminal viewer instance inside `container`, instantiates one WebAssembly terminal engine, and returns a `Promise` that resolves to a viewer object.

### Parameters

| Parameter | Type | Required | Description |
|---|---|---|---|
| `container` | `HTMLElement` | Yes | DOM element into which Termigan appends `div.termigan-root`. |
| `options` | `object` | No | Optional configuration object. Defaults to `{}`. |

### Options

| Option | Type | Default | Behavior |
|---|---|---|---|
| `wasmUrl` | `string`, `URL`, `WebAssembly.Module`, `Uint8Array`, or `ArrayBuffer` | `new URL("../dist/termigan.wasm", import.meta.url)` | WebAssembly binary source passed to `WasmTerminalEngine.create`. Resolves relative to `web/termigan.js` when omitted. URL strings and `URL` objects are fetched, compiled once via `WebAssembly.compileStreaming` (falling back to `arrayBuffer()` + `WebAssembly.compile`), and cached in memory. Failed fetches or compiles are evicted from the cache so subsequent calls retry cleanly. |
| `cols` | `number` | `80` | Initial remote column count. Falsy or non-finite values resolve to `80`. Truncated to integer and clamped to `1..=1024`. |
| `rows` | `number` | `24` | Initial remote row count. Falsy or non-finite values resolve to `24`. Truncated to integer and clamped to `2..=512`. |
| `scrollbackCap` | `number` | `10000` | Maximum lines retained in normal-screen scrollback. Uses nullish coalescing so `0` disables scrollback retention. |
| `fontSize` | `number` | `13` | Base font size in CSS pixels. Falsy values resolve to `13`. |
| `minFontSize` | `number` | `6` | Minimum font size in CSS pixels when scaled down in `"mirror"` mode. Falsy values resolve to `6`. |
| `fontFamily` | `string` | `"'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"` | CSS font family string used to measure cells and paint text. |
| `theme` | `object` | `DEFAULT_THEME` | Partial or full color override object merged onto `DEFAULT_THEME`. |
| `boldIsBright` | `boolean` | `true` | Maps bold foreground ANSI palette indices `0..7` to bright indices `8..15` when `true`. |
| `screenReaderMode` | `boolean` | `false` | Opt-in visually hidden `role="region"` / `aria-live="polite"` output region that announces batched dirty-row lines (zero DOM or timer overhead when `false`). |
| `isMac` | `boolean` | Auto-detected | Controls macOS copy and paste shortcut routes. When omitted, checks `navigator.userAgentData.platform` or `navigator.platform` against `/mac\|iphone\|ipad\|ipod/i`. |
| `shouldHandleKey` | `function` | `undefined` | Initial key interceptor callback taking a `KeyboardEvent`. Installed when `typeof options.shouldHandleKey === "function"`. |

### options.theme

`DEFAULT_THEME` in [web/canvas-renderer.js](../web/canvas-renderer.js) defines these properties. Any omitted property falls back to its default.

| Property | Type | Default |
|---|---|---|
| `background` | `string` | `"#0f1117"` |
| `foreground` | `string` | `"#e6edf3"` |
| `cursor` | `string` | `"#58a6ff"` |
| `cursorAccent` | `string` | `"#0f1117"` |
| `selection` | `string` | `"rgba(88, 166, 255, 0.32)"` |
| `searchMatch` | `string` | `"rgba(210, 153, 34, 0.35)"` |
| `searchMatchActive` | `string` | `"rgba(210, 153, 34, 0.72)"` |
| `scrollbarTrack` | `string` | `"rgba(255, 255, 255, 0.06)"` |
| `scrollbarThumb` | `string` | `"rgba(255, 255, 255, 0.28)"` |
| `palette` | `string[]` | 16 ANSI colors from index `0` to `15`: `["#1f242c", "#f85149", "#3fb950", "#d29922", "#58a6ff", "#bc8cff", "#39c5cf", "#b1bac4", "#6e7681", "#ff7b72", "#56d364", "#e3b341", "#79c0ff", "#d2a8ff", "#56d4dd", "#f0f6fc"]` |

## Viewer properties

| Property | Type | Description |
|---|---|---|
| `element` | `HTMLDivElement` | Root `div.termigan-root` element created inside `container`. Contains the `<canvas>` and hidden `<textarea class="termigan-input">`. |

## Control methods

### write(bytes)

Writes VT output into the WebAssembly engine and drains any replies queued by device queries, plus queued OSC 52 clipboard writes and OSC 133 shell integration prompt marks. When replies exist, it emits `"input"` synchronously, followed by `"clipboardWrite"` and `"commandMark"` events, before scheduling a frame render on the next animation frame.

- **Parameters.** `bytes` accepts a UTF-8 `string`, `Uint8Array`, `ArrayBuffer`, or array-like byte sequence accepted by `new Uint8Array(bytes)`.
- **Returns.** `undefined`. No-op after `dispose()`.

### reset()

Resets the WebAssembly terminal engine and keeps current `cols`, `rows`, and `scrollbackCap`. Clears any active selection, search highlights, hovered OSC 8 hyperlink, screen-reader announcement buffer, retained OSC 133 prompt marks, and queued OSC 52 clipboard writes, sets `scrollbackLen` and `scrollOffset` to `0`, emits `onScroll` / `onSelectionChange` if changed, and schedules a full frame render.

- **Returns.** `undefined`. No-op after `dispose()`.

### dispose()

Destroys the viewer instance. Cancels any queued `requestAnimationFrame`, stops any active cursor blink, drag auto-scroll, and screen-reader batch timers, disconnects `ResizeObserver`, removes DOM (including touch listeners and any screen-reader live region), `window` (`mousemove`, `mouseup`, `resize`, `keydown`, `keyup`, `blur`), `document.fonts` (`"loadingdone"`), `matchMedia` DPR, `contextmenu`, and `mouseleave` listeners, frees the WebAssembly terminal handle, and removes `element` from the DOM. Repeated calls have no effect.

- **Returns.** `undefined`.

### setRemoteSize(cols, rows)

Updates the remote session size used in `"mirror"` mode. `cols` is truncated to an integer and clamped to `1..=1024` (non-finite values fall back to `80`). `rows` is truncated to an integer and clamped to `2..=512` (non-finite values fall back to `24`).

If the remote dimensions changed, Termigan recomputes layout, resizes the engine grid if needed, and schedules a render. `setRemoteSize` never emits `"resize"`.

- **Returns.** `undefined`. No-op after `dispose()`.

### setSizeMode(mode)

Switches between `"mirror"` and `"fit"` size modes.

- In `"mirror"` mode, the terminal grid stays at the dimensions set by `cols`, `rows`, and `setRemoteSize`. Font size scales down toward `minFontSize` and canvas CSS dimensions scale down so the viewer fits the container with zero outer scrollbars. `"resize"` is never emitted.
- In `"fit"` mode, Termigan computes the columns and rows that fit inside the container at `fontSize` and sets canvas CSS scale to `1`. It resizes the terminal grid and emits `"resize"` when those grid dimensions change.

Throws an `Error` with message `Invalid size mode: <mode>` if `mode` is neither `"mirror"` nor `"fit"`.

- **Returns.** `undefined`. No-op after `dispose()`.

### proposeFitSize()

Measures the viewer container box. When `expanded` is `true`, it measures `window.innerWidth` and `window.innerHeight` instead. It returns the grid size that fits at `fontSize` without changing viewer state.

- **Returns.** `{ cols: number, rows: number }` clamped to `1..=1024` and `2..=512`. Falls back to `{ cols, rows }` of the current grid if the measured box has zero width or zero height.

### setExpanded(expanded)

Promotes the viewer into a full-window overlay or restores it inline. When `expanded` is `true`, Termigan sets `popover="manual"`, calls `showPopover()` when supported, and sets fixed `100vw` by `100vh` styles with `z-index: 2147483647`. When `expanded` is `false`, Termigan calls `hidePopover()`, removes the `popover` attribute, and restores `100%` relative sizing.

Focus on the hidden `<textarea>` stays intact across the transition. Layout and frame flush run synchronously before `"expanded"` listeners run. Expand and restore operations never reset the engine, drop bytes, or reconnect transports.

- **Parameters.** `expanded` is coerced with `Boolean(expanded)`. If the value equals the current expanded state, the call returns without invoking `onExpandedChange`.
- **Returns.** `undefined`. No-op after `dispose()`.

### scrollLines(delta)

Scrolls normal-screen scrollback relative to the current offset. Negative `delta` scrolls up into older scrollback (`scrollOffset` increases); positive `delta` scrolls down toward the live bottom (`scrollOffset` decreases). Truncates finite numbers via `Math.trunc` and clamps `scrollOffset` to `0..=scrollbackLen`. Emits `onScroll` and schedules a full render when `scrollOffset` changes.

- **Returns.** `undefined`. No-op after `dispose()`, on non-finite or zero `delta`, or while the alternate screen is active.

### scrollPages(delta)

Scrolls normal-screen scrollback by `Math.trunc(delta) * currentRows` lines. Negative `delta` scrolls up; positive `delta` scrolls down.

- **Returns.** `undefined`. No-op after `dispose()`, on non-finite or zero `delta`, or while the alternate screen is active.

### scrollToTop()

Sets `scrollOffset` to `scrollbackLen` on the normal screen, emitting `onScroll` and scheduling a full render if `scrollOffset` changed.

- **Returns.** `undefined`. No-op after `dispose()` or while the alternate screen is active.

### scrollToOffset(offset)

Sets `scrollOffset` directly, clamping finite numeric values to `0..=scrollbackLen`. Ignores `null`, `""`, booleans, and non-finite inputs. Emits `onScroll` and schedules a full render if `scrollOffset` changed.

- **Returns.** `undefined`. No-op after `dispose()` or while the alternate screen is active.

### scrollToBottom()

Sets `scrollOffset` to `0`, emitting `onScroll` and scheduling a full render if `scrollOffset` changed.

- **Returns.** `undefined`. No-op after `dispose()`.

### refit()

Re-measures base font metrics and runs layout reconciliation against the container on demand (for example, after toggling CSS visibility). Emits `onResize` only in `"fit"` mode when grid dimensions change, and schedules a full repaint if metrics or canvas size changed.

- **Returns.** `undefined`. No-op after `dispose()`.

### setTheme(theme)

Merges a partial or full theme object onto `DEFAULT_THEME`, rebuilds the 256-color palette, updates `element.style.background`, syncs default foreground/background RGB colors into WebAssembly for `OSC 10/11 ; ?` queries, and schedules a full repaint without resetting terminal state or scrollback.

- **Returns.** `undefined`. No-op after `dispose()`.

### setFontSize(px)

Updates the base font size in CSS pixels (clamped to at least `4`), refreshes measured metrics, re-runs layout (`onResize` fires in `"fit"` mode if dimensions change), and schedules a full repaint without resetting state.

- **Returns.** `undefined`. No-op after `dispose()`.

### setMinFontSize(px)

Updates the minimum font size floor in CSS pixels for `"mirror"` mode (clamped to at least `4` and capped at base `fontSize` during layout) and re-runs layout.

- **Returns.** `undefined`. No-op after `dispose()`.

### setFontFamily(family)

Updates the CSS font family string (ignoring blank strings), clears cached font strings, refreshes measured metrics, re-runs layout, and schedules a full repaint.

- **Returns.** `undefined`. No-op after `dispose()`.

### setBoldIsBright(enabled)

Toggles whether bold foreground ANSI indices `0..7` render using bright palette indices `8..15` and schedules a full repaint.

- **Returns.** `undefined`. No-op after `dispose()`.

### setScreenReaderMode(enabled)

Mounts or removes the visually hidden `div.termigan-sr-live` (`role="region"`, `aria-live="polite"`, `aria-atomic="false"`) accessibility output node at runtime. Dirty visible lines whose trimmed text changed are queued (capped at `64` lines) and flushed every `100 ms` (capped at `4,096` characters). Disabling cancels pending timers and removes the DOM node immediately.

- **Returns.** `undefined`. No-op after `dispose()`.

### focus()

Focuses the hidden `<textarea>` with `{ preventScroll: true }`.

- **Returns.** `undefined`. No-op after `dispose()`.

### blur()

Blurs the hidden `<textarea>`.

- **Returns.** `undefined`. No-op after `dispose()`.

### setKeyInterceptor(fn)

Replaces or clears the host key interceptor callback installed by `options.shouldHandleKey`.

- **Parameters.** Pass a callback that takes a `KeyboardEvent` and returns a string to intercept keys. Pass `null` or any non-function to clear the interceptor.
- **Returns.** `undefined`.

When the viewer has focus and is not inside an IME composition sequence, Termigan calls the interceptor on each `keydown` event. That call runs before modifier filters, copy or paste shortcuts, and VT key encoding. If the interceptor returns `"host"`, Termigan leaves `event.preventDefault()` uncalled, suppresses the next `input` event on the hidden `<textarea>`, and emits no `"input"` bytes. Any other return value lets Termigan process the key.

### sendKey(keySpec)

Encodes `keySpec` with the terminal's current modes and emits `"input"` with the resulting `Uint8Array` if at least one byte was produced. `sendKey` works whether or not the viewer has focus.

- **Parameters.** `keySpec` is an object with these properties:

| Property | Type | Required | Default | Description |
|---|---|---|---|---|
| `key` | `string` | Yes | `""` | Named VT key or single UTF-8 character. |
| `ctrl` | `boolean` | No | `false` | Sets the `ctrl` modifier bit, `4`. |
| `alt` | `boolean` | No | `false` | Sets the `alt` modifier bit, `2`. |
| `shift` | `boolean` | No | `false` | Sets the `shift` modifier bit, `1`. |
| `meta` | `boolean` | No | `false` | Sets the `meta` modifier bit, `8`. |

`core/KeyEncoder.roc` accepts these `key` values:

- **Named VT keys.** `"Enter"`, `"Tab"`, `"Escape"`, `"Backspace"`, `"ArrowUp"`, `"ArrowDown"`, `"ArrowLeft"`, `"ArrowRight"`, `"Home"`, `"End"`, `"Insert"`, `"Delete"`, `"PageUp"`, `"PageDown"`, and `"F1"` through `"F12"`.
- **Single ASCII byte.** Any 1-byte UTF-8 character including `" "`. When `ctrl` is `true`, it maps ASCII letters `a` through `z`, `A` through `Z`, and control characters `" "`, `"@"`, `"2"`, ``"`"``, `"["`, `"3"`, `"\\"`, `"4"`, `"]"`, `"5"`, `"^"`, `"6"`, `"_"`, `"/"`, `"7"`, and `"8"`.
- **Single multibyte UTF-8 character.** Any single 2-byte, 3-byte, or 4-byte UTF-8 character when `ctrl` is `false`.

Other strings, such as empty strings and unrecognized key names, encode to `Uint8Array(0)` and do not emit `"input"`.

- **Returns.** `undefined`. No-op after `dispose()`.

### paste(text)

Programmatically encodes `text` using the terminal's current bracketed paste mode (normalizing line endings to `\r` and stripping `0x1b` and UTF-8 `[0xc2, 0x9b]` when bracketed paste is active) and emits `"input"`. Works whether or not the viewer has focus. Clears any active selection and scrolls to the bottom before emitting.

- **Returns.** `undefined`. No-op after `dispose()`, for non-string inputs, or for empty strings.

### getBufferText()

Extracts the full live buffer text (scrollback plus active screen on the normal screen; active screen only on the alternate screen), joining soft-wrapped rows without newlines, preserving grapheme clusters, and trimming trailing spaces on unwrapped rows. Reflects writes immediately before the next animation frame.

- **Returns.** `string`. Returns `""` after `dispose()`.

### getText(range)

Extracts text across `{ startRow, startCol, endRow, endCol }` using `0`-based absolute row indices (`0..scrollbackLen + rows - 1` on normal screen; `0..rows - 1` on alternate screen). Coordinates are truncated to non-negative integers, clamped to active buffer bounds, and normalized when reversed.

- **Returns.** `string`. Returns `""` after `dispose()` or when `range` is not an object.

### selectAll()

Selects the full active buffer (`row 0, col 0` through the bottom-right visible cell), repaints cached rows, and triggers `onSelectionChange`.

- **Returns.** `undefined`. No-op after `dispose()`.

### clearSelection()

Clears any active mouse or programmatic selection, stops any active drag-edge auto-scroll timer, repaints cached rows, and triggers `onSelectionChange(false)` when a selection was active.

- **Returns.** `undefined`. No-op after `dispose()`.

### findText(query, options)

Runs bounded pure-Roc substring search across the active buffer (scrollback plus grid on the normal screen; grid only on the alternate screen), joining soft-wrapped logical lines, excluding trailing synthetic wide-character wrap padding, and preserving grapheme clusters. Queries are capped at `256` UTF-8 bytes.

- **Parameters.** `query` is a non-empty UTF-8 `string`. `options` accepts `{ caseSensitive?: boolean, maxMatches?: number }` (defaults: `caseSensitive = false` folding ASCII and Latin-1 uppercase letters, `maxMatches = 1000`, capped at `4096`).
- **Returns.** `TermiganSearchMatch[]` (`{ startRow, startCol, endRow, endCol }` with inclusive `endCol` covering both cells of wide glyphs). On the normal screen, `startRow` and `endRow` are monotonic row indices (`evictedTotal + absRow`) that remain stable across scrollback eviction. Returns `[]` after `dispose()`, on empty/oversized queries, or when `maxMatches <= 0`.

### setSearchHighlights(matches, activeIndex)

Renders canvas highlight overlays (underneath active selection) for the given monotonic match ranges (capped at `4096`), painting `matches[activeIndex]` with `theme.searchMatchActive` and other matches with `theme.searchMatch`.

- **Parameters.** `matches` is an array of `{ startRow, startCol, endRow, endCol }`. `activeIndex` defaults to `-1` (no active match).
- **Returns.** `undefined`. No-op after `dispose()`.

### clearSearchHighlights()

Clears all canvas search highlight overlays and repaints cached rows.

- **Returns.** `undefined`. No-op after `dispose()`.

### getSelectedText()

Extracts the active mouse selection from the WebAssembly engine. It joins soft-wrapped rows without newlines, preserves grapheme clusters, and trims spaces at the ends of unwrapped rows. Active selections shift automatically as scrollback rows evict, double-click selects whole words by grid column across wide glyphs and grapheme clusters, and triple-click selects full soft-wrapped logical lines.

- **Returns.** `string`. Returns `""` when no selection is active.

### getPromptMarks()

Returns all retained `OSC 133` normal-screen shell integration marks that have not been evicted from scrollback (capped at 1,024 marks). Each mark has `{ kind: "A" | "B" | "C" | "D", exitCode: number | null, row: number, col: number }`, where `row` is a monotonic row index anchored to `evictedCount + scrollbackLen + cursorRow`.

- **Returns.** `TermiganPromptMark[]`. Returns `[]` after `dispose()`.

### getLastCopiedText()

Returns the text most recently copied by `Ctrl+Shift+C`, `Cmd+C`, `Ctrl+C` over an active selection, or a browser `copy` event on the viewer.

- **Returns.** `string`. Returns `""` before any copy occurs.

### getState()

Returns a snapshot object with the viewer's current dimensions, mode, scroll state, font size, screen buffer, and focus state.

| Field | Type | Description |
|---|---|---|
| `cols` | `number` | Current terminal grid width in columns. |
| `rows` | `number` | Current terminal grid height in rows. |
| `sizeMode` | `"mirror"` or `"fit"` | Active viewport size mode. |
| `expanded` | `boolean` | Whether the full-window popover overlay is active. |
| `scrollOffset` | `number` | Lines scrolled up from the live bottom. Zero when at the bottom. |
| `scrollbackLen` | `number` | Current number of lines stored in the normal scrollback buffer. |
| `fontSize` | `number` | Active rendered font size in CSS pixels. |
| `altScreen` | `boolean` | Whether the alternate screen buffer is active. |
| `focused` | `boolean` | Whether the viewer's hidden `<textarea>` has focus, which includes active IME composition. |

## Event subscriptions

Every event method adds `fn` to an internal `Set`. Each method returns an unsubscribe function that removes `fn` from that set and returns a `boolean`.

### onInput(fn)

Registers `fn(bytes)` to receive `Uint8Array` payloads intended for the remote terminal backend. Termigan emits `"input"` from these sources:

- Encoded keys and typed characters from the focused `<textarea>` (honoring active Kitty keyboard protocol flags `CSI > / = / < / ? u` and xterm `modifyOtherKeys` `CSI > 4 ; m` / `CSI ? 4 m`, or legacy VT sequences when inactive).
- Focus-in (`\x1b[I`) and focus-out (`\x1b[O`) reports when `DEC ?1004h` focus reporting is active.
- Committed IME composition text from `compositionend`.
- Pasted text normalized to `\r` line endings. When bracketed paste mode is active, raw `0x1b` (`ESC`) and UTF-8 C1 CSI (`[0xc2, 0x9b]`) sequences (including synthesized pairs across stripped `0x1b` bytes) are stripped before wrapping in `\x1b[200~` and `\x1b[201~`, while all valid multibyte UTF-8 characters (including those containing continuation byte `0x9b`) remain intact.
- Mouse button, drag motion (`?1002h`/`?1003h`), and unpressed hover motion (`?1003h`, `button = 3`, code `35` inside the canvas) sequences when DEC mouse mode is active and `Shift` is not held, deduplicating consecutive identical `(col, row, button, mods)` motion events. The browser `contextmenu` is suppressed while mouse mode is active unless `Shift` is held.
- Wheel scroll sequences on the alternate screen, or on the normal screen when DEC mouse mode is active and `Shift` is not held (`Shift+wheel` scrolls normal scrollback).
- Calls to `sendKey(keySpec)`.
- Device replies drained synchronously when `write(bytes)` runs: primary DA (`CSI ? 62 ; 22 c`), secondary DA (`CSI > 0 ; 10 ; 1 c`), DSR (`CSI 0 n`), CPR (`CSI row ; col R`), `OSC 10 ; ?` and `OSC 11 ; ?` theme color replies (`OSC 10/11;rgb:rrrr/gggg/bbbb` preserving the request's `BEL` or `ST` terminator), and `DECRQM` (`CSI ? Ps ; Pm $ y` and `CSI Ps ; Pm $ y`).

- **Returns.** Unsubscribe function.

### onFocus(fn)

Registers `fn()` to run when the hidden `<textarea>` gains focus from the unfocused state.

- **Returns.** Unsubscribe function.

### onBlur(fn)

Registers `fn()` to run when the hidden `<textarea>` loses focus while focused or in IME composition.

- **Returns.** Unsubscribe function.

### onResize(fn)

Registers `fn(cols, rows)` to run when `"fit"` mode computes new grid dimensions. Never fires while `sizeMode` is `"mirror"`.

- **Returns.** Unsubscribe function.

### onExpandedChange(fn)

Registers `fn(expanded)` to run when `setExpanded(expanded)` changes the expanded state. Receives the new `boolean` value.

- **Returns.** Unsubscribe function.

### onTitleChange(fn)

Registers `fn(title)` to run at frame flush when an OSC `0` or OSC `2` sequence changes the terminal title sequence counter. Receives the UTF-8 title `string`.

- **Returns.** Unsubscribe function.

### onBell(fn)

Registers `fn()` to run at frame flush when C0 `BEL` (`0x07`) increments the bell sequence counter (coalesced per frame; OSC strings terminated by `BEL` do not emit `onBell`).

- **Returns.** Unsubscribe function.

### onLinkClick(fn)

Registers `fn({ url, id, event })` to run when the user left-clicks an `OSC 8` hyperlink while holding `Cmd` (macOS) or `Ctrl` (other platforms). Hovering an `OSC 8` link with that modifier switches the cursor to `"pointer"` and underlines only the hovered link span. Termigan never opens URLs directly; the host controls navigation policy.

- **Returns.** Unsubscribe function.

### onClipboardWrite(fn)

Registers `fn({ selection, text })` to run synchronously inside `write(bytes)` for valid `OSC 52` write requests (strict RFC 4648 base64, capped at 4,096 decoded UTF-8 bytes, queue capped at 16 entries). `OSC 52` clipboard queries (`payload === "?"`) are always ignored and never trigger reads or replies.

- **Returns.** Unsubscribe function.

### onCommandMark(fn)

Registers `fn({ kind, exitCode, row, col })` to run synchronously inside `write(bytes)` when a normal-screen `OSC 133 ; A | B | C | D` shell integration marker arrives. `exitCode` is a signed 32-bit integer on `D` when a strict decimal exit code is supplied, or `null` otherwise.

- **Returns.** Unsubscribe function.

### onScroll(fn)

Registers `fn({ scrollOffset, scrollbackLen })` to run whenever `scrollOffset` or `scrollbackLen` changes from the previous emitted snapshot (covering programmatic scroll methods, wheel scroll, scrollbar drag, input auto-scroll, `reset()`, and frame-flush scrollback updates).

- **Returns.** Unsubscribe function.

### onSelectionChange(fn)

Registers `fn(hasSelection)` (`boolean`) to run whenever active selection presence or normalized selection bounds change (covering mouse drag, double-click, triple-click, `selectAll()`, `clearSelection()`, copy/input clears, resize, `reset()`, alt-screen switches, and scrollback eviction).

- **Returns.** Unsubscribe function.

## attachPtySocket(viewer, socket, options)

```js
const detach = attachPtySocket(viewer, socket, options);
```

Optional transport adapter in [web/pty-socket.js](../web/pty-socket.js) (re-exported from `"termigan"`). Connects a host-owned `WebSocket` (or compatible socket object) to the viewer's public API (`write`, `setRemoteSize`, `onInput`, `onResize`) without touching `createTermiganViewer` or taking ownership of socket lifecycle events.

### Behavior

- Sets `socket.binaryType = "arraybuffer"` when writable.
- Registers its listener via `socket.addEventListener("message", ...)` and never overwrites `socket.onmessage`, leaving host listeners on `open`, `message`, `close`, and `error` intact.
- By default, binary frames (`ArrayBuffer`, `ArrayBufferView`, or `Blob`) forward to `viewer.write(...)`. String frames that parse as JSON `{ type: "size", cols, rows }` with positive finite numbers forward to `viewer.setRemoteSize(cols, rows)`. Other string frames forward to `viewer.write(data)`.
- Forwards `viewer.onInput(bytes)` to `socket.send(bytes)` and `viewer.onResize(cols, rows)` to `socket.send(encodeResize(cols, rows))` only while attached and `socket.readyState === OPEN`.
- Returns an idempotent `detach()` function that removes the `message`, `onInput`, and `onResize` listeners. `detach()` never calls `socket.close()`, and drops any in-flight `Blob` reads that resolve after detachment.

### Options

| Option | Type | Default | Behavior |
|---|---|---|---|
| `bidirectional` | `boolean` | `true` | When `false`, skips `onInput` and `onResize` subscriptions so the viewer is read-only and never calls `socket.send`. |
| `decodeMessage` | `(data: unknown) => { type: "output", bytes } \| { type: "size", cols, rows } \| null \| undefined` | Default PTY decoder | Overrides inbound message decoding for custom protocols such as `ttyd` or Kubernetes exec. |
| `encodeResize` | `((cols: number, rows: number) => frame) \| null` | `(cols, rows) => JSON.stringify({ type: "resize", cols, rows })` | Encodes outbound `onResize` frames. Pass `null` to disable outbound resize messages. |

## Custom element `<termigan-viewer>`

`TermiganViewerElement` extends `HTMLElement` and is registered as `<termigan-viewer>`.

### Attributes

`TermiganViewerElement.observedAttributes` observes `cols`, `rows`, `size-mode`, `font-size`, `min-font-size`, `font-family`, and `expanded`. Initial attributes are read in `connectedCallback()`; runtime updates apply immediately once initialization resolves (and any change made while initializing is reconciled when ready).

| Attribute | Option / Method mapped | Observed | Default | Parsing |
|---|---|---|---|---|
| `wasm-url` | `wasmUrl` | No | `new URL("../dist/termigan.wasm", import.meta.url)` | Raw attribute value, or default resolved relative to `web/termigan.js` when absent or empty. |
| `scrollback-cap` | `scrollbackCap` | No | `10000` | Non-negative finite integer (truncated); allows `0`. |
| `cols` | `cols` / `setRemoteSize(cols, null)` | Yes | `80` | `Number(attr) \|\| 80` (clamped `1..=1024`). |
| `rows` | `rows` / `setRemoteSize(null, rows)` | Yes | `24` | `Number(attr) \|\| 24` (clamped `2..=512`). |
| `size-mode` | `setSizeMode(mode)` | Yes | `"mirror"` | `"mirror"` or `"fit"` (other values ignored). |
| `font-size` | `fontSize` / `setFontSize(px)` | Yes | `13` | `Number(attr) \|\| 13`. |
| `min-font-size` | `minFontSize` / `setMinFontSize(px)` | Yes | `6` | `Number(attr) \|\| 6`. |
| `font-family` | `fontFamily` / `setFontFamily(family)` | Yes | Default monospace stack | Trimmed non-empty string. |
| `expanded` | `setExpanded(bool)` | Yes | `false` | Present and not `"false"` -> `true`; absent or `"false"` -> `false`. |

When connected, the element sets `style.display` to `"block"` if unset and sets `style.overflow` to `"hidden"`.

### ready()

Returns the `Promise` started by `connectedCallback()`. The promise resolves to the `TermiganViewer` object returned by `createTermiganViewer`, or `null` if the element disconnects before initialization completes. Returns `null` if called before `connectedCallback()` or after `disconnectedCallback()`.

### Example

```html
<termigan-viewer id="pane" cols="80" rows="24" font-size="13"></termigan-viewer>
<script type="module">
	import "termigan";

	const el = document.getElementById("pane");
	const viewer = await el.ready();
	viewer.onInput((bytes) => console.log(bytes));
	viewer.write("Ready\r\n");
</script>
```
