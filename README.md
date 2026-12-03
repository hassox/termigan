<p align="center">
  <img src="assets/logo.svg" alt="Termigan logo" width="128">
</p>

<h1 align="center">Termigan</h1>

<p align="center">
  <strong>A standalone browser terminal viewer that scales, zooms, and obeys your app.</strong>
</p>

<p align="center">
  Pure Roc 0.1.0 compiled to a 117 KB zero-import WebAssembly binary · Zero runtime dependencies · 5 TLA+ verified gateways
</p>

<p align="center">
  <a href="https://github.com/hassox/termigan/actions/workflows/ci.yml"><img src="https://github.com/hassox/termigan/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

<p align="center">
  <a href="#quick-start">Quick Start</a> ·
  <a href="#why-termigan">Why Termigan</a> ·
  <a href="#step-by-step-guide">Step-by-Step Guide</a> ·
  <a href="#try-the-live-demo">Live Demo</a> ·
  <a href="docs/api.md">API Reference</a> ·
  <a href="docs/architecture.md">Architecture</a>
</p>

![Termigan demo with a scaled 120x36 Mirror pane on the left, a Fit pane running Roc and WebAssembly tests on the top right, and vim on the bottom right](assets/screenshot.png)

<p align="center">
  <em>Left pane shows a 120x36 remote terminal in mirror mode scaled cleanly into a split pane with zero scrollbars. Top right runs Roc and WebAssembly tests in fit mode. Bottom right runs vim in fit mode using the alternate screen buffer.</em>
</p>

---

## Quick Start

Install the package:

```sh
npm install termigan
```

Mount a terminal in four lines. You do not need to configure `cols`, `rows`, or a `wasmUrl` path.

```js
import { createTermiganViewer } from "termigan";

const viewer = await createTermiganViewer(document.getElementById("terminal"));
viewer.write("Hello from \x1b[1;34mTermigan\x1b[0m\r\n");
```

Prefer declarative HTML? Use the built-in `<termigan-viewer>` custom element.

```html
<termigan-viewer id="terminal" style="width: 640px; height: 360px"></termigan-viewer>
<script type="module">
  import "termigan";

  const viewer = await document.getElementById("terminal").ready();
  viewer.write("Ready.\r\n");
</script>
```

The package bundles the browser ES modules, TypeScript declarations, and the prebuilt `dist/termigan.wasm` binary. `createTermiganViewer` resolves `dist/termigan.wasm` relative to `web/termigan.js` through `import.meta.url`, so Vite, esbuild, Rollup, Webpack 5, and direct browser imports work out of the box.

## Why Termigan

Most browser terminal widgets assume they own the window. Put one in a dashboard tile, a split workspace, or a shared session monitor and you end up fighting scrollbars, unwanted PTY resizes, dropped connections on fullscreen zoom, and stolen keyboard shortcuts.

Termigan separates the terminal engine from application policy. Your app owns WebSockets, tabs, splits, and shortcuts. Termigan handles VT parsing, screen state, reflow, and high-DPI canvas rendering.

| Problem | How Termigan handles it |
|---|---|
| Watching a 200x60 terminal in a 360px tile | Default `"mirror"` mode keeps the 200x60 grid intact, shrinks the font and canvas cleanly with zero scrollbars, and never resizes the remote PTY. |
| Resizing the browser window or dragging splits | `ResizeObserver` rescales `"mirror"` panes live without sending `SIGWINCH`, or reflows soft-wrapped lines and emits `onResize` in `"fit"` mode. |
| Zooming a terminal to full window | `setExpanded(true)` promotes the existing viewer root into the browser's CSS Top Layer using HTML Popover. Zero reconnects, zero dropped bytes, focus preserved. |
| Leader keys and browser-reserved chords | `shouldHandleKey` lets your app claim shortcuts before encoding. `sendKey` injects `Ctrl+W` or mode-aware VT keys from host chords or toolbar buttons. |
| Multiple terminals on one page | Every viewer owns its own 117 KB WebAssembly instance, `<canvas>`, and hidden `<textarea>`. Ten panes share zero parser, mode, or scrollback state. |
| Correctness and memory safety | Five component gateways are model-checked in TLA+ with `everystate`, and `dispose()` releases every WebAssembly byte back to zero. |

## Step-by-Step Guide

Start with the four-line viewer above and layer in only what your app needs.

### Step 1. Wire a live byte stream

Termigan is transport-agnostic. Feed raw terminal bytes into `viewer.write(...)` and forward `viewer.onInput(...)` bytes to your WebSocket, WebTransport, or Worker.

```js
import { createTermiganViewer } from "termigan";

const viewer = await createTermiganViewer(document.getElementById("terminal"));
const socket = new WebSocket("ws://127.0.0.1:8080/ws/pty");
socket.binaryType = "arraybuffer";

socket.addEventListener("message", (event) => {
  viewer.write(new Uint8Array(event.data));
});

const stopInput = viewer.onInput((bytes) => {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(bytes);
  }
});
```

### Step 2. Follow a remote owner's dimensions without fighting them

When a remote PTY, CI job, or shared `tmux` session runs at a different size (for example 200x60), report its dimensions with `setRemoteSize(cols, rows)`.

```js
socket.addEventListener("message", (event) => {
  if (typeof event.data === "string") {
    const msg = JSON.parse(event.data);
    if (msg.type === "size") {
      viewer.setRemoteSize(msg.cols, msg.rows);
    }
    return;
  }
  viewer.write(new Uint8Array(event.data));
});
```

Because Termigan starts in `"mirror"` mode, it matches the remote 200x60 grid cell for cell so cursor positioning, `vim`, and tables line up accurately. It shrinks the font toward `minFontSize` (and scales the canvas CSS box down if the container gets even smaller) so the whole screen stays visible with zero scrollbars. Resizing the page or dragging a split rescales the view live and never sends a resize back to the remote owner.

### Step 3. Take over PTY sizing when you want `"fit"` mode

When the user switches from watching a session to driving it directly, hand resize control to the container with `setSizeMode("fit")`. Call `proposeFitSize()` first if you want to preview the resulting grid before switching.

```js
const preview = viewer.proposeFitSize();

const stopResize = viewer.onResize((cols, rows) => {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify({ type: "resize", cols, rows }));
  }
});

fitButton.addEventListener("click", () => {
  viewer.setSizeMode("fit");
});

mirrorButton.addEventListener("click", () => {
  viewer.setSizeMode("mirror");
});
```

In `"fit"` mode, container and window resizes compute how many columns and rows fit at `fontSize`, reflow soft-wrapped lines inside WebAssembly, and emit `onResize(cols, rows)` only when the grid dimensions change. Switching back to `"mirror"` immediately snaps back to the latest `setRemoteSize` dimensions.

### Step 4. Expand any pane full-window without reconnecting

Promote a small tile straight into a full-viewport overlay with `setExpanded(true)` and drop it back into its slot with `setExpanded(false)`.

```js
expandButton.addEventListener("click", () => {
  viewer.setExpanded(!viewer.getState().expanded);
});

viewer.onExpandedChange((expanded) => {
  expandButton.textContent = expanded ? "Restore" : "Expand";
});
```

Termigan opens the live viewer root in the browser's CSS Top Layer via `showPopover()`. The WebAssembly instance, WebSocket, scrollback history, and `<textarea>` focus remain untouched. A shrunk `"mirror"` tile expands straight back up to crisp full-size text, while a `"fit"` pane recalculates the larger full-window grid automatically.

### Step 5. Own keyboard routing and inject reserved chords

Intercept leader keys or app shortcuts before Termigan processes them, and send browser-reserved keys like `Ctrl+W` from your own UI or leader bindings.

```js
viewer.setKeyInterceptor((event) => {
  if (event.ctrlKey && event.key === "`") {
    return "host";
  }
  return "terminal";
});

ctrlWButton.addEventListener("click", () => {
  viewer.sendKey({ key: "w", ctrl: true });
});
```

Returning `"host"` leaves the key untouched for your page and suppresses any leaked printable input on the hidden `<textarea>`. `sendKey` encodes named keys and modifiers using the terminal's live DEC modes (such as application cursor keys in `vim` or `less`) even when the terminal does not have focus.

### Step 6. Clean up on unmount

```js
stopInput();
stopResize();
socket.close();
viewer.dispose();
```

`dispose()` cancels pending animation frames, disconnects `ResizeObserver`, removes DOM and window listeners, removes the viewer root, and frees the WebAssembly terminal handle down to 0 live bytes.

## Try the Live Demo

This repository includes a full multi-tab, draggable split-pane reference host in [host/index.html](host/index.html) and [host/pty-server.py](host/pty-server.py) that combines all six steps above with a floating top-layer hover bar and tmux-style `Ctrl+\`` leader chords (`h`/`j`/`k`/`l`, `o`, `;`, `%`, `"`, `z`, `x`, `c`, `n`, `p`, `1`..`9`).

```sh
make install
make demo
```

Open `http://127.0.0.1:8080` in your browser. Run `make doctor` instead of `make install` to check your local toolchain (`roc`, `everystate`, `clang`, `node`, `python3`, and Chrome or Chromium) without modifying your system.

## Development

| Command | What it runs |
|---|---|
| `make install` | Installs Roc `0.1.0` and `everystate` if absent and checks system dependencies. |
| `make build` | Compiles `platform/host.c` and the Roc core to `dist/termigan.wasm`. |
| `make test` | Runs all 5 TLA+ models, Roc format and unit tests, Node WebAssembly and state tests, and headless Chrome suites. |
| `make test-pack` | Builds the npm tarball in a temp directory, validates packaged files, and executes a WASM roundtrip from the unpacked bundle. |
| `make demo` | Builds `dist/termigan.wasm` and serves the local PTY demo at `http://127.0.0.1:8080`. |

## Documentation

- [API Reference](docs/api.md) covers every factory option, theme field, control method, event callback, state snapshot field, and `<termigan-viewer>` attribute.
- [Architecture Guide](docs/architecture.md) covers the four-layer boundary, `Box(Terminal)` ownership transfer, binary dirty-row frames, and the five TLA+ gateway models.
