import assert from "node:assert/strict";
import { startStaticServer, launchChromium } from "./browser-layer1.mjs";

const { server, baseUrl } = await startStaticServer(process.cwd());
const session = await launchChromium(`${baseUrl}/web/layer4-test.html`, { width: 1000, height: 600 });
const errors = [];
session.cdp.on("Runtime.exceptionThrown", (p) => errors.push(JSON.stringify(p)));

try {
    const ready = await session.cdp.eval(`
        (async () => {
            for (let i = 0; i < 100; i++) {
                if (window.__v1 && window.__v2) {
                    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                    return true;
                }
                await new Promise((r) => setTimeout(r, 40));
            }
            return false;
        })()
    `);
    assert.equal(ready, true);

    await session.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "x", text: "x" });
    await session.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "x" });
    const unfocusedLogs = await session.cdp.eval(`({ l1: window.__log1.length, l2: window.__log2.length })`);
    assert.equal(unfocusedLogs.l1, 0, "unfocused v1 must not capture keys");
    assert.equal(unfocusedLogs.l2, 0, "unfocused v2 must not capture keys");

    await session.cdp.eval(`window.__v1.focus()`);
    await session.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "k", modifiers: 2 });
    await session.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "k", modifiers: 2 });
    await session.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "c", modifiers: 2 });
    await session.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "c", modifiers: 2 });
    await session.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "h", text: "h" });
    await session.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "h" });
    await session.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "i", text: "i" });
    await session.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "i" });
    await session.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", windowsVirtualKeyCode: 9 });
    await session.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", windowsVirtualKeyCode: 9 });
    await session.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", windowsVirtualKeyCode: 27 });
    await session.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", windowsVirtualKeyCode: 27 });

    const keyCheck = await session.cdp.eval(`({
        l1: window.__log1.slice(),
        l2: window.__log2.slice(),
        hostKeys: window.__hostKeys.slice(),
    })`);

    assert.deepEqual(keyCheck.hostKeys, ["Ctrl+K"], "host interceptor should let Ctrl+K reach host window");
    assert.deepEqual(keyCheck.l1, [[3], [104], [105], [9], [27]], "v1 should capture Ctrl+C, h, i, Tab, Esc without leaking Ctrl+K");
    assert.equal(keyCheck.l2.length, 0, "v2 must remain completely isolated");

    const imePasteSendKey = await session.cdp.eval(`
        (async () => {
            window.__log1.length = 0;
            const ta = document.querySelector("#v1 textarea");
            ta.dispatchEvent(new CompositionEvent("compositionstart", { data: "" }));
            ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true, cancelable: true }));
            ta.value = "\\u65e5\\u672c\\u8a9e";
            ta.dispatchEvent(new CompositionEvent("compositionend", { data: "\\u65e5\\u672c\\u8a9e" }));

            window.__v1.write("\\x1b[?2004h\\x1b[?1h");
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

            const dt = new DataTransfer();
            dt.setData("text/plain", "line1\\nline2");
            ta.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));

            window.__v1.sendKey({ key: "w", ctrl: true });
            window.__v1.sendKey({ key: "ArrowUp" });

            return window.__log1.slice();
        })()
    `);

    const dec = new TextDecoder();
    assert.equal(dec.decode(new Uint8Array(imePasteSendKey[0])), "\u65e5\u672c\u8a9e");
    assert.equal(dec.decode(new Uint8Array(imePasteSendKey[1])), "\x1b[200~line1\rline2\x1b[201~");
    assert.deepEqual(imePasteSendKey[2], [23]);
    assert.deepEqual(imePasteSendKey[3], [27, 79, 65]);

    const selectionAndIsolation = await session.cdp.eval(`
        (async () => {
            const canvas = document.querySelector("#v1 canvas");
            const rect = canvas.getBoundingClientRect();
            const cellW = rect.width / 13;
            const cellH = rect.height / 6;

            canvas.dispatchEvent(new MouseEvent("mousedown", {
                button: 0,
                clientX: rect.left + 8,
                clientY: rect.top + 8,
                bubbles: true,
                cancelable: true,
            }));
            window.dispatchEvent(new MouseEvent("mousemove", {
                clientX: rect.left + cellW * 4,
                clientY: rect.top + cellH * 1.4,
                bubbles: true,
            }));
            window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));

            const selected = window.__v1.getSelectedText();
            const ta1 = document.querySelector("#v1 textarea");
            ta1.dispatchEvent(new KeyboardEvent("keydown", {
                key: "C",
                ctrlKey: true,
                shiftKey: true,
                bubbles: true,
                cancelable: true,
            }));
            const copied = window.__v1.getLastCopiedText();

            window.__v2.setSizeMode("fit");
            window.__v2.focus();
            window.__v2.sendKey({ key: "ArrowUp" });
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

            return {
                selected,
                copied,
                s1: window.__v1.getState(),
                s2: window.__v2.getState(),
                l2: window.__log2.slice(),
                focusEvents: window.__focusEvents.slice(),
            };
        })()
    `);

    assert.ok(selectionAndIsolation.selected.startsWith("0123456789ABCDEF"), `expected unwrapped logical selection, got ${JSON.stringify(selectionAndIsolation.selected)}`);
    assert.equal(selectionAndIsolation.copied, selectionAndIsolation.selected);
    assert.equal(selectionAndIsolation.s1.sizeMode, "mirror");
    assert.equal(selectionAndIsolation.s2.sizeMode, "fit");
    assert.equal(selectionAndIsolation.s1.focused, false);
    assert.equal(selectionAndIsolation.s2.focused, true);
    assert.deepEqual(selectionAndIsolation.l2, [[27, 91, 65]], "v2 appCursorKeys must remain false independently of v1");
    assert.deepEqual(selectionAndIsolation.focusEvents, ["v1:focus", "v1:blur", "v2:focus"]);
    const defaultUrlCheck = await session.cdp.eval(`
        (async () => {
            const { createTermiganViewer } = await import("./termigan.js");
            const host = document.createElement("div");
            host.style.width = "320px";
            host.style.height = "160px";
            document.body.appendChild(host);
            const v = await createTermiganViewer(host);
            v.write("default-wasm-ok");
            const state = v.getState();
            v.dispose();
            host.remove();
            return state;
        })()
    `);
    assert.equal(defaultUrlCheck.cols, 80);
    assert.equal(defaultUrlCheck.rows, 24);
    assert.equal(errors.length, 0, `page exceptions: ${errors.join("; ")}`);

    console.log("Layer 4 Chromium verification passed:", {
        copiedWrappedLine: selectionAndIsolation.copied,
        v1Mode: selectionAndIsolation.s1.sizeMode,
        v2Mode: selectionAndIsolation.s2.sizeMode,
        focusTrail: selectionAndIsolation.focusEvents,
        defaultWasmResolved: `${defaultUrlCheck.cols}x${defaultUrlCheck.rows}`,
    });
} finally {
    await session.close();
    server.close();
}
