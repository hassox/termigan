import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const wasmBytes = fs.readFileSync(path.resolve("dist/termigan.wasm"));
const textDecoder = new TextDecoder();

function createEventTargetStub() {
    const map = new Map();
    return {
        _listeners: map,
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
        listenerCount(type) {
            return map.has(type) ? map.get(type).size : 0;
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

function createFakeDom({ boxWidth = 800, boxHeight = 400, charWidth = 8, dpr = 1, deferFontsReady = false } = {}) {
    let currentCharWidth = charWidth;
    let currentDpr = dpr;
    let nextRafId = 1;
    const rafQueue = new Map();
    const paintedTexts = [];
    const mediaQueries = [];
    const resizeObservers = [];

    let resolveFontsReady;
    const fontsReady = deferFontsReady
        ? new Promise((resolve) => {
            resolveFontsReady = resolve;
        })
        : Promise.resolve();
    const fontSet = {
        ...createEventTargetStub(),
        ready: fontsReady,
    };

    function createContext() {
        return {
            font: "",
            fillStyle: "",
            strokeStyle: "",
            lineWidth: 1,
            globalAlpha: 1,
            measureText(str) {
                return { width: str.length * currentCharWidth };
            },
            setTransform() {},
            fillRect() {},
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
                    const w = parseFloat(style.width) || el.width / currentDpr || boxWidth;
                    const h = parseFloat(style.height) || el.height / currentDpr || boxHeight;
                    return { left: 10, top: 20, width: w, height: h, right: 10 + w, bottom: 20 + h };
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
        get devicePixelRatio() {
            return currentDpr;
        },
        matchMedia(query) {
            const mqTarget = createEventTargetStub();
            const mq = {
                media: query,
                matches: true,
                ...mqTarget,
            };
            mediaQueries.push(mq);
            return mq;
        },
    };

    const fakeDocument = {
        fonts: fontSet,
        createElement,
    };

    class FakeResizeObserver {
        constructor(cb) {
            this._cb = cb;
            this.disconnected = false;
            resizeObservers.push(this);
        }
        observe() {}
        disconnect() {
            this.disconnected = true;
        }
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
        window: fakeWindow,
        document: fakeDocument,
        fontSet,
        mediaQueries,
        paintedTexts,
        container: createElement("div"),
        setCharWidth(w) {
            currentCharWidth = w;
        },
        setDpr(next) {
            currentDpr = next;
        },
        setBox(w, h) {
            boxWidth = w;
            boxHeight = h;
        },
        resolveFontsReady() {
            if (resolveFontsReady) {
                resolveFontsReady();
                resolveFontsReady = null;
            }
        },
        flushRaf() {
            const entries = Array.from(rafQueue.entries());
            rafQueue.clear();
            for (const [, cb] of entries) {
                cb();
            }
        },
        clearPainted() {
            paintedTexts.length = 0;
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

async function testT03SsrGuard() {
    assert.equal(typeof globalThis.HTMLElement, "undefined");
    assert.equal(typeof globalThis.customElements, "undefined");
    const mod = await import("../web/termigan.js");
    assert.equal(typeof mod.createTermiganViewer, "function");
    assert.equal(typeof mod.attachPtySocket, "function");
    assert.equal(typeof mod.TermiganViewerElement, "function");

    const browserCheck = execFileSync(
        process.execPath,
        [
            "--input-type=module",
            "-e",
            `
            class FakeHTMLElement {}
            const defined = new Map();
            globalThis.HTMLElement = FakeHTMLElement;
            globalThis.customElements = {
                get(name) { return defined.get(name); },
                define(name, ctor) { defined.set(name, ctor); },
            };
            const m = await import(${JSON.stringify(`file://${path.resolve("web/termigan.js")}`)});
            if (Object.getPrototypeOf(m.TermiganViewerElement) !== FakeHTMLElement) {
                throw new Error("TermiganViewerElement did not extend HTMLElement");
            }
            if (defined.get("termigan-viewer") !== m.TermiganViewerElement) {
                throw new Error("termigan-viewer custom element not registered");
            }
            console.log("ok");
            `,
        ],
        { encoding: "utf8" },
    );
    assert.equal(browserCheck.trim(), "ok");
    return mod;
}

async function testT02DimensionClamping(termiganMod) {
    const vpMod = await import("../web/viewport-controller.js");
    const bridgeMod = await import("../web/wasm-bridge.js");

    assert.equal(vpMod.MAX_COLS, 1024);
    assert.equal(vpMod.MAX_ROWS, 512);

    const vcHuge = new vpMod.ViewportController({
        remoteCols: 3_000_000_000,
        remoteRows: 3_000_000_000,
    });
    assert.equal(vcHuge.remoteCols, 1024);
    assert.equal(vcHuge.remoteRows, 512);

    const vcLow = new vpMod.ViewportController({
        remoteCols: -50,
        remoteRows: 0,
    });
    assert.equal(vcLow.remoteCols, 1);
    assert.equal(vcLow.remoteRows, 2);

    const vcNonFinite = new vpMod.ViewportController({
        remoteCols: Number.NaN,
        remoteRows: Number.POSITIVE_INFINITY,
    });
    assert.equal(vcNonFinite.remoteCols, 80);
    assert.equal(vcNonFinite.remoteRows, 24);

    assert.equal(vcNonFinite.setRemoteSize(4_000_000_000, 9999), true);
    assert.equal(vcNonFinite.remoteCols, 1024);
    assert.equal(vcNonFinite.remoteRows, 512);

    assert.equal(vcNonFinite.setRemoteSize(79.9, 25.8), true);
    assert.equal(vcNonFinite.remoteCols, 79);
    assert.equal(vcNonFinite.remoteRows, 25);

    assert.equal(vcNonFinite.setRemoteSize(Number.NaN, Number.POSITIVE_INFINITY), false);
    assert.equal(vcNonFinite.remoteCols, 79);
    assert.equal(vcNonFinite.remoteRows, 25);

    assert.equal(vcNonFinite.setRemoteSize(null, ""), false);
    assert.equal(vcNonFinite.remoteCols, 79);
    assert.equal(vcNonFinite.remoteRows, 25);

    assert.equal(vcNonFinite.setRemoteSize(0, 1), true);
    assert.equal(vcNonFinite.remoteCols, 1);
    assert.equal(vcNonFinite.remoteRows, 2);

    const fit = vcNonFinite.proposeFitSize(1_000_000, 1_000_000, {
        cellWidth: 8,
        cellHeight: 16,
        padX: 6,
        padY: 6,
        scrollbarWidth: 8,
    });
    assert.deepEqual(fit, { cols: 1024, rows: 512 });

    const engine = await bridgeMod.WasmTerminalEngine.create(wasmBytes, {
        cols: 3_000_000_000,
        rows: 50,
        scrollbackCap: 10,
    });
    const f1 = engine.render(0, true);
    assert.equal(f1.cols, 1024);
    assert.equal(f1.rows, 50);
    engine.resize(20, 3_000_000_000);
    const f2 = engine.render(0, true);
    assert.equal(f2.cols, 20);
    assert.equal(f2.rows, 512);
    engine.dispose();
    assert.equal(engine.liveBytes(), 0);

    const dom = createFakeDom();
    try {
        const viewer = await termiganMod.createTermiganViewer(dom.container, {
            wasmUrl: wasmBytes,
            cols: 3_000_000_000,
            rows: 40,
            scrollbackCap: 10,
        });
        assert.equal(viewer.getState().cols, 1024);
        assert.equal(viewer.getState().rows, 40);

        const socketTarget = createEventTargetStub();
        const socket = {
            ...socketTarget,
            readyState: 1,
            OPEN: 1,
            binaryType: "blob",
            send() {},
        };
        const detach = termiganMod.attachPtySocket(viewer, socket);
        socketTarget.dispatch("message", {
            data: JSON.stringify({ type: "size", cols: 5_000_000_000, rows: 9999 }),
        });
        assert.equal(viewer.getState().cols, 1024);
        assert.equal(viewer.getState().rows, 512);
        detach();
        viewer.dispose();

        const defaultsViewer = await termiganMod.createTermiganViewer(dom.container, {
            wasmUrl: wasmBytes,
            cols: 0,
            rows: 0,
            scrollbackCap: 10,
        });
        assert.equal(defaultsViewer.getState().cols, 80);
        assert.equal(defaultsViewer.getState().rows, 24);
        defaultsViewer.dispose();
    } finally {
        dom.restore();
    }
}

async function testT06WasmCacheAndStreaming() {
    const { loadTermiganModule } = await import("../web/wasm-bridge.js");
    const origFetch = globalThis.fetch;
    const origCompileStreaming = WebAssembly.compileStreaming;
    const validArrayBuffer = wasmBytes.buffer.slice(wasmBytes.byteOffset, wasmBytes.byteOffset + wasmBytes.byteLength);

    try {
        let attempts = 0;
        globalThis.fetch = async () => {
            attempts++;
            if (attempts === 1) {
                throw new Error("transient network error");
            }
            return new Response(validArrayBuffer.slice(0), {
                status: 200,
                headers: { "content-type": "application/wasm" },
            });
        };
        WebAssembly.compileStreaming = async (resp) => {
            const buf = await (await resp).arrayBuffer();
            return WebAssembly.compile(buf);
        };

        const retryUrl = "https://termigan.test/retry-net.wasm";
        await assert.rejects(() => loadTermiganModule(retryUrl), /transient network error/);
        const mod1 = await loadTermiganModule(retryUrl);
        assert.ok(mod1 instanceof WebAssembly.Module);
        assert.equal(attempts, 2);
        const mod1Cached = await loadTermiganModule(retryUrl);
        assert.equal(mod1Cached, mod1);
        assert.equal(attempts, 2);

        let statusAttempts = 0;
        globalThis.fetch = async () => {
            statusAttempts++;
            if (statusAttempts === 1) {
                return new Response("unavailable", { status: 503 });
            }
            return new Response(validArrayBuffer.slice(0), {
                status: 200,
                headers: { "content-type": "application/wasm" },
            });
        };
        const statusUrl = "https://termigan.test/retry-503.wasm";
        await assert.rejects(() => loadTermiganModule(statusUrl), /503/);
        const mod503 = await loadTermiganModule(statusUrl);
        assert.ok(mod503 instanceof WebAssembly.Module);
        assert.equal(statusAttempts, 2);

        let streamFetches = 0;
        let streamCalls = 0;
        let arrayBufferCalls = 0;
        globalThis.fetch = async () => {
            streamFetches++;
            const makeMock = () => ({
                ok: true,
                status: 200,
                clone() {
                    return makeMock();
                },
                async arrayBuffer() {
                    arrayBufferCalls++;
                    return validArrayBuffer.slice(0);
                },
            });
            return makeMock();
        };
        WebAssembly.compileStreaming = async () => {
            streamCalls++;
            return WebAssembly.compile(validArrayBuffer.slice(0));
        };
        const streamOkUrl = "https://termigan.test/stream-ok.wasm";
        const modStream = await loadTermiganModule(streamOkUrl);
        assert.ok(modStream instanceof WebAssembly.Module);
        assert.equal(streamFetches, 1);
        assert.equal(streamCalls, 1);
        assert.equal(arrayBufferCalls, 0);

        let fallbackFetches = 0;
        let fallbackStreamCalls = 0;
        globalThis.fetch = async () => {
            fallbackFetches++;
            return new Response(validArrayBuffer.slice(0), {
                status: 200,
                headers: { "content-type": "application/octet-stream" },
            });
        };
        WebAssembly.compileStreaming = async () => {
            fallbackStreamCalls++;
            throw new TypeError("Incorrect response MIME type");
        };
        const fallbackUrl = "https://termigan.test/stream-fallback.wasm";
        const modFallback = await loadTermiganModule(fallbackUrl);
        assert.ok(modFallback instanceof WebAssembly.Module);
        assert.equal(fallbackFetches, 1);
        assert.equal(fallbackStreamCalls, 1);

        let noCloneFetches = 0;
        globalThis.fetch = async () => {
            noCloneFetches++;
            return {
                ok: true,
                status: 200,
                bodyUsed: false,
                async arrayBuffer() {
                    return validArrayBuffer.slice(0);
                },
            };
        };
        const noCloneUrl = "https://termigan.test/no-clone.wasm";
        const modNoClone = await loadTermiganModule(noCloneUrl);
        assert.ok(modNoClone instanceof WebAssembly.Module);
        assert.equal(noCloneFetches, 1);

        let corruptAttempts = 0;
        globalThis.fetch = async () => {
            corruptAttempts++;
            const payload = corruptAttempts === 1 ? new Uint8Array([0, 1, 2, 3]) : validArrayBuffer.slice(0);
            return new Response(payload, { status: 200 });
        };
        const corruptUrl = "https://termigan.test/corrupt.wasm";
        await assert.rejects(() => loadTermiganModule(corruptUrl));
        const modRecovered = await loadTermiganModule(corruptUrl);
        assert.ok(modRecovered instanceof WebAssembly.Module);
        assert.equal(corruptAttempts, 2);
    } finally {
        globalThis.fetch = origFetch;
        WebAssembly.compileStreaming = origCompileStreaming;
    }
}

async function testT07WebFontDprRowCache(termiganMod) {
    const { CanvasRenderer } = await import("../web/canvas-renderer.js");

    const dom = createFakeDom({ boxWidth: 420, boxHeight: 200, charWidth: 10, dpr: 1, deferFontsReady: true });
    try {
        const probeCanvas = dom.document.createElement("canvas");
        const renderer = new CanvasRenderer(probeCanvas, { fontSize: 13 });
        assert.equal(renderer.baseMetrics.cellWidth, 10);
        assert.equal(renderer.metrics.cellWidth, 10);
        assert.equal(renderer.refreshBaseMetrics(), false);

        dom.setCharWidth(12);
        assert.equal(renderer.refreshBaseMetrics(), true);
        assert.equal(renderer.baseMetrics.cellWidth, 12);
        assert.equal(renderer.metrics.cellWidth, 12);
        assert.equal(renderer.refreshBaseMetrics(), false);

        dom.setCharWidth(10);
        const viewer = await termiganMod.createTermiganViewer(dom.container, {
            wasmUrl: wasmBytes,
            cols: 20,
            rows: 5,
            fontSize: 13,
            scrollbackCap: 20,
        });
        viewer.setSizeMode("fit");
        const resizes = [];
        viewer.onResize((c, r) => resizes.push([c, r]));
        const initialFitCols = viewer.getState().cols;
        assert.equal(initialFitCols, 40);

        viewer.write("ROW_ZERO\r\nROW_ONE");
        dom.flushRaf();
        assert.ok(dom.paintedString().includes("ROW_ZERO"));

        dom.setCharWidth(20);
        dom.clearPainted();
        dom.fontSet.dispatch("loadingdone");
        assert.equal(viewer.getState().cols, 20);
        assert.equal(viewer.getState().rows, 10);
        assert.deepEqual(resizes, [[20, 10]]);
        dom.flushRaf();
        assert.ok(dom.paintedString().includes("ROW_ZERO"));

        const canvas = viewer.element.children[0];
        const widthAt1x = canvas.width;
        assert.equal(dom.mediaQueries.length, 1);
        assert.equal(dom.mediaQueries[0].media, "(resolution: 1dppx)");
        assert.equal(dom.mediaQueries[0].listenerCount("change"), 1);

        dom.clearPainted();
        dom.setDpr(2);
        dom.mediaQueries[0].dispatch("change");
        assert.equal(dom.mediaQueries[0].listenerCount("change"), 0);
        assert.equal(dom.mediaQueries.length, 2);
        assert.equal(dom.mediaQueries[1].media, "(resolution: 2dppx)");
        assert.equal(dom.mediaQueries[1].listenerCount("change"), 1);
        assert.equal(canvas.width, widthAt1x * 2);
        dom.flushRaf();
        assert.ok(dom.paintedString().includes("ROW_ZERO"));
        assert.ok(dom.paintedString().includes("ROW_ONE"));

        dom.clearPainted();
        dom.setDpr(1.5);
        dom.window.dispatch("resize");
        assert.equal(viewer.getState().expanded, false);
        assert.equal(canvas.width, Math.round((widthAt1x) * 1.5));
        dom.flushRaf();
        assert.ok(dom.paintedString().includes("ROW_ZERO"));

        dom.clearPainted();
        viewer.write("!");
        dom.setDpr(3);
        dom.flushRaf();
        assert.equal(canvas.width, widthAt1x * 3);
        assert.ok(dom.paintedString().includes("ROW_ZERO"));
        assert.ok(dom.paintedString().includes("!"));

        const activeMq = dom.mediaQueries[dom.mediaQueries.length - 1];
        assert.equal(dom.fontSet.listenerCount("loadingdone"), 1);
        assert.equal(activeMq.listenerCount("change"), 1);

        viewer.dispose();
        assert.equal(dom.fontSet.listenerCount("loadingdone"), 0);
        assert.equal(activeMq.listenerCount("change"), 0);

        dom.setCharWidth(8);
        dom.resolveFontsReady();
        await Promise.resolve();
        await Promise.resolve();
    } finally {
        dom.restore();
    }

    const readyDom = createFakeDom({ boxWidth: 420, boxHeight: 200, charWidth: 10, dpr: 1, deferFontsReady: true });
    try {
        const readyViewer = await termiganMod.createTermiganViewer(readyDom.container, {
            wasmUrl: wasmBytes,
            cols: 20,
            rows: 5,
            fontSize: 13,
            scrollbackCap: 10,
        });
        readyViewer.setSizeMode("fit");
        assert.equal(readyViewer.getState().cols, 40);
        readyViewer.write("READY_FONT");
        readyDom.flushRaf();

        readyDom.setCharWidth(16);
        readyDom.clearPainted();
        readyDom.resolveFontsReady();
        await Promise.resolve();
        await Promise.resolve();
        assert.equal(readyViewer.getState().cols, 25);
        readyDom.flushRaf();
        assert.ok(readyDom.paintedString().includes("READY_FONT"));
        readyViewer.dispose();
    } finally {
        readyDom.restore();
    }
}

async function testT08MouseWheelHoverDedupContextMenu(termiganMod) {
    const { WasmTerminalEngine } = await import("../web/wasm-bridge.js");
    const { ViewportController } = await import("../web/viewport-controller.js");

    const engine = await WasmTerminalEngine.create(wasmBytes, { cols: 20, rows: 5, scrollbackCap: 20 });
    let frame = engine.render(0, true);
    assert.equal(frame.mouseActive, false);
    assert.equal(frame.mouseMode, 0);

    engine.write("\x1b[?1000h");
    frame = engine.render(0, false);
    assert.equal(frame.mouseActive, true);
    assert.equal(frame.mouseMode, 1);

    engine.write("\x1b[?1002h");
    frame = engine.render(0, false);
    assert.equal(frame.mouseActive, true);
    assert.equal(frame.mouseMode, 2);

    engine.write("\x1b[?1003h");
    frame = engine.render(0, false);
    assert.equal(frame.mouseActive, true);
    assert.equal(frame.mouseMode, 3);

    engine.write("\x1b[?1003l");
    frame = engine.render(0, false);
    assert.equal(frame.mouseActive, false);
    assert.equal(frame.mouseMode, 0);
    engine.dispose();
    assert.equal(engine.liveBytes(), 0);

    const vc = new ViewportController({ remoteCols: 80, remoteRows: 24 });
    vc.onScrollbackUpdated(20, false);
    const forwarded = vc.handleWheel(-3, false, true, false);
    assert.deepEqual(forwarded, { handledAsNormalScroll: false, changed: false, forwardWheelLines: -3 });
    assert.equal(vc.scrollOffset, 0);

    const shiftScrolled = vc.handleWheel(-3, false, true, true);
    assert.deepEqual(shiftScrolled, { handledAsNormalScroll: true, changed: true, forwardWheelLines: 0 });
    assert.equal(vc.scrollOffset, 3);

    const altShift = vc.handleWheel(-2, true, false, true);
    assert.deepEqual(altShift, { handledAsNormalScroll: false, changed: false, forwardWheelLines: -2 });
    assert.equal(vc.scrollOffset, 3);

    const dom = createFakeDom({ boxWidth: 400, boxHeight: 200, charWidth: 10, dpr: 1 });
    try {
        const viewer = await termiganMod.createTermiganViewer(dom.container, {
            wasmUrl: wasmBytes,
            cols: 20,
            rows: 5,
            fontSize: 13,
            scrollbackCap: 50,
        });
        const inputs = [];
        viewer.onInput((bytes) => inputs.push(textDecoder.decode(bytes)));

        for (let i = 0; i < 15; i++) {
            viewer.write(`line ${i}\r\n`);
        }
        viewer.write("\x1b[?1000h\x1b[?1006h");
        dom.flushRaf();

        const root = viewer.element;
        const makeEvent = (extra = {}) => {
            let prevented = false;
            return {
                shiftKey: false,
                altKey: false,
                ctrlKey: false,
                metaKey: false,
                preventDefault() {
                    prevented = true;
                },
                get defaultPrevented() {
                    return prevented;
                },
                ...extra,
            };
        };

        const wheelMouse = makeEvent({ deltaMode: 1, deltaY: -2, clientX: 16 + 20, clientY: 26 + 18 });
        root.dispatch("wheel", wheelMouse);
        assert.equal(wheelMouse.defaultPrevented, true);
        assert.equal(viewer.getState().scrollOffset, 0);
        assert.equal(inputs.length, 1);
        assert.equal(inputs[0], "\x1b[<64;3;2M\x1b[<64;3;2M");

        inputs.length = 0;
        const wheelShift = makeEvent({ deltaMode: 1, deltaY: -3, shiftKey: true, clientX: 36, clientY: 44 });
        root.dispatch("wheel", wheelShift);
        assert.equal(viewer.getState().scrollOffset, 3);
        assert.equal(inputs.length, 0);

        const ctxSuppressed = makeEvent({ button: 2 });
        root.dispatch("contextmenu", ctxSuppressed);
        assert.equal(ctxSuppressed.defaultPrevented, true);

        const ctxShift = makeEvent({ button: 2, shiftKey: true });
        root.dispatch("contextmenu", ctxShift);
        assert.equal(ctxShift.defaultPrevented, false);

        viewer.write("\x1b[?1002h");
        dom.flushRaf();
        inputs.length = 0;

        dom.window.dispatch("mousemove", makeEvent({ clientX: 16 + 10, clientY: 26 }));
        assert.equal(inputs.length, 0);

        root.dispatch("mousedown", makeEvent({ button: 0, clientX: 16 + 10, clientY: 26 }));
        assert.deepEqual(inputs, ["\x1b[<0;2;1M"]);
        inputs.length = 0;

        dom.window.dispatch("mousemove", makeEvent({ clientX: 16 + 11, clientY: 26 }));
        dom.window.dispatch("mousemove", makeEvent({ clientX: 16 + 15, clientY: 27 }));
        assert.deepEqual(inputs, ["\x1b[<32;2;1M"]);

        dom.window.dispatch("mousemove", makeEvent({ clientX: 16 + 21, clientY: 26 }));
        assert.deepEqual(inputs, ["\x1b[<32;2;1M", "\x1b[<32;3;1M"]);

        dom.window.dispatch("mouseup", makeEvent({ button: 0, clientX: 16 + 21, clientY: 26 }));
        inputs.length = 0;

        viewer.write("\x1b[?1003h");
        dom.flushRaf();

        dom.window.dispatch("mousemove", makeEvent({ clientX: 16 + 21, clientY: 26 + 18 }));
        dom.window.dispatch("mousemove", makeEvent({ clientX: 16 + 24, clientY: 26 + 20 }));
        assert.deepEqual(inputs, ["\x1b[<35;3;2M"]);

        dom.window.dispatch("mousemove", makeEvent({ clientX: 16 + 24, clientY: 26 + 20, ctrlKey: true }));
        assert.deepEqual(inputs, ["\x1b[<35;3;2M", "\x1b[<51;3;2M"]);

        inputs.length = 0;
        dom.window.dispatch("mousemove", makeEvent({ clientX: 0, clientY: 0 }));
        assert.equal(inputs.length, 0);

        dom.window.dispatch("mousemove", makeEvent({ clientX: 16 + 24, clientY: 26 + 20, ctrlKey: true }));
        assert.deepEqual(inputs, ["\x1b[<51;3;2M"]);

        inputs.length = 0;
        root.dispatch("mouseleave", makeEvent());
        dom.window.dispatch("mousemove", makeEvent({ clientX: 16 + 24, clientY: 26 + 20, ctrlKey: true }));
        assert.deepEqual(inputs, ["\x1b[<51;3;2M"]);

        inputs.length = 0;
        dom.window.dispatch("mousemove", makeEvent({ clientX: 16 + 34, clientY: 26 + 20, shiftKey: true }));
        assert.equal(inputs.length, 0);

        viewer.write("\x1b[?1003l");
        dom.flushRaf();
        const ctxAllowed = makeEvent({ button: 2 });
        root.dispatch("contextmenu", ctxAllowed);
        assert.equal(ctxAllowed.defaultPrevented, false);

        assert.equal(root.listenerCount("contextmenu"), 1);
        assert.equal(root.listenerCount("mouseleave"), 1);
        viewer.dispose();
        assert.equal(root.listenerCount("contextmenu"), 0);
        assert.equal(root.listenerCount("mouseleave"), 0);
    } finally {
        dom.restore();
    }
}

async function run() {
    const termiganMod = await testT03SsrGuard();
    await testT02DimensionClamping(termiganMod);
    await testT06WasmCacheAndStreaming();
    await testT07WebFontDprRowCache(termiganMod);
    await testT08MouseWheelHoverDedupContextMenu(termiganMod);
    console.log("Wave 0 Track 5 web shell tests passed.");
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
