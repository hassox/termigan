import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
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
        listenerCount(type) {
            const set = map.get(type);
            return set ? set.size : 0;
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
    const fillTexts = [];
    const strokes = [];
    const dashes = [];
    const rafQueue = new Map();
    let nextRaf = 1;

    function createCtx() {
        let font = "";
        let fillStyle = "";
        let strokeStyle = "";
        let currentDash = [];
        let quadCount = 0;
        return {
            get font() {
                return font;
            },
            set font(v) {
                font = v;
            },
            get fillStyle() {
                return fillStyle;
            },
            set fillStyle(v) {
                fillStyle = v;
            },
            get strokeStyle() {
                return strokeStyle;
            },
            set strokeStyle(v) {
                strokeStyle = v;
            },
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
            fillText(text, x, y) {
                fillTexts.push({ text, x, y, fillStyle, font });
            },
            strokeRect() {},
            beginPath() {
                quadCount = 0;
            },
            moveTo() {},
            lineTo() {},
            quadraticCurveTo() {
                quadCount++;
            },
            closePath() {},
            fill() {},
            ellipse() {},
            setLineDash(arr) {
                currentDash = Array.from(arr);
                dashes.push(currentDash);
            },
            stroke() {
                strokes.push({ strokeStyle, dash: currentDash, quadCount });
            },
            save() {},
            restore() {},
        };
    }

    function createEl(tag) {
        const et = createEventTarget();
        const children = [];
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
            children,
            appendChild(child) {
                children.push(child);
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
                return { left: 0, top: 0, width: 800, height: 400 };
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

    const flushRaf = () => {
        const entries = Array.from(rafQueue.entries());
        rafQueue.clear();
        for (const [, fn] of entries) {
            fn();
        }
    };

    const clearDraw = () => {
        fillRects.length = 0;
        fillTexts.length = 0;
        strokes.length = 0;
        dashes.length = 0;
    };

    const restore = () => {
        globalThis.window = prev.window;
        globalThis.document = prev.document;
        globalThis.ResizeObserver = prev.ResizeObserver;
        globalThis.requestAnimationFrame = prev.requestAnimationFrame;
        globalThis.cancelAnimationFrame = prev.cancelAnimationFrame;
    };

    return { container: createEl("div"), flushRaf, clearDraw, fillRects, fillTexts, strokes, dashes, winEvents, restore };
}

async function testOscCallbacksAndLinkHoverClick() {
    const dom = installFakeDom();
    try {
        const viewer = await createTermiganViewer(dom.container, {
            wasmUrl: wasmBytes,
            cols: 40,
            rows: 6,
            isMac: false,
        });
        const clicks = [];
        const clipWrites = [];
        const marks = [];
        const inputs = [];
        viewer.onLinkClick((d) => clicks.push(d));
        viewer.onClipboardWrite((d) => clipWrites.push(d));
        viewer.onCommandMark((m) => marks.push(m));
        viewer.onInput((b) => inputs.push(b));

        viewer.write("\x1b]133;A\x07$ \x1b]133;B\x07ls\x1b]133;C\x07\r\n");
        viewer.write("\x1b]8;id=l1;https://a.example\x07AA\x1b]8;id=l2;https://b.example\x07BB\x1b]8;;\x07\r\n");
        viewer.write("\x1b]133;D;42\x07");
        viewer.write("\x1b]52;c;aGVsbG8=\x07");
        viewer.write("\x1b]52;c;?\x07");
        dom.flushRaf();

        assert.deepEqual(clipWrites, [{ selection: "c", text: "hello" }]);
        assert.equal(inputs.length, 0);
        assert.equal(marks.length, 4);
        assert.deepEqual(marks.map((m) => [m.kind, m.exitCode]), [
            ["A", null],
            ["B", null],
            ["C", null],
            ["D", 42],
        ]);
        assert.deepEqual(viewer.getPromptMarks(), marks);

        const row1Y = 6 + 18 + 9;
        const col0X = 6 + 5;
        const col2X = 6 + 25;

        dom.winEvents.dispatch("mousemove", { clientX: col0X, clientY: row1Y, ctrlKey: false, metaKey: false });
        assert.equal(viewer.element.style.cursor, "text");

        dom.clearDraw();
        dom.winEvents.dispatch("keydown", { ctrlKey: true, metaKey: false });
        assert.equal(viewer.element.style.cursor, "pointer");
        const hoverUl = dom.fillRects.find((r) => r.h === 1 && r.x === 6 && r.w === 20);
        assert.ok(hoverUl, "expected hover underline strictly over first 2-cell link");

        const clickEvent = { button: 0, clientX: col2X, clientY: row1Y, ctrlKey: true, metaKey: false, detail: 1, preventDefault() {} };
        viewer.element.dispatch("mousedown", clickEvent);
        assert.equal(clicks.length, 1);
        assert.equal(clicks[0].url, "https://b.example");
        assert.equal(clicks[0].id, "l2");
        assert.equal(clicks[0].event, clickEvent);

        dom.winEvents.dispatch("keyup", { ctrlKey: false, metaKey: false });
        assert.equal(viewer.element.style.cursor, "text");

        dom.winEvents.dispatch("mousemove", { clientX: col0X, clientY: row1Y, ctrlKey: true, metaKey: false });
        assert.equal(viewer.element.style.cursor, "pointer");
        dom.winEvents.dispatch("blur", {});
        assert.equal(viewer.element.style.cursor, "text");

        viewer.reset();
        assert.deepEqual(viewer.getPromptMarks(), []);

        viewer.dispose();
        assert.equal(dom.winEvents.listenerCount("keydown"), 0);
        assert.equal(dom.winEvents.listenerCount("keyup"), 0);
        assert.equal(dom.winEvents.listenerCount("blur"), 0);
    } finally {
        dom.restore();
    }
}

async function testGraphemeExtendedSgrReverseVideoAndBlinkDispose() {
    const dom = installFakeDom();
    const origSetInterval = globalThis.setInterval;
    const origClearInterval = globalThis.clearInterval;
    const activeTimers = new Set();
    let nextTimer = 1;
    globalThis.setInterval = () => {
        const id = nextTimer++;
        activeTimers.add(id);
        return id;
    };
    globalThis.clearInterval = (id) => {
        activeTimers.delete(id);
    };
    try {
        const viewer = await createTermiganViewer(dom.container, {
            wasmUrl: wasmBytes,
            cols: 40,
            rows: 6,
        });
        viewer.focus();
        viewer.write("\x1b[1 q");
        dom.flushRaf();
        assert.equal(activeTimers.size, 1);

        dom.clearDraw();
        viewer.write("cafe\u0301 ok\r\n");
        viewer.write("\x1b[4:2mDD\x1b[4:3;58:2:255:0:128mCC\x1b[4:4mOO\x1b[4:5mSS\x1b[0;53mLL\x1b[0m\r\n");
        viewer.write("\x1b[1;4H");
        dom.flushRaf();

        assert.ok(dom.fillTexts.some((t) => t.text === "e\u0301"), "expected grapheme cluster painted");
        assert.ok(
            dom.strokes.some((s) => s.strokeStyle === "rgb(255,0,128)" && s.quadCount > 0),
            "expected curly underline with SGR 58 color",
        );
        assert.ok(dom.dashes.some((d) => d.length === 2 && d[0] === 1 && d[1] === 2), "expected dotted underline");
        assert.ok(dom.dashes.some((d) => d.length === 2 && d[0] >= 2 && d[1] >= 2), "expected dashed underline");
        assert.ok(dom.fillRects.some((r) => r.h === 1 && r.y === 6 + 18 + 1), "expected overline rect");

        viewer.element.dispatch("mousedown", {
            button: 0,
            clientX: 6 + 35,
            clientY: 6 + 9,
            detail: 2,
            preventDefault() {},
        });
        assert.equal(viewer.getSelectedText(), "cafe\u0301");

        dom.clearDraw();
        viewer.write("\x1b[?5h");
        dom.flushRaf();
        assert.ok(
            dom.fillRects.some((r) => r.fillStyle === DEFAULT_THEME.foreground && r.w >= 400),
            "expected DECSCNM reverse video default background to swap to theme foreground",
        );

        viewer.dispose();
        assert.equal(activeTimers.size, 0, "expected blink interval cleared on viewer.dispose()");
    } finally {
        globalThis.setInterval = origSetInterval;
        globalThis.clearInterval = origClearInterval;
        dom.restore();
    }
}

await testOscCallbacksAndLinkHoverClick();
await testGraphemeExtendedSgrReverseVideoAndBlinkDispose();
console.log("wave2-web-integration: ok");
