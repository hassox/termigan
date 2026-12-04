import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import * as bridge from "../web/wasm-bridge.js";
import { CanvasRenderer, DEFAULT_THEME } from "../web/canvas-renderer.js";
import { ViewportController } from "../web/viewport-controller.js";
import { createTermiganViewer } from "../web/termigan.js";

const wasmBytes = fs.readFileSync(path.resolve("dist/termigan.wasm"));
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

function createInstrumentedContext(measureFn) {
    let fontVal = "";
    let fillStyleVal = "";
    let strokeStyleVal = "";
    let lineWidthVal = 1;
    let globalAlphaVal = 1;
    const ops = {
        fillRects: [],
        fillTexts: [],
        strokeRects: [],
        fontSets: [],
        fillStyleSets: [],
        alphaSets: [],
        saveCount: 0,
        restoreCount: 0,
    };

    const ctx = {
        get font() {
            return fontVal;
        },
        set font(v) {
            fontVal = v;
            ops.fontSets.push(v);
        },
        get fillStyle() {
            return fillStyleVal;
        },
        set fillStyle(v) {
            fillStyleVal = v;
            ops.fillStyleSets.push(v);
        },
        get strokeStyle() {
            return strokeStyleVal;
        },
        set strokeStyle(v) {
            strokeStyleVal = v;
        },
        get lineWidth() {
            return lineWidthVal;
        },
        set lineWidth(v) {
            lineWidthVal = v;
        },
        get globalAlpha() {
            return globalAlphaVal;
        },
        set globalAlpha(v) {
            globalAlphaVal = v;
            ops.alphaSets.push(v);
        },
        measureText(str) {
            return { width: measureFn(str, fontVal) };
        },
        setTransform() {},
        fillRect(x, y, w, h) {
            ops.fillRects.push({ x, y, w, h, fillStyle: fillStyleVal, alpha: globalAlphaVal });
        },
        strokeRect(x, y, w, h) {
            ops.strokeRects.push({ x, y, w, h, strokeStyle: strokeStyleVal });
        },
        save() {
            ops.saveCount++;
        },
        restore() {
            ops.restoreCount++;
        },
        fillText(text, x, y) {
            ops.fillTexts.push({ text, x, y, font: fontVal, fillStyle: fillStyleVal, alpha: globalAlphaVal });
        },
        resetOps() {
            ops.fillRects.length = 0;
            ops.fillTexts.length = 0;
            ops.strokeRects.length = 0;
            ops.fontSets.length = 0;
            ops.fillStyleSets.length = 0;
            ops.alphaSets.length = 0;
            ops.saveCount = 0;
            ops.restoreCount = 0;
        },
        ops,
    };
    return ctx;
}

function createFakeDom({ boxWidth = 800, boxHeight = 400, dpr = 1, measureFn = null } = {}) {
    let currentDpr = dpr;
    let currentBoxW = boxWidth;
    let currentBoxH = boxHeight;
    let nextRafId = 1;
    const rafQueue = new Map();
    const contexts = [];
    const defaultMeasure = (str, font) => {
        const sizeMatch = /(\d+(?:\.\d+)?)px/.exec(font);
        const px = sizeMatch ? Number(sizeMatch[1]) : 13;
        const factor = font.includes("WideMono") ? 1.0 : 0.6;
        return str.length * Math.max(4, px * factor);
    };
    let activeMeasure = measureFn || defaultMeasure;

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
            getBoundingClientRect() {
                if (tag === "canvas") {
                    const w = parseFloat(style.width) || el.width / currentDpr || currentBoxW;
                    const h = parseFloat(style.height) || el.height / currentDpr || currentBoxH;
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
                    ownCtx = createInstrumentedContext((str, font) => activeMeasure(str, font));
                    contexts.push(ownCtx);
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
        get devicePixelRatio() {
            return currentDpr;
        },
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

    return {
        container: createElement("div"),
        document: fakeDocument,
        rafQueue,
        setBox(w, h) {
            currentBoxW = w;
            currentBoxH = h;
        },
        setMeasure(fn) {
            activeMeasure = fn;
        },
        flushRaf() {
            const entries = Array.from(rafQueue.entries());
            rafQueue.clear();
            for (const [, cb] of entries) {
                cb();
            }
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

async function testFlatFrameDecodingAndReadCell() {
    assert.equal(typeof bridge.readCell, "function", "readCell must be exported from wasm-bridge.js");
    const { WasmTerminalEngine, decodeFrame, readCell } = bridge;

    const engine = await WasmTerminalEngine.create(wasmBytes, { cols: 12, rows: 3, scrollbackCap: 10 });
    engine.write("\x1b[1;4;38;2;12;34;250;48;2;200;150;220mA\x1b[0m\u4e2d");
    const frame = engine.render(0, true);
    assert.equal(frame.dirtyRows.length, 3);

    const row = frame.dirtyRows[0];
    assert.equal("cells" in row, false, "row must not expose backwards-compat .cells");
    assert.equal(row.rowIndex, 0);
    assert.equal(row.wrapped, false);
    assert.equal(row.cols, 12);
    assert.ok(row.data instanceof Uint8Array);
    assert.equal(row.data.byteOffset, 0);
    assert.equal(row.data.byteLength, 12 * 16);

    const isLittleEndian = new Uint8Array(new Uint32Array([0x01020304]).buffer)[0] === 4;
    if (isLittleEndian) {
        assert.ok(row.u32 instanceof Uint32Array);
        assert.equal(row.u32.buffer, row.data.buffer);
        assert.equal(row.u32.length, 12 * 4);
        assert.equal(row.view, null);
    } else {
        assert.equal(row.u32, null);
        assert.ok(row.view instanceof DataView);
    }

    const c0 = readCell(row, 0);
    assert.deepEqual(c0, {
        cp: 65,
        fgKind: 2,
        fgR: 12,
        fgG: 34,
        fgB: 250,
        bgKind: 2,
        bgR: 200,
        bgG: 150,
        bgB: 220,
        attrs: 9 | (1 << 9),
        width: 1,
    });
    const c1 = readCell(row, 1);
    assert.equal(c1.cp, 0x4e2d);
    assert.equal(c1.width, 2);
    const c2 = readCell(row, 2);
    assert.equal(c2.width, 0);

    const beStyleRow = {
        rowIndex: row.rowIndex,
        wrapped: row.wrapped,
        cols: row.cols,
        data: row.data,
        u32: null,
        view: new DataView(row.data.buffer),
    };
    assert.deepEqual(readCell(beStyleRow, 0), c0);
    assert.deepEqual(readCell(beStyleRow, 1), c1);

    const lazyViewRow = { ...beStyleRow, view: null };
    assert.deepEqual(readCell(lazyViewRow, 0), c0);

    assert.equal(readCell(row, -1), null);
    assert.equal(readCell(row, 12), null);
    assert.equal(readCell(null, 0), null);

    const exports = engine._exports;
    const len = exports.term_render(engine._handle, 0, 1);
    const ptr = exports.term_out_ptr();
    const padded = new Uint8Array(len + 3);
    padded.set(new Uint8Array(exports.memory.buffer, ptr, len), 3);
    exports.term_out_free();
    const unalignedSlice = padded.subarray(3);
    assert.equal(unalignedSlice.byteOffset, 3);
    const decodedUnaligned = decodeFrame(unalignedSlice);
    const uRow = decodedUnaligned.dirtyRows[0];
    assert.equal(uRow.data.byteOffset, 0);
    assert.deepEqual(readCell(uRow, 0), c0);

    assert.throws(() => decodeFrame(unalignedSlice.subarray(0, 35)), /Truncated/);
    assert.throws(() => decodeFrame(unalignedSlice.subarray(0, len - 1)), /Truncated/);

    padded.fill(0);
    assert.deepEqual(readCell(uRow, 0), c0);

    engine.dispose();
    assert.equal(engine.liveBytes(), 0);
}

async function testBatchedCanvasPainting() {
    const { WasmTerminalEngine } = bridge;
    const dom = createFakeDom({
        boxWidth: 800,
        boxHeight: 400,
        dpr: 1,
        measureFn: (str) => str.length * 10,
    });
    try {
        const canvas = dom.document.createElement("canvas");
        const renderer = new CanvasRenderer(canvas, { fontSize: 13, fontFamily: "TestMono" });
        const ctx = canvas.getContext("2d");

        const engine = await WasmTerminalEngine.create(wasmBytes, { cols: 40, rows: 6, scrollbackCap: 10 });
        engine.write("\x1b[?25l");
        engine.write("   Hello World   ");
        engine.write("\r\n\x1b[41m" + "R".repeat(10) + "\x1b[44m" + "B".repeat(10) + "\x1b[0m");
        engine.write("\r\n\x1b[42m" + " ".repeat(40) + "\x1b[0m");
        engine.write("\r\nAB\u4e2d\u6587CD\u00e9EF");
        engine.write("\r\n\x1b[2;4;9;31mDIMSTRIK\x1b[0m\x1b[8;4mHID\x1b[0m");
        engine.write("\r\n\x1b[1mB\x1b[3mBI\x1b[22mI\x1b[0mN");

        const frame = engine.render(0, true);
        renderer.resizeCanvas(frame.cols, frame.rows, 1);
        ctx.resetOps();
        renderer.renderFrame(frame, true);

        assert.equal(ctx.ops.saveCount, 0, "no ctx.save() inside _paintRow");
        assert.equal(ctx.ops.restoreCount, 0, "no ctx.restore() inside _paintRow");
        assert.equal(ctx.globalAlpha, 1, "globalAlpha must be reset to 1 after row");

        const padX = renderer.metrics.padX;
        const padY = renderer.metrics.padY;
        const cw = renderer.metrics.cellWidth;
        const ch = renderer.metrics.cellHeight;
        assert.equal(cw, 10);

        const row0Texts = ctx.ops.fillTexts.filter((t) => Math.floor((t.y - padY) / ch) === 0);
        assert.equal(row0Texts.length, 1, "contiguous ASCII with internal space must batch into 1 fillText");
        assert.equal(row0Texts[0].text, "Hello World");
        assert.equal(row0Texts[0].x, padX + 3 * cw);

        const row1Y = padY + 1 * ch;
        const row1BgRects = ctx.ops.fillRects.filter((r) => r.y === row1Y && r.h === ch && r.fillStyle !== DEFAULT_THEME.background);
        assert.equal(row1BgRects.length, 2, "contiguous same-color bg spans must merge into 2 fillRects");
        assert.equal(row1BgRects[0].x, padX);
        assert.equal(row1BgRects[0].w, 10 * cw + 0.5);
        assert.equal(row1BgRects[1].x, padX + 10 * cw);
        assert.equal(row1BgRects[1].w, 10 * cw + 0.5);

        const row2Y = padY + 2 * ch;
        const row2BgRects = ctx.ops.fillRects.filter((r) => r.y === row2Y && r.h === ch && r.fillStyle !== DEFAULT_THEME.background);
        assert.equal(row2BgRects.length, 1);
        assert.equal(row2BgRects[0].x, padX);
        assert.equal(row2BgRects[0].w, 40 * cw, "full-row bg must not overhang right margin");

        const row3Texts = ctx.ops.fillTexts.filter((t) => Math.floor((t.y - padY) / ch) === 3);
        assert.deepEqual(
            row3Texts.map((t) => [t.text, t.x]),
            [
                ["AB", padX + 0 * cw],
                ["\u4e2d", padX + 2 * cw],
                ["\u6587", padX + 4 * cw],
                ["CD", padX + 6 * cw],
                ["\u00e9", padX + 8 * cw],
                ["EF", padX + 9 * cw],
            ],
        );

        const row4Y = padY + 4 * ch;
        const row4Texts = ctx.ops.fillTexts.filter((t) => Math.floor((t.y - padY) / ch) === 4);
        assert.equal(row4Texts.length, 1, "invisible text must not call fillText");
        assert.equal(row4Texts[0].text, "DIMSTRIK");
        assert.equal(row4Texts[0].alpha, 0.55);

        const ulRects = ctx.ops.fillRects.filter((r) => r.y === row4Y + ch - 2 && r.h === 1);
        assert.equal(ulRects.length, 2, "red 8-cell underline and default-fg 3-cell invisible underline");
        assert.equal(ulRects[0].x, padX);
        assert.equal(ulRects[0].w, 8 * cw);
        assert.equal(ulRects[0].alpha, 1);
        assert.equal(ulRects[1].x, padX + 8 * cw);
        assert.equal(ulRects[1].w, 3 * cw);
        assert.equal(ulRects[1].alpha, 1);

        const stRects = ctx.ops.fillRects.filter((r) => r.y === row4Y + Math.floor(ch * 0.52) && r.h === 1);
        assert.equal(stRects.length, 1, "8-cell strike must merge into 1 fillRect");
        assert.equal(stRects[0].x, padX);
        assert.equal(stRects[0].w, 8 * cw);
        assert.equal(stRects[0].alpha, 1);

        const row5Texts = ctx.ops.fillTexts.filter((t) => Math.floor((t.y - padY) / ch) === 5);
        assert.deepEqual(
            row5Texts.map((t) => [t.text, t.font]),
            [
                ["B", "normal 700 13px TestMono"],
                ["BI", "italic 700 13px TestMono"],
                ["I", "italic 400 13px TestMono"],
                ["N", "normal 400 13px TestMono"],
            ],
        );

        renderer.setSelection({ startAbsRow: 3, startCol: 3, endAbsRow: 3, endCol: 7 });
        ctx.resetOps();
        renderer._paintRow(3, frame.dirtyRows[3], frame);
        const selRects = ctx.ops.fillRects.filter((r) => r.fillStyle === DEFAULT_THEME.selection);
        assert.equal(selRects.length, 1, "contiguous selection must merge into 1 fillRect");
        assert.equal(selRects[0].x, padX + 2 * cw, "selection starting on right half of wide glyph expands left");
        assert.equal(selRects[0].w, 6 * cw);

        const r0 = frame.dirtyRows[0];
        const beRow0 = { ...r0, u32: null, view: new DataView(r0.data.buffer) };
        renderer.setSelection(null);
        ctx.resetOps();
        renderer._paintRow(0, beRow0, frame);
        assert.equal(ctx.ops.fillTexts.length, 1);
        assert.equal(ctx.ops.fillTexts[0].text, "Hello World");
        assert.equal(ctx.ops.fontSets.length, 1);

        engine.write("\x1b[?25h\x1b[1;4H");
        const cursorFrame = engine.render(0, false);
        renderer.setFocused(true);
        ctx.resetOps();
        renderer.renderFrame(cursorFrame, false);
        const cursorText = ctx.ops.fillTexts.find((t) => t.fillStyle === DEFAULT_THEME.cursorAccent);
        assert.ok(cursorText, "focused block cursor paints underlying glyph in cursorAccent");
        assert.equal(cursorText.text, "H");

        engine.dispose();
        assert.equal(engine.liveBytes(), 0);
    } finally {
        dom.restore();
    }
}

async function testRuntimeThemeFontAndBoldIsBright() {
    const vc = new ViewportController({ remoteCols: 80, remoteRows: 24, baseFontSize: 13, minFontSize: 6 });
    assert.equal(vc.setBaseFontSize(0), false);
    assert.equal(vc.setBaseFontSize(-4), false);
    assert.equal(vc.setBaseFontSize(Number.NaN), false);
    assert.equal(vc.setBaseFontSize(Number.POSITIVE_INFINITY), false);
    assert.equal(vc.setBaseFontSize(""), false);
    assert.equal(vc.setBaseFontSize(null), false);
    assert.equal(vc.setBaseFontSize(true), false);
    assert.equal(vc.setBaseFontSize(2), true);
    assert.equal(vc.baseFontSize, 4);
    assert.equal(vc.setMinFontSize(20), true);
    assert.equal(vc.minFontSize, 20);
    const cappedMirror = vc.computeLayout(200, 100, {
        fontSize: 4,
        cellWidth: 4,
        cellHeight: 8,
        padX: 6,
        padY: 6,
        scrollbarWidth: 8,
    });
    assert.equal(cappedMirror.fontSize, 4, "mirror rendered fontSize must never exceed baseFontSize");
    assert.equal(cappedMirror.emitResize, false);

    const dom = createFakeDom({ boxWidth: 500, boxHeight: 300, dpr: 1 });
    try {
        const viewer = await createTermiganViewer(dom.container, {
            wasmUrl: wasmBytes,
            cols: 40,
            rows: 10,
            fontSize: 13,
            minFontSize: 6,
            fontFamily: "BaseMono",
            scrollbackCap: 200,
        });
        const canvas = viewer.element.children[0];
        const ctx = canvas.getContext("2d");
        const inputs = [];
        const resizes = [];
        viewer.onInput((b) => inputs.push(textDecoder.decode(b)));
        viewer.onResize((c, r) => resizes.push([c, r]));

        for (let i = 0; i < 30; i++) {
            viewer.write(`SCROLL_LINE_${i}\r\n`);
        }
        viewer.write("\x1b[1;31mBOLDRED\x1b[0m");
        dom.flushRaf();
        const savedScrollback = viewer.getState().scrollbackLen;
        assert.ok(savedScrollback >= 20);

        const initialBold = ctx.ops.fillTexts.find((t) => t.text === "BOLDRED");
        assert.ok(initialBold);
        assert.equal(initialBold.fillStyle, DEFAULT_THEME.palette[9], "boldIsBright defaults to true");
        assert.ok(initialBold.font.includes("700"));

        ctx.resetOps();
        resizes.length = 0;
        viewer.setBoldIsBright(false);
        dom.flushRaf();
        const nonBrightBold = ctx.ops.fillTexts.find((t) => t.text === "BOLDRED");
        assert.ok(nonBrightBold);
        assert.equal(nonBrightBold.fillStyle, DEFAULT_THEME.palette[1], "boldIsBright=false keeps ANSI 0..7 color");
        assert.ok(nonBrightBold.font.includes("700"));
        assert.equal(resizes.length, 0);
        assert.equal(viewer.getState().scrollbackLen, savedScrollback);

        ctx.resetOps();
        viewer.setBoldIsBright(true);
        dom.flushRaf();
        const restoredBold = ctx.ops.fillTexts.find((t) => t.text === "BOLDRED");
        assert.equal(restoredBold.fillStyle, DEFAULT_THEME.palette[9]);

        ctx.resetOps();
        viewer.setTheme({
            background: "#fafafa",
            foreground: "#123456",
            palette: ["#101010", "#aa0000"],
        });
        assert.equal(viewer.element.style.background, "#fafafa");
        assert.equal(resizes.length, 0);

        inputs.length = 0;
        viewer.write("\x1b]10;?\x07\x1b]11;?\x07");
        assert.deepEqual(inputs, ["\x1b]10;rgb:1212/3434/5656\x07\x1b]11;rgb:fafa/fafa/fafa\x07"]);

        dom.flushRaf();
        const topStrip = ctx.ops.fillRects.find((r) => r.y === 0 && r.h === 6 && r.fillStyle === "#fafafa");
        assert.ok(topStrip, "full repaint on theme change clears top padding strip");
        const boldWithCustomPalette = ctx.ops.fillTexts.find((t) => t.text === "BOLDRED");
        assert.equal(boldWithCustomPalette.fillStyle, DEFAULT_THEME.palette[9], "missing palette indices fall back to DEFAULT_THEME");

        viewer.setBoldIsBright(false);
        ctx.resetOps();
        dom.flushRaf();
        assert.equal(ctx.ops.fillTexts.find((t) => t.text === "BOLDRED").fillStyle, "#aa0000");

        viewer.setTheme({ background: "#222222" });
        inputs.length = 0;
        viewer.write("\x1b]10;?\x07\x1b]11;?\x07");
        assert.deepEqual(inputs, ["\x1b]10;rgb:e6e6/eded/f3f3\x07\x1b]11;rgb:2222/2222/2222\x07"]);
        assert.equal(viewer.getState().scrollbackLen, savedScrollback);

        dom.setBox(180, 90);
        viewer.setRemoteSize(80, 24);
        viewer.setFontSize(14);
        resizes.length = 0;
        viewer.setMinFontSize(10);
        assert.equal(viewer.getState().fontSize, 10, "mirror mode respects updated minFontSize");
        assert.equal(resizes.length, 0, "mirror mode setMinFontSize never emits onResize");
        assert.ok(parseFloat(canvas.style.width) <= 180);
        assert.ok(parseFloat(canvas.style.height) <= 90);

        viewer.setMinFontSize(0);
        viewer.setMinFontSize(-3);
        viewer.setMinFontSize(Number.NaN);
        assert.equal(viewer.getState().fontSize, 10);

        viewer.setMinFontSize(2);
        assert.ok(viewer.getState().fontSize >= 4, "minFontSize clamps >= 4");

        dom.setBox(500, 300);
        viewer.setSizeMode("fit");
        dom.flushRaf();
        const fitBefore = viewer.getState();
        resizes.length = 0;

        viewer.setFontSize(0);
        viewer.setFontSize(-8);
        viewer.setFontSize(Number.NaN);
        viewer.setFontSize(Number.POSITIVE_INFINITY);
        assert.equal(viewer.getState().fontSize, 14);
        assert.equal(resizes.length, 0);

        ctx.resetOps();
        viewer.setFontSize(22);
        const fitAfterGrow = viewer.getState();
        assert.equal(fitAfterGrow.fontSize, 22);
        assert.ok(fitAfterGrow.cols < fitBefore.cols);
        assert.ok(fitAfterGrow.rows < fitBefore.rows);
        assert.equal(resizes.length, 1);
        assert.deepEqual(resizes[0], [fitAfterGrow.cols, fitAfterGrow.rows]);
        dom.flushRaf();
        assert.ok(viewer.getState().scrollbackLen >= fitBefore.scrollbackLen, "setFontSize preserves scrollback");

        resizes.length = 0;
        viewer.setMinFontSize(12);
        assert.equal(resizes.length, 0, "setMinFontSize never emits onResize in fit mode");

        viewer.setFontSize(2);
        assert.equal(viewer.getState().fontSize, 4, "setFontSize clamps >= 4");
        viewer.setFontSize(14);
        dom.flushRaf();

        const scrollbackBeforeFamily = viewer.getState().scrollbackLen;
        resizes.length = 0;
        const colsBeforeFamily = viewer.getState().cols;
        viewer.setFontFamily("");
        viewer.setFontFamily("   ");
        viewer.setFontFamily(null);
        viewer.setFontFamily(42);
        assert.equal(resizes.length, 0);

        ctx.resetOps();
        viewer.setFontFamily("WideMono");
        assert.ok(viewer.getState().cols < colsBeforeFamily, "wider font family reduces fit cols");
        assert.equal(resizes.length, 1);
        dom.flushRaf();
        assert.ok(ctx.ops.fillTexts.some((t) => t.font.includes("WideMono")), "font cache invalidated on setFontFamily");
        assert.ok(viewer.getState().scrollbackLen >= scrollbackBeforeFamily, "setFontFamily preserves scrollback");

        const root = viewer.element;
        root.dispatch("wheel", {
            deltaMode: 1,
            deltaY: -100,
            shiftKey: false,
            preventDefault() {},
        });
        ctx.resetOps();
        dom.flushRaf();
        assert.ok(
            ctx.ops.fillTexts.some((t) => t.text.includes("SCROLL_LINE_0")),
            "earliest scrollback line remains intact after font size and family changes",
        );
        viewer.scrollToBottom();
        dom.flushRaf();

        resizes.length = 0;
        ctx.resetOps();
        viewer.setFontFamily("SameWidthAltMono");
        assert.ok(viewer.getState().cols > 0);
        dom.flushRaf();
        assert.ok(ctx.ops.fillTexts.some((t) => t.font.includes("SameWidthAltMono")));

        const bgBeforeDispose = viewer.element.style.background;
        viewer.dispose();
        dom.rafQueue.clear();
        resizes.length = 0;
        inputs.length = 0;

        viewer.setTheme({ background: "#ff00ff", foreground: "#00ff00" });
        viewer.setFontSize(30);
        viewer.setMinFontSize(16);
        viewer.setFontFamily("PostDisposeMono");
        viewer.setBoldIsBright(true);
        assert.equal(viewer.element.style.background, bgBeforeDispose);
        assert.equal(dom.rafQueue.size, 0);
        assert.equal(resizes.length, 0);
        assert.equal(inputs.length, 0);

        const optViewer = await createTermiganViewer(dom.container, {
            wasmUrl: wasmBytes,
            cols: 20,
            rows: 4,
            boldIsBright: false,
            scrollbackCap: 10,
        });
        const optCtx = optViewer.element.children[0].getContext("2d");
        optCtx.resetOps();
        optViewer.write("\x1b[1;32mGREEN\x1b[0m");
        dom.flushRaf();
        const greenText = optCtx.ops.fillTexts.find((t) => t.text === "GREEN");
        assert.ok(greenText);
        assert.equal(greenText.fillStyle, DEFAULT_THEME.palette[2]);
        optViewer.dispose();
    } finally {
        dom.restore();
    }
}

async function main() {
    await testFlatFrameDecodingAndReadCell();
    await testBatchedCanvasPainting();
    await testRuntimeThemeFontAndBoldIsBright();
    console.log("Wave 1 canvas & runtime API tests (T13 & T24) passed.");
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
