import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { WasmTerminalEngine } from "../web/wasm-bridge.js";
import { DEFAULT_THEME } from "../web/canvas-renderer.js";
import { createTermiganViewer } from "../web/termigan.js";

const wasmBytes = fs.readFileSync(path.resolve("dist/termigan.wasm"));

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
    const fillRects = [];
    const rafQueue = new Map();
    let nextRaf = 1;

    function createCtx() {
        let fillStyle = "";
        return {
            font: "",
            get fillStyle() {
                return fillStyle;
            },
            set fillStyle(v) {
                fillStyle = v;
            },
            strokeStyle: "",
            lineWidth: 1,
            lineCap: "butt",
            lineJoin: "miter",
            globalAlpha: 1,
            measureText(str) {
                return { width: str.length * 10 };
            },
            setTransform() {},
            fillRect(x, y, w, h) {
                fillRects.push({ x, y, w, h, fillStyle });
            },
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
                return { left: 0, top: 0, width: 420, height: 120 };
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

    globalThis.window = {
        devicePixelRatio: 1,
        innerWidth: 1024,
        innerHeight: 768,
        matchMedia() {
            return { matches: false, addEventListener() {}, removeEventListener() {} };
        },
        ...createEventTarget(),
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
        fillRects,
        clearDraw() {
            fillRects.length = 0;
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

async function testWasmSearchLogicalLinesWideGraphemesAndEviction() {
    const engine = await WasmTerminalEngine.create(wasmBytes, { cols: 6, rows: 3, scrollbackCap: 10 });
    try {
        engine.write("HelloWorld!\r\n");
        engine.write("alpha ALPHA\r\n");
        engine.write("中界日本\r\n");
        engine.write("cafe\u0301");

        assert.deepEqual(engine.findText("lowor", { caseSensitive: false }), [
            { startRow: 0, startCol: 3, endRow: 1, endCol: 1 },
        ]);
        assert.deepEqual(engine.findText("lowor", { caseSensitive: true }), []);
        assert.deepEqual(engine.findText("loWor", { caseSensitive: true }), [
            { startRow: 0, startCol: 3, endRow: 1, endCol: 1 },
        ]);

        const alphaAll = engine.findText("alpha", { caseSensitive: false });
        assert.deepEqual(alphaAll, [
            { startRow: 2, startCol: 0, endRow: 2, endCol: 4 },
            { startRow: 3, startCol: 0, endRow: 3, endCol: 4 },
        ]);
        const alphaExact = engine.findText("ALPHA", { caseSensitive: true });
        assert.deepEqual(alphaExact, [
            { startRow: 3, startCol: 0, endRow: 3, endCol: 4 },
        ]);
        assert.equal(engine.findText("alpha", { maxMatches: 1 }).length, 1);

        const cjk = engine.findText("界日");
        assert.deepEqual(cjk, [
            { startRow: 4, startCol: 2, endRow: 4, endCol: 5 },
        ]);

        const cafe = engine.findText("CAFE\u0301", { caseSensitive: false });
        assert.deepEqual(cafe, [
            { startRow: 6, startCol: 0, endRow: 6, endCol: 3 },
        ]);

        assert.deepEqual(engine.findText(""), []);
        assert.deepEqual(engine.findText("x".repeat(300)), []);
        assert.deepEqual(engine.findText("a", { maxMatches: 0 }), []);

        engine.write("\x1b[?1049hALT_ONLY");
        assert.deepEqual(engine.findText("alpha"), []);
        assert.deepEqual(engine.findText("alt_only"), [
            { startRow: 0, startCol: 0, endRow: 1, endCol: 1 },
        ]);
        engine.write("\x1b[?1049l");
    } finally {
        engine.dispose();
        assert.equal(engine.liveBytes(), 0);
    }

    const evictEng = await WasmTerminalEngine.create(wasmBytes, { cols: 10, rows: 2, scrollbackCap: 2 });
    try {
        evictEng.write("hit0\r\nhit1\r\nhit2\r\nhit3\r\nhit4");
        const matches = evictEng.findText("hit");
        assert.deepEqual(matches, [
            { startRow: 1, startCol: 0, endRow: 1, endCol: 2 },
            { startRow: 2, startCol: 0, endRow: 2, endCol: 2 },
            { startRow: 3, startCol: 0, endRow: 3, endCol: 2 },
            { startRow: 4, startCol: 0, endRow: 4, endCol: 2 },
        ]);
    } finally {
        evictEng.dispose();
        assert.equal(evictEng.liveBytes(), 0);
    }

    const oddCjk = await WasmTerminalEngine.create(wasmBytes, { cols: 5, rows: 3, scrollbackCap: 4 });
    try {
        oddCjk.write("中界日本");
        assert.deepEqual(oddCjk.findText("界日"), [
            { startRow: 0, startCol: 2, endRow: 1, endCol: 1 },
        ]);
    } finally {
        oddCjk.dispose();
        assert.equal(oddCjk.liveBytes(), 0);
    }

    const latin = await WasmTerminalEngine.create(wasmBytes, { cols: 10, rows: 2, scrollbackCap: 4 });
    try {
        latin.write("CAFÉ");
        assert.deepEqual(latin.findText("café", { caseSensitive: false }), [
            { startRow: 0, startCol: 0, endRow: 0, endCol: 3 },
        ]);
    } finally {
        latin.dispose();
        assert.equal(latin.liveBytes(), 0);
    }
}

async function testViewerSearchAndCanvasHighlights() {
    const dom = installFakeDom();
    try {
        assert.equal(typeof DEFAULT_THEME.searchMatch, "string");
        assert.equal(typeof DEFAULT_THEME.searchMatchActive, "string");

        const viewer = await createTermiganViewer(dom.container, {
            wasmUrl: wasmBytes,
            cols: 20,
            rows: 3,
            scrollbackCap: 3,
            theme: {
                searchMatch: "#334455",
                searchMatchActive: "#ffaa00",
            },
        });
        viewer.write("foo bar foo\r\nsecond\r\n");
        dom.flushRaf();

        const matches = viewer.findText("FOO");
        assert.deepEqual(matches, [
            { startRow: 0, startCol: 0, endRow: 0, endCol: 2 },
            { startRow: 0, startCol: 8, endRow: 0, endCol: 10 },
        ]);

        dom.clearDraw();
        viewer.setSearchHighlights(matches, 1);
        const normalHit = dom.fillRects.find((r) => r.fillStyle === "#334455" && r.x === 6 && r.w === 30);
        const activeHit = dom.fillRects.find((r) => r.fillStyle === "#ffaa00" && r.x === 6 + 80 && r.w === 30);
        assert.ok(normalHit, "expected normal search highlight rect");
        assert.ok(activeHit, "expected active search highlight rect");

        viewer.write("L2\r\nL3\r\nL4\r\nL5\r\nL6");
        dom.flushRaf();
        dom.clearDraw();
        viewer.scrollToTop();
        dom.flushRaf();
        assert.ok(
            !dom.fillRects.some((r) => r.fillStyle === "#334455" || r.fillStyle === "#ffaa00"),
            "evicted monotonic row 0 highlights must not drift onto surviving rows",
        );

        const surviving = viewer.findText("L2");
        assert.equal(surviving.length, 1);
        dom.clearDraw();
        viewer.setSearchHighlights(surviving, 0);
        assert.ok(dom.fillRects.some((r) => r.fillStyle === "#ffaa00"));

        dom.clearDraw();
        viewer.clearSearchHighlights();
        assert.ok(!dom.fillRects.some((r) => r.fillStyle === "#ffaa00"));

        viewer.setSearchHighlights(surviving, 0);
        dom.clearDraw();
        viewer.reset();
        dom.flushRaf();
        assert.ok(!dom.fillRects.some((r) => r.fillStyle === "#ffaa00"));

        viewer.dispose();
        assert.deepEqual(viewer.findText("foo"), []);
        viewer.setSearchHighlights(matches, 0);
        viewer.clearSearchHighlights();
    } finally {
        dom.restore();
    }
}

await testWasmSearchLogicalLinesWideGraphemesAndEviction();
await testViewerSearchAndCanvasHighlights();
console.log("wave4-search: ok");
