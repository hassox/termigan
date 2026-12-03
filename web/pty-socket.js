function defaultDecodeMessage(data) {
    if (typeof data === "string") {
        try {
            const msg = JSON.parse(data);
            if (
                msg &&
                typeof msg === "object" &&
                msg.type === "size" &&
                Number.isFinite(msg.cols) &&
                Number.isFinite(msg.rows) &&
                msg.cols > 0 &&
                msg.rows > 0
            ) {
                return { type: "size", cols: msg.cols, rows: msg.rows };
            }
        } catch {}
        return { type: "output", bytes: data };
    }
    if (data instanceof ArrayBuffer) {
        return { type: "output", bytes: new Uint8Array(data) };
    }
    if (ArrayBuffer.isView(data)) {
        return {
            type: "output",
            bytes: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
        };
    }
    return null;
}

function defaultEncodeResize(cols, rows) {
    return JSON.stringify({ type: "resize", cols, rows });
}

function isSocketOpen(socket) {
    const openState = typeof socket.OPEN === "number" ? socket.OPEN : 1;
    return socket.readyState === openState;
}

export function attachPtySocket(viewer, socket, options = {}) {
    const bidirectional = options.bidirectional !== false;
    const decodeMessage =
        typeof options.decodeMessage === "function" ? options.decodeMessage : defaultDecodeMessage;
    const encodeResize =
        options.encodeResize === null
            ? null
            : typeof options.encodeResize === "function"
              ? options.encodeResize
              : defaultEncodeResize;

    try {
        if ("binaryType" in socket) {
            socket.binaryType = "arraybuffer";
        }
    } catch {}

    let detached = false;

    function dispatchDecoded(decoded) {
        if (detached || !decoded) {
            return;
        }
        if (decoded.type === "size") {
            viewer.setRemoteSize(decoded.cols, decoded.rows);
            return;
        }
        if (decoded.type === "output" && decoded.bytes !== undefined && decoded.bytes !== null) {
            viewer.write(decoded.bytes);
        }
    }

    function onMessage(event) {
        if (detached) {
            return;
        }
        const data = event.data;
        if (data && typeof data === "object" && typeof data.arrayBuffer === "function") {
            data.arrayBuffer().then((buf) => {
                if (detached) {
                    return;
                }
                dispatchDecoded(decodeMessage(buf));
            }).catch(() => {});
            return;
        }
        dispatchDecoded(decodeMessage(data));
    }

    socket.addEventListener("message", onMessage);

    const stopInput = bidirectional
        ? viewer.onInput((bytes) => {
              if (!detached && isSocketOpen(socket)) {
                  socket.send(bytes);
              }
          })
        : null;

    const stopResize =
        bidirectional && encodeResize
            ? viewer.onResize((cols, rows) => {
                  if (detached || !isSocketOpen(socket)) {
                      return;
                  }
                  const frame = encodeResize(cols, rows);
                  if (frame !== null && frame !== undefined) {
                      socket.send(frame);
                  }
              })
            : null;

    return function detach() {
        if (detached) {
            return;
        }
        detached = true;
        socket.removeEventListener("message", onMessage);
        if (stopInput) {
            stopInput();
        }
        if (stopResize) {
            stopResize();
        }
    };
}
