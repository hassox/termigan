import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { DEFAULT_THEME } from "../web/canvas-renderer.js";
import { WasmTerminalEngine } from "../web/wasm-bridge.js";
import { createTermiganViewer } from "../web/termigan.js";

const wasmPath = path.resolve("dist/termigan.wasm");
const wasmBytes = fs.readFileSync(wasmPath);
const textDecoder = new TextDecoder();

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

function createFakeDom({
    boxWidth = 800,
    boxHeight = 400,
    charWidth = 10,
    dpr = 1,
    clipboard = null,
    measureByFont = false,
} = {}) {
    let currentBoxW = boxWidth;
    let currentBoxH = boxHeight;
    let nextRafId = 1;
    const rafQueue = new Map();
    const fillRects = [];
    const fontSets = [];

    function createContext() {
        let fontVal = "";
        let fillStyleVal = "";
        return {
            get font() {
                return fontVal;
            },
            set font(v) {
                fontVal = v;
                fontSets.push(v);
            },
            get fillStyle() {
                return fillStyleVal;
            },
            set fillStyle(v) {
                fillStyleVal = v;
            },
            strokeStyle: "",
            lineWidth: 1,
            globalAlpha: 1,
            measureText(str) {
                if (measureByFont) {
                    const sizeMatch = /(\d+(?:\.\d+)?)px/.exec(fontVal);
                    const px = sizeMatch ? Number(sizeMatch[1]) : 13;
                    const factor = fontVal.includes("WideMono") ? 1.0 : 0.6;
                    return { width: str.length * Math.max(4, px * factor) };
                }
                return { width: str.length * charWidth };
            },
            setTransform() {},
            fillRect(x, y, w, h) {
                fillRects.push({ x, y, w, h, fillStyle: fillStyleVal });
            },
            strokeRect() {},
            save() {},
            restore() {},
            fillText() {},
        };
    }

    function createElement(tag) {
        const target = createEventTargetStub();
        const attrs = new Map();
        const children = [];
        const style = {};
        let parent = null;
        let ownCtx = null;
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
            showPopover() {},
            hidePopover() {},
            getBoundingClientRect() {
                if (tag === "canvas") {
                    const w = parseFloat(style.width) || el.width / dpr || currentBoxW;
                    const h = parseFloat(style.height) || el.height / dpr || currentBoxH;
                    return { left: 0, top: 0, width: w, height: h, right: w, bottom: h };
                }
                return { left: 0, top: 0, width: currentBoxW, height: currentBoxH, right: currentBoxW, bottom: currentBoxH };
            },
            focus() {
                target.dispatch("focus");
            },
            blur() {
                target.dispatch("blur");
            },
            getContext() {
                if (!ownCtx) {
                    ownCtx = createContext();
                }
                return ownCtx;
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

    const fakeWindow = {
        ...createEventTargetStub(),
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
            ready: Promise.resolve(),
        },
        createElement,
    };
    const resizeObservers = [];
    class FakeResizeObserver {
        constructor(cb) {
            this._cb = cb;
            resizeObservers.push(this);
        }
        observe() {}
        disconnect() {}
        trigger() {
            this._cb();
        }
    }

    const prev = {
        window: globalThis.window,
        document: globalThis.document,
        ResizeObserver: globalThis.ResizeObserver,
        requestAnimationFrame: globalThis.requestAnimationFrame,
        cancelAnimationFrame: globalThis.cancelAnimationFrame,
        navigatorDesc: Object.getOwnPropertyDescriptor(globalThis, "navigator"),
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
    if (clipboard !== null) {
        Object.defineProperty(globalThis, "navigator", {
            configurable: true,
            value: { platform: "Linux x86_64", clipboard },
        });
    }

    return {
        window: fakeWindow,
        document: fakeDocument,
        fillRects,
        fontSets,
        setBoxSize(w, h) {
            currentBoxW = w;
            currentBoxH = h;
            for (const ro of resizeObservers) {
                ro.trigger();
            }
        },
        flushRaf() {
            const entries = Array.from(rafQueue.entries());
            rafQueue.clear();
            for (const [, cb] of entries) {
                cb(0);
            }
        },
        restore() {
            globalThis.window = prev.window;
            globalThis.document = prev.document;
            globalThis.ResizeObserver = prev.ResizeObserver;
            globalThis.requestAnimationFrame = prev.requestAnimationFrame;
            globalThis.cancelAnimationFrame = prev.cancelAnimationFrame;
            if (prev.navigatorDesc) {
                Object.defineProperty(globalThis, "navigator", prev.navigatorDesc);
            } else {
                delete globalThis.navigator;
            }
        },
    };
}

function cellPoint(col, row, fontSize = 13, charWidth = 10) {
    const cellHeight = Math.max(8, Math.ceil(fontSize * 1.32));
    return {
        clientX: 6 + col * charWidth + charWidth * 0.5,
        clientY: 6 + row * cellHeight + cellHeight * 0.5,
    };
}

function mouseEvent(col, row, { button = 0, detail = 1, shiftKey = false, fontSize = 13, charWidth = 10 } = {}) {
    const pt = cellPoint(col, row, fontSize, charWidth);
    return {
        button,
        detail,
        shiftKey,
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        clientX: pt.clientX,
        clientY: pt.clientY,
        preventDefault() {},
    };
}

function scrollLines(root, deltaY) {
    root.dispatch("wheel", {
        deltaMode: 1,
        deltaY,
        shiftKey: false,
        clientX: 10,
        clientY: 10,
        preventDefault() {},
    });
}

function dragSelect(root, win, startCol, startRow, endCol, endRow, { release = true } = {}) {
    root.dispatch("mousedown", mouseEvent(startCol, startRow, { detail: 1 }));
    win.dispatch("mousemove", mouseEvent(endCol, endRow, { detail: 1 }));
    if (release) {
        win.dispatch("mouseup", mouseEvent(endCol, endRow, { detail: 1 }));
    }
}

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

async function testSelectionTracksEvictionAndClears() {
    const dom = createFakeDom();
    try {
        const container = dom.document.createElement("div");
        const viewer = await createTermiganViewer(container, {
            wasmUrl: wasmBytes,
            cols: 12,
            rows: 2,
            scrollbackCap: 3,
            fontSize: 13,
        });
        viewer.write("LINE0\r\nLINE1\r\nLINE2\r\nLINE3\r\nLINE4");
        dom.flushRaf();
        assert.equal(viewer.getState().scrollbackLen, 3);

        scrollLines(viewer.element, -1);
        dom.flushRaf();
        assert.equal(viewer.getState().scrollOffset, 1);

        viewer.element.dispatch("mousedown", mouseEvent(0, 0, { detail: 2 }));
        assert.equal(viewer.getSelectedText(), "LINE2");

        viewer.write("\r\nLINE5");
        dom.flushRaf();
        assert.equal(viewer.getSelectedText(), "LINE2");

        viewer.write("\r\nLINE6");
        dom.flushRaf();
        assert.equal(viewer.getSelectedText(), "LINE2");

        viewer.write("\r\nLINE7");
        dom.flushRaf();
        assert.equal(viewer.getSelectedText(), "");

        viewer.dispose();
    } finally {
        dom.restore();
    }
}

async function testPartialEvictionClampForwardBackwardAndDragging() {
    const dom = createFakeDom();
    try {
        const container = dom.document.createElement("div");
        const viewer = await createTermiganViewer(container, {
            wasmUrl: wasmBytes,
            cols: 10,
            rows: 4,
            scrollbackCap: 2,
            fontSize: 13,
        });
        viewer.write("AAA\r\nBBB\r\nCCC\r\nDDD\r\nEEE\r\nFFF");
        dom.flushRaf();
        scrollLines(viewer.element, -1);
        dom.flushRaf();

        dragSelect(viewer.element, dom.window, 2, 0, 1, 2);
        assert.equal(viewer.getSelectedText(), "B\nCCC\nDD");

        viewer.write("\r\nGGG\r\nHHH");
        dom.flushRaf();
        assert.equal(viewer.getSelectedText(), "CCC\nDD");

        viewer.reset();
        dom.flushRaf();
        viewer.write("AAA\r\nBBB\r\nCCC\r\nDDD\r\nEEE\r\nFFF");
        dom.flushRaf();
        scrollLines(viewer.element, -1);
        dom.flushRaf();

        dragSelect(viewer.element, dom.window, 1, 2, 2, 0);
        assert.equal(viewer.getSelectedText(), "B\nCCC\nDD");

        viewer.write("\r\nGGG\r\nHHH");
        dom.flushRaf();
        assert.equal(viewer.getSelectedText(), "CCC\nDD");

        viewer.reset();
        dom.flushRaf();
        viewer.write("AAA\r\nBBB\r\nCCC\r\nDDD\r\nEEE\r\nFFF");
        dom.flushRaf();
        scrollLines(viewer.element, -1);
        dom.flushRaf();

        dragSelect(viewer.element, dom.window, 1, 2, 2, 0, { release: false });
        assert.equal(viewer.getSelectedText(), "B\nCCC\nDD");
        viewer.write("\r\nGGG\r\nHHH");
        dom.flushRaf();
        assert.equal(viewer.getSelectedText(), "CCC\nDD");

        viewer.scrollToBottom();
        dom.flushRaf();
        dom.window.dispatch("mousemove", mouseEvent(2, 0, { detail: 1 }));
        assert.equal(viewer.getSelectedText(), "DD\nEEE");
        dom.window.dispatch("mouseup", mouseEvent(2, 0, { detail: 1 }));

        scrollLines(viewer.element, -2);
        dom.flushRaf();
        dragSelect(viewer.element, dom.window, 0, 0, 2, 0, { release: false });
        assert.equal(viewer.getSelectedText(), "CCC");
        viewer.write("\r\nIII\r\nJJJ\r\nKKK");
        dom.flushRaf();
        assert.equal(viewer.getSelectedText(), "");
        dom.window.dispatch("mousemove", mouseEvent(2, 1, { detail: 1 }));
        assert.equal(viewer.getSelectedText(), "");

        viewer.dispose();
    } finally {
        dom.restore();
    }
}

async function testCsi3jRisResetAndAltScreenSelection() {
    const dom = createFakeDom();
    try {
        const container = dom.document.createElement("div");
        const viewer = await createTermiganViewer(container, {
            wasmUrl: wasmBytes,
            cols: 10,
            rows: 3,
            scrollbackCap: 4,
            fontSize: 13,
        });

        viewer.write("S0\r\nS1\r\nG0\r\nG1\r\nG2");
        dom.flushRaf();
        viewer.element.dispatch("mousedown", mouseEvent(0, 1, { detail: 2 }));
        assert.equal(viewer.getSelectedText(), "G1");

        dom.fillRects.length = 0;
        viewer.write("\x1b[3J");
        dom.flushRaf();
        assert.equal(viewer.getState().scrollbackLen, 0);
        assert.equal(viewer.getSelectedText(), "G1");
        assert.ok(dom.fillRects.some((r) => r.fillStyle === DEFAULT_THEME.selection));

        viewer.reset();
        dom.flushRaf();
        viewer.write("S0\r\nS1\r\nG0\r\nG1\r\nG2");
        dom.flushRaf();
        scrollLines(viewer.element, -1);
        dom.flushRaf();
        dragSelect(viewer.element, dom.window, 1, 0, 0, 1);
        assert.equal(viewer.getSelectedText(), "1\nG");
        viewer.write("\x1b[3J");
        dom.flushRaf();
        assert.equal(viewer.getSelectedText(), "G");

        viewer.reset();
        dom.flushRaf();
        viewer.write("A0\r\nA1\r\nA2\r\nA3\r\nA4\r\nA5\r\nA6\r\nA7");
        dom.flushRaf();
        viewer.element.dispatch("mousedown", mouseEvent(0, 1, { detail: 2 }));
        assert.equal(viewer.getSelectedText(), "A6");
        viewer.write("\x1bcNEW0\r\nNEW1\r\nNEW2");
        dom.flushRaf();
        assert.equal(viewer.getSelectedText(), "");

        viewer.write("\r\nNEW3\r\nNEW4\r\nNEW5\r\nNEW6");
        dom.flushRaf();
        viewer.element.dispatch("mousedown", mouseEvent(0, 1, { detail: 2 }));
        assert.equal(viewer.getSelectedText(), "NEW5");
        viewer.write("\r\nNEW7");
        dom.flushRaf();
        assert.equal(viewer.getSelectedText(), "NEW5");

        viewer.reset();
        dom.flushRaf();
        viewer.write("R0\r\nR1\r\nR2\r\nR3");
        dom.flushRaf();
        assert.equal(viewer.getState().scrollbackLen, 1);
        viewer.element.dispatch("mousedown", mouseEvent(0, 1, { detail: 2 }));
        assert.equal(viewer.getSelectedText(), "R2");
        viewer.write("\x1bcFRESH");
        dom.flushRaf();
        assert.equal(viewer.getSelectedText(), "");

        viewer.reset();
        dom.flushRaf();
        viewer.write("N0\r\nN1\r\nN2\r\nN3\r\nN4\r\nN5\r\nN6\r\nN7");
        dom.flushRaf();
        viewer.element.dispatch("mousedown", mouseEvent(0, 1, { detail: 2 }));
        assert.equal(viewer.getSelectedText(), "N6");
        viewer.write("\x1b[?1049hALTLINE");
        dom.flushRaf();
        assert.equal(viewer.getState().altScreen, true);
        assert.equal(viewer.getSelectedText(), "");

        viewer.element.dispatch("mousedown", mouseEvent(0, 0, { detail: 2 }));
        assert.equal(viewer.getSelectedText(), "ALTLINE");
        viewer.write("\x1b[?1049l");
        dom.flushRaf();
        assert.equal(viewer.getState().altScreen, false);
        assert.equal(viewer.getSelectedText(), "");

        viewer.element.dispatch("mousedown", mouseEvent(0, 1, { detail: 2 }));
        assert.equal(viewer.getSelectedText(), "N6");
        viewer.write("\r\nN8");
        dom.flushRaf();
        assert.equal(viewer.getSelectedText(), "N6");

        viewer.dispose();
    } finally {
        dom.restore();
    }
}

async function testSyncOutputEvictionAndUndraggedAnchorAndU32Wrap() {
    const dom = createFakeDom();
    try {
        const container = dom.document.createElement("div");
        const viewer = await createTermiganViewer(container, {
            wasmUrl: wasmBytes,
            cols: 10,
            rows: 2,
            scrollbackCap: 3,
            fontSize: 13,
        });
        viewer.write("L0\r\nL1\r\nL2\r\nL3\r\nL4");
        dom.flushRaf();
        viewer.element.dispatch("mousedown", mouseEvent(0, 0, { detail: 2 }));
        assert.equal(viewer.getSelectedText(), "L3");

        viewer.write("\x1b[?2026h\r\nL5");
        dom.flushRaf();
        assert.equal(viewer.getSelectedText(), "L3");

        viewer.write("\r\nL6\x1b[?2026l");
        dom.flushRaf();
        assert.equal(viewer.getSelectedText(), "L3");

        viewer.write("\x1b[?2026h\x1b[?1049hALT");
        dom.flushRaf();
        assert.equal(viewer.getSelectedText(), "");
        viewer.write("\x1b[?2026l\x1b[?1049l");
        dom.flushRaf();

        viewer.element.dispatch("mousedown", mouseEvent(0, 0, { detail: 1 }));
        dom.fillRects.length = 0;
        viewer.write("\r\nL7");
        dom.flushRaf();
        assert.equal(viewer.getSelectedText(), "");
        assert.equal(dom.fillRects.filter((r) => r.fillStyle === DEFAULT_THEME.selection).length, 0);
        dom.window.dispatch("mousemove", mouseEvent(1, 0, { detail: 1 }));
        assert.equal(viewer.getSelectedText(), "L5\nL6");
        dom.window.dispatch("mouseup", mouseEvent(1, 0, { detail: 1 }));

        viewer.dispose();

        const origRender = WasmTerminalEngine.prototype.render;
        let fakeOffset = 0xffff_fffe;
        WasmTerminalEngine.prototype.render = function patchedRender(scrollOffset, forceFull) {
            const frame = origRender.call(this, scrollOffset, forceFull);
            if (!frame) {
                return frame;
            }
            return { ...frame, evictedCount: (frame.evictedCount + fakeOffset) >>> 0 };
        };
        try {
            const wrapContainer = dom.document.createElement("div");
            const wrapViewer = await createTermiganViewer(wrapContainer, {
                wasmUrl: wasmBytes,
                cols: 10,
                rows: 2,
                scrollbackCap: 3,
                fontSize: 13,
            });
            wrapViewer.write("W0\r\nW1\r\nW2\r\nW3\r\nW4");
            dom.flushRaf();
            wrapViewer.element.dispatch("mousedown", mouseEvent(0, 1, { detail: 2 }));
            assert.equal(wrapViewer.getSelectedText(), "W4");

            wrapViewer.write("\r\nW5\r\nW6\r\nW7");
            dom.flushRaf();
            assert.equal(wrapViewer.getSelectedText(), "W4");

            wrapViewer.dispose();
        } finally {
            WasmTerminalEngine.prototype.render = origRender;
        }
    } finally {
        dom.restore();
    }
}

async function testWideCharDoubleClickByGridColumn() {
    const dom = createFakeDom();
    try {
        const container = dom.document.createElement("div");
        const viewer = await createTermiganViewer(container, {
            wasmUrl: wasmBytes,
            cols: 44,
            rows: 5,
            scrollbackCap: 10,
            fontSize: 13,
        });
        viewer.write("中文 foo bar\r\n");
        viewer.write("日本語 https://example.com/a-b_c:8080 ok\r\n");
        viewer.write("café résumé 🚀foo 中、文");
        dom.flushRaf();

        viewer.element.dispatch("mousedown", mouseEvent(0, 0, { detail: 2 }));
        assert.equal(viewer.getSelectedText(), "中文");

        viewer.element.dispatch("mousedown", mouseEvent(1, 0, { detail: 2 }));
        assert.equal(viewer.getSelectedText(), "中文");

        viewer.element.dispatch("mousedown", mouseEvent(3, 0, { detail: 2 }));
        assert.equal(viewer.getSelectedText(), "中文");

        viewer.element.dispatch("mousedown", mouseEvent(4, 0, { detail: 2 }));
        assert.equal(viewer.getSelectedText(), "");

        viewer.element.dispatch("mousedown", mouseEvent(5, 0, { detail: 2 }));
        assert.equal(viewer.getSelectedText(), "foo");

        viewer.element.dispatch("mousedown", mouseEvent(9, 0, { detail: 2 }));
        assert.equal(viewer.getSelectedText(), "bar");

        viewer.element.dispatch("mousedown", mouseEvent(12, 1, { detail: 2 }));
        assert.equal(viewer.getSelectedText(), "https://example.com/a-b_c:8080");

        viewer.element.dispatch("mousedown", mouseEvent(3, 2, { detail: 2 }));
        assert.equal(viewer.getSelectedText(), "café");

        viewer.element.dispatch("mousedown", mouseEvent(6, 2, { detail: 2 }));
        assert.equal(viewer.getSelectedText(), "résumé");

        viewer.element.dispatch("mousedown", mouseEvent(12, 2, { detail: 2 }));
        assert.equal(viewer.getSelectedText(), "🚀");

        viewer.element.dispatch("mousedown", mouseEvent(13, 2, { detail: 2 }));
        assert.equal(viewer.getSelectedText(), "🚀");

        viewer.element.dispatch("mousedown", mouseEvent(14, 2, { detail: 2 }));
        assert.equal(viewer.getSelectedText(), "foo");

        viewer.element.dispatch("mousedown", mouseEvent(18, 2, { detail: 2 }));
        assert.equal(viewer.getSelectedText(), "中");

        viewer.element.dispatch("mousedown", mouseEvent(20, 2, { detail: 2 }));
        assert.equal(viewer.getSelectedText(), "、");

        viewer.element.dispatch("mousedown", mouseEvent(21, 2, { detail: 2 }));
        assert.equal(viewer.getSelectedText(), "、");

        viewer.element.dispatch("mousedown", mouseEvent(23, 2, { detail: 2 }));
        assert.equal(viewer.getSelectedText(), "文");

        viewer.write("\r\nP1\r\nP2\r\nP3\r\nP4");
        dom.flushRaf();
        scrollLines(viewer.element, -2);
        dom.flushRaf();
        viewer.element.dispatch("mousedown", mouseEvent(5, 0, { detail: 2 }));
        assert.equal(viewer.getSelectedText(), "foo");

        viewer.dispose();
    } finally {
        dom.restore();
    }
}

async function testLogicalTripleClickWrappedLines() {
    const dom = createFakeDom();
    try {
        const container = dom.document.createElement("div");
        const viewer = await createTermiganViewer(container, {
            wasmUrl: wasmBytes,
            cols: 6,
            rows: 5,
            scrollbackCap: 10,
            fontSize: 13,
        });
        viewer.write("HEAD\r\nABCDEFGHIJKLMNOP\r\nTAIL");
        dom.flushRaf();

        viewer.element.dispatch("mousedown", mouseEvent(1, 0, { detail: 3 }));
        assert.equal(viewer.getSelectedText(), "HEAD");

        viewer.element.dispatch("mousedown", mouseEvent(2, 1, { detail: 3 }));
        assert.equal(viewer.getSelectedText(), "ABCDEFGHIJKLMNOP");

        viewer.element.dispatch("mousedown", mouseEvent(0, 2, { detail: 3 }));
        assert.equal(viewer.getSelectedText(), "ABCDEFGHIJKLMNOP");

        viewer.element.dispatch("mousedown", mouseEvent(3, 3, { detail: 3 }));
        assert.equal(viewer.getSelectedText(), "ABCDEFGHIJKLMNOP");

        viewer.element.dispatch("mousedown", mouseEvent(1, 2, { detail: 4 }));
        assert.equal(viewer.getSelectedText(), "ABCDEFGHIJKLMNOP");

        viewer.element.dispatch("mousedown", mouseEvent(1, 4, { detail: 3 }));
        assert.equal(viewer.getSelectedText(), "TAIL");

        viewer.write("\r\nZ1\r\nZ2");
        dom.flushRaf();
        viewer.element.dispatch("mousedown", mouseEvent(1, 0, { detail: 3 }));
        assert.equal(viewer.getSelectedText(), "GHIJKLMNOP");

        scrollLines(viewer.element, -2);
        dom.flushRaf();
        viewer.element.dispatch("mousedown", mouseEvent(1, 2, { detail: 3 }));
        assert.equal(viewer.getSelectedText(), "ABCDEFGHIJKLMNOP");

        viewer.dispose();

        const oddContainer = dom.document.createElement("div");
        const oddViewer = await createTermiganViewer(oddContainer, {
            wasmUrl: wasmBytes,
            cols: 5,
            rows: 3,
            scrollbackCap: 10,
            fontSize: 13,
        });
        oddViewer.write("中界日本");
        dom.flushRaf();
        oddViewer.element.dispatch("mousedown", mouseEvent(0, 1, { detail: 3 }));
        assert.equal(oddViewer.getSelectedText(), "中界日本");
        oddViewer.dispose();
    } finally {
        dom.restore();
    }
}

async function testPasteFromClipboardApi() {
    let nextRead = null;
    const dom = createFakeDom({
        clipboard: {
            readText() {
                return nextRead();
            },
        },
    });
    try {
        const container = dom.document.createElement("div");
        const viewer = await createTermiganViewer(container, {
            wasmUrl: wasmBytes,
            cols: 20,
            rows: 2,
            scrollbackCap: 10,
            fontSize: 13,
            isMac: false,
        });
        const emitted = [];
        viewer.onInput((bytes) => emitted.push(textDecoder.decode(bytes)));

        viewer.write("\x1b[?2004hL0\r\nL1\r\nL2\r\nL3");
        dom.flushRaf();
        viewer.focus();

        scrollLines(viewer.element, -2);
        dom.flushRaf();
        assert.equal(viewer.getState().scrollOffset, 2);
        viewer.element.dispatch("mousedown", mouseEvent(0, 0, { detail: 2 }));
        assert.equal(viewer.getSelectedText(), "L0");

        const textarea = viewer.element.children.find((c) => c.tagName === "TEXTAREA");
        const triggerClipboardPaste = () => {
            let prevented = false;
            textarea.dispatch("keydown", {
                key: "V",
                ctrlKey: true,
                shiftKey: true,
                altKey: false,
                metaKey: false,
                isComposing: false,
                preventDefault() {
                    prevented = true;
                },
            });
            assert.equal(prevented, true);
        };

        nextRead = () => Promise.resolve("");
        triggerClipboardPaste();
        await Promise.resolve();
        await Promise.resolve();
        assert.equal(viewer.getSelectedText(), "L0");
        assert.equal(viewer.getState().scrollOffset, 2);
        assert.equal(emitted.length, 0);

        nextRead = () => Promise.reject(new Error("denied"));
        triggerClipboardPaste();
        await Promise.resolve();
        await Promise.resolve();
        assert.equal(viewer.getSelectedText(), "L0");
        assert.equal(viewer.getState().scrollOffset, 2);
        assert.equal(emitted.length, 0);

        nextRead = () => Promise.resolve("hello\nworld");
        triggerClipboardPaste();
        await Promise.resolve();
        await Promise.resolve();
        assert.equal(viewer.getSelectedText(), "");
        assert.equal(viewer.getState().scrollOffset, 0);
        assert.deepEqual(emitted, ["\x1b[200~hello\rworld\x1b[201~"]);

        const pending = deferred();
        nextRead = () => pending.promise;
        triggerClipboardPaste();
        viewer.dispose();
        pending.resolve("late-paste");
        await Promise.resolve();
        await Promise.resolve();
        assert.deepEqual(emitted, ["\x1b[200~hello\rworld\x1b[201~"]);
    } finally {
        dom.restore();
    }
}

async function testCustomElementAttributesAndObservedAttributes() {
    const ssrOut = execFileSync(
        process.execPath,
        [
            "--input-type=module",
            "-e",
            `import { TermiganViewerElement } from ${JSON.stringify(pathToFileURL(path.resolve("web/termigan.js")).href)}; console.log(JSON.stringify(TermiganViewerElement.observedAttributes));`,
        ],
        { encoding: "utf8" },
    ).trim();
    assert.deepEqual(JSON.parse(ssrOut), [
        "cols",
        "rows",
        "size-mode",
        "font-size",
        "min-font-size",
        "font-family",
        "expanded",
    ]);

    const dom = createFakeDom({ boxWidth: 600, boxHeight: 300, measureByFont: true });
    const prevHtmlEl = globalThis.HTMLElement;
    const prevCustomEls = globalThis.customElements;
    const prevFetch = globalThis.fetch;
    const registry = new Map();
    let fetchGate = null;

    class FakeHTMLElement {
        constructor() {
            this._attrs = new Map();
            this.style = {};
            this.children = [];
        }
        appendChild(child) {
            child._parent = this;
            this.children.push(child);
            return child;
        }
        getAttribute(name) {
            return this._attrs.has(name) ? this._attrs.get(name) : null;
        }
        setAttribute(name, value) {
            const oldVal = this.getAttribute(name);
            const nextVal = String(value);
            this._attrs.set(name, nextVal);
            const obs = this.constructor.observedAttributes;
            if (Array.isArray(obs) && obs.includes(name) && typeof this.attributeChangedCallback === "function") {
                this.attributeChangedCallback(name, oldVal, nextVal);
            }
        }
        removeAttribute(name) {
            const oldVal = this.getAttribute(name);
            if (!this._attrs.has(name)) {
                return;
            }
            this._attrs.delete(name);
            const obs = this.constructor.observedAttributes;
            if (Array.isArray(obs) && obs.includes(name) && typeof this.attributeChangedCallback === "function") {
                this.attributeChangedCallback(name, oldVal, null);
            }
        }
        getBoundingClientRect() {
            return { left: 0, top: 0, width: 600, height: 300, right: 600, bottom: 300 };
        }
    }

    globalThis.HTMLElement = FakeHTMLElement;
    globalThis.customElements = {
        get(name) {
            return registry.get(name);
        },
        define(name, ctor) {
            registry.set(name, ctor);
        },
    };
    globalThis.fetch = async () => {
        if (fetchGate) {
            await fetchGate.promise;
        }
        return {
            ok: true,
            status: 200,
            async arrayBuffer() {
                return wasmBytes.buffer.slice(wasmBytes.byteOffset, wasmBytes.byteOffset + wasmBytes.byteLength);
            },
        };
    };

    try {
        const modUrl = `${pathToFileURL(path.resolve("web/termigan.js")).href}?wave2_el=1`;
        const { TermiganViewerElement } = await import(modUrl);
        assert.equal(registry.get("termigan-viewer"), TermiganViewerElement);
        assert.deepEqual(TermiganViewerElement.observedAttributes, [
            "cols",
            "rows",
            "size-mode",
            "font-size",
            "min-font-size",
            "font-family",
            "expanded",
        ]);

        const elZero = new TermiganViewerElement();
        elZero.setAttribute("wasm-url", "https://example.test/zero.wasm");
        elZero.setAttribute("cols", "40");
        elZero.setAttribute("rows", "10");
        elZero.setAttribute("font-size", "16");
        elZero.setAttribute("min-font-size", "9");
        elZero.setAttribute("scrollback-cap", "0");
        elZero.setAttribute("font-family", "WideMono");
        elZero.setAttribute("size-mode", "fit");
        elZero.setAttribute("expanded", "");
        elZero.connectedCallback();
        const vZero = await elZero.ready();
        assert.ok(vZero);
        assert.equal(vZero.getState().sizeMode, "fit");
        assert.equal(vZero.getState().expanded, true);
        assert.equal(vZero.getState().fontSize, 16);
        assert.ok(dom.fontSets.some((f) => f.includes("WideMono")));

        vZero.write("0\r\n1\r\n2\r\n3\r\n4\r\n5\r\n6\r\n7\r\n8\r\n9\r\n10\r\n11\r\n12\r\n13\r\n14\r\n15\r\n16\r\n17\r\n18\r\n19\r\n20\r\n21\r\n22\r\n23\r\n24\r\n25\r\n26\r\n27\r\n28\r\n29\r\n30\r\n31\r\n32\r\n33\r\n34\r\n35\r\n36");
        dom.flushRaf();
        assert.equal(vZero.getState().scrollbackLen, 0);

        elZero.setAttribute("cols", "52");
        elZero.setAttribute("size-mode", "mirror");
        assert.equal(vZero.getState().sizeMode, "mirror");
        assert.equal(vZero.getState().cols, 52);
        assert.equal(vZero.getState().rows, 10);

        elZero.setAttribute("rows", "14");
        assert.equal(vZero.getState().cols, 52);
        assert.equal(vZero.getState().rows, 14);

        elZero.setAttribute("size-mode", "invalid-mode");
        assert.equal(vZero.getState().sizeMode, "mirror");
        elZero.removeAttribute("size-mode");
        assert.equal(vZero.getState().sizeMode, "mirror");

        elZero.setAttribute("expanded", "false");
        assert.equal(vZero.getState().expanded, false);
        elZero.setAttribute("expanded", "true");
        assert.equal(vZero.getState().expanded, true);
        elZero.removeAttribute("expanded");
        assert.equal(vZero.getState().expanded, false);

        elZero.setAttribute("font-size", "20");
        assert.ok(vZero.getState().fontSize <= 20);
        elZero.setAttribute("font-size", "0");
        elZero.setAttribute("font-size", "-5");
        elZero.setAttribute("font-size", "not-a-number");

        dom.setBoxSize(120, 60);
        assert.equal(vZero.getState().fontSize, 9);
        elZero.setAttribute("min-font-size", "12");
        assert.equal(vZero.getState().fontSize, 12);

        dom.fontSets.length = 0;
        elZero.setAttribute("font-family", "CustomMono");
        dom.flushRaf();
        assert.ok(dom.fontSets.some((f) => f.includes("CustomMono")));

        elZero.attributeChangedCallback("cols", "52", "52");
        elZero.disconnectedCallback();
        assert.equal(elZero.ready(), null);
        elZero.setAttribute("cols", "99");

        dom.setBoxSize(600, 300);
        const elCap = new TermiganViewerElement();
        elCap.setAttribute("wasm-url", "https://example.test/cap.wasm");
        elCap.setAttribute("cols", "20");
        elCap.setAttribute("rows", "2");
        elCap.setAttribute("scrollback-cap", "3");
        elCap.setAttribute("expanded", "false");
        elCap.connectedCallback();
        const vCap = await elCap.ready();
        assert.equal(vCap.getState().expanded, false);
        vCap.write("a\r\nb\r\nc\r\nd\r\ne\r\nf\r\ng");
        dom.flushRaf();
        assert.equal(vCap.getState().scrollbackLen, 3);
        elCap.disconnectedCallback();

        const elBadCap = new TermiganViewerElement();
        elBadCap.setAttribute("wasm-url", "https://example.test/cap.wasm");
        elBadCap.setAttribute("cols", "20");
        elBadCap.setAttribute("rows", "2");
        elBadCap.setAttribute("scrollback-cap", "-4");
        elBadCap.connectedCallback();
        const vBadCap = await elBadCap.ready();
        vBadCap.write("a\r\nb\r\nc\r\nd\r\ne");
        dom.flushRaf();
        assert.equal(vBadCap.getState().scrollbackLen, 3);
        elBadCap.disconnectedCallback();

        fetchGate = deferred();
        const elPending = new TermiganViewerElement();
        elPending.setAttribute("wasm-url", "https://example.test/pending.wasm");
        elPending.setAttribute("cols", "30");
        elPending.setAttribute("rows", "8");
        elPending.connectedCallback();
        elPending.setAttribute("cols", "45");
        elPending.setAttribute("font-size", "15");
        elPending.setAttribute("size-mode", "fit");
        elPending.setAttribute("expanded", "");
        fetchGate.resolve();
        const vPending = await elPending.ready();
        assert.equal(vPending.getState().sizeMode, "fit");
        assert.equal(vPending.getState().expanded, true);
        assert.equal(vPending.getState().fontSize, 15);
        elPending.setAttribute("size-mode", "mirror");
        assert.equal(vPending.getState().cols, 45);
        assert.equal(vPending.getState().rows, 8);
        elPending.disconnectedCallback();

        fetchGate = deferred();
        const elReconn = new TermiganViewerElement();
        elReconn.setAttribute("wasm-url", "https://example.test/reconn1.wasm");
        elReconn.connectedCallback();
        const firstPromise = elReconn.ready();
        elReconn.disconnectedCallback();
        elReconn.setAttribute("wasm-url", "https://example.test/reconn2.wasm");
        elReconn.connectedCallback();
        const secondPromise = elReconn.ready();
        fetchGate.resolve();
        const firstViewer = await firstPromise;
        const secondViewer = await secondPromise;
        assert.equal(firstViewer, null);
        assert.ok(secondViewer);
        elReconn.disconnectedCallback();
    } finally {
        fetchGate = null;
        globalThis.HTMLElement = prevHtmlEl;
        globalThis.customElements = prevCustomEls;
        globalThis.fetch = prevFetch;
        dom.restore();
    }
}

await testSelectionTracksEvictionAndClears();
await testPartialEvictionClampForwardBackwardAndDragging();
await testCsi3jRisResetAndAltScreenSelection();
await testSyncOutputEvictionAndUndraggedAnchorAndU32Wrap();
await testWideCharDoubleClickByGridColumn();
await testLogicalTripleClickWrappedLines();
await testPasteFromClipboardApi();
await testCustomElementAttributesAndObservedAttributes();
console.log("wave2-selection-element tests passed");
