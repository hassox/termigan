# PTY Socket Bridge Requirements

## Gateway G6: Host Socket <-> Viewer Adapter (`web/pty-socket.js`)

- **REQ-060 (External gateway).** `attachPtySocket(viewer, socket, options?)` lives in `web/pty-socket.js`, is re-exported from `web/termigan.js`, and calls only public viewer methods (`write`, `setRemoteSize`, `onInput`, `onResize`). `createTermiganViewer` has zero WebSocket code.
- **REQ-061 (Non-destructive socket listener).** `attachPtySocket` sets `socket.binaryType = "arraybuffer"` when writable and registers its handler via `socket.addEventListener("message", onMessage)`. It never overwrites `socket.onmessage` and never closes `socket`.
- **REQ-062 (Inbound message decoding).** While attached, incoming `message` events decode as follows:
  - Binary payloads (`ArrayBuffer`, `ArrayBufferView`, or `Blob` via async `arrayBuffer()`) forward to `viewer.write(...)`. If `detach()` runs while a `Blob` read is pending, the resolved bytes are dropped without calling `viewer.write`.
  - String payloads that parse as JSON `{ type: "size", cols, rows }` with finite positive numbers `cols` and `rows` forward to `viewer.setRemoteSize(cols, rows)`. Other string payloads forward as terminal output to `viewer.write(data)`.
  - If `options.decodeMessage(data)` is provided, it overrides default decoding for non-`Blob` payloads (and for the `ArrayBuffer` produced by a `Blob`), returning `{ type: "output", bytes }`, `{ type: "size", cols, rows }`, or `null`/`undefined` (ignored).
- **REQ-063 (Outbound input and resize gating).**
  - When `options.bidirectional !== false` (default `true`), `viewer.onInput(bytes)` calls `socket.send(bytes)` only while attached and `socket.readyState === OPEN`.
  - When `options.bidirectional === false`, no `onInput` or `onResize` listeners are registered and `socket.send` is never called.
  - When `options.bidirectional !== false` and `options.encodeResize !== null`, `viewer.onResize(cols, rows)` encodes with `options.encodeResize` (default `(cols, rows) => JSON.stringify({ type: "resize", cols, rows })`) and calls `socket.send(frame)` only if `frame != null`, attached, and `socket.readyState === OPEN`.
- **REQ-064 (Idempotent detach).** `attachPtySocket` returns `detach()`. Calling `detach()` once unsubscribes `message`, `onInput`, and `onResize`, transitions to `Detached`, and never calls `socket.close()`. Repeated calls are no-ops. No viewer or socket side effects occur after `detach()`.
