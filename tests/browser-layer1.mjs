import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";

const MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".wasm": "application/wasm",
    ".json": "application/json",
};

export function startStaticServer(rootDir) {
    const resolvedRoot = path.resolve(rootDir);
    return new Promise((resolve, reject) => {
        const server = http.createServer((req, res) => {
            const urlPath = (req.url || "/").split("?")[0];
            const safeRel = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, "");
            const filePath = path.resolve(resolvedRoot, safeRel === "/" ? "web/echo.html" : safeRel.replace(/^[/\\]+/, ""));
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

export class CdpClient {
    constructor(ws) {
        this._ws = ws;
        this._nextId = 1;
        this._pending = new Map();
        this._events = new Map();
        ws.addEventListener("message", (ev) => {
            const msg = JSON.parse(String(ev.data));
            if (msg.id !== undefined) {
                const entry = this._pending.get(msg.id);
                if (entry) {
                    this._pending.delete(msg.id);
                    if (msg.error) {
                        entry.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
                    } else {
                        entry.resolve(msg.result);
                    }
                }
            } else if (msg.method) {
                const list = this._events.get(msg.method);
                if (list) {
                    for (const fn of list) {
                        fn(msg.params);
                    }
                }
            }
        });
    }

    static async connect(wsUrl) {
        const ws = new WebSocket(wsUrl);
        await new Promise((resolve, reject) => {
            ws.addEventListener("open", resolve, { once: true });
            ws.addEventListener("error", reject, { once: true });
        });
        return new CdpClient(ws);
    }

    on(method, fn) {
        if (!this._events.has(method)) {
            this._events.set(method, []);
        }
        this._events.get(method).push(fn);
    }

    send(method, params = {}) {
        const id = this._nextId++;
        return new Promise((resolve, reject) => {
            this._pending.set(id, { resolve, reject });
            this._ws.send(JSON.stringify({ id, method, params }));
        });
    }

    async eval(expression) {
        const res = await this.send("Runtime.evaluate", {
            expression,
            awaitPromise: true,
            returnByValue: true,
        });
        if (res.exceptionDetails) {
            throw new Error(`Page eval exception: ${JSON.stringify(res.exceptionDetails)}`);
        }
        return res.result.value;
    }

    close() {
        this._ws.close();
    }
}

function resolveChromiumBin() {
    const candidates = [
        process.env.CHROMIUM_BIN,
        "/usr/bin/google-chrome",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
    ].filter(Boolean);
    for (const bin of candidates) {
        if (fs.existsSync(bin)) {
            return bin;
        }
    }
    throw new Error("No Chromium binary found; set CHROMIUM_BIN");
}

export async function launchChromium(url, { width = 1000, height = 700 } = {}) {
    const tmpProfile = fs.mkdtempSync("/tmp/termigan-chrome-");
    const proc = spawn(resolveChromiumBin(), [
        "--headless=new",
        "--no-sandbox",
        "--disable-gpu",
        "--disable-dev-shm-usage",
        "--no-first-run",
        "--no-default-browser-check",
        "--password-store=basic",
        "--disable-background-networking",
        "--disable-sync",
        "--mute-audio",
        "--remote-debugging-port=0",
        `--user-data-dir=${tmpProfile}`,
        `--window-size=${width},${height}`,
        "about:blank",
    ], { stdio: ["ignore", "pipe", "pipe"] });

    let stderrBuf = "";
    const wsUrl = await new Promise((resolve, reject) => {
        let settled = false;
        const finish = (err, value) => {
            if (settled) {
                return;
            }
            settled = true;
            clearTimeout(timer);
            clearInterval(portPoller);
            if (err) {
                proc.kill("SIGKILL");
                reject(err);
            } else {
                resolve(value);
            }
        };
        const timer = setTimeout(() => {
            finish(new Error(`Chromium CDP timeout. stderr:\n${stderrBuf}`));
        }, 30000);
        const portFile = path.join(tmpProfile, "DevToolsActivePort");
        const portPoller = setInterval(() => {
            if (!fs.existsSync(portFile)) {
                return;
            }
            const lines = fs.readFileSync(portFile, "utf8").trim().split(/\r?\n/);
            if (lines.length >= 2 && lines[0] && lines[1]) {
                finish(null, `ws://127.0.0.1:${lines[0].trim()}${lines[1].trim()}`);
            }
        }, 100);
        proc.stderr.on("data", (chunk) => {
            stderrBuf += chunk.toString();
            const m = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
            if (m) {
                finish(null, m[1]);
            }
        });
        proc.on("exit", (code) => {
            finish(new Error(`Chromium exited early with code ${code}: ${stderrBuf}`));
        });
    });

    const httpBase = wsUrl.replace(/^ws:/, "http:").replace(/\/devtools\/.*$/, "");
    let pageTarget = null;
    for (let i = 0; i < 40; i++) {
        const resp = await fetch(`${httpBase}/json/list`);
        const targets = await resp.json();
        pageTarget = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
        if (pageTarget) {
            break;
        }
        await new Promise((r) => setTimeout(r, 100));
    }
    if (!pageTarget) {
        proc.kill("SIGKILL");
        throw new Error("No Chromium page target found");
    }

    const cdp = await CdpClient.connect(pageTarget.webSocketDebuggerUrl);
    await cdp.send("Runtime.enable");
    await cdp.send("Page.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
        width,
        height,
        deviceScaleFactor: 2,
        mobile: false,
    });

    const loaded = new Promise((resolve) => cdp.on("Page.loadEventFired", resolve));
    await cdp.send("Page.navigate", { url });
    await loaded;

    return {
        cdp,
        async close() {
            cdp.close();
            proc.kill("SIGTERM");
            await new Promise((r) => setTimeout(r, 150));
            fs.rmSync(tmpProfile, { recursive: true, force: true });
        },
    };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const rootDir = process.cwd();
    const { server, baseUrl } = await startStaticServer(rootDir);
    const session = await launchChromium(`${baseUrl}/web/echo.html`);
    const errors = [];
    session.cdp.on("Runtime.exceptionThrown", (p) => errors.push(JSON.stringify(p)));

    try {
        const ready = await session.cdp.eval(`
            (async () => {
                for (let i = 0; i < 100; i++) {
                    if (window.__termiganViewer) return true;
                    await new Promise((r) => setTimeout(r, 50));
                }
                return false;
            })()
        `);
        assert.equal(ready, true, "viewer did not initialize in Chromium");

        const beforeHash = await session.cdp.eval(`
            (async () => {
                await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                const c = document.querySelector("canvas");
                const ctx = c.getContext("2d");
                const data = ctx.getImageData(0, 0, c.width, c.height).data;
                let nonBg = 0;
                let sum = 0;
                for (let i = 0; i < data.length; i += 4) {
                    if (data[i] !== 15 || data[i+1] !== 17 || data[i+2] !== 23) nonBg++;
                    sum = (sum + data[i] + data[i+1] * 3 + data[i+2] * 7) >>> 0;
                }
                return { width: c.width, height: c.height, nonBg, sum };
            })()
        `);
        assert.ok(beforeHash.width > 0 && beforeHash.height > 0);
        assert.ok(beforeHash.nonBg > 100, `expected painted pixels on canvas, got ${beforeHash.nonBg}`);

        await session.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "a", text: "a" });
        await session.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "a" });
        await session.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "b", text: "b" });
        await session.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "b" });
        await session.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", windowsVirtualKeyCode: 13 });
        await session.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", windowsVirtualKeyCode: 13 });
        await session.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "c", modifiers: 2 });
        await session.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "c", modifiers: 2 });

        const after = await session.cdp.eval(`
            (async () => {
                await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                const c = document.querySelector("canvas");
                const ctx = c.getContext("2d");
                const data = ctx.getImageData(0, 0, c.width, c.height).data;
                let sum = 0;
                for (let i = 0; i < data.length; i += 4) {
                    sum = (sum + data[i] + data[i+1] * 3 + data[i+2] * 7) >>> 0;
                }
                return { sum, log: window.__termiganEchoLog };
            })()
        `);

        assert.deepEqual(after.log, [[97], [98], [13], [3]]);
        assert.notEqual(after.sum, beforeHash.sum, "canvas pixels did not change after typing");
        assert.equal(errors.length, 0, `page exceptions: ${errors.join("; ")}`);

        console.log("Layer 1 Chromium verification passed:", {
            canvasPx: `${beforeHash.width}x${beforeHash.height}`,
            paintedPixels: beforeHash.nonBg,
            echoLog: after.log,
        });
    } finally {
        await session.close();
        server.close();
    }
}
