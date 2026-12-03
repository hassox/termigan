import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { launchChromium } from "./browser-layer1.mjs";

const artifactDir = process.env.TERMIGAN_SCREENSHOT_DIR || path.join(os.tmpdir(), "termigan-screenshots");
fs.mkdirSync(artifactDir, { recursive: true });

const vimTestFile = "/tmp/termigan_vim_verify.txt";
try {
    fs.unlinkSync(vimTestFile);
} catch {}

function startPtyServer() {
    return new Promise((resolve, reject) => {
        const proc = spawn("python3", ["host/pty-server.py", "--port", "0", "--root", "."], {
            stdio: ["ignore", "pipe", "pipe"],
        });
        let out = "";
        let err = "";
        const timer = setTimeout(() => reject(new Error(`PTY server start timeout. err=${err}`)), 10000);
        proc.stdout.on("data", (chunk) => {
            out += chunk.toString();
            const m = out.match(/LISTENING\s+127\.0\.0\.1:(\d+)/);
            if (m) {
                clearTimeout(timer);
                resolve({ proc, port: Number(m[1]) });
            }
        });
        proc.stderr.on("data", (chunk) => {
            err += chunk.toString();
        });
        proc.on("exit", (code) => {
            clearTimeout(timer);
            reject(new Error(`PTY server exited early (${code}): ${err}`));
        });
    });
}

async function typeString(cdp, str) {
    for (const ch of str) {
        if (ch === "\n") {
            await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", windowsVirtualKeyCode: 13 });
            await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", windowsVirtualKeyCode: 13 });
        } else if (ch === " ") {
            await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: " ", text: " ", windowsVirtualKeyCode: 32 });
            await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: " ", windowsVirtualKeyCode: 32 });
        } else {
            await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: ch, text: ch });
            await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: ch });
        }
    }
}

async function waitForPaneText(cdp, paneIndex, needle, timeoutMs = 8000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        const text = await cdp.eval(`
            (() => {
                const p = window.__hostPanes[${paneIndex}];
                const st = p.viewer.getState();
                const startRow = st.altScreen ? 0 : st.scrollbackLen;
                const el = p.viewer.element;
                const canvas = el.querySelector("canvas");
                const rect = canvas.getBoundingClientRect();
                canvas.dispatchEvent(new MouseEvent("mousedown", { button: 0, clientX: rect.left + 2, clientY: rect.top + 2, bubbles: true, cancelable: true }));
                window.dispatchEvent(new MouseEvent("mousemove", { clientX: rect.right - 2, clientY: rect.bottom - 2, bubbles: true }));
                window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
                const txt = p.viewer.getSelectedText();
                canvas.dispatchEvent(new MouseEvent("mousedown", { button: 0, clientX: rect.left + 2, clientY: rect.top + 2, bubbles: true, cancelable: true }));
                window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
                return txt;
            })()
        `);
        if (text.includes(needle)) {
            return text;
        }
        await new Promise((r) => setTimeout(r, 120));
    }
    throw new Error(`Timed out waiting for ${JSON.stringify(needle)} in pane ${paneIndex}`);
}

const serverInfo = await startPtyServer();
const session = await launchChromium(`http://127.0.0.1:${serverInfo.port}/host/index.html`, { width: 1280, height: 760 });
const errors = [];
session.cdp.on("Runtime.exceptionThrown", (p) => errors.push(JSON.stringify(p)));

try {
    const ready = await session.cdp.eval(`
        (async () => {
            for (let i = 0; i < 120; i++) {
                if (window.__hostPanes && window.__hostPanes.length === 2) {
                    await new Promise((r) => setTimeout(r, 250));
                    return true;
                }
                await new Promise((r) => setTimeout(r, 50));
            }
            return false;
        })()
    `);
    assert.equal(ready, true, "host panes did not initialize");

    await session.cdp.eval(`window.__hostPanes[0].viewer.focus()`);
    await typeString(session.cdp, "echo HELLO_TERMIGAN_PTY\n");
    await waitForPaneText(session.cdp, 0, "HELLO_TERMIGAN_PTY");

    await typeString(session.cdp, "sleep 30\n");
    await new Promise((r) => setTimeout(r, 250));
    await session.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "c", modifiers: 2 });
    await session.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "c", modifiers: 2 });
    await new Promise((r) => setTimeout(r, 200));
    await typeString(session.cdp, "echo AFTER_SIGINT_OK\n");
    await waitForPaneText(session.cdp, 0, "AFTER_SIGINT_OK");

    await typeString(session.cdp, "echo keep erase_me");
    await session.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "`", modifiers: 2 });
    await session.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "`", modifiers: 2 });
    await session.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "w" });
    await session.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "w" });
    await typeString(session.cdp, "WORD_OK\n");
    const afterLeader = await waitForPaneText(session.cdp, 0, "keep WORD_OK");
    assert.ok(!afterLeader.includes("keep erase_meWORD_OK"), "leader Ctrl+W should erase previous word");

    await typeString(session.cdp, `vim -u NONE -n ${vimTestFile}\n`);
    let inAlt = false;
    for (let i = 0; i < 50; i++) {
        const st = await session.cdp.eval(`window.__hostPanes[0].viewer.getState()`);
        if (st.altScreen) {
            inAlt = true;
            break;
        }
        await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(inAlt, true, "vim should enter alternate screen");

    await typeString(session.cdp, "ihello from roc wasm vim");
    await new Promise((r) => setTimeout(r, 150));
    const vimShot = await session.cdp.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(artifactDir, "termigan-vim.png"), Buffer.from(vimShot.data, "base64"));
    await session.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", windowsVirtualKeyCode: 27 });
    await session.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", windowsVirtualKeyCode: 27 });
    await new Promise((r) => setTimeout(r, 150));
    await typeString(session.cdp, ":wq\n");

    let exitedAlt = false;
    for (let i = 0; i < 50; i++) {
        const st = await session.cdp.eval(`window.__hostPanes[0].viewer.getState()`);
        if (!st.altScreen) {
            exitedAlt = true;
            break;
        }
        await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(exitedAlt, true, "vim should exit alternate screen on :wq");
    assert.equal(fs.readFileSync(vimTestFile, "utf8"), "hello from roc wasm vim\n");

    await session.cdp.eval(`window.__hostPanes[0].viewer.setExpanded(true)`);
    await new Promise((r) => setTimeout(r, 200));
    const overlayCheck = await session.cdp.eval(`
        (() => {
            const bar = document.getElementById("overlay-controls");
            const restore = document.getElementById("overlay-restore");
            const rect = restore.getBoundingClientRect();
            const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
            return {
                open: bar.matches(":popover-open"),
                restoreHit: hit === restore,
                x: rect.left + rect.width / 2,
                y: rect.top + rect.height / 2,
            };
        })()
    `);
    assert.equal(overlayCheck.open, true, "overlay control bar must open when expanded");
    assert.equal(overlayCheck.restoreHit, true, "Restore button must stack above expanded terminal");

    await session.cdp.send("Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x: overlayCheck.x,
        y: overlayCheck.y,
    });
    await new Promise((r) => setTimeout(r, 180));
    const expandedShot = await session.cdp.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(artifactDir, "termigan-expanded.png"), Buffer.from(expandedShot.data, "base64"));

    await session.cdp.send("Input.dispatchMouseEvent", {
        type: "mousePressed",
        button: "left",
        clickCount: 1,
        x: overlayCheck.x,
        y: overlayCheck.y,
    });
    await session.cdp.send("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        button: "left",
        clickCount: 1,
        x: overlayCheck.x,
        y: overlayCheck.y,
    });
    await new Promise((r) => setTimeout(r, 200));
    const afterRestore = await session.cdp.eval(`({
        expanded: window.__hostPanes[0].viewer.getState().expanded,
        barOpen: document.getElementById("overlay-controls").matches(":popover-open"),
    })`);
    assert.equal(afterRestore.expanded, false, "clicking Restore button must collapse expanded overlay");
    assert.equal(afterRestore.barOpen, false, "overlay control bar must close after Restore");

    await typeString(session.cdp, "echo EXPAND_NO_RECONNECT_OK\n");
    await waitForPaneText(session.cdp, 0, "EXPAND_NO_RECONNECT_OK");

    await session.cdp.eval(`
        window.__hostPanes[1].viewer.setSizeMode("fit");
        window.__hostPanes[1].viewer.focus();
    `);
    await new Promise((r) => setTimeout(r, 250));
    const p2FitCols = await session.cdp.eval(`window.__hostPanes[1].viewer.getState().cols`);
    await typeString(session.cdp, "echo PANE2_COLS=$(tput cols)\n");
    await waitForPaneText(session.cdp, 1, `PANE2_COLS=${p2FitCols}`);

    const splitShot = await session.cdp.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(artifactDir, "termigan-split.png"), Buffer.from(splitShot.data, "base64"));

    await session.cdp.eval(`document.getElementById("btn-new-tab").click()`);
    await new Promise((r) => setTimeout(r, 350));
    let tabCount = await session.cdp.eval(`window.__hostTabs.length`);
    assert.equal(tabCount, 2, "clicking + should create a second tab");

    await typeString(session.cdp, "echo TAB2_TOP_OK\n");
    await waitForPaneText(session.cdp, 0, "TAB2_TOP_OK");

    await session.cdp.eval(`document.getElementById("btn-split-down").click()`);
    await new Promise((r) => setTimeout(r, 350));
    const tab2PaneCount = await session.cdp.eval(`window.__hostPanes.length`);
    assert.equal(tab2PaneCount, 2, "Split Down should create a second stacked pane in Tab 2");

    await typeString(session.cdp, "echo TAB2_BOTTOM_OK\n");
    await waitForPaneText(session.cdp, 1, "TAB2_BOTTOM_OK");

    const tab2SplitShot = await session.cdp.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(artifactDir, "termigan-tab2-split.png"), Buffer.from(tab2SplitShot.data, "base64"));

    await session.cdp.eval(`document.getElementById("btn-nav-back").click()`);
    await new Promise((r) => setTimeout(r, 200));
    const backTabId = await session.cdp.eval(`window.__hostApi.getActiveTab().id`);
    assert.equal(backTabId, 1, "back nav button should return to Tab 1");

    const tab1Preserved = await waitForPaneText(session.cdp, 0, "EXPAND_NO_RECONNECT_OK");
    assert.ok(tab1Preserved.includes("EXPAND_NO_RECONNECT_OK"), "Tab 1 live session must survive tab switching");

    await session.cdp.eval(`document.getElementById("btn-nav-fwd").click()`);
    await new Promise((r) => setTimeout(r, 200));
    const fwdTabId = await session.cdp.eval(`window.__hostApi.getActiveTab().id`);
    assert.equal(fwdTabId, 2, "forward nav button should return to Tab 2");

    await session.cdp.eval(`window.__hostPanes[1].closeBtn.click()`);
    await new Promise((r) => setTimeout(r, 150));
    const afterClosePane = await session.cdp.eval(`window.__hostPanes.length`);
    assert.equal(afterClosePane, 1, "closing bottom split pane should leave top pane alive");

    async function sendLeader(key, code, modifiers = 0) {
        await session.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "`", code: "Backquote", modifiers: 2 });
        await session.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "`", code: "Backquote", modifiers: 2 });
        await session.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key, code, modifiers });
        await session.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, modifiers });
    }

    await sendLeader("1", "Digit1");
    await new Promise((r) => setTimeout(r, 150));
    const leader1TabId = await session.cdp.eval(`window.__hostApi.getActiveTab().id`);
    assert.equal(leader1TabId, 1, "Ctrl+` then 1 should switch back to Tab 1");

    await session.cdp.eval(`window.__hostPanes[0].viewer.focus()`);
    await sendLeader("l", "KeyL");
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(await session.cdp.eval(`window.__hostApi.getActivePane().label`), "PTY 2", "Ctrl+` then l should focus right pane");

    await sendLeader("h", "KeyH");
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(await session.cdp.eval(`window.__hostApi.getActivePane().label`), "PTY 1", "Ctrl+` then h should focus left pane");

    await sendLeader(";", "Semicolon");
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(await session.cdp.eval(`window.__hostApi.getActivePane().label`), "PTY 2", "Ctrl+` then ; should toggle to last pane");

    await sendLeader("o", "KeyO");
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(await session.cdp.eval(`window.__hostApi.getActivePane().label`), "PTY 1", "Ctrl+` then o should cycle pane");

    await sendLeader("z", "KeyZ");
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(await session.cdp.eval(`window.__hostPanes[0].viewer.getState().expanded`), true, "Ctrl+` then z should zoom pane");
    await sendLeader("z", "KeyZ");
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(await session.cdp.eval(`window.__hostPanes[0].viewer.getState().expanded`), false, "Ctrl+` then z should unzoom pane");

    await sendLeader("c", "KeyC");
    await new Promise((r) => setTimeout(r, 350));
    const afterLeaderC = await session.cdp.eval(`({ count: window.__hostTabs.length, activeId: window.__hostApi.getActiveTab().id })`);
    assert.equal(afterLeaderC.count, 3, "Ctrl+` then c must create Tab 3");
    assert.equal(afterLeaderC.activeId, 3);

    await sendLeader("\"", "Quote", 8);
    await new Promise((r) => setTimeout(r, 350));
    assert.equal(await session.cdp.eval(`window.__hostPanes.length`), 2, "Ctrl+` then \" should split down");

    await sendLeader("k", "KeyK");
    await new Promise((r) => setTimeout(r, 100));
    const topLabel = await session.cdp.eval(`window.__hostPanes[0].label`);
    assert.equal(await session.cdp.eval(`window.__hostApi.getActivePane().label`), topLabel, "Ctrl+` then k should focus top pane");

    await sendLeader("ArrowDown", "ArrowDown");
    await new Promise((r) => setTimeout(r, 100));
    const botLabel = await session.cdp.eval(`window.__hostPanes[1].label`);
    assert.equal(await session.cdp.eval(`window.__hostApi.getActivePane().label`), botLabel, "Ctrl+` then Down should focus bottom pane");

    await sendLeader("p", "KeyP");
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(await session.cdp.eval(`window.__hostApi.getActiveTab().id`), 2, "Ctrl+` then p should move to Tab 2");

    await sendLeader("n", "KeyN");
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(await session.cdp.eval(`window.__hostApi.getActiveTab().id`), 3, "Ctrl+` then n should move to Tab 3");

    await sendLeader("9", "Digit9");
    await sendLeader("1", "Digit1");
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(await session.cdp.eval(`window.__hostApi.getActiveTab().id`), 1);

    await typeString(session.cdp, "echo NO_LEADER_LEAK\n");
    const tab1Clean = await waitForPaneText(session.cdp, 0, "NO_LEADER_LEAK");
    assert.ok(!tab1Clean.includes("(arg:"), "leader chord must not leak bytes to terminal");

    assert.equal(errors.length, 0, `page exceptions: ${errors.join("; ")}`);

    console.log("Layer 5 real PTY + vim + multi-pane + tabs/splits Chromium verification passed:", {
        vimFileSaved: fs.readFileSync(vimTestFile, "utf8").trim(),
        pane2FitCols: p2FitCols,
        screenshots: [
            path.join(artifactDir, "termigan-split.png"),
            path.join(artifactDir, "termigan-expanded.png"),
            path.join(artifactDir, "termigan-tab2-split.png"),
        ],
    });
} finally {
    await session.close();
    serverInfo.proc.kill("SIGTERM");
    try {
        fs.unlinkSync(vimTestFile);
    } catch {}
}
