# State chart: Gateway G6 (PtySocketBridge)

## States

- `bridgeState`: `attached` -> `detached` (one-way, idempotent `detach()`).
- `socketState`: `connecting` -> `open` -> `closing` -> `closed` (owned by host; bridge never closes socket).
- `pendingBlobs`: count of in-flight async `Blob.arrayBuffer()` reads.

## Transitions

```
[attachPtySocket(viewer, socket, options)]
  -> attached (messageListenerBound = TRUE, inputListenerBound = bidirectional, resizeListenerBound = bidirectional && resizeEnabled)

attached + socket "message" (binary / plain text) -> viewer.write(...)
attached + socket "message" (JSON size)           -> viewer.setRemoteSize(cols, rows)
attached + socket "message" (Blob)                -> pendingBlobs + 1
pendingBlobs > 0 resolves while attached          -> viewer.write(bytes)
pendingBlobs > 0 resolves while detached          -> dropped (no effect)
attached + viewer.onInput while socket OPEN       -> socket.send(bytes)
attached + viewer.onResize while socket OPEN      -> socket.send(encodedResize)
attached + detach()                               -> detached (unbinds message, onInput, onResize; never closes socket)
detached + detach()                               -> detached (idempotent no-op)
```

## Invariants checked in TLA+

- `BridgeNeverClosesSocket`: the bridge never calls `socket.close()`.
- `ListenersMatchState`: every listener is bound only when attached and enabled by options; `detached` has zero bound listeners.
- `NoEffectWhenDetached`: after `detach()`, including when in-flight `Blob` reads resolve later, zero viewer or socket effects occur.
- `SendRequiresOpenAndAttached`: `socket.send` occurs only when attached, bidirectional, and `socket.readyState === OPEN`.
- `ReadOnlyNeverSends`: when `bidirectional` is `false`, `socket.send` never occurs.
- `ResizeDisabledNeverSendsResize`: when `encodeResize` is `null`, resize frames are never sent.
