import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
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
        setInterval: globalThis.setInterval,
        clearInterval: globalThis.clearInterval,
        setTimeout: globalThis.setTimeout,
        clearTimeout: globalThis.clearTimeout,
    };
    const rafQueue = new Map();
    const intervals = new Map();
    const timeouts = new Map();
    let nextRaf = 1;
    let nextInterval = 1;
    let nextTimeout = 1;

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
                return { width: str.length * 10 };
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
        const children = [];
        const el = {
            tagName: tag.toUpperCase(),
            className: "",
            style: {},
            value: "",
            textContent: "",
            width: 0,
            height: 0,
            rows: 1,
            cols: 1,
            parentNode: null,
            children,
            focusCount: 0,
            appendChild(child) {
                children.push(child);
                child.parentNode = el;
                return child;
            },
            remove() {
                if (el.parentNode) {
                    const idx = el.parentNode.children.indexOf(el);
                    if (idx >= 0) {
                        el.parentNode.children.splice(idx, 1);
                    }
                    el.parentNode = null;
                }
            },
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
                    const w = parseFloat(el.style.width) || 220;
                    const h = parseFloat(el.style.height) || 84;
                    return { left: 0, top: 0, right: w, bottom: h, width: w, height: h };
                }
                return { left: 0, top: 0, right: 420, bottom: 200, width: 420, height: 200 };
            },
            focus() {
                el.focusCount++;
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
    globalThis.setInterval = (fn, ms) => {
        const id = nextInterval++;
        intervals.set(id, { fn, ms });
        return id;
    };
    globalThis.clearInterval = (id) => {
        intervals.delete(id);
    };
    globalThis.setTimeout = (fn, ms) => {
        const id = nextTimeout++;
        timeouts.set(id, { fn, ms });
        return id;
    };
    globalThis.clearTimeout = (id) => {
        timeouts.delete(id);
    };

    return {
        container: createEl("div"),
        winEvents,
        intervals,
        timeouts,
        flushRaf() {
            const entries = Array.from(rafQueue.entries());
            rafQueue.clear();
            for (const [, fn] of entries) {
                fn();
            }
        },
        tickIntervals() {
            for (const { fn } of Array.from(intervals.values())) {
                fn();
            }
        },
        flushTimeouts() {
            const entries = Array.from(timeouts.entries());
            timeouts.clear();
            for (const [, { fn }] of entries) {
                fn();
            }
        },
        restore() {
            globalThis.window = prev.window;
            globalThis.document = prev.document;
            globalThis.ResizeObserver = prev.ResizeObserver;
            globalThis.requestAnimationFrame = prev.requestAnimationFrame;
            globalThis.cancelAnimationFrame = prev.cancelAnimationFrame;
            globalThis.setInterval = prev.setInterval;
            globalThis.clearInterval = prev.clearInterval;
            globalThis.setTimeout = prev.setTimeout;
            globalThis.clearTimeout = prev.clearTimeout;
        },
    };
}

async function testTouchScrollTapToFocusAndAltScreen() {
    const dom = installFakeDom();
    try {
        const viewer = await createTermiganViewer(dom.container, {
            wasmUrl: wasmBytes,
            cols: 20,
            rows: 4,
            scrollbackCap: 20,
        });
        const textarea = viewer.element.children.find((c) => c.tagName === "TEXTAREA");
        const inputs = [];
        viewer.onInput((b) => inputs.push(Array.from(b)));

        let out = "";
        for (let i = 0; i < 12; i++) {
            out += `row-${i}\r\n`;
        }
        viewer.write(out);
        dom.flushRaf();

        const beforeFocus = textarea.focusCount;
        viewer.element.dispatch("touchstart", {
            touches: [{ identifier: 1, clientX: 40, clientY: 40 }],
            changedTouches: [{ identifier: 1, clientX: 40, clientY: 40 }],
        });
        viewer.element.dispatch("touchend", {
            touches: [],
            changedTouches: [{ identifier: 1, clientX: 42, clientY: 41 }],
        });
        assert.equal(textarea.focusCount, beforeFocus + 1, "tap must focus textarea");

        let prevented = false;
        viewer.element.dispatch("touchstart", {
            touches: [{ identifier: 2, clientX: 40, clientY: 40 }],
            changedTouches: [{ identifier: 2, clientX: 40, clientY: 40 }],
        });
        viewer.element.dispatch("touchmove", {
            touches: [{ identifier: 2, clientX: 40, clientY: 94 }],
            changedTouches: [{ identifier: 2, clientX: 40, clientY: 94 }],
            preventDefault() {
                prevented = true;
            },
        });
        viewer.element.dispatch("touchend", {
            touches: [],
            changedTouches: [{ identifier: 2, clientX: 40, clientY: 94 }],
        });
        assert.equal(prevented, true);
        assert.equal(viewer.getState().scrollOffset, 3);
        assert.equal(textarea.focusCount, beforeFocus + 1, "scroll swipe must not trigger tap focus");

        viewer.write("\x1b[?1049hALT");
        dom.flushRaf();
        viewer.element.dispatch("touchstart", {
            touches: [{ identifier: 3, clientX: 20, clientY: 40 }],
            changedTouches: [{ identifier: 3, clientX: 20, clientY: 40 }],
        });
        viewer.element.dispatch("touchmove", {
            touches: [{ identifier: 3, clientX: 20, clientY: 76 }],
            changedTouches: [{ identifier: 3, clientX: 20, clientY: 76 }],
            preventDefault() {},
        });
        viewer.element.dispatch("touchcancel", { touches: [], changedTouches: [] });
        assert.ok(inputs.length >= 1, "alt-screen touch swipe forwards wheel escape sequences");

        viewer.dispose();
        assert.equal(viewer.element.listenerCount("touchstart"), 0);
        assert.equal(viewer.element.listenerCount("touchmove"), 0);
        assert.equal(viewer.element.listenerCount("touchend"), 0);
        assert.equal(viewer.element.listenerCount("touchcancel"), 0);
    } finally {
        dom.restore();
    }
}

async function testDragEdgeAutoScroll() {
    const dom = installFakeDom();
    try {
        const viewer = await createTermiganViewer(dom.container, {
            wasmUrl: wasmBytes,
            cols: 20,
            rows: 4,
            scrollbackCap: 20,
        });
        let out = "";
        for (let i = 0; i < 14; i++) {
            out += `line-${i}\r\n`;
        }
        viewer.write(out);
        dom.flushRaf();

        viewer.element.dispatch("mousedown", {
            button: 0,
            clientX: 20,
            clientY: 40,
            detail: 1,
            preventDefault() {},
        });
        dom.winEvents.dispatch("mousemove", { clientX: 20, clientY: -20 });
        assert.equal(dom.intervals.size, 1, "dragging above top edge starts auto-scroll interval");

        dom.tickIntervals();
        assert.ok(viewer.getState().scrollOffset > 0, "auto-scroll tick increases scrollOffset");
        assert.ok(viewer.getSelectedText().length > 0, "auto-scroll extends selection");

        dom.winEvents.dispatch("mousemove", { clientX: 20, clientY: 20 });
        assert.equal(dom.intervals.size, 0, "re-entering canvas stops auto-scroll interval");

        dom.winEvents.dispatch("mousemove", { clientX: 20, clientY: 200 });
        assert.equal(dom.intervals.size, 1, "dragging below bottom edge starts auto-scroll down");
        const beforeDown = viewer.getState().scrollOffset;
        dom.tickIntervals();
        assert.ok(viewer.getState().scrollOffset < beforeDown);

        dom.winEvents.dispatch("mouseup", { clientX: 20, clientY: 200 });
        assert.equal(dom.intervals.size, 0, "mouseup stops auto-scroll interval");

        viewer.element.dispatch("mousedown", {
            button: 0,
            clientX: 20,
            clientY: 40,
            detail: 1,
            preventDefault() {},
        });
        dom.winEvents.dispatch("mousemove", { clientX: 20, clientY: -30 });
        assert.equal(dom.intervals.size, 1);
        viewer.dispose();
        assert.equal(dom.intervals.size, 0, "dispose clears active auto-scroll interval");
    } finally {
        dom.restore();
    }
}

async function testScreenReaderLiveRegion() {
    const dom = installFakeDom();
    try {
        const viewer = await createTermiganViewer(dom.container, {
            wasmUrl: wasmBytes,
            cols: 30,
            rows: 4,
        });
        assert.equal(viewer.element.children.length, 2, "zero extra DOM nodes when screenReaderMode is disabled");
        viewer.write("silent line\r\n");
        dom.flushRaf();
        assert.equal(dom.timeouts.size, 0, "zero timers when screenReaderMode is disabled");

        viewer.setScreenReaderMode(true);
        const live = viewer.element.children.find((c) => c.className === "termigan-sr-live");
        assert.ok(live, "live region mounted when enabled");
        assert.equal(live.getAttribute("role"), "region");
        assert.equal(live.getAttribute("aria-live"), "polite");
        assert.equal(live.getAttribute("aria-atomic"), "false");

        viewer.write("hello cafe\u0301\r\n");
        dom.flushRaf();
        assert.equal(dom.timeouts.size, 1, "announcements are batched via timer");
        dom.flushTimeouts();
        assert.ok(live.textContent.includes("hello cafe\u0301"));

        for (let i = 0; i < 120; i++) {
            viewer.write(`burst-${i}-0123456789012345\r\n`);
            dom.flushRaf();
        }
        dom.flushTimeouts();
        const announcedLines = live.textContent.split("\n");
        assert.ok(announcedLines.length <= 64, "announced line count is bounded to <= 64");
        assert.ok(live.textContent.length <= 4096, "announced text length is bounded to <= 4096");

        viewer.setScreenReaderMode(false);
        assert.equal(viewer.element.children.length, 2, "live region removed when disabled");
        assert.equal(dom.timeouts.size, 0);

        viewer.dispose();

        const viewerOpt = await createTermiganViewer(dom.container, {
            wasmUrl: wasmBytes,
            cols: 20,
            rows: 3,
            screenReaderMode: true,
        });
        assert.equal(viewerOpt.element.children.length, 3);
        viewerOpt.write("initial\r\n");
        dom.flushRaf();
        viewerOpt.dispose();
        assert.equal(viewerOpt.element.children.find((c) => c.className === "termigan-sr-live"), undefined);
        assert.equal(dom.timeouts.size, 0);
    } finally {
        dom.restore();
    }
}

await testTouchScrollTapToFocusAndAltScreen();
await testDragEdgeAutoScroll();
await testScreenReaderLiveRegion();
console.log("wave4-touch-a11y: ok");
