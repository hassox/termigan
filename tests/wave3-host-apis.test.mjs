import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ViewportController } from "../web/viewport-controller.js";
import { createTermiganViewer } from "../web/termigan.js";

const wasmBytes = fs.readFileSync(path.resolve("dist/termigan.wasm"));
const textDecoder = new TextDecoder();

function createEventTarget() {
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

function installFakeDom() {
    const prev = {
        window: globalThis.window,
        document: globalThis.document,
        ResizeObserver: globalThis.ResizeObserver,
        requestAnimationFrame: globalThis.requestAnimationFrame,
        cancelAnimationFrame: globalThis.cancelAnimationFrame,
    };
    let boxW = 420;
    let boxH = 120;
    let charW = 10;
    const rafQueue = new Map();
    let nextRaf = 1;

    function createCtx() {
        return {
            font: "",
            fillStyle: "",
            strokeStyle: "",
            lineWidth: 1,
            lineCap: "butt",
            lineJoin: "miter",
            globalAlpha: 1,
            measureText(str) {
                return { width: str.length * charW };
            },
            setTransform() {},
            fillRect() {},
            fillText() {},
            strokeRect() {},
            beginPath() {},
            moveTo() {},
            lineTo() {},
            quadraticCurveTo() {},
            closePath() {},
            fill() {},
            ellipse() {},
            setLineDash() {},
            stroke() {},
            save() {},
            restore() {},
        };
    }

    function createEl(tag) {
        const et = createEventTarget();
        const attrs = new Map();
        const el = {
            tagName: tag.toUpperCase(),
            className: "",
            style: {},
            value: "",
            width: 0,
            height: 0,
            rows: 1,
            cols: 1,
            appendChild(child) {
                return child;
            },
            remove() {},
            setAttribute(k, v) {
                attrs.set(k, String(v));
            },
            removeAttribute(k) {
                attrs.delete(k);
            },
            getAttribute(k) {
                return attrs.has(k) ? attrs.get(k) : null;
            },
            getBoundingClientRect() {
                if (tag === "canvas") {
                    return {
                        left: 0,
                        top: 0,
                        width: parseFloat(el.style.width) || 0,
                        height: parseFloat(el.style.height) || 0,
                    };
                }
                return { left: 0, top: 0, width: boxW, height: boxH };
            },
            focus() {
                et.dispatch("focus", {});
            },
            blur() {
                et.dispatch("blur", {});
            },
            getContext() {
                return createCtx();
            },
            ...et,
        };
        return el;
    }

    const winEvents = createEventTarget();
    globalThis.window = {
        devicePixelRatio: 1,
        innerWidth: 1024,
        innerHeight: 768,
        matchMedia() {
            return { matches: false, addEventListener() {}, removeEventListener() {} };
        },
        ...winEvents,
    };
    globalThis.document = {
        createElement: createEl,
        fonts: null,
    };
    globalThis.ResizeObserver = class {
        observe() {}
        disconnect() {}
    };
    globalThis.requestAnimationFrame = (fn) => {
        const id = nextRaf++;
        rafQueue.set(id, fn);
        return id;
    };
    globalThis.cancelAnimationFrame = (id) => {
        rafQueue.delete(id);
    };

    return {
        container: createEl("div"),
        setBox(w, h) {
            boxW = w;
            boxH = h;
        },
        setCharWidth(w) {
            charW = w;
        },
        flushRaf() {
            const entries = Array.from(rafQueue.entries());
            rafQueue.clear();
            for (const [, fn] of entries) {
                fn();
            }
        },
        restore() {
            globalThis.window = prev.window;
            globalThis.document = prev.document;
            globalThis.ResizeObserver = prev.ResizeObserver;
            globalThis.requestAnimationFrame = prev.requestAnimationFrame;
            globalThis.cancelAnimationFrame = prev.cancelAnimationFrame;
        },
    };
}

function testViewportScrollHelpers() {
    const vp = new ViewportController({ remoteCols: 20, remoteRows: 4 });
    vp.onScrollbackUpdated(12, false);
    assert.equal(vp.scrollLines(-3), true);
    assert.equal(vp.scrollOffset, 3);
    assert.equal(vp.scrollLines(0), false);
    assert.equal(vp.scrollLines(Number.NaN), false);
    assert.equal(vp.scrollPages(-2, 4), true);
    assert.equal(vp.scrollOffset, 11);
    assert.equal(vp.scrollToTop(), true);
    assert.equal(vp.scrollOffset, 12);
    assert.equal(vp.scrollToTop(), false);
    assert.equal(vp.scrollLines(5), true);
    assert.equal(vp.scrollOffset, 7);
    assert.equal(vp.scrollToOffset(2 ** 31 + 100), true);
    assert.equal(vp.scrollOffset, 12);
    assert.equal(vp.scrollToOffset(-5), true);
    assert.equal(vp.scrollOffset, 0);
    assert.equal(vp.scrollToOffset(null), false);
    assert.equal(vp.scrollToOffset(""), false);
    assert.equal(vp.scrollToOffset(true), false);
}

async function testScrollBufferSelectionPasteAndRefit() {
    const dom = installFakeDom();
    try {
        const viewer = await createTermiganViewer(dom.container, {
            wasmUrl: wasmBytes,
            cols: 20,
            rows: 4,
            scrollbackCap: 20,
        });
        const scrollEvents = [];
        const selectionEvents = [];
        const inputs = [];
        const resizes = [];
        const unsubScroll = viewer.onScroll((ev) => scrollEvents.push(ev));
        const unsubSel = viewer.onSelectionChange((hasSel) => selectionEvents.push(hasSel));
        viewer.onInput((b) => inputs.push(textDecoder.decode(b)));
        viewer.onResize((c, r) => resizes.push([c, r]));

        let lines = "";
        for (let i = 0; i < 10; i++) {
            lines += `line-${i}\r\n`;
        }
        viewer.write(lines);

        const syncBuf = viewer.getBufferText();
        assert.ok(syncBuf.includes("line-0") && syncBuf.includes("line-9"), "getBufferText works before rAF flush");

        dom.flushRaf();
        assert.equal(viewer.getState().scrollbackLen, 7);
        assert.deepEqual(scrollEvents, [{ scrollOffset: 0, scrollbackLen: 7 }]);

        viewer.scrollLines(-2);
        assert.equal(viewer.getState().scrollOffset, 2);
        viewer.scrollLines(-2);
        assert.equal(viewer.getState().scrollOffset, 4);
        viewer.scrollPages(-1);
        assert.equal(viewer.getState().scrollOffset, 7);
        viewer.scrollPages(-1);
        viewer.scrollLines(3);
        assert.equal(viewer.getState().scrollOffset, 4);
        viewer.scrollToTop();
        assert.equal(viewer.getState().scrollOffset, 7);
        viewer.scrollToOffset(2);
        assert.equal(viewer.getState().scrollOffset, 2);
        viewer.scrollToOffset(2);
        viewer.scrollToOffset(Number.NaN);
        viewer.scrollToBottom();
        assert.equal(viewer.getState().scrollOffset, 0);
        viewer.scrollToBottom();

        assert.deepEqual(scrollEvents, [
            { scrollOffset: 0, scrollbackLen: 7 },
            { scrollOffset: 2, scrollbackLen: 7 },
            { scrollOffset: 4, scrollbackLen: 7 },
            { scrollOffset: 7, scrollbackLen: 7 },
            { scrollOffset: 4, scrollbackLen: 7 },
            { scrollOffset: 7, scrollbackLen: 7 },
            { scrollOffset: 2, scrollbackLen: 7 },
            { scrollOffset: 0, scrollbackLen: 7 },
        ]);

        assert.equal(viewer.getText({ startRow: 0, startCol: 0, endRow: 0, endCol: 5 }), "line-0");
        assert.equal(viewer.getText({ startRow: 1, startCol: 5, endRow: 1, endCol: 5 }), "1");
        assert.equal(viewer.getText(null), "");

        viewer.clearSelection();
        assert.deepEqual(selectionEvents, []);
        viewer.selectAll();
        assert.deepEqual(selectionEvents, [true]);
        assert.equal(viewer.getSelectedText(), viewer.getBufferText());
        viewer.selectAll();
        assert.deepEqual(selectionEvents, [true]);
        viewer.clearSelection();
        assert.deepEqual(selectionEvents, [false, true].reverse());
        assert.equal(viewer.getSelectedText(), "");
        viewer.clearSelection();
        assert.deepEqual(selectionEvents, [true, false]);

        viewer.write("\x1b[?2004h");
        dom.flushRaf();
        viewer.scrollLines(-3);
        viewer.selectAll();
        assert.equal(viewer.getState().focused, false);
        viewer.paste("hi\x1b[201~\nthere");
        assert.equal(viewer.getState().scrollOffset, 0);
        assert.equal(viewer.getSelectedText(), "");
        assert.deepEqual(inputs, ["\x1b[200~hi[201~\rthere\x1b[201~"]);
        viewer.paste("");
        viewer.paste(null);
        assert.equal(inputs.length, 1);

        viewer.write("\x1b[?1049hALT");
        dom.flushRaf();
        const beforeAltScroll = scrollEvents.length;
        viewer.scrollLines(-2);
        viewer.scrollPages(-1);
        viewer.scrollToTop();
        viewer.scrollToOffset(1);
        assert.equal(viewer.getState().scrollOffset, 0);
        assert.equal(scrollEvents.length, beforeAltScroll);
        assert.equal(viewer.getBufferText(), "ALT\n\n\n");
        viewer.write("\x1b[?1049l");
        dom.flushRaf();

        viewer.setSizeMode("fit");
        resizes.length = 0;
        dom.setBox(600, 220);
        viewer.refit();
        assert.equal(resizes.length, 1);
        assert.ok(resizes[0][0] > 40 && resizes[0][1] > 6);

        dom.setCharWidth(20);
        resizes.length = 0;
        viewer.refit();
        assert.equal(resizes.length, 1);
        assert.ok(resizes[0][0] < 40);

        unsubScroll();
        unsubSel();
        const prevScrollLen = scrollEvents.length;
        const prevSelLen = selectionEvents.length;
        viewer.scrollToTop();
        viewer.selectAll();
        assert.equal(scrollEvents.length, prevScrollLen);
        assert.equal(selectionEvents.length, prevSelLen);

        viewer.dispose();
        assert.equal(viewer.getBufferText(), "");
        assert.equal(viewer.getText({ startRow: 0, startCol: 0, endRow: 0, endCol: 5 }), "");
        viewer.scrollLines(-1);
        viewer.scrollPages(-1);
        viewer.scrollToTop();
        viewer.scrollToOffset(1);
        viewer.selectAll();
        viewer.clearSelection();
        viewer.paste("ignored");
        viewer.refit();
        assert.equal(inputs.length, 1);
    } finally {
        dom.restore();
    }
}

testViewportScrollHelpers();
await testScrollBufferSelectionPasteAndRefit();
console.log("wave3-host-apis: ok");
