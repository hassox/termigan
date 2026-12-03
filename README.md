<img src="assets/logo.svg" alt="Termigan logo" width="120">

# Termigan

Termigan is a browser terminal viewer whose VT engine is pure Roc compiled to a 117 KB WebAssembly binary with zero imports.

You embed Termigan to handle VT parsing, screen state, reflow, and canvas painting while your host page controls layout, transport, and shortcuts. Your host page owns WebSockets, tabs, split panes, and keybindings. Termigan provides the viewer mechanisms and leaves application policy to you.

## Why Termigan exists

Browser terminal widgets often embed layout rules, resize observers that fight host panels, and custom shortcut layers that steal keys from your app. Termigan separates those policies from the terminal viewer.

- **One viewer equals one terminal stream.** Each `createTermiganViewer` call gets its own WebAssembly instance, `<canvas>`, and hidden input element. Multiple viewers run side by side on one page with zero shared parser, mode, or scrollback state.
- **Mirror mode or fit mode.** In `mirror` mode, which is the default, a 180x80 remote terminal scales down to fit a small container without resizing the remote PTY, disturbing other viewers, or adding outer scrollbars. Switch to `fit` mode to measure the container, resize the grid to match, and emit `onResize` to your backend.
- **Full-window expansion without reconnects.** Call `setExpanded(true)` to promote the live viewer root into the browser's CSS Top Layer using HTML Popover. The WebAssembly instance and DOM element stay mounted, so your session keeps its byte stream, scrollback history, and focus with zero dropped bytes or reconnects.
- **Host-first key routing.** Pass `shouldHandleKey` in options or call `setKeyInterceptor` to claim leader keys and app shortcuts before Termigan encodes a `keydown` event. Call `sendKey` from host chords or buttons to inject mode-aware VT bytes (including browser-reserved chords like `Ctrl+W`) even when the terminal lacks focus.

## Install

Install the npm package when embedding Termigan in a web app:

```sh
npm install termigan
```

The package ships the browser ES modules, TypeScript declarations, and the prebuilt `dist/termigan.wasm` binary. `createTermiganViewer` resolves `dist/termigan.wasm` relative to `web/termigan.js` through `import.meta.url`, so callers can omit `wasmUrl` in bundlers such as Vite, esbuild, Rollup, and Webpack 5 or pass a custom `wasmUrl` when hosting the binary on a CDN.

## Local development

Check your local toolchain and install Roc `0.1.0` or `everystate` if absent:

```sh
make install
```

Run `make doctor` instead if you want to check `roc`, `everystate`, `clang`, `node`, `python3`, and Chromium without modifying your system.

Build `dist/termigan.wasm` and start the local PTY demo server at `http://127.0.0.1:8080`:

```sh
make demo
```

Open `http://127.0.0.1:8080` in your browser for a multi-tab, split-pane demo powered by [host/pty-server.py](host/pty-server.py) and [host/index.html](host/index.html). Use `Ctrl+\`` as the tmux-style leader key for panes (`h`/`j`/`k`/`l`, `o`, `;`, `%`, `"`, `z`, `x`) and tabs (`c`, `n`, `p`, `1`..`9`).

Run the formal models, Roc format check, Roc tests, Node WebAssembly and state tests, and headless Chromium verification suite:

```sh
make test
```

Build and verify the npm package tarball locally:

```sh
make test-pack
make pack
```

## Caller's side

Import `createTermiganViewer` from `"termigan"` (or directly from [web/termigan.js](web/termigan.js)), mount it inside any sized container element, and wire your transport and shortcut callbacks:

```js
import { createTermiganViewer } from "termigan";

const container = document.getElementById("terminal-pane");

const viewer = await createTermiganViewer(container, {
	cols: 80,
	rows: 24,
	scrollbackCap: 10000,
	fontSize: 13,
	shouldHandleKey(event) {
		if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === "e") {
			return "host";
		}
		return "terminal";
	},
});

const socket = new WebSocket("ws://127.0.0.1:8080/ws/pty?cols=80&rows=24");
socket.binaryType = "arraybuffer";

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

const stopInput = viewer.onInput((bytes) => {
	if (socket.readyState === WebSocket.OPEN) {
		socket.send(bytes);
	}
});

const stopResize = viewer.onResize((cols, rows) => {
	if (socket.readyState === WebSocket.OPEN) {
		socket.send(JSON.stringify({ type: "resize", cols, rows }));
	}
});

window.addEventListener("keydown", (event) => {
	if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === "e") {
		event.preventDefault();
		viewer.setExpanded(!viewer.getState().expanded);
	}
});

document.getElementById("fit-btn").addEventListener("click", () => {
	viewer.setSizeMode("fit");
});

document.getElementById("ctrlc-btn").addEventListener("click", () => {
	viewer.sendKey({ key: "c", ctrl: true });
});

function teardown() {
	stopInput();
	stopResize();
	socket.close();
	viewer.dispose();
}
```

## Documentation

- Read the [API reference](docs/api.md) for every factory option, control method, event callback, state field, and custom element attribute.
- Read the [architecture guide](docs/architecture.md) for the four-layer boundary, `Box(Terminal)` ownership transfer, binary dirty-row frames, and the five TLA+ gateway models.
