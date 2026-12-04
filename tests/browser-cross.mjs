import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

const VALID_BROWSERS = new Set(["firefox", "webkit", "chromium"]);

const MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".wasm": "application/wasm",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".json": "application/json",
};

const HARNESS_PATH = "/__cross_test__.html";
const HARNESS_HTML = [
    "<!doctype html>",
    "<html>",
    "<head>",
    '<meta charset="utf-8">',
    "<style>",
    "html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #0f1117; }",
    "</style>",
    "</head>",
    "<body></body>",
    "</html>",
].join("");

export function parseArgs(argv) {
    let browser = "chromium";
    let requirePlaywright = process.env.CI === "true";
    let playwrightPath = process.env.PLAYWRIGHT_MODULE || null;

    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg.startsWith("--browser=")) {
            browser = arg.slice("--browser=".length);
        } else if (arg === "--browser" && i + 1 < argv.length) {
            browser = argv[++i];
        } else if (arg.startsWith("--playwright=")) {
            playwrightPath = arg.slice("--playwright=".length);
        } else if (arg === "--playwright" && i + 1 < argv.length) {
            playwrightPath = argv[++i];
        } else if (arg === "--require") {
            requirePlaywright = true;
        } else {
            throw new Error(`Unknown argument: ${arg}`);
        }
    }

    if (!VALID_BROWSERS.has(browser)) {
        throw new Error(`Unsupported browser "${browser}". Expected one of: firefox, webkit, chromium`);
    }

    return { browser, requirePlaywright, playwrightPath };
}

function unwrapPlaywright(mod) {
    if (!mod) {
        return null;
    }
    if (mod.firefox && mod.webkit && mod.chromium) {
        return mod;
    }
    if (mod.default && mod.default.firefox && mod.default.webkit && mod.default.chromium) {
        return mod.default;
    }
    return null;
}

async function importFromPath(targetPath) {
    const resolved = path.resolve(targetPath);
    if (!fs.existsSync(resolved)) {
        return null;
    }
    const stat = fs.statSync(resolved);
    if (stat.isDirectory()) {
        const esmEntry = path.join(resolved, "index.mjs");
        if (fs.existsSync(esmEntry)) {
            return unwrapPlaywright(await import(pathToFileURL(esmEntry).href));
        }
        const req = createRequire(import.meta.url);
        return unwrapPlaywright(req(resolved));
    }
    if (resolved.endsWith(".mjs")) {
        return unwrapPlaywright(await import(pathToFileURL(resolved).href));
    }
    try {
        const req = createRequire(import.meta.url);
        const loaded = unwrapPlaywright(req(resolved));
        if (loaded) {
            return loaded;
        }
    } catch {}
    return unwrapPlaywright(await import(pathToFileURL(resolved).href));
}

export async function loadPlaywright(explicitPath) {
    if (explicitPath) {
        try {
            return await importFromPath(explicitPath);
        } catch {
            return null;
        }
    }

    try {
        const direct = unwrapPlaywright(await import("playwright"));
        if (direct) {
            return direct;
        }
    } catch {}

    const nodePath = process.env.NODE_PATH;
    if (nodePath) {
        const searchDirs = nodePath.split(path.delimiter).filter(Boolean);
        const req = createRequire(import.meta.url);
        for (const dir of searchDirs) {
            const candidateDir = path.resolve(dir, "playwright");
            try {
                const loaded = await importFromPath(candidateDir);
                if (loaded) {
                    return loaded;
                }
            } catch {}
            try {
                const resolvedEntry = req.resolve("playwright", { paths: [path.resolve(dir)] });
                const loaded = unwrapPlaywright(req(resolvedEntry));
                if (loaded) {
                    return loaded;
                }
            } catch {}
        }
    }

    return null;
}

export function startCrossServer(rootDir) {
    const resolvedRoot = path.resolve(rootDir);
    return new Promise((resolve, reject) => {
        const server = http.createServer((req, res) => {
            const urlPath = (req.url || "/").split("?")[0];
            if (urlPath === HARNESS_PATH || urlPath === "/") {
                res.writeHead(200, { "Content-Type": MIME[".html"] });
                res.end(HARNESS_HTML);
                return;
            }
            const safeRel = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, "");
            const filePath = path.resolve(resolvedRoot, safeRel.replace(/^[/\\]+/, ""));
            const relToRoot = path.relative(resolvedRoot, filePath);
            if (relToRoot.startsWith("..") || path.isAbsolute(relToRoot) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
                res.writeHead(404);
                res.end("not found");
                return;
            }
            const ext = path.extname(filePath);
            res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
            fs.createReadStream(filePath).pipe(res);
        });
        server.on("error", reject);
        server.listen(0, "127.0.0.1", () => {
            const addr = server.address();
            resolve({ server, port: addr.port, baseUrl: `http://127.0.0.1:${addr.port}` });
        });
    });
}

export async function evaluateCrossBrowserSuite() {
    const { createTermiganViewer } = await import("/web/termigan.js");

    function waitFrames(count = 2) {
        return new Promise((resolve) => {
            let remaining = count;
            function step() {
                remaining -= 1;
                if (remaining <= 0) {
                    resolve();
                } else {
                    requestAnimationFrame(step);
                }
            }
            requestAnimationFrame(step);
        });
    }

    async function waitFor(predicate, maxFrames = 30) {
        for (let i = 0; i < maxFrames; i++) {
            if (predicate()) {
                return true;
            }
            await waitFrames(1);
        }
        return Boolean(predicate());
    }

    function mountHost(width, height) {
        const host = document.createElement("div");
        host.style.position = "relative";
        host.style.width = `${width}px`;
        host.style.height = `${height}px`;
        host.style.overflow = "hidden";
        host.style.boxSizing = "border-box";
        document.body.appendChild(host);
        return host;
    }

    function sampleCanvas(canvas, bgRgb = [15, 17, 23], tolerance = 2) {
        const ctx = canvas.getContext("2d");
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let nonBg = 0;
        let colored = 0;
        for (let i = 0; i < data.length; i += 4) {
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            if (
                Math.abs(r - bgRgb[0]) > tolerance ||
                Math.abs(g - bgRgb[1]) > tolerance ||
                Math.abs(b - bgRgb[2]) > tolerance
            ) {
                nonBg += 1;
            }
            const spread = Math.max(r, g, b) - Math.min(r, g, b);
            if (spread > 30) {
                colored += 1;
            }
        }
        return {
            width: canvas.width,
            height: canvas.height,
            nonBg,
            colored,
            topLeft: [data[0], data[1], data[2]],
        };
    }

    function dispatchPaste(textarea, text) {
        try {
            if (typeof ClipboardEvent === "function" && typeof DataTransfer === "function") {
                const dt = new DataTransfer();
                dt.setData("text/plain", text);
                const ev = new ClipboardEvent("paste", {
                    clipboardData: dt,
                    bubbles: true,
                    cancelable: true,
                });
                if (ev.clipboardData && ev.clipboardData.getData("text/plain") === text) {
                    textarea.dispatchEvent(ev);
                    return "native-clipboard-event";
                }
            }
        } catch {}
        const fallback = new Event("paste", { bubbles: true, cancelable: true });
        Object.defineProperty(fallback, "clipboardData", {
            value: {
                getData(type) {
                    return type === "text/plain" ? text : "";
                },
            },
        });
        textarea.dispatchEvent(fallback);
        return "synthetic-clipboard-fallback";
    }

    const mountAndPaint = await (async () => {
        const host = mountHost(640, 320);
        const viewer = await createTermiganViewer(host);
        try {
            viewer.write("\x1b[1;31mRED\x1b[0m \x1b[32mGREEN\x1b[0m \x1b[34;43mBLUE_ON_YELLOW\x1b[0m\r\n");
            await waitFrames(2);
            const canvas = viewer.element.querySelector("canvas");
            return {
                state: viewer.getState(),
                sample: sampleCanvas(canvas, [15, 17, 23], 2),
            };
        } finally {
            viewer.dispose();
            host.remove();
        }
    })();

    const mirrorMode = await (async () => {
        const host = mountHost(360, 220);
        const resizes = [];
        const viewer = await createTermiganViewer(host, { cols: 200, rows: 60 });
        try {
            viewer.onResize((cols, rows) => resizes.push([cols, rows]));
            viewer.write("MIRROR-200x60\r\n");
            await waitFrames(3);
            const el = viewer.element;
            const canvas = el.querySelector("canvas");
            const elRect = el.getBoundingClientRect();
            const cRect = canvas.getBoundingClientRect();
            return {
                state: viewer.getState(),
                elScrollWidth: el.scrollWidth,
                elClientWidth: el.clientWidth,
                elScrollHeight: el.scrollHeight,
                elClientHeight: el.clientHeight,
                hostScrollWidth: host.scrollWidth,
                hostClientWidth: host.clientWidth,
                hostScrollHeight: host.scrollHeight,
                hostClientHeight: host.clientHeight,
                elWidth: elRect.width,
                elHeight: elRect.height,
                canvasWidth: cRect.width,
                canvasHeight: cRect.height,
                resizes: resizes.slice(),
            };
        } finally {
            viewer.dispose();
            host.remove();
        }
    })();

    const fitMode = await (async () => {
        const host = mountHost(640, 320);
        const resizes = [];
        const viewer = await createTermiganViewer(host, { cols: 200, rows: 60 });
        try {
            viewer.onResize((cols, rows) => resizes.push([cols, rows]));
            await waitFrames(2);
            const resizesBefore = resizes.length;
            const proposed1 = viewer.proposeFitSize();
            viewer.setSizeMode("fit");
            await waitFrames(3);
            const fitState1 = viewer.getState();
            const resizesAfter1 = resizes.slice();

            host.style.width = "420px";
            host.style.height = "220px";
            await waitFor(() => resizes.length > resizesAfter1.length, 30);
            await waitFrames(2);
            const proposed2 = viewer.proposeFitSize();
            const fitState2 = viewer.getState();
            const resizesAfter2 = resizes.slice();

            return {
                resizesBefore,
                proposed1,
                fitState1,
                resizesAfter1,
                proposed2,
                fitState2,
                resizesAfter2,
            };
        } finally {
            viewer.dispose();
            host.remove();
        }
    })();

    const popoverExpansion = await (async () => {
        const host = mountHost(360, 220);
        const expandedEvents = [];
        const resizes = [];
        const viewer = await createTermiganViewer(host, { cols: 160, rows: 50 });
        try {
            viewer.onExpandedChange((expanded) => expandedEvents.push(expanded));
            viewer.onResize((cols, rows) => resizes.push([cols, rows]));
            let lines = "";
            for (let i = 0; i < 90; i++) {
                lines += `POPOVER-LINE-${i}\r\n`;
            }
            viewer.write(lines);
            await waitFrames(2);

            const origEl = viewer.element;
            const textarea = origEl.querySelector(".termigan-input");
            const supportsPopover = typeof origEl.showPopover === "function";
            const inlineRect = origEl.querySelector("canvas").getBoundingClientRect();
            const beforeState = viewer.getState();

            viewer.focus();
            await waitFrames(2);
            const focusedBefore = viewer.getState().focused;
            const activeBefore = document.activeElement === textarea;

            viewer.setExpanded(true);
            await waitFrames(2);
            const expandedState = viewer.getState();
            const expandedAttr = origEl.getAttribute("popover");
            const popoverOpenExpanded = supportsPopover ? origEl.matches(":popover-open") : null;
            const sameNodeExpanded = viewer.element === origEl;
            const expandedRect = origEl.querySelector("canvas").getBoundingClientRect();
            const focusedExpanded = viewer.getState().focused;
            const activeExpanded = document.activeElement === textarea;
            const expandedSample = sampleCanvas(origEl.querySelector("canvas"), [15, 17, 23], 2);

            viewer.setExpanded(false);
            await waitFrames(2);
            const collapsedState = viewer.getState();
            const collapsedHasAttr = origEl.hasAttribute("popover");
            const popoverOpenCollapsed = supportsPopover ? origEl.matches(":popover-open") : null;
            const sameNodeCollapsed = viewer.element === origEl;
            const collapsedRect = origEl.querySelector("canvas").getBoundingClientRect();
            const focusedCollapsed = viewer.getState().focused;
            const activeCollapsed = document.activeElement === textarea;
            const collapsedSample = sampleCanvas(origEl.querySelector("canvas"), [15, 17, 23], 2);

            return {
                supportsPopover,
                beforeState,
                inlineWidth: inlineRect.width,
                focusedBefore,
                activeBefore,
                expandedState,
                expandedAttr,
                popoverOpenExpanded,
                sameNodeExpanded,
                expandedWidth: expandedRect.width,
                focusedExpanded,
                activeExpanded,
                expandedNonBg: expandedSample.nonBg,
                collapsedState,
                collapsedHasAttr,
                popoverOpenCollapsed,
                sameNodeCollapsed,
                collapsedWidth: collapsedRect.width,
                focusedCollapsed,
                activeCollapsed,
                collapsedNonBg: collapsedSample.nonBg,
                expandedEvents: expandedEvents.slice(),
                resizes: resizes.slice(),
            };
        } finally {
            viewer.dispose();
            host.remove();
        }
    })();

    const wheelDeltaModeLine = await (async () => {
        const host = mountHost(640, 320);
        const inputs = [];
        const viewer = await createTermiganViewer(host, { cols: 80, rows: 24 });
        try {
            viewer.onInput((bytes) => inputs.push(Array.from(bytes)));
            let lines = "";
            for (let i = 0; i < 100; i++) {
                lines += `SCROLL-LINE-${i}\r\n`;
            }
            viewer.write(lines);
            await waitFrames(2);
            const beforeWheel = viewer.getState();

            viewer.element.dispatchEvent(new WheelEvent("wheel", {
                deltaY: -4,
                deltaMode: 1,
                bubbles: true,
                cancelable: true,
            }));
            await waitFrames(2);
            const afterWheelUp = viewer.getState();

            viewer.write("APPEND-1\r\nAPPEND-2\r\nAPPEND-3\r\n");
            await waitFrames(2);
            const afterAppend = viewer.getState();

            viewer.element.dispatchEvent(new WheelEvent("wheel", {
                deltaY: 2,
                deltaMode: 1,
                bubbles: true,
                cancelable: true,
            }));
            await waitFrames(2);
            const afterWheelDown = viewer.getState();

            viewer.scrollToBottom();
            await waitFrames(2);
            const afterBottom = viewer.getState();
            const normalInputsCount = inputs.length;

            viewer.write("\x1b[?1049hALT_SCREEN_VIEW");
            await waitFrames(2);
            inputs.length = 0;

            viewer.element.dispatchEvent(new WheelEvent("wheel", {
                deltaY: -2,
                deltaMode: 1,
                bubbles: true,
                cancelable: true,
            }));
            viewer.element.dispatchEvent(new WheelEvent("wheel", {
                deltaY: 1,
                deltaMode: 1,
                bubbles: true,
                cancelable: true,
            }));
            await waitFrames(2);

            return {
                beforeWheel,
                afterWheelUp,
                afterAppend,
                afterWheelDown,
                afterBottom,
                normalInputsCount,
                altState: viewer.getState(),
                altInputs: inputs.slice(),
            };
        } finally {
            viewer.dispose();
            host.remove();
        }
    })();

    const inputRouting = await (async () => {
        const host = mountHost(640, 320);
        const inputs = [];
        const hostKeys = [];
        const onWindowKeyDown = (ev) => {
            if (ev.ctrlKey && ev.key.toLowerCase() === "k") {
                hostKeys.push("Ctrl+K");
            }
        };
        window.addEventListener("keydown", onWindowKeyDown);
        const viewer = await createTermiganViewer(host, {
            cols: 80,
            rows: 24,
            shouldHandleKey: (ev) => (ev.ctrlKey && ev.key.toLowerCase() === "k" ? "host" : "terminal"),
        });
        try {
            viewer.onInput((bytes) => inputs.push(Array.from(bytes)));
            await waitFrames(2);
            const textarea = viewer.element.querySelector(".termigan-input");

            const unfocusedBefore = viewer.getState().focused;
            textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
            textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "c", ctrlKey: true, bubbles: true, cancelable: true }));
            textarea.value = "z";
            textarea.dispatchEvent(new Event("input", { bubbles: true }));
            const unfocusedInputs = inputs.slice();

            viewer.focus();
            await waitFrames(2);
            const focusedAfter = viewer.getState().focused;

            const hostEvent = new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true, cancelable: true });
            textarea.dispatchEvent(hostEvent);
            const hostDefaultPrevented = hostEvent.defaultPrevented;
            textarea.value = "k";
            textarea.dispatchEvent(new Event("input", { bubbles: true }));
            const afterHostInputs = inputs.slice();

            textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "c", ctrlKey: true, bubbles: true, cancelable: true }));
            textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
            const terminalKeyInputs = inputs.slice();

            inputs.length = 0;
            viewer.sendKey({ key: "ArrowUp" });
            viewer.write("\x1b[?1h");
            viewer.sendKey({ key: "ArrowUp" });
            viewer.write("\x1b[?1l");
            viewer.sendKey({ key: "ArrowUp" });
            const decckmInputs = inputs.slice();

            inputs.length = 0;
            viewer.write("\x1b[?2004h");
            const pasteMode = dispatchPaste(textarea, "before\x1b[201~after\nline2");
            const pasteInputs = inputs.slice();

            return {
                unfocusedBefore,
                unfocusedInputs,
                focusedAfter,
                hostKeys: hostKeys.slice(),
                hostDefaultPrevented,
                afterHostInputs,
                terminalKeyInputs,
                decckmInputs,
                pasteMode,
                pasteInputs,
            };
        } finally {
            window.removeEventListener("keydown", onWindowKeyDown);
            viewer.dispose();
            host.remove();
        }
    })();

    const customElement = await (async () => {
        const tagDefined = Boolean(customElements.get("termigan-viewer"));
        const el = document.createElement("termigan-viewer");
        el.setAttribute("cols", "90");
        el.setAttribute("rows", "28");
        el.setAttribute("font-size", "14");
        el.style.width = "480px";
        el.style.height = "240px";
        document.body.appendChild(el);
        try {
            const viewer = await el.ready();
            viewer.write("CUSTOM_ELEMENT_OK\r\n");
            await waitFrames(2);
            const state = viewer.getState();
            const rootBefore = el.querySelector(".termigan-root") === viewer.element;
            const canvasBefore = Boolean(el.querySelector("canvas"));
            const connectedBefore = viewer.element.isConnected;

            viewer.dispose();
            viewer.dispose();
            const connectedAfter = viewer.element.isConnected;
            const rootAfter = Boolean(el.querySelector(".termigan-root"));
            const canvasAfter = Boolean(el.querySelector("canvas"));

            const el2 = document.createElement("termigan-viewer");
            el2.style.width = "320px";
            el2.style.height = "160px";
            document.body.appendChild(el2);
            const viewer2 = await el2.ready();
            const root2 = viewer2.element;
            el2.remove();

            return {
                tagDefined,
                state,
                rootBefore,
                canvasBefore,
                connectedBefore,
                connectedAfter,
                rootAfter,
                canvasAfter,
                disconnectedRootConnected: root2.isConnected,
                disconnectedHasRoot: Boolean(el2.querySelector(".termigan-root")),
            };
        } finally {
            el.remove();
        }
    })();

    const themeFontAndBell = await (async () => {
        const host = mountHost(900, 500);
        let bells = 0;
        const viewer = await createTermiganViewer(host, { cols: 30, rows: 10, fontSize: 12 });
        try {
            viewer.onBell(() => {
                bells += 1;
            });
            viewer.write("THEME_FONT_BELL\r\n");
            await waitFrames(2);
            const canvas = viewer.element.querySelector("canvas");
            const beforeSample = sampleCanvas(canvas, [15, 17, 23], 2);
            const beforeFont = viewer.getState().fontSize;

            viewer.setTheme({ background: "#203040", foreground: "#f0e0d0" });
            await waitFrames(2);
            const afterThemeSample = sampleCanvas(canvas, [32, 48, 64], 2);
            const rootBg = getComputedStyle(viewer.element).backgroundColor;

            viewer.setFontSize(20);
            await waitFrames(2);
            const afterFont = viewer.getState().fontSize;
            const afterFontWidth = canvas.width;
            const afterFontHeight = canvas.height;

            viewer.write("\x07");
            await waitFrames(2);
            const bellsAfterFirst = bells;

            viewer.write("quiet");
            await waitFrames(2);
            const bellsAfterSilent = bells;

            viewer.write("\x07");
            await waitFrames(2);
            const bellsAfterSecond = bells;

            return {
                beforeSample,
                beforeFont,
                afterThemeSample,
                rootBg,
                afterFont,
                afterFontWidth,
                afterFontHeight,
                bellsAfterFirst,
                bellsAfterSilent,
                bellsAfterSecond,
            };
        } finally {
            viewer.dispose();
            host.remove();
        }
    })();

    return {
        userAgent: navigator.userAgent,
        mountAndPaint,
        mirrorMode,
        fitMode,
        popoverExpansion,
        wheelDeltaModeLine,
        inputRouting,
        customElement,
        themeFontAndBell,
    };
}

function assertRgbNear(actual, expected, tolerance, label) {
    assert.equal(actual.length, 3, `${label}: expected RGB triple`);
    for (let i = 0; i < 3; i++) {
        assert.ok(
            Math.abs(actual[i] - expected[i]) <= tolerance,
            `${label}: channel ${i} expected ${expected[i]} +/- ${tolerance}, got ${actual[i]} (${actual.join(",")})`,
        );
    }
}

export function assertCrossBrowserResults(results) {
    const decoder = new TextDecoder();

    const { mountAndPaint } = results;
    assert.equal(mountAndPaint.state.cols, 80);
    assert.equal(mountAndPaint.state.rows, 24);
    assert.ok(mountAndPaint.sample.width > 0 && mountAndPaint.sample.height > 0, "canvas must have positive dimensions");
    assert.ok(mountAndPaint.sample.nonBg > 100, `expected non-background pixels > 100, got ${mountAndPaint.sample.nonBg}`);
    assert.ok(mountAndPaint.sample.colored > 50, `expected ANSI colored pixels > 50, got ${mountAndPaint.sample.colored}`);

    const { mirrorMode } = results;
    assert.equal(mirrorMode.state.cols, 200);
    assert.equal(mirrorMode.state.rows, 60);
    assert.equal(mirrorMode.state.sizeMode, "mirror");
    assert.ok(
        mirrorMode.elScrollWidth <= mirrorMode.elClientWidth,
        `mirror element horizontal overflow: ${mirrorMode.elScrollWidth} > ${mirrorMode.elClientWidth}`,
    );
    assert.ok(
        mirrorMode.elScrollHeight <= mirrorMode.elClientHeight,
        `mirror element vertical overflow: ${mirrorMode.elScrollHeight} > ${mirrorMode.elClientHeight}`,
    );
    assert.ok(
        mirrorMode.hostScrollWidth <= mirrorMode.hostClientWidth,
        `mirror host horizontal overflow: ${mirrorMode.hostScrollWidth} > ${mirrorMode.hostClientWidth}`,
    );
    assert.ok(
        mirrorMode.hostScrollHeight <= mirrorMode.hostClientHeight,
        `mirror host vertical overflow: ${mirrorMode.hostScrollHeight} > ${mirrorMode.hostClientHeight}`,
    );
    assert.ok(mirrorMode.canvasWidth > 0 && mirrorMode.canvasHeight > 0);
    assert.ok(mirrorMode.canvasWidth <= mirrorMode.elWidth + 1, `canvas width ${mirrorMode.canvasWidth} > ${mirrorMode.elWidth}`);
    assert.ok(mirrorMode.canvasHeight <= mirrorMode.elHeight + 1, `canvas height ${mirrorMode.canvasHeight} > ${mirrorMode.elHeight}`);
    assert.equal(mirrorMode.resizes.length, 0, "mirror mode must emit zero onResize events");

    const { fitMode } = results;
    assert.equal(fitMode.resizesBefore, 0);
    assert.equal(fitMode.fitState1.sizeMode, "fit");
    assert.equal(fitMode.fitState1.cols, fitMode.proposed1.cols);
    assert.equal(fitMode.fitState1.rows, fitMode.proposed1.rows);
    assert.ok(fitMode.proposed1.cols < 200 && fitMode.proposed1.rows < 60, "fit mode should shrink 200x60 grid to fit 640x320");
    assert.ok(fitMode.resizesAfter1.length >= 1, "fit mode must emit onResize");
    assert.deepEqual(fitMode.resizesAfter1[0], [fitMode.proposed1.cols, fitMode.proposed1.rows]);
    assert.equal(fitMode.fitState2.cols, fitMode.proposed2.cols);
    assert.equal(fitMode.fitState2.rows, fitMode.proposed2.rows);
    assert.ok(fitMode.fitState2.cols < fitMode.fitState1.cols && fitMode.fitState2.rows < fitMode.fitState1.rows);
    assert.deepEqual(
        fitMode.resizesAfter2[fitMode.resizesAfter2.length - 1],
        [fitMode.proposed2.cols, fitMode.proposed2.rows],
    );

    const { popoverExpansion } = results;
    assert.ok(popoverExpansion.beforeState.scrollbackLen >= 40);
    assert.equal(popoverExpansion.focusedBefore, true, "viewer should be focused before expansion");
    assert.equal(popoverExpansion.activeBefore, true, "textarea should be activeElement before expansion");
    assert.equal(popoverExpansion.sameNodeExpanded, true);
    assert.equal(popoverExpansion.sameNodeCollapsed, true);
    assert.equal(popoverExpansion.expandedState.expanded, true);
    assert.equal(popoverExpansion.collapsedState.expanded, false);
    assert.equal(popoverExpansion.expandedAttr, "manual");
    assert.equal(popoverExpansion.collapsedHasAttr, false);
    if (popoverExpansion.supportsPopover) {
        assert.equal(popoverExpansion.popoverOpenExpanded, true, "expanded element should match :popover-open");
        assert.equal(popoverExpansion.popoverOpenCollapsed, false, "collapsed element should not match :popover-open");
    }
    assert.ok(
        popoverExpansion.expandedWidth > popoverExpansion.inlineWidth * 1.5,
        `expected expanded width ${popoverExpansion.expandedWidth} > ${popoverExpansion.inlineWidth * 1.5}`,
    );
    assert.ok(popoverExpansion.collapsedWidth <= 361, `expected collapsed width <= 361, got ${popoverExpansion.collapsedWidth}`);
    assert.equal(popoverExpansion.expandedState.scrollbackLen, popoverExpansion.beforeState.scrollbackLen);
    assert.equal(popoverExpansion.collapsedState.scrollbackLen, popoverExpansion.beforeState.scrollbackLen);
    assert.ok(popoverExpansion.expandedNonBg > 100);
    assert.ok(popoverExpansion.collapsedNonBg > 100);
    assert.equal(popoverExpansion.focusedExpanded, true, "focus must be preserved on setExpanded(true)");
    assert.equal(popoverExpansion.activeExpanded, true, "textarea must remain activeElement when expanded");
    assert.equal(popoverExpansion.focusedCollapsed, true, "focus must be preserved on setExpanded(false)");
    assert.equal(popoverExpansion.activeCollapsed, true, "textarea must remain activeElement after collapse");
    assert.deepEqual(popoverExpansion.expandedEvents, [true, false]);
    assert.equal(popoverExpansion.resizes.length, 0, "mirror popover expansion must emit zero onResize events");

    const { wheelDeltaModeLine } = results;
    assert.ok(wheelDeltaModeLine.beforeWheel.scrollbackLen >= 70);
    assert.equal(wheelDeltaModeLine.beforeWheel.scrollOffset, 0);
    assert.equal(wheelDeltaModeLine.afterWheelUp.scrollOffset, 4, "deltaMode=1 wheel up by -4 should scroll 4 lines");
    const addedLines = wheelDeltaModeLine.afterAppend.scrollbackLen - wheelDeltaModeLine.afterWheelUp.scrollbackLen;
    assert.equal(addedLines, 3);
    assert.equal(
        wheelDeltaModeLine.afterAppend.scrollOffset,
        wheelDeltaModeLine.afterWheelUp.scrollOffset + addedLines,
        "scrolled-up scrollOffset must stay pinned as new lines arrive",
    );
    assert.equal(wheelDeltaModeLine.afterWheelDown.scrollOffset, wheelDeltaModeLine.afterAppend.scrollOffset - 2);
    assert.equal(wheelDeltaModeLine.afterBottom.scrollOffset, 0);
    assert.equal(wheelDeltaModeLine.normalInputsCount, 0);
    assert.equal(wheelDeltaModeLine.altState.altScreen, true);
    assert.equal(wheelDeltaModeLine.altState.scrollOffset, 0);
    assert.deepEqual(wheelDeltaModeLine.altInputs, [
        [27, 91, 65, 27, 91, 65],
        [27, 91, 66],
    ]);

    const { inputRouting } = results;
    assert.equal(inputRouting.unfocusedBefore, false);
    assert.equal(inputRouting.unfocusedInputs.length, 0, "unfocused viewer must ignore keys and input");
    assert.equal(inputRouting.focusedAfter, true);
    assert.deepEqual(inputRouting.hostKeys, ["Ctrl+K"]);
    assert.equal(inputRouting.hostDefaultPrevented, false);
    assert.equal(inputRouting.afterHostInputs.length, 0, "host-intercepted key must not emit terminal input");
    assert.deepEqual(inputRouting.terminalKeyInputs, [[3], [13]]);
    assert.deepEqual(inputRouting.decckmInputs, [
        [27, 91, 65],
        [27, 79, 65],
        [27, 91, 65],
    ]);
    assert.equal(inputRouting.pasteInputs.length, 1);
    const decodedPaste = decoder.decode(new Uint8Array(inputRouting.pasteInputs[0]));
    assert.equal(decodedPaste, "\x1b[200~before[201~after\rline2\x1b[201~");
    const innerPaste = decodedPaste.slice(6, -6);
    assert.equal(innerPaste.includes("\x1b[201~"), false);
    assert.equal(innerPaste.includes("\x1b"), false);

    const { customElement } = results;
    assert.equal(customElement.tagDefined, true);
    assert.equal(customElement.state.cols, 90);
    assert.equal(customElement.state.rows, 28);
    assert.equal(customElement.rootBefore, true);
    assert.equal(customElement.canvasBefore, true);
    assert.equal(customElement.connectedBefore, true);
    assert.equal(customElement.connectedAfter, false);
    assert.equal(customElement.rootAfter, false);
    assert.equal(customElement.canvasAfter, false);
    assert.equal(customElement.disconnectedRootConnected, false);
    assert.equal(customElement.disconnectedHasRoot, false);

    const { themeFontAndBell } = results;
    assertRgbNear(themeFontAndBell.beforeSample.topLeft, [15, 17, 23], 2, "default theme background");
    assertRgbNear(themeFontAndBell.afterThemeSample.topLeft, [32, 48, 64], 2, "updated theme background");
    assert.ok(themeFontAndBell.afterThemeSample.nonBg > 50, "expected rendered glyphs after setTheme");
    assert.equal(themeFontAndBell.rootBg, "rgb(32, 48, 64)");
    assert.equal(themeFontAndBell.beforeFont, 12);
    assert.equal(themeFontAndBell.afterFont, 20);
    assert.ok(themeFontAndBell.afterFontWidth > themeFontAndBell.beforeSample.width);
    assert.ok(themeFontAndBell.afterFontHeight > themeFontAndBell.beforeSample.height);
    assert.equal(themeFontAndBell.bellsAfterFirst, 1);
    assert.equal(themeFontAndBell.bellsAfterSilent, 1);
    assert.equal(themeFontAndBell.bellsAfterSecond, 2);
}

async function run() {
    const { browser: browserName, requirePlaywright, playwrightPath } = parseArgs(process.argv.slice(2));
    const playwright = await loadPlaywright(playwrightPath);

    if (!playwright) {
        const detail = playwrightPath ? `at "${playwrightPath}"` : "in node resolution or NODE_PATH";
        if (requirePlaywright) {
            throw new Error(`playwright not found ${detail}`);
        }
        console.log(`Skipping cross-browser (${browserName}) suite: playwright not found ${detail}`);
        return;
    }

    const wasmPath = path.resolve(process.cwd(), "dist", "termigan.wasm");
    if (!fs.existsSync(wasmPath)) {
        throw new Error(`Missing ${wasmPath}; run make build first`);
    }

    const browserType = playwright[browserName];
    let browser = null;
    try {
        browser = await browserType.launch({ headless: true });
    } catch (err) {
        const msg = err && err.message ? err.message : String(err);
        if (!requirePlaywright && /Executable doesn't exist/i.test(msg)) {
            console.log(`Skipping cross-browser (${browserName}) suite: browser executable not installed`);
            return;
        }
        throw err;
    }

    const { server, baseUrl } = await startCrossServer(process.cwd());
    const pageErrors = [];
    const consoleErrors = [];

    try {
        const context = await browser.newContext({
            viewport: { width: 1280, height: 800 },
            deviceScaleFactor: 2,
        });
        const page = await context.newPage();
        page.setDefaultTimeout(15000);
        page.on("pageerror", (err) => pageErrors.push(err.message || String(err)));
        page.on("console", (msg) => {
            if (msg.type() === "error") {
                consoleErrors.push(msg.text());
            }
        });

        await page.goto(`${baseUrl}${HARNESS_PATH}`, { waitUntil: "load" });
        await page.bringToFront();
        await page.mouse.click(1, 1);
        const results = await page.evaluate(evaluateCrossBrowserSuite);

        assertCrossBrowserResults(results);
        assert.equal(pageErrors.length, 0, `page errors: ${pageErrors.join("; ")}`);
        assert.equal(consoleErrors.length, 0, `console errors: ${consoleErrors.join("; ")}`);

        console.log(`Cross-browser (${browserName}) verification passed:`, {
            canvasPx: `${results.mountAndPaint.sample.width}x${results.mountAndPaint.sample.height}`,
            paintedPixels: results.mountAndPaint.sample.nonBg,
            coloredPixels: results.mountAndPaint.sample.colored,
            mirrorCanvas: `${Math.round(results.mirrorMode.canvasWidth)}x${Math.round(results.mirrorMode.canvasHeight)}`,
            fitGrid: `${results.fitMode.fitState1.cols}x${results.fitMode.fitState1.rows}->${results.fitMode.fitState2.cols}x${results.fitMode.fitState2.rows}`,
            popoverNative: results.popoverExpansion.supportsPopover,
            pasteMode: results.inputRouting.pasteMode,
            bells: results.themeFontAndBell.bellsAfterSecond,
        });
    } finally {
        await browser.close();
        server.close();
        if (typeof server.closeAllConnections === "function") {
            server.closeAllConnections();
        }
    }
}

const isEntrypoint = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isEntrypoint) {
    run().catch((err) => {
        console.error(err);
        process.exit(1);
    });
}
