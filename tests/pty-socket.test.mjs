import assert from "node:assert/strict";
import { attachPtySocket } from "../web/pty-socket.js";

function createFakeViewer() {
    const writes = [];
    const remoteSizes = [];
    const inputListeners = new Set();
    const resizeListeners = new Set();
    return {
        writes,
        remoteSizes,
        inputListeners,
        resizeListeners,
        write(bytes) {
            writes.push(bytes);
        },
        setRemoteSize(cols, rows) {
            remoteSizes.push({ cols, rows });
        },
        onInput(fn) {
            inputListeners.add(fn);
            return () => inputListeners.delete(fn);
        },
        onResize(fn) {
            resizeListeners.add(fn);
            return () => resizeListeners.delete(fn);
        },
        emitInput(bytes) {
            for (const fn of inputListeners) {
                fn(bytes);
            }
        },
        emitResize(cols, rows) {
            for (const fn of resizeListeners) {
                fn(cols, rows);
            }
        },
    };
}

function createFakeSocket(readyState = 1) {
    const listeners = new Map();
    const sent = [];
    let closed = false;
    let hostOnMessageCalls = 0;
    return {
        CONNECTING: 0,
        OPEN: 1,
        CLOSING: 2,
        CLOSED: 3,
        readyState,
        binaryType: "blob",
        onmessage() {
            hostOnMessageCalls += 1;
        },
        sent,
        get closed() {
            return closed;
        },
        get hostOnMessageCalls() {
            return hostOnMessageCalls;
        },
        listenerCount(type) {
            return (listeners.get(type) || new Set()).size;
        },
        addEventListener(type, fn) {
            if (!listeners.has(type)) {
                listeners.set(type, new Set());
            }
            listeners.get(type).add(fn);
        },
        removeEventListener(type, fn) {
            const set = listeners.get(type);
            if (set) {
                set.delete(fn);
            }
        },
        send(payload) {
            sent.push(payload);
        },
        close() {
            closed = true;
            this.readyState = 3;
        },
        dispatchMessage(data) {
            if (typeof this.onmessage === "function") {
                this.onmessage({ data });
            }
            const set = listeners.get("message");
            if (set) {
                for (const fn of Array.from(set)) {
                    fn({ data });
                }
            }
        },
    };
}

{
    const viewer = createFakeViewer();
    const socket = createFakeSocket(0);
    const hostMessages = [];
    socket.addEventListener("message", (ev) => hostMessages.push(ev.data));

    const detach = attachPtySocket(viewer, socket);

    assert.equal(socket.binaryType, "arraybuffer");
    assert.equal(socket.listenerCount("message"), 2);
    assert.equal(viewer.inputListeners.size, 1);
    assert.equal(viewer.resizeListeners.size, 1);

    viewer.emitInput(new Uint8Array([97]));
    viewer.emitResize(100, 40);
    assert.equal(socket.sent.length, 0);

    socket.readyState = 1;
    const inputBytes = new Uint8Array([108, 115, 13]);
    viewer.emitInput(inputBytes);
    viewer.emitResize(120, 42);
    assert.equal(socket.sent.length, 2);
    assert.deepEqual(Array.from(socket.sent[0]), [108, 115, 13]);
    assert.deepEqual(JSON.parse(socket.sent[1]), { type: "resize", cols: 120, rows: 42 });

    const bin = new Uint8Array([65, 66]).buffer;
    socket.dispatchMessage(bin);
    socket.dispatchMessage(JSON.stringify({ type: "size", cols: 200, rows: 60 }));
    socket.dispatchMessage("plain text output");
    socket.dispatchMessage(JSON.stringify({ type: "other", ok: true }));
    socket.dispatchMessage(JSON.stringify({ type: "size", cols: 0, rows: 24 }));

    assert.equal(socket.hostOnMessageCalls, 5);
    assert.equal(hostMessages.length, 5);
    assert.deepEqual(viewer.remoteSizes, [{ cols: 200, rows: 60 }]);
    assert.equal(viewer.writes.length, 4);
    assert.deepEqual(Array.from(viewer.writes[0]), [65, 66]);
    assert.equal(viewer.writes[1], "plain text output");
    assert.equal(viewer.writes[2], JSON.stringify({ type: "other", ok: true }));
    assert.equal(viewer.writes[3], JSON.stringify({ type: "size", cols: 0, rows: 24 }));

    detach();
    detach();

    assert.equal(socket.closed, false);
    assert.equal(socket.listenerCount("message"), 1);
    assert.equal(viewer.inputListeners.size, 0);
    assert.equal(viewer.resizeListeners.size, 0);

    socket.dispatchMessage(new Uint8Array([67]).buffer);
    socket.dispatchMessage(JSON.stringify({ type: "size", cols: 80, rows: 24 }));
    viewer.emitInput(new Uint8Array([98]));
    viewer.emitResize(80, 24);
    assert.equal(viewer.writes.length, 4);
    assert.equal(viewer.remoteSizes.length, 1);
    assert.equal(socket.sent.length, 2);
}

{
    const viewer = createFakeViewer();
    const socket = createFakeSocket(1);
    const detach = attachPtySocket(viewer, socket, { bidirectional: false });

    assert.equal(viewer.inputListeners.size, 0);
    assert.equal(viewer.resizeListeners.size, 0);
    viewer.emitInput(new Uint8Array([65]));
    viewer.emitResize(90, 30);
    assert.equal(socket.sent.length, 0);

    socket.dispatchMessage(new Uint8Array([72, 105]).buffer);
    assert.equal(viewer.writes.length, 1);
    assert.deepEqual(Array.from(viewer.writes[0]), [72, 105]);

    detach();
    assert.equal(socket.listenerCount("message"), 0);
    assert.equal(socket.closed, false);
}

{
    const viewer = createFakeViewer();
    const socket = createFakeSocket(1);
    const detach = attachPtySocket(viewer, socket, {
        decodeMessage(data) {
            if (typeof data === "string" && data.startsWith("0")) {
                return { type: "output", bytes: data.slice(1) };
            }
            if (typeof data === "string" && data.startsWith("1")) {
                const { columns, rows } = JSON.parse(data.slice(1));
                return { type: "size", cols: columns, rows };
            }
            return null;
        },
        encodeResize(cols, rows) {
            return `1${JSON.stringify({ columns: cols, rows })}`;
        },
    });

    socket.dispatchMessage("0hello");
    socket.dispatchMessage(`1${JSON.stringify({ columns: 132, rows: 43 })}`);
    socket.dispatchMessage("9ignored");
    viewer.emitResize(140, 50);

    assert.deepEqual(viewer.writes, ["hello"]);
    assert.deepEqual(viewer.remoteSizes, [{ cols: 132, rows: 43 }]);
    assert.deepEqual(socket.sent, [`1${JSON.stringify({ columns: 140, rows: 50 })}`]);

    detach();
}

{
    const viewer = createFakeViewer();
    const socket = createFakeSocket(1);
    const detach = attachPtySocket(viewer, socket, { encodeResize: null });

    assert.equal(viewer.inputListeners.size, 1);
    assert.equal(viewer.resizeListeners.size, 0);
    viewer.emitResize(110, 33);
    assert.equal(socket.sent.length, 0);

    detach();
}

{
    const viewer = createFakeViewer();
    const socket = createFakeSocket(1);
    let resolveBlob;
    const fakeBlob = {
        arrayBuffer() {
            return new Promise((resolve) => {
                resolveBlob = resolve;
            });
        },
    };

    const detach = attachPtySocket(viewer, socket);
    socket.dispatchMessage(fakeBlob);
    detach();
    resolveBlob(new Uint8Array([1, 2, 3]).buffer);
    await new Promise((r) => setTimeout(r, 0));

    assert.equal(viewer.writes.length, 0);
}

console.log("PtySocketBridge unit tests passed.");
