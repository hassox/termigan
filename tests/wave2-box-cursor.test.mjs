import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { WasmTerminalEngine } from "../web/wasm-bridge.js";
import { CanvasRenderer, DEFAULT_THEME } from "../web/canvas-renderer.js";

const wasmBytes = fs.readFileSync(path.resolve("dist/termigan.wasm"));

function createMockContext(measureFn) {
    let fontVal = "";
    let fillStyleVal = "";
    let strokeStyleVal = "";
    let lineWidthVal = 1;
    let lineCapVal = "butt";
    let lineJoinVal = "miter";
    let globalAlphaVal = 1;
    let currentPath = [];
    const stack = [];
    const ops = {
        fillRects: [],
        fillTexts: [],
        strokeRects: [],
        fills: [],
        strokes: [],
        fontSets: [],
        fillStyleSets: [],
        strokeStyleSets: [],
        alphaSets: [],
        saveCount: 0,
        restoreCount: 0,
    };

    return {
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
            ops.strokeStyleSets.push(v);
        },
        get lineWidth() {
            return lineWidthVal;
        },
        set lineWidth(v) {
            lineWidthVal = v;
        },
        get lineCap() {
            return lineCapVal;
        },
        set lineCap(v) {
            lineCapVal = v;
        },
        get lineJoin() {
            return lineJoinVal;
        },
        set lineJoin(v) {
            lineJoinVal = v;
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
        beginPath() {
            currentPath = [];
        },
        moveTo(x, y) {
            currentPath.push({ type: "moveTo", x, y });
        },
        lineTo(x, y) {
            currentPath.push({ type: "lineTo", x, y });
        },
        quadraticCurveTo(cpx, cpy, x, y) {
            currentPath.push({ type: "quadraticCurveTo", cpx, cpy, x, y });
        },
        arcTo(x1, y1, x2, y2, r) {
            currentPath.push({ type: "arcTo", x1, y1, x2, y2, r });
        },
        arc(x, y, r, start, end, ccw) {
            currentPath.push({ type: "arc", x, y, r, start, end, ccw });
        },
        ellipse(x, y, rx, ry, rot, start, end, ccw) {
            currentPath.push({ type: "ellipse", x, y, rx, ry, rot, start, end, ccw });
        },
        bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y) {
            currentPath.push({ type: "bezierCurveTo", cp1x, cp1y, cp2x, cp2y, x, y });
        },
        closePath() {
            currentPath.push({ type: "closePath" });
        },
        fill() {
            ops.fills.push({ path: currentPath.slice(), fillStyle: fillStyleVal, alpha: globalAlphaVal });
        },
        stroke() {
            ops.strokes.push({
                path: currentPath.slice(),
                strokeStyle: strokeStyleVal,
                lineWidth: lineWidthVal,
                lineCap: lineCapVal,
                alpha: globalAlphaVal,
            });
        },
        fillRect(x, y, w, h) {
            ops.fillRects.push({ x, y, w, h, fillStyle: fillStyleVal, alpha: globalAlphaVal });
        },
        strokeRect(x, y, w, h) {
            ops.strokeRects.push({ x, y, w, h, strokeStyle: strokeStyleVal, lineWidth: lineWidthVal });
        },
        save() {
            ops.saveCount++;
            stack.push({
                fontVal,
                fillStyleVal,
                strokeStyleVal,
                lineWidthVal,
                lineCapVal,
                lineJoinVal,
                globalAlphaVal,
            });
        },
        restore() {
            ops.restoreCount++;
            const saved = stack.pop();
            if (saved) {
                fontVal = saved.fontVal;
                fillStyleVal = saved.fillStyleVal;
                strokeStyleVal = saved.strokeStyleVal;
                lineWidthVal = saved.lineWidthVal;
                lineCapVal = saved.lineCapVal;
                lineJoinVal = saved.lineJoinVal;
                globalAlphaVal = saved.globalAlphaVal;
            }
        },
        fillText(text, x, y) {
            ops.fillTexts.push({ text, x, y, font: fontVal, fillStyle: fillStyleVal, alpha: globalAlphaVal });
        },
        resetOps() {
            ops.fillRects.length = 0;
            ops.fillTexts.length = 0;
            ops.strokeRects.length = 0;
            ops.fills.length = 0;
            ops.strokes.length = 0;
            ops.fontSets.length = 0;
            ops.fillStyleSets.length = 0;
            ops.strokeStyleSets.length = 0;
            ops.alphaSets.length = 0;
            ops.saveCount = 0;
            ops.restoreCount = 0;
            currentPath = [];
        },
        ops,
    };
}

function createFakeEnv({ dpr = 1, cellWidth = 10, reducedMotion = false } = {}) {
    let currentDpr = dpr;
    let isReducedMotion = reducedMotion;
    const matchMediaCalls = [];
    let nextIntervalId = 1;
    const intervals = new Map();
    const intervalHistory = [];

    function createCanvas() {
        const ctx = createMockContext((str) => str.length * cellWidth);
        return {
            width: 0,
            height: 0,
            style: {},
            getContext() {
                return ctx;
            },
            getBoundingClientRect() {
                return { left: 0, top: 0, width: 800, height: 400 };
            },
        };
    }

    const prev = {
        window: globalThis.window,
        document: globalThis.document,
        setInterval: globalThis.setInterval,
        clearInterval: globalThis.clearInterval,
    };

    globalThis.window = {
        get devicePixelRatio() {
            return currentDpr;
        },
        matchMedia(query) {
            matchMediaCalls.push(query);
            return {
                media: query,
                matches: query === "(prefers-reduced-motion: reduce)" ? isReducedMotion : false,
            };
        },
    };
    globalThis.document = {
        createElement(tag) {
            assert.equal(tag, "canvas");
            return createCanvas();
        },
    };
    globalThis.setInterval = (cb, ms) => {
        const id = nextIntervalId++;
        const entry = { id, cb, ms, cleared: false };
        intervals.set(id, entry);
        intervalHistory.push(entry);
        return id;
    };
    globalThis.clearInterval = (id) => {
        const entry = intervals.get(id);
        if (entry) {
            entry.cleared = true;
            intervals.delete(id);
        }
    };

    return {
        createCanvas,
        intervals,
        intervalHistory,
        matchMediaCalls,
        setDpr(v) {
            currentDpr = v;
        },
        setReducedMotion(v) {
            isReducedMotion = v;
        },
        tickAll() {
            for (const entry of Array.from(intervals.values())) {
                if (!entry.cleared) {
                    entry.cb();
                }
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

function assertSnapped(value, dpr, label) {
    const scaled = value * dpr;
    assert.ok(
        Math.abs(scaled - Math.round(scaled)) < 1e-6,
        `${label}: ${value} is not snapped to physical pixel at dpr=${dpr} (scaled=${scaled})`,
    );
}

function makeSyntheticRow(rowIndex, cells) {
    const cols = cells.length;
    const data = new Uint8Array(cols * 16);
    const view = new DataView(data.buffer);
    for (let c = 0; c < cols; c++) {
        const cell = cells[c];
        const p = c * 16;
        view.setUint32(p, cell.cp ?? 32, true);
        view.setUint8(p + 4, cell.fgKind ?? 0);
        view.setUint8(p + 5, cell.fgR ?? 0);
        view.setUint8(p + 6, cell.fgG ?? 0);
        view.setUint8(p + 7, cell.fgB ?? 0);
        view.setUint8(p + 8, cell.bgKind ?? 0);
        view.setUint8(p + 9, cell.bgR ?? 0);
        view.setUint8(p + 10, cell.bgG ?? 0);
        view.setUint8(p + 11, cell.bgB ?? 0);
        view.setUint16(p + 12, cell.attrs ?? 0, true);
        view.setUint8(p + 14, cell.width ?? 1);
    }
    return {
        rowIndex,
        wrapped: false,
        cols,
        data,
        u32: new Uint32Array(data.buffer),
        view: null,
    };
}

function makeFrame(overrides = {}) {
    return {
        cols: 10,
        rows: 4,
        cursorRow: 0,
        cursorCol: 0,
        scrollbackLen: 0,
        scrollOffset: 0,
        cursorVisible: true,
        altScreen: false,
        cursorStyle: 2,
        dirtyRows: [],
        ...overrides,
    };
}

function testBoxDrawingCoverageAndSnapping() {
    const dprs = [1, 1.25, 1.5, 2, 3];
    const cellSizes = [
        { cw: 10, ch: 18 },
        { cw: 7.8, ch: 18 },
        { cw: 8.3, ch: 17 },
        { cw: 4, ch: 8 },
    ];
    const fg = "#79c0ff";

    for (const dpr of dprs) {
        for (const { cw, ch } of cellSizes) {
            const env = createFakeEnv({ dpr, cellWidth: cw });
            try {
                const canvas = env.createCanvas();
                const renderer = new CanvasRenderer(canvas, { fontSize: 13 });
                renderer.resizeCanvas(20, 10, dpr);
                const ctx = canvas.getContext("2d");

                const expectedLightT = Math.max(1 / dpr, Math.round(Math.max(1, ch / 12) * dpr) / dpr);
                const expectedHeavyT = expectedLightT * 2;

                for (let cp = 0x2500; cp <= 0x257f; cp++) {
                    ctx.resetOps();
                    const drawn = renderer._drawGeometricGlyph(ctx, cp, 6 + 3 * cw, 6 + 2 * ch, cw, ch, fg);
                    assert.equal(drawn, true, `U+${cp.toString(16).toUpperCase()} must draw geometrically`);
                    assert.equal(ctx.ops.fillTexts.length, 0, `U+${cp.toString(16)} must not use fillText`);
                    assert.equal(ctx.ops.saveCount, 0, `U+${cp.toString(16)} must not call save`);
                    assert.equal(ctx.ops.restoreCount, 0, `U+${cp.toString(16)} must not call restore`);
                    assert.ok(
                        ctx.ops.fillRects.length > 0 || ctx.ops.strokes.length > 0,
                        `U+${cp.toString(16)} must emit fillRect or stroke`,
                    );
                    for (const r of ctx.ops.fillRects) {
                        assert.equal(r.fillStyle, fg);
                        assert.ok(r.w > 0 && r.h > 0, `U+${cp.toString(16)} positive rect size`);
                        assertSnapped(r.x, dpr, `U+${cp.toString(16)} rect.x`);
                        assertSnapped(r.y, dpr, `U+${cp.toString(16)} rect.y`);
                        assertSnapped(r.x + r.w, dpr, `U+${cp.toString(16)} rect.right`);
                        assertSnapped(r.y + r.h, dpr, `U+${cp.toString(16)} rect.bottom`);
                    }
                    for (const s of ctx.ops.strokes) {
                        assert.equal(s.strokeStyle, fg);
                        assert.ok(Math.abs(s.lineWidth - expectedLightT) < 1e-9);
                    }
                }

                ctx.resetOps();
                renderer._drawGeometricGlyph(ctx, 0x2500, 6, 6, cw, ch, fg);
                assert.equal(ctx.ops.fillRects.length, 1);
                assert.ok(Math.abs(ctx.ops.fillRects[0].h - expectedLightT) < 1e-9, "light horizontal thickness");

                ctx.resetOps();
                renderer._drawGeometricGlyph(ctx, 0x2501, 6, 6, cw, ch, fg);
                assert.equal(ctx.ops.fillRects.length, 1);
                assert.ok(Math.abs(ctx.ops.fillRects[0].h - expectedHeavyT) < 1e-9, "heavy horizontal thickness");

                ctx.resetOps();
                renderer._drawGeometricGlyph(ctx, 0x2502, 6, 6, cw, ch, fg);
                assert.equal(ctx.ops.fillRects.length, 1);
                assert.ok(Math.abs(ctx.ops.fillRects[0].w - expectedLightT) < 1e-9, "light vertical thickness");

                ctx.resetOps();
                renderer._drawGeometricGlyph(ctx, 0x2503, 6, 6, cw, ch, fg);
                assert.equal(ctx.ops.fillRects.length, 1);
                assert.ok(Math.abs(ctx.ops.fillRects[0].w - expectedHeavyT) < 1e-9, "heavy vertical thickness");

                let prevRight = null;
                let prevY = null;
                let prevH = null;
                for (let c = 0; c < 20; c++) {
                    ctx.resetOps();
                    renderer._drawGeometricGlyph(ctx, 0x2500, 6 + c * cw, 6, cw, ch, fg);
                    const r = ctx.ops.fillRects[0];
                    if (prevRight !== null) {
                        assert.ok(
                            Math.abs(r.x - prevRight) < 1e-9,
                            `horizontal seam between col ${c - 1} (${prevRight}) and col ${c} (${r.x}) at cw=${cw} dpr=${dpr}`,
                        );
                        assert.equal(r.y, prevY);
                        assert.equal(r.h, prevH);
                    }
                    prevRight = r.x + r.w;
                    prevY = r.y;
                    prevH = r.h;
                }

                let prevBottom = null;
                let prevX = null;
                let prevW = null;
                for (let row = 0; row < 10; row++) {
                    ctx.resetOps();
                    renderer._drawGeometricGlyph(ctx, 0x2502, 6 + 5 * cw, 6 + row * ch, cw, ch, fg);
                    const r = ctx.ops.fillRects[0];
                    if (prevBottom !== null) {
                        assert.ok(
                            Math.abs(r.y - prevBottom) < 1e-9,
                            `vertical seam between row ${row - 1} (${prevBottom}) and row ${row} (${r.y}) at ch=${ch} dpr=${dpr}`,
                        );
                        assert.equal(r.x, prevX);
                        assert.equal(r.w, prevW);
                    }
                    prevBottom = r.y + r.h;
                    prevX = r.x;
                    prevW = r.w;
                }

                renderer.dispose();
            } finally {
                env.restore();
            }
        }
    }
}

function testBoxDrawingSpecificGeometry() {
    const env = createFakeEnv({ dpr: 2, cellWidth: 10 });
    try {
        const canvas = env.createCanvas();
        const renderer = new CanvasRenderer(canvas, { fontSize: 13 });
        renderer.resizeCanvas(10, 4, 2);
        const ctx = canvas.getContext("2d");
        const cw = 10;
        const ch = 18;
        const fg = "#e6edf3";

        const dashCases = [
            [0x254c, 2, false],
            [0x254d, 2, true],
            [0x254e, 2, false],
            [0x254f, 2, true],
            [0x2504, 3, false],
            [0x2505, 3, true],
            [0x2506, 3, false],
            [0x2507, 3, true],
            [0x2508, 4, false],
            [0x2509, 4, true],
            [0x250a, 4, false],
            [0x250b, 4, true],
        ];
        const lightT = Math.max(0.5, Math.round(Math.max(1, ch / 12) * 2) / 2);
        for (const [cp, count, isHeavy] of dashCases) {
            ctx.resetOps();
            renderer._drawGeometricGlyph(ctx, cp, 6, 6, cw, ch, fg);
            assert.equal(ctx.ops.fillRects.length, count, `U+${cp.toString(16)} dash count`);
            const isVertical = (cp >= 0x2506 && cp <= 0x2507) || (cp >= 0x250a && cp <= 0x250b) || (cp >= 0x254e && cp <= 0x254f);
            const expectedT = isHeavy ? lightT * 2 : lightT;
            for (const r of ctx.ops.fillRects) {
                const thick = isVertical ? r.w : r.h;
                assert.ok(Math.abs(thick - expectedT) < 1e-9, `U+${cp.toString(16)} thickness`);
            }
        }

        ctx.resetOps();
        renderer._drawGeometricGlyph(ctx, 0x2500, 6, 6, cw, ch, fg);
        const hBar = ctx.ops.fillRects[0];
        const hCenter = hBar.y + hBar.h / 2;
        ctx.resetOps();
        renderer._drawGeometricGlyph(ctx, 0x2502, 6, 6, cw, ch, fg);
        const vBar = ctx.ops.fillRects[0];
        const vCenter = vBar.x + vBar.w / 2;

        for (const cp of [0x256d, 0x256e, 0x256f, 0x2570]) {
            ctx.resetOps();
            renderer._drawGeometricGlyph(ctx, cp, 6, 6, cw, ch, fg);
            assert.equal(ctx.ops.strokes.length, 1, `rounded corner U+${cp.toString(16)} must stroke`);
            const pathOps = ctx.ops.strokes[0].path;
            assert.ok(
                pathOps.some((p) => p.type === "quadraticCurveTo" || p.type === "arcTo" || p.type === "arc"),
                `rounded corner U+${cp.toString(16)} must use curve or arc`,
            );
            const start = pathOps[0];
            const end = pathOps[pathOps.length - 1];
            assert.equal(start.y, hCenter, `rounded corner U+${cp.toString(16)} matches horizontal centerline`);
            assert.equal(end.x, vCenter, `rounded corner U+${cp.toString(16)} matches vertical centerline`);
        }

        ctx.resetOps();
        renderer._drawGeometricGlyph(ctx, 0x2571, 6, 6, cw, ch, fg);
        assert.equal(ctx.ops.strokes.length, 1);
        assert.equal(ctx.ops.strokes[0].path.filter((p) => p.type === "lineTo").length, 1);

        ctx.resetOps();
        renderer._drawGeometricGlyph(ctx, 0x2572, 6, 6, cw, ch, fg);
        assert.equal(ctx.ops.strokes.length, 1);
        assert.equal(ctx.ops.strokes[0].path.filter((p) => p.type === "lineTo").length, 1);

        ctx.resetOps();
        renderer._drawGeometricGlyph(ctx, 0x2573, 6, 6, cw, ch, fg);
        assert.equal(ctx.ops.strokes.length, 1);
        assert.equal(ctx.ops.strokes[0].path.filter((p) => p.type === "lineTo").length, 2);

        ctx.resetOps();
        renderer._drawGeometricGlyph(ctx, 0x255f, 6, 6, cw, ch, fg);
        const vRails = ctx.ops.fillRects.filter((r) => r.h === ch).sort((a, b) => a.x - b.x);
        const singleRight = ctx.ops.fillRects.find((r) => r.h === lightT && r.x + r.w === 6 + cw);
        assert.equal(vRails.length, 2, "╟ has two vertical rails");
        assert.ok(singleRight, "╟ has single right arm");
        assert.equal(singleRight.x, vRails[1].x, "╟ single right arm attaches to right rail without crossing gap");

        ctx.resetOps();
        renderer._drawGeometricGlyph(ctx, 0x2564, 6, 6, cw, ch, fg);
        const hRails = ctx.ops.fillRects.filter((r) => r.w === cw).sort((a, b) => a.y - b.y);
        const singleDown = ctx.ops.fillRects.find((r) => r.w === lightT && r.y + r.h === 6 + ch);
        assert.equal(hRails.length, 2, "╤ has two horizontal rails");
        assert.ok(singleDown, "╤ has single down arm");
        assert.equal(singleDown.y, hRails[1].y, "╤ single down arm attaches to bottom rail without crossing gap");

        ctx.resetOps();
        renderer._drawGeometricGlyph(ctx, 0x256c, 6, 6, cw, ch, fg);
        assert.equal(ctx.ops.fillRects.length, 8, "╬ splits into 8 outer segments leaving hollow center");

        ctx.resetOps();
        renderer._drawGeometricGlyph(ctx, 0x2574, 6, 6, cw, ch, fg);
        assert.equal(ctx.ops.fillRects.length, 1);
        assert.equal(ctx.ops.fillRects[0].x, 6);
        assert.equal(ctx.ops.fillRects[0].x + ctx.ops.fillRects[0].w, 11);

        ctx.resetOps();
        renderer._drawGeometricGlyph(ctx, 0x257c, 6, 6, cw, ch, fg);
        assert.equal(ctx.ops.fillRects.length, 2);
        const leftLight = ctx.ops.fillRects.find((r) => r.x === 6);
        const rightHeavy = ctx.ops.fillRects.find((r) => r.x + r.w === 16);
        assert.ok(Math.abs(leftLight.h - lightT) < 1e-9);
        assert.ok(Math.abs(rightHeavy.h - lightT * 2) < 1e-9);
        assert.equal(leftLight.x + leftLight.w, rightHeavy.x);

        renderer.dispose();
    } finally {
        env.restore();
    }
}

function testBlockElementsAndShades() {
    const env = createFakeEnv({ dpr: 1.5, cellWidth: 8 });
    try {
        const canvas = env.createCanvas();
        const renderer = new CanvasRenderer(canvas, { fontSize: 13 });
        renderer.resizeCanvas(10, 4, 1.5);
        const ctx = canvas.getContext("2d");
        const cw = 8;
        const ch = 16;
        const fg = "#3fb950";

        for (let cp = 0x2580; cp <= 0x259f; cp++) {
            ctx.resetOps();
            ctx.globalAlpha = 1;
            const drawn = renderer._drawGeometricGlyph(ctx, cp, 6, 6, cw, ch, fg);
            assert.equal(drawn, true, `block element U+${cp.toString(16)} must draw geometrically`);
            assert.equal(ctx.globalAlpha, 1, `U+${cp.toString(16)} must restore globalAlpha`);
            assert.equal(ctx.ops.saveCount, 0);
            assert.equal(ctx.ops.restoreCount, 0);
            assert.ok(ctx.ops.fillRects.length >= 1);
            for (const r of ctx.ops.fillRects) {
                assert.ok(r.w > 0 && r.h > 0);
                assertSnapped(r.x, 1.5, `U+${cp.toString(16)} x`);
                assertSnapped(r.y, 1.5, `U+${cp.toString(16)} y`);
                assertSnapped(r.x + r.w, 1.5, `U+${cp.toString(16)} right`);
                assertSnapped(r.y + r.h, 1.5, `U+${cp.toString(16)} bottom`);
            }
        }

        const shades = [
            [0x2591, 0.25],
            [0x2592, 0.5],
            [0x2593, 0.75],
        ];
        for (const [cp, expectedAlpha] of shades) {
            ctx.resetOps();
            ctx.globalAlpha = 1;
            renderer._drawGeometricGlyph(ctx, cp, 6, 6, cw, ch, fg);
            assert.equal(ctx.ops.fillRects.length, 1);
            assert.ok(Math.abs(ctx.ops.fillRects[0].alpha - expectedAlpha) < 1e-9);
            assert.equal(ctx.globalAlpha, 1);
        }

        const quadCounts = [
            [0x2596, 1],
            [0x2597, 1],
            [0x2598, 1],
            [0x2599, 3],
            [0x259a, 2],
            [0x259b, 3],
            [0x259c, 3],
            [0x259d, 1],
            [0x259e, 2],
            [0x259f, 3],
        ];
        for (const [cp, count] of quadCounts) {
            ctx.resetOps();
            renderer._drawGeometricGlyph(ctx, cp, 6, 6, cw, ch, fg);
            assert.equal(ctx.ops.fillRects.length, count, `quadrant U+${cp.toString(16)} rect count`);
        }

        ctx.resetOps();
        renderer._drawGeometricGlyph(ctx, 0x2588, 6, 6, cw, ch, fg);
        assert.deepEqual(ctx.ops.fillRects[0], { x: 6, y: 6, w: 8, h: 16, fillStyle: fg, alpha: 1 });

        ctx.resetOps();
        renderer._drawGeometricGlyph(ctx, 0x2580, 6, 6, cw, ch, fg);
        assert.deepEqual(ctx.ops.fillRects[0], { x: 6, y: 6, w: 8, h: 8, fillStyle: fg, alpha: 1 });

        ctx.resetOps();
        renderer._drawGeometricGlyph(ctx, 0x2584, 6, 6, cw, ch, fg);
        assert.deepEqual(ctx.ops.fillRects[0], { x: 6, y: 14, w: 8, h: 8, fillStyle: fg, alpha: 1 });

        ctx.resetOps();
        renderer._drawGeometricGlyph(ctx, 0x258c, 6, 6, cw, ch, fg);
        assert.deepEqual(ctx.ops.fillRects[0], { x: 6, y: 6, w: 4, h: 16, fillStyle: fg, alpha: 1 });

        ctx.resetOps();
        renderer._drawGeometricGlyph(ctx, 0x2590, 6, 6, cw, ch, fg);
        assert.deepEqual(ctx.ops.fillRects[0], { x: 10, y: 6, w: 4, h: 16, fillStyle: fg, alpha: 1 });

        ctx.resetOps();
        renderer._drawGeometricGlyph(ctx, 0x2594, 6, 6, 4, 8, fg);
        assert.ok(ctx.ops.fillRects[0].h >= 1 / 1.5 - 1e-9);

        ctx.resetOps();
        renderer._drawGeometricGlyph(ctx, 0x2595, 6, 6, 4, 8, fg);
        assert.ok(ctx.ops.fillRects[0].w >= 1 / 1.5 - 1e-9);

        renderer.dispose();
    } finally {
        env.restore();
    }
}

function testPowerlineAndUnmappedFallback() {
    const env = createFakeEnv({ dpr: 2, cellWidth: 10 });
    try {
        const canvas = env.createCanvas();
        const renderer = new CanvasRenderer(canvas, { fontSize: 13 });
        renderer.resizeCanvas(10, 4, 2);
        const ctx = canvas.getContext("2d");
        const fg = "#bc8cff";

        ctx.resetOps();
        assert.equal(renderer._drawGeometricGlyph(ctx, 0xe0b0, 6, 6, 10, 18, fg), true);
        assert.equal(ctx.ops.fills.length, 1);
        assert.equal(ctx.ops.fills[0].fillStyle, fg);
        assert.deepEqual(
            ctx.ops.fills[0].path.filter((p) => p.type === "moveTo" || p.type === "lineTo"),
            [
                { type: "moveTo", x: 6, y: 6 },
                { type: "lineTo", x: 16, y: 15 },
                { type: "lineTo", x: 6, y: 24 },
            ],
        );

        ctx.resetOps();
        assert.equal(renderer._drawGeometricGlyph(ctx, 0xe0b2, 6, 6, 10, 18, fg), true);
        assert.equal(ctx.ops.fills.length, 1);
        assert.deepEqual(
            ctx.ops.fills[0].path.filter((p) => p.type === "moveTo" || p.type === "lineTo"),
            [
                { type: "moveTo", x: 16, y: 6 },
                { type: "lineTo", x: 6, y: 15 },
                { type: "lineTo", x: 16, y: 24 },
            ],
        );

        for (const cp of [0xe0b1, 0xe0b3]) {
            ctx.resetOps();
            assert.equal(renderer._drawGeometricGlyph(ctx, cp, 6, 6, 10, 18, fg), true);
            assert.equal(ctx.ops.strokes.length, 1);
            assert.equal(ctx.ops.strokes[0].strokeStyle, fg);
        }

        ctx.resetOps();
        assert.equal(renderer._drawGeometricGlyph(ctx, 0xe0b4, 6, 6, 10, 18, fg), true);
        assert.equal(ctx.ops.fills.length, 1);
        assert.ok(ctx.ops.fills[0].path.some((p) => p.type === "ellipse"));

        for (const cp of [0x0041, 0x24ff, 0x25a0, 0xe0af, 0xe0b5, 0x4e2d]) {
            ctx.resetOps();
            assert.equal(renderer._drawGeometricGlyph(ctx, cp, 6, 6, 10, 18, fg), false);
            assert.equal(ctx.ops.fillRects.length, 0);
            assert.equal(ctx.ops.fills.length, 0);
            assert.equal(ctx.ops.strokes.length, 0);
            assert.equal(ctx.ops.fillStyleSets.length, 0);
            assert.equal(ctx.ops.strokeStyleSets.length, 0);
            assert.equal(ctx.ops.alphaSets.length, 0);
        }

        renderer.dispose();
    } finally {
        env.restore();
    }
}

async function testPaintRowIntegrationAndAsciiFastPath() {
    const env = createFakeEnv({ dpr: 1, cellWidth: 10 });
    try {
        const canvas = env.createCanvas();
        const renderer = new CanvasRenderer(canvas, { fontSize: 13, fontFamily: "TestMono" });
        const ctx = canvas.getContext("2d");

        const engine = await WasmTerminalEngine.create(wasmBytes, { cols: 24, rows: 3, scrollbackCap: 10 });
        engine.write("\x1b[?25l");
        engine.write("\u250c\u2500Hello World\u2500\u2510\r\n");
        engine.write("\x1b[2m\u2592\x1b[0m\u2588\u25a0\r\n");
        engine.write("\uE0B0\uE0B1\uE0B2\uE0B3\uE0B4");
        const frame = engine.render(0, true);
        renderer.resizeCanvas(frame.cols, frame.rows, 1);
        ctx.resetOps();
        renderer.renderFrame(frame, true);

        assert.equal(ctx.ops.saveCount, 0);
        assert.equal(ctx.ops.restoreCount, 0);
        assert.equal(ctx.globalAlpha, 1);
        assert.deepEqual(
            ctx.ops.fillTexts.map((t) => t.text),
            ["Hello World", "\u25a0"],
            "ASCII remains batched into one fillText; unmapped U+25A0 falls back to fillText; geometric glyphs skip fillText",
        );
        const dimShade = ctx.ops.fillRects.find((r) => Math.abs(r.alpha - 0.55 * 0.5) < 1e-6);
        assert.ok(dimShade, "dim shade multiplies dim alpha (0.55) by shade alpha (0.5)");

        engine.dispose();
        renderer.dispose();
    } finally {
        env.restore();
    }
}

function testWideAndStyledCursor() {
    const env = createFakeEnv({ dpr: 1, cellWidth: 10 });
    try {
        const canvas = env.createCanvas();
        const renderer = new CanvasRenderer(canvas, { fontSize: 13, fontFamily: "CursorMono" });
        const ctx = canvas.getContext("2d");
        const cw = 10;
        const ch = renderer.metrics.cellHeight;
        const padX = renderer.metrics.padX;
        const padY = renderer.metrics.padY;

        const row0 = makeSyntheticRow(0, [
            { cp: 0x4e2d, width: 2, attrs: 1 },
            { cp: 0, width: 0 },
            { cp: 66, width: 1, attrs: 1 },
            { cp: 73, width: 1, attrs: 4 },
            { cp: 77, width: 1, attrs: 5 },
            { cp: 78, width: 1, attrs: 0 },
            { cp: 72, width: 1, attrs: 64 },
            { cp: 0x2500, width: 1, attrs: 0 },
            { cp: 32, width: 1, attrs: 0 },
            { cp: 32, width: 1, attrs: 0 },
        ]);

        renderer.resizeCanvas(10, 2, 1);

        renderer.setFocused(false);
        ctx.resetOps();
        renderer.renderFrame(makeFrame({ rows: 2, cursorRow: 0, cursorCol: 0, cursorStyle: 2, dirtyRows: [row0] }), true);
        assert.equal(ctx.ops.strokeRects.length, 1);
        assert.equal(ctx.ops.strokeRects[0].w, 2 * cw - 1.5, "unfocused hollow cursor spans 2 * cw on wide cell");

        renderer.setFocused(true);
        ctx.resetOps();
        renderer.renderFrame(makeFrame({ rows: 2, cursorRow: 0, cursorCol: 0, cursorStyle: 2 }), false);
        const wideBlock = ctx.ops.fillRects.find((r) => r.fillStyle === DEFAULT_THEME.cursor);
        assert.equal(wideBlock.w, 2 * cw, "focused block cursor spans 2 * cw on wide cell");
        assert.equal(wideBlock.h, ch);
        const wideGlyph = ctx.ops.fillTexts.find((t) => t.fillStyle === DEFAULT_THEME.cursorAccent);
        assert.equal(wideGlyph.text, "\u4e2d");
        assert.equal(wideGlyph.font, "normal 700 13px CursorMono");

        ctx.resetOps();
        renderer.renderFrame(makeFrame({ rows: 2, cursorRow: 0, cursorCol: 0, cursorStyle: 4 }), false);
        const wideUnderline = ctx.ops.fillRects.find((r) => r.fillStyle === DEFAULT_THEME.cursor);
        assert.equal(wideUnderline.w, 2 * cw, "underline cursor spans 2 * cw on wide cell");
        assert.equal(wideUnderline.h, 2.5);

        ctx.resetOps();
        renderer.renderFrame(makeFrame({ rows: 2, cursorRow: 0, cursorCol: 0, cursorStyle: 6 }), false);
        const bar = ctx.ops.fillRects.find((r) => r.fillStyle === DEFAULT_THEME.cursor);
        assert.equal(bar.w, 2, "bar cursor stays 2px wide on wide cell");

        ctx.resetOps();
        renderer.renderFrame(makeFrame({ rows: 2, cursorRow: 0, cursorCol: 1, cursorStyle: 2 }), false);
        const contBlock = ctx.ops.fillRects.find((r) => r.fillStyle === DEFAULT_THEME.cursor);
        assert.equal(contBlock.x, padX + cw);
        assert.equal(contBlock.w, cw, "continuation cell cursor stays faithful at cursorCol with width cw");

        const styleCases = [
            [2, "B", "normal 700 13px CursorMono"],
            [3, "I", "italic 400 13px CursorMono"],
            [4, "M", "italic 700 13px CursorMono"],
            [5, "N", "normal 400 13px CursorMono"],
        ];
        for (const [col, chStr, expectedFont] of styleCases) {
            ctx.resetOps();
            renderer.renderFrame(makeFrame({ rows: 2, cursorRow: 0, cursorCol: col, cursorStyle: 2 }), false);
            const t = ctx.ops.fillTexts.find((op) => op.fillStyle === DEFAULT_THEME.cursorAccent);
            assert.ok(t, `col ${col} draws cursorAccent glyph`);
            assert.equal(t.text, chStr);
            assert.equal(t.font, expectedFont);
        }

        ctx.resetOps();
        renderer.renderFrame(makeFrame({ rows: 2, cursorRow: 0, cursorCol: 6, cursorStyle: 2 }), false);
        const hiddenCursorRect = ctx.ops.fillRects.find((r) => r.fillStyle === DEFAULT_THEME.cursor);
        assert.ok(hiddenCursorRect);
        assert.equal(
            ctx.ops.fillTexts.find((op) => op.fillStyle === DEFAULT_THEME.cursorAccent),
            undefined,
            "invisible cell glyph must not draw inside block cursor",
        );

        const accentColor = "#112233";
        renderer.setTheme({ cursorAccent: accentColor });
        ctx.resetOps();
        renderer.renderFrame(makeFrame({ rows: 2, cursorRow: 0, cursorCol: 7, cursorStyle: 2 }), false);
        assert.equal(
            ctx.ops.fillTexts.find((op) => op.fillStyle === accentColor),
            undefined,
            "geometric glyph inside block cursor must not fall back to fillText",
        );
        const accentGeom = ctx.ops.fillRects.find((r) => r.fillStyle === accentColor);
        assert.ok(accentGeom, "geometric glyph inside block cursor draws with cursorAccent");
        assert.equal(accentGeom.x, padX + 7 * cw);
        assert.equal(accentGeom.w, cw);
        assert.ok(accentGeom.y >= padY && accentGeom.y < padY + ch);

        renderer.dispose();
    } finally {
        env.restore();
    }
}

function testCursorBlinkingLifecycle() {
    const env = createFakeEnv({ dpr: 1, cellWidth: 10, reducedMotion: false });
    try {
        const canvas = env.createCanvas();
        const renderer = new CanvasRenderer(canvas, { fontSize: 13 });
        const ctx = canvas.getContext("2d");
        const ch = renderer.metrics.cellHeight;
        const padY = renderer.metrics.padY;
        const rows = [
            makeSyntheticRow(0, Array.from({ length: 10 }, () => ({ cp: 65 }))),
            makeSyntheticRow(1, Array.from({ length: 10 }, () => ({ cp: 66 }))),
            makeSyntheticRow(2, Array.from({ length: 10 }, () => ({ cp: 67 }))),
        ];

        renderer.setFocused(true);
        for (const steadyStyle of [0, 2, 4, 6]) {
            renderer.renderFrame(makeFrame({ rows: 3, cursorRow: 1, cursorCol: 2, cursorStyle: steadyStyle, dirtyRows: rows }), true);
            assert.equal(env.intervals.size, 0, `steady cursorStyle ${steadyStyle} must not start blink timer`);
        }
        assert.equal(env.matchMediaCalls.length, 0, "steady styles must not query matchMedia");

        for (const blinkStyle of [1, 3, 5]) {
            env.intervalHistory.length = 0;
            renderer.renderFrame(makeFrame({ rows: 3, cursorRow: 1, cursorCol: 2, cursorStyle: blinkStyle, dirtyRows: rows }), true);
            assert.equal(env.intervals.size, 1, `blinking cursorStyle ${blinkStyle} starts 1 interval`);
            assert.equal(env.intervalHistory[0].ms, 530);

            ctx.resetOps();
            env.tickAll();
            assert.equal(renderer._cursorBlinkOn, false);
            assert.equal(
                ctx.ops.fillRects.find((r) => r.fillStyle === DEFAULT_THEME.cursor),
                undefined,
                `style ${blinkStyle} hides cursor on off-tick`,
            );
            const rowClears = ctx.ops.fillRects.filter((r) => r.fillStyle === DEFAULT_THEME.background);
            assert.equal(rowClears.length, 1, "blink tick repaints only the cursor row");
            assert.equal(rowClears[0].y, padY + 1 * ch);
            assert.equal(rowClears[0].h, ch);

            ctx.resetOps();
            env.tickAll();
            assert.equal(renderer._cursorBlinkOn, true);
            assert.ok(
                ctx.ops.fillRects.find((r) => r.fillStyle === DEFAULT_THEME.cursor),
                `style ${blinkStyle} redraws cursor on on-tick`,
            );
            const onRowClears = ctx.ops.fillRects.filter((r) => r.fillStyle === DEFAULT_THEME.background);
            assert.equal(onRowClears.length, 1);
            assert.equal(onRowClears[0].y, padY + 1 * ch);
        }

        renderer.renderFrame(makeFrame({ rows: 3, cursorRow: 1, cursorCol: 2, cursorStyle: 1, dirtyRows: [] }), false);
        const timerBeforeOff = Array.from(env.intervals.keys())[0];
        env.tickAll();
        assert.equal(renderer._cursorBlinkOn, false);

        renderer.repaintCached();
        assert.equal(Array.from(env.intervals.keys())[0], timerBeforeOff, "repaintCached keeps existing blink phase");
        assert.equal(renderer._cursorBlinkOn, false);

        ctx.resetOps();
        renderer.renderFrame(makeFrame({ rows: 3, cursorRow: 1, cursorCol: 3, cursorStyle: 1, dirtyRows: [] }), false);
        const timerAfterMove = Array.from(env.intervals.keys())[0];
        assert.notEqual(timerAfterMove, timerBeforeOff, "cursor move restarts blink timer phase");
        assert.equal(renderer._cursorBlinkOn, true);
        assert.ok(ctx.ops.fillRects.find((r) => r.fillStyle === DEFAULT_THEME.cursor), "cursor solid immediately after move");

        env.tickAll();
        assert.equal(renderer._cursorBlinkOn, false);
        ctx.resetOps();
        renderer.renderFrame(makeFrame({ rows: 3, cursorRow: 1, cursorCol: 3, cursorStyle: 1, dirtyRows: [rows[1]] }), false);
        const timerAfterDirty = Array.from(env.intervals.keys())[0];
        assert.notEqual(timerAfterDirty, timerAfterMove, "dirty row activity restarts blink timer phase");
        assert.equal(renderer._cursorBlinkOn, true);
        assert.ok(ctx.ops.fillRects.find((r) => r.fillStyle === DEFAULT_THEME.cursor), "cursor solid immediately after output");

        renderer.renderFrame(makeFrame({ rows: 3, cursorRow: 1, cursorCol: 3, cursorStyle: 1, scrollOffset: 2, dirtyRows: [] }), false);
        assert.equal(env.intervals.size, 0, "scrollback offset stops blink timer");

        renderer.renderFrame(makeFrame({ rows: 3, cursorRow: 1, cursorCol: 3, cursorStyle: 1, scrollOffset: 0, dirtyRows: [] }), false);
        assert.equal(env.intervals.size, 1, "returning to live bottom restarts blink timer");

        renderer.renderFrame(makeFrame({ rows: 3, cursorRow: 1, cursorCol: 3, cursorStyle: 1, cursorVisible: false, dirtyRows: [] }), false);
        assert.equal(env.intervals.size, 0, "hidden cursor stops blink timer");

        renderer.renderFrame(makeFrame({ rows: 3, cursorRow: 1, cursorCol: 3, cursorStyle: 1, cursorVisible: true, dirtyRows: [] }), false);
        assert.equal(env.intervals.size, 1);

        env.tickAll();
        assert.equal(renderer._cursorBlinkOn, false);
        renderer.setFocused(false);
        assert.equal(env.intervals.size, 0, "blur stops blink timer");
        assert.equal(renderer._cursorBlinkOn, true, "blur restores cursorBlinkOn to true");

        renderer.setFocused(true);
        assert.equal(env.intervals.size, 1, "refocus restarts blink timer");

        env.tickAll();
        assert.equal(renderer._cursorBlinkOn, false);
        env.setReducedMotion(true);
        ctx.resetOps();
        env.tickAll();
        assert.equal(env.intervals.size, 0, "reduced motion turning on mid-blink stops timer");
        assert.equal(renderer._cursorBlinkOn, true);
        assert.ok(ctx.ops.fillRects.find((r) => r.fillStyle === DEFAULT_THEME.cursor), "cursor repaints steady when reduced motion activates mid-blink");

        renderer.renderFrame(makeFrame({ rows: 3, cursorRow: 1, cursorCol: 4, cursorStyle: 3, dirtyRows: [] }), false);
        assert.equal(env.intervals.size, 0, "prefers-reduced-motion: reduce keeps blinking disabled");

        env.setReducedMotion(false);
        renderer.renderFrame(makeFrame({ rows: 3, cursorRow: 1, cursorCol: 5, cursorStyle: 5, dirtyRows: [] }), false);
        assert.equal(env.intervals.size, 1);

        renderer.dispose();
        assert.equal(env.intervals.size, 0, "dispose clears blink timer");
        assert.equal(renderer._cursorBlinkOn, true);
        renderer.dispose();
        renderer.setFocused(false);
        renderer.setFocused(true);
        renderer.renderFrame(makeFrame({ rows: 3, cursorRow: 1, cursorCol: 6, cursorStyle: 1, dirtyRows: [] }), false);
        assert.equal(env.intervals.size, 0, "disposed renderer never starts new blink timers");
    } finally {
        env.restore();
    }
}

async function main() {
    testBoxDrawingCoverageAndSnapping();
    testBoxDrawingSpecificGeometry();
    testBlockElementsAndShades();
    testPowerlineAndUnmappedFallback();
    await testPaintRowIntegrationAndAsciiFastPath();
    testWideAndStyledCursor();
    testCursorBlinkingLifecycle();
    console.log("Wave 2 box-drawing & cursor tests (T27) passed.");
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
