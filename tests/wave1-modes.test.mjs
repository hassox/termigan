import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { WasmTerminalEngine, decodeFrame } from "../web/wasm-bridge.js";
import { createTermiganViewer } from "../web/termigan.js";

const wasmBytes = fs.readFileSync(path.resolve("dist/termigan.wasm"));
const textDecoder = new TextDecoder();

function replyText(engine) {
    return textDecoder.decode(engine.takeReplies());
}

function createEventTargetStub() {
    const map = new Map();
    return {
        addEventListener(type, fn) {
            if (!map.has(type)) {
                map.set(type, new Set());
            }
            map.get(type).add(fn);
        },
        removeEventListener(type, fn) {
            const set = map.get(type);
            if (set) {
                set.delete(fn);
            }
        },
        dispatch(type, event = {}) {
            const set = map.get(type);
            if (!set) {
                return;
            }
            for (const fn of Array.from(set)) {
                fn(event);
            }
        },
    };
}

function createFakeEnv({ boxWidth = 800, boxHeight = 400, charWidth = 8, dpr = 1 } = {}) {
    let nextRafId = 1;
    let nextTimerId = 1;
    let nowMs = 0;
    const rafQueue = new Map();
    const timers = new Map();
    const clearedTimers = [];
    const paintedTexts = [];
    let fillRectCount = 0;

    function createContext() {
        return {
            font: "",
            fillStyle: "",
            strokeStyle: "",
            lineWidth: 1,
            globalAlpha: 1,
            measureText(str) {
                return { width: str.length * charWidth };
            },
            setTransform() {},
            fillRect() {
                fillRectCount++;
            },
            strokeRect() {},
            save() {},
            restore() {},
            fillText(text, x, y) {
                paintedTexts.push({ text, x, y });
            },
        };
    }

    function createElement(tag) {
        const target = createEventTargetStub();
        const attrs = new Map();
        const children = [];
        const style = {};
        let parent = null;
        const el = {
            tagName: tag.toUpperCase(),
            className: "",
            style,
            value: "",
            rows: 0,
            cols: 0,
            width: 0,
            height: 0,
            children,
            appendChild(child) {
                child._parent = el;
                children.push(child);
                return child;
            },
            remove() {
                if (parent) {
                    const idx = parent.children.indexOf(el);
                    if (idx >= 0) {
                        parent.children.splice(idx, 1);
                    }
                }
            },
            setAttribute(k, v) {
                attrs.set(k, String(v));
            },
            getAttribute(k) {
                return attrs.has(k) ? attrs.get(k) : null;
            },
            removeAttribute(k) {
                attrs.delete(k);
            },
            getBoundingClientRect() {
                if (tag === "canvas") {
                    const w = parseFloat(style.width) || el.width / dpr || boxWidth;
                    const h = parseFloat(style.height) || el.height / dpr || boxHeight;
                    return { left: 0, top: 0, width: w, height: h, right: w, bottom: h };
                }
                return { left: 0, top: 0, width: boxWidth, height: boxHeight, right: boxWidth, bottom: boxHeight };
            },
            focus() {
                target.dispatch("focus");
            },
            blur() {
                target.dispatch("blur");
            },
            getContext() {
                return createContext();
            },
            ...target,
        };
        Object.defineProperty(el, "_parent", {
            get() {
                return parent;
            },
            set(v) {
                parent = v;
            },
        });
        return el;
    }

    const windowTarget = createEventTargetStub();
    const fakeWindow = {
        ...windowTarget,
        innerWidth: 1280,
        innerHeight: 720,
        devicePixelRatio: dpr,
        matchMedia(query) {
            return {
                media: query,
                matches: true,
                ...createEventTargetStub(),
            };
        },
    };

    const fakeDocument = {
        fonts: {
            ...createEventTargetStub(),
            ready: new Promise(() => {}),
        },
        createElement,
    };

    class FakeResizeObserver {
        observe() {}
        disconnect() {}
    }

    const prev = {
        window: globalThis.window,
        document: globalThis.document,
        ResizeObserver: globalThis.ResizeObserver,
        requestAnimationFrame: globalThis.requestAnimationFrame,
        cancelAnimationFrame: globalThis.cancelAnimationFrame,
        setTimeout: globalThis.setTimeout,
        clearTimeout: globalThis.clearTimeout,
    };

    globalThis.window = fakeWindow;
    globalThis.document = fakeDocument;
    globalThis.ResizeObserver = FakeResizeObserver;
    globalThis.requestAnimationFrame = (cb) => {
        const id = nextRafId++;
        rafQueue.set(id, cb);
        return id;
    };
    globalThis.cancelAnimationFrame = (id) => {
        rafQueue.delete(id);
    };
    globalThis.setTimeout = (cb, delay = 0) => {
        const id = nextTimerId++;
        timers.set(id, { id, cb, delay, due: nowMs + delay });
        return id;
    };
    globalThis.clearTimeout = (id) => {
        if (timers.delete(id)) {
            clearedTimers.push(id);
        }
    };

    return {
        container: createElement("div"),
        timers,
        clearedTimers,
        paintedTexts,
        fillRectCount() {
            return fillRectCount;
        },
        flushRaf() {
            const entries = Array.from(rafQueue.entries());
            rafQueue.clear();
            for (const [, cb] of entries) {
                cb();
            }
        },
        advanceTime(ms) {
            nowMs += ms;
            const due = Array.from(timers.values())
                .filter((entry) => entry.due <= nowMs)
                .sort((a, b) => a.due - b.due || a.id - b.id);
            for (const entry of due) {
                if (timers.delete(entry.id)) {
                    entry.cb();
                }
            }
        },
        clearPainted() {
            paintedTexts.length = 0;
            fillRectCount = 0;
        },
        paintedString() {
            return paintedTexts.map((p) => p.text).join("");
        },
        restore() {
            for (const [k, v] of Object.entries(prev)) {
                if (v === undefined) {
                    delete globalThis[k];
                } else {
                    globalThis[k] = v;
                }
            }
        },
    };
}

function testFrameHeaderContract() {
    assert.throws(() => decodeFrame(new Uint8Array(36)), /Truncated frame header: 36/);
    assert.throws(() => decodeFrame(new Uint8Array(43)), /Truncated frame header: 43/);

    const raw = new Uint8Array(44);
    const view = new DataView(raw.buffer);
    view.setUint32(0, 80, true);
    view.setUint32(4, 24, true);
    view.setUint32(8, 3, true);
    view.setUint32(12, 7, true);
    view.setUint32(16, 120, true);
    view.setUint32(20, 5, true);
    view.setUint32(24, 0, true);
    view.setUint8(28, 0xff);
    view.setUint8(29, 4);
    view.setUint8(30, 3);
    view.setUint8(31, 0);
    view.setUint32(32, 11, true);
    view.setUint32(36, 0x12345678, true);
    view.setUint32(40, 0x9abcdef0, true);

    const decoded = decodeFrame(raw);
    assert.equal(decoded.cols, 80);
    assert.equal(decoded.rows, 24);
    assert.equal(decoded.cursorRow, 3);
    assert.equal(decoded.cursorCol, 7);
    assert.equal(decoded.scrollbackLen, 120);
    assert.equal(decoded.scrollOffset, 5);
    assert.equal(decoded.cursorVisible, true);
    assert.equal(decoded.altScreen, true);
    assert.equal(decoded.appCursorKeys, true);
    assert.equal(decoded.bracketedPaste, true);
    assert.equal(decoded.mouseActive, true);
    assert.equal(decoded.sgrMouse, true);
    assert.equal(decoded.syncOutput, true);
    assert.equal(decoded.focusReporting, true);
    assert.equal(decoded.cursorStyle, 4);
    assert.equal(decoded.mouseMode, 3);
    assert.equal(decoded.titleSeq, 11);
    assert.equal(decoded.bellSeq, 0x12345678);
    assert.equal(decoded.evictedCount, 0x9abcdef0);
    assert.equal(decoded.dirtyRows.length, 0);

    view.setUint8(28, 64);
    const onlySync = decodeFrame(raw);
    assert.equal(onlySync.syncOutput, true);
    assert.equal(onlySync.focusReporting, false);
    assert.equal(onlySync.cursorVisible, false);

    view.setUint8(28, 128);
    const onlyFocus = decodeFrame(raw);
    assert.equal(onlyFocus.syncOutput, false);
    assert.equal(onlyFocus.focusReporting, true);
    assert.equal(onlyFocus.sgrMouse, false);
}

async function testEngineModesAndBell() {
    const engine = await WasmTerminalEngine.create(wasmBytes, { cols: 20, rows: 5, scrollbackCap: 20 });

    const len = engine._exports.term_render(engine._handle, 0, 0);
    const firstBytes = engine._readAndFreeOut(len);
    const f0 = decodeFrame(firstBytes);
    assert.equal(f0.syncOutput, false);
    assert.equal(f0.focusReporting, false);
    assert.equal(f0.bellSeq, 0);
    assert.equal(f0.evictedCount, 0);

    const emptyLen = engine._exports.term_render(engine._handle, 0, 0);
    const emptyBytes = engine._readAndFreeOut(emptyLen);
    assert.equal(emptyBytes.byteLength, 44);
    assert.equal(emptyBytes[31], 0);

    engine.write("\x1b[?2026$p\x1b[?1004$p\x1b[?9999$p");
    assert.equal(replyText(engine), "\x1b[?2026;2$y\x1b[?1004;2$y\x1b[?9999;0$y");

    engine.write("\x1b[?2026h\x1b[?1004h");
    engine.write("\x1b[?2026$p\x1b[?1004$p");
    assert.equal(replyText(engine), "\x1b[?2026;1$y\x1b[?1004;1$y");
    const fOn = engine.render(0, false);
    assert.equal(fOn.syncOutput, true);
    assert.equal(fOn.focusReporting, true);

    engine.write("\x1b[?2026$l\x1b[?1004$l");
    const fStillOn = engine.render(0, false);
    assert.equal(fStillOn.syncOutput, true);
    assert.equal(fStillOn.focusReporting, true);

    engine.write("\x1b[?2026l\x1b[?1004l");
    engine.write("\x1b[?2026$p\x1b[?1004$p");
    assert.equal(replyText(engine), "\x1b[?2026;2$y\x1b[?1004;2$y");
    const fOff = engine.render(0, false);
    assert.equal(fOff.syncOutput, false);
    assert.equal(fOff.focusReporting, false);

    engine.write("\x1b[?2026h\x1b[?1004h\x07\x07");
    const fBeforeReset = engine.render(0, false);
    assert.equal(fBeforeReset.syncOutput, true);
    assert.equal(fBeforeReset.focusReporting, true);
    assert.equal(fBeforeReset.bellSeq, 2);

    engine.reset();
    const fAfterReset = engine.render(0, false);
    assert.equal(fAfterReset.syncOutput, false);
    assert.equal(fAfterReset.focusReporting, false);
    assert.equal(fAfterReset.bellSeq, 0);
    assert.equal(fAfterReset.evictedCount, 0);

    engine.write("\x1b[?2026h\x1b[?1004h\x07\x1bc");
    const fAfterRis = engine.render(0, false);
    assert.equal(fAfterRis.syncOutput, false);
    assert.equal(fAfterRis.focusReporting, false);
    assert.equal(fAfterRis.bellSeq, 0);

    engine.write("\x1b]0;TitleZero\x07\x1b]2;TitleTwo\x07\x1b]10;?\x07\x1b]11;?\x07\x1b]99;ignored\x07");
    engine.takeReplies();
    const fAfterOsc = engine.render(0, false);
    assert.equal(fAfterOsc.titleSeq, 2);
    assert.equal(fAfterOsc.bellSeq, 0);

    engine.write("\x07hi\x07\x1b[3\x071mX\x1b[0m");
    const fAfterBel = engine.render(0, false);
    assert.equal(fAfterBel.bellSeq, 3);

    engine.dispose();
    assert.equal(engine.liveBytes(), 0);
}

async function testViewerSyncOutput() {
    const env = createFakeEnv();
    try {
        const viewer = await createTermiganViewer(env.container, {
            wasmUrl: wasmBytes,
            cols: 20,
            rows: 5,
            scrollbackCap: 20,
        });
        const titles = [];
        let bells = 0;
        const inputs = [];
        viewer.onTitleChange((t) => titles.push(t));
        viewer.onBell(() => bells++);
        viewer.onInput((b) => inputs.push(textDecoder.decode(b)));

        viewer.write("OLD");
        env.flushRaf();
        assert.ok(env.paintedString().includes("OLD"));

        env.clearPainted();
        viewer.write("\x1b[?2026h\x1b[2J\x1b[1;1HPARTIAL\x1b]2;SyncTitle\x07\x07\x1b[?1004h");
        env.flushRaf();
        assert.equal(env.paintedString(), "");
        assert.equal(env.fillRectCount(), 0);
        assert.equal(env.timers.size, 1);
        const [firstTimer] = Array.from(env.timers.values());
        assert.equal(firstTimer.delay, 200);
        assert.deepEqual(titles, ["SyncTitle"]);
        assert.equal(bells, 1);

        viewer.focus();
        assert.deepEqual(inputs, ["\x1b[I"]);
        env.flushRaf();
        assert.equal(env.paintedString(), "");
        assert.equal(env.fillRectCount(), 0);

        env.advanceTime(100);
        viewer.write("\r\nSECOND");
        env.flushRaf();
        assert.equal(env.paintedString(), "");
        assert.equal(env.timers.size, 1);
        assert.equal(Array.from(env.timers.keys())[0], firstTimer.id);

        viewer.write(" DONE\x1b[?2026l");
        env.flushRaf();
        assert.equal(env.timers.size, 0);
        assert.ok(env.clearedTimers.includes(firstTimer.id));
        const paintedAfterClose = env.paintedString();
        assert.ok(paintedAfterClose.includes("PARTIAL"), `missing row 0 after defer: ${paintedAfterClose}`);
        assert.ok(paintedAfterClose.includes("SECOND"), `missing row 1 prefix after defer: ${paintedAfterClose}`);
        assert.ok(paintedAfterClose.includes("DONE"), `missing row 1 suffix after defer: ${paintedAfterClose}`);

        env.clearPainted();
        viewer.write("\x1b[?2026h\x1b[2J\x1b[1;1HATOMIC\x1b[?2026l");
        env.flushRaf();
        assert.equal(env.timers.size, 0);
        assert.ok(env.paintedString().includes("ATOMIC"));

        env.clearPainted();
        viewer.write("\x1b[?2026h\x1b[2J\x1b[1;1HHUNG_ROW0\r\nHUNG_ROW1");
        env.flushRaf();
        assert.equal(env.paintedString(), "");
        assert.equal(env.timers.size, 1);

        env.advanceTime(199);
        env.flushRaf();
        assert.equal(env.paintedString(), "");
        assert.equal(env.timers.size, 1);

        env.advanceTime(1);
        assert.equal(env.timers.size, 0);
        env.flushRaf();
        const paintedAfterTimeout = env.paintedString();
        assert.ok(paintedAfterTimeout.includes("HUNG_ROW0"));
        assert.ok(paintedAfterTimeout.includes("HUNG_ROW1"));

        env.clearPainted();
        viewer.write("\r\nAFTER_TIMEOUT");
        env.flushRaf();
        assert.equal(env.timers.size, 0);
        assert.ok(env.paintedString().includes("AFTER_TIMEOUT"));

        viewer.write("\x1b[?2026l");
        env.flushRaf();
        env.clearPainted();
        viewer.write("\x1b[?2026h\x1b[2J\x1b[1;1HDEFER_AGAIN");
        env.flushRaf();
        assert.equal(env.paintedString(), "");
        assert.equal(env.timers.size, 1);

        viewer.write("\x1bcAFTER_RIS");
        env.flushRaf();
        assert.equal(env.timers.size, 0);
        assert.ok(env.paintedString().includes("AFTER_RIS"));

        env.clearPainted();
        viewer.write("\x1b[?2026h\x1b[2J\x1b[1;1HBEFORE_RESET");
        env.flushRaf();
        assert.equal(env.timers.size, 1);
        viewer.reset();
        assert.equal(env.timers.size, 0);
        env.flushRaf();
        assert.equal(env.paintedString().includes("BEFORE_RESET"), false);

        env.clearPainted();
        viewer.write("\x1b[?2026h\x1b[2J\x1b[1;1HBEFORE_DISPOSE");
        env.flushRaf();
        assert.equal(env.timers.size, 1);
        const [staleTimer] = Array.from(env.timers.values());
        viewer.dispose();
        assert.equal(env.timers.size, 0);
        staleTimer.cb();
        env.flushRaf();
        assert.equal(env.paintedString(), "");
    } finally {
        env.restore();
    }
}

async function testViewerSyncOutputScrollbackPinning() {
    const env = createFakeEnv();
    try {
        const viewer = await createTermiganViewer(env.container, {
            wasmUrl: wasmBytes,
            cols: 20,
            rows: 4,
            scrollbackCap: 50,
        });
        for (let i = 0; i < 8; i++) {
            viewer.write(`L${i}\r\n`);
        }
        env.flushRaf();

        viewer.element.dispatch("wheel", {
            deltaMode: 1,
            deltaY: -2,
            shiftKey: false,
            preventDefault() {},
        });
        env.flushRaf();
        assert.equal(viewer.getState().scrollOffset, 2);

        env.clearPainted();
        viewer.write("\x1b[?2026hL8\r\nL9\r\n");
        env.flushRaf();
        assert.equal(env.paintedString(), "");
        assert.equal(viewer.getState().scrollOffset, 4);

        viewer.write("\x1b[?2026l");
        env.flushRaf();
        assert.ok(env.paintedString().includes("L3"));
        viewer.dispose();
    } finally {
        env.restore();
    }
}

async function testViewerFocusReporting() {
    const env = createFakeEnv();
    try {
        const viewer = await createTermiganViewer(env.container, {
            wasmUrl: wasmBytes,
            cols: 20,
            rows: 5,
            scrollbackCap: 10,
        });
        const events = [];
        viewer.onFocus(() => events.push("focus"));
        viewer.onBlur(() => events.push("blur"));
        viewer.onInput((bytes) => events.push(`input:${textDecoder.decode(bytes)}`));

        viewer.focus();
        viewer.blur();
        assert.deepEqual(events, ["focus", "blur"]);

        events.length = 0;
        viewer.write("\x1b[?1004h");
        env.flushRaf();

        viewer.focus();
        viewer.focus();
        assert.deepEqual(events, ["focus", "input:\x1b[I"]);

        events.length = 0;
        viewer.blur();
        viewer.blur();
        assert.deepEqual(events, ["blur", "input:\x1b[O"]);

        events.length = 0;
        const textarea = viewer.element.children[1];
        viewer.focus();
        textarea.dispatch("compositionstart");
        viewer.blur();
        assert.deepEqual(events, ["focus", "input:\x1b[I", "blur", "input:\x1b[O"]);

        events.length = 0;
        viewer.focus();
        events.length = 0;
        viewer.reset();
        viewer.blur();
        assert.deepEqual(events, ["blur"]);

        env.flushRaf();
        events.length = 0;
        viewer.focus();
        viewer.write("\x1b[?1004h");
        env.flushRaf();
        viewer.write("\x1b[?1004l");
        env.flushRaf();
        viewer.blur();
        assert.deepEqual(events, ["focus", "blur"]);

        events.length = 0;
        viewer.write("\x1b[?1004h");
        env.flushRaf();
        viewer.focus();
        viewer.write("\x1bc");
        env.flushRaf();
        viewer.blur();
        assert.deepEqual(events, ["focus", "input:\x1b[I", "blur"]);

        viewer.dispose();
    } finally {
        env.restore();
    }
}

async function testViewerOnBell() {
    const env = createFakeEnv();
    try {
        const viewer = await createTermiganViewer(env.container, {
            wasmUrl: wasmBytes,
            cols: 20,
            rows: 5,
            scrollbackCap: 10,
        });
        let countA = 0;
        let countB = 0;
        const titles = [];
        const unsubA = viewer.onBell(() => countA++);
        viewer.onBell(() => countB++);
        viewer.onTitleChange((t) => titles.push(t));

        viewer.write("\x1b]2;QuietTitle\x07\x1b]10;?\x07");
        env.flushRaf();
        assert.deepEqual(titles, ["QuietTitle"]);
        assert.equal(countA, 0);
        assert.equal(countB, 0);

        viewer.write("\x07");
        env.flushRaf();
        assert.equal(countA, 1);
        assert.equal(countB, 1);

        viewer.write("no bell");
        env.flushRaf();
        assert.equal(countA, 1);

        viewer.reset();
        env.flushRaf();
        assert.equal(countA, 1);

        viewer.write("\x07");
        env.flushRaf();
        assert.equal(countA, 2);

        viewer.reset();
        viewer.write("\x07");
        env.flushRaf();
        assert.equal(countA, 3);

        viewer.write("\x07\x07\x07");
        env.flushRaf();
        assert.equal(countA, 4);

        viewer.write("\x1bc");
        env.flushRaf();
        assert.equal(countA, 4);

        viewer.write("\x07\x07");
        env.flushRaf();
        assert.equal(countA, 5);

        viewer.write("\x1bc\x07");
        env.flushRaf();
        assert.equal(countA, 6);

        assert.equal(unsubA(), true);
        assert.equal(unsubA(), false);
        viewer.write("\x07");
        env.flushRaf();
        assert.equal(countA, 6);
        assert.equal(countB, 7);

        viewer.dispose();
    } finally {
        env.restore();
    }
}

async function run() {
    testFrameHeaderContract();
    await testEngineModesAndBell();
    await testViewerSyncOutput();
    await testViewerSyncOutputScrollbackPinning();
    await testViewerFocusReporting();
    await testViewerOnBell();
    console.log("Wave 1 Track 3 (T15, T19, T20) tests passed.");
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
