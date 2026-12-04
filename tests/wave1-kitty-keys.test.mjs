import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { WasmTerminalEngine, loadTermiganModule } from "../web/wasm-bridge.js";
import { InputController } from "../web/input-controller.js";

const wasmBytes = fs.readFileSync(path.resolve("dist/termigan.wasm"));
const decoder = new TextDecoder();

function replyText(engine) {
    return decoder.decode(engine.takeReplies());
}

function keyText(engine, spec) {
    return decoder.decode(engine.encodeKey(spec));
}

function keyBytes(engine, spec) {
    return Array.from(engine.encodeKey(spec));
}

async function withEngine(mod, fn) {
    const engine = await WasmTerminalEngine.create(mod, { cols: 40, rows: 10, scrollbackCap: 50 });
    try {
        await fn(engine);
    } finally {
        engine.dispose();
    }
    assert.equal(engine.liveBytes(), 0, `expected liveBytes() === 0, got ${engine.liveBytes()}`);
}

function keyEvent(overrides = {}) {
    return {
        key: "a",
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        metaKey: false,
        isComposing: false,
        keyCode: 0,
        ...overrides,
    };
}

async function run() {
    const mod = await loadTermiganModule(wasmBytes);

    await withEngine(mod, (e) => {
        assert.deepEqual(keyBytes(e, { key: "Enter" }), [13]);
        assert.deepEqual(keyBytes(e, { key: "Enter", shift: true }), [13]);
        assert.deepEqual(keyBytes(e, { key: "Enter", ctrl: true }), [13]);
        assert.deepEqual(keyBytes(e, { key: "Enter", alt: true }), [27, 13]);
        assert.deepEqual(keyBytes(e, { key: "Tab" }), [9]);
        assert.equal(keyText(e, { key: "Tab", shift: true }), "\x1b[Z");
        assert.deepEqual(keyBytes(e, { key: "Tab", ctrl: true }), [9]);
        assert.deepEqual(keyBytes(e, { key: "Escape" }), [27]);
        assert.deepEqual(keyBytes(e, { key: "Escape", shift: true }), [27]);
        assert.deepEqual(keyBytes(e, { key: "Backspace" }), [127]);
        assert.deepEqual(keyBytes(e, { key: "Backspace", ctrl: true }), [8]);
        assert.deepEqual(keyBytes(e, { key: "Backspace", shift: true }), [127]);
        assert.deepEqual(keyBytes(e, { key: "i", ctrl: true }), [9]);
        assert.deepEqual(keyBytes(e, { key: "[", ctrl: true }), [27]);
        assert.deepEqual(keyBytes(e, { key: "c", ctrl: true }), [3]);
        assert.equal(keyText(e, { key: "a", alt: true }), "\x1ba");
        assert.deepEqual(keyBytes(e, { key: "1", ctrl: true }), []);
        assert.equal(keyText(e, { key: "a" }), "a");
        assert.equal(keyText(e, { key: "A", shift: true }), "A");
        assert.equal(keyText(e, { key: "é" }), "é");
        assert.deepEqual(keyBytes(e, { key: "ContextMenu", alt: true }), []);

        e.write("OK");
        const before = e.render(0, true);
        e.write("\x1b[?u\x1b[?4m");
        assert.equal(replyText(e), "\x1b[?0u\x1b[>4;0m");
        const after = e.render(0, false);
        assert.equal(after.cursorRow, before.cursorRow);
        assert.equal(after.cursorCol, before.cursorCol);
        assert.equal(after.dirtyRows.length, 0);
    });

    await withEngine(mod, (e) => {
        e.write("\x1b[>1u\x1b[?u");
        assert.equal(replyText(e), "\x1b[?1u");

        e.write("\x1b[>u\x1b[?u");
        assert.equal(replyText(e), "\x1b[?0u");

        e.write("\x1b[>255u\x1b[?u");
        assert.equal(replyText(e), "\x1b[?31u");

        e.write("\x1b[>33u\x1b[?u");
        assert.equal(replyText(e), "\x1b[?1u");

        e.write("\x1b[<u\x1b[?u");
        assert.equal(replyText(e), "\x1b[?31u");

        e.write("\x1b[<0u\x1b[?u");
        assert.equal(replyText(e), "\x1b[?0u");

        e.write("\x1b[<2u\x1b[?u");
        assert.equal(replyText(e), "\x1b[?0u");

        e.write("\x1b[<999u\x1b[?u");
        assert.equal(replyText(e), "\x1b[?0u");
    });

    await withEngine(mod, (e) => {
        e.write("\x1b[=5u\x1b[?u");
        assert.equal(replyText(e), "\x1b[?5u");

        e.write("\x1b[=8;2u\x1b[?u");
        assert.equal(replyText(e), "\x1b[?13u");

        e.write("\x1b[=4;3u\x1b[?u");
        assert.equal(replyText(e), "\x1b[?9u");

        e.write("\x1b[=3;1u\x1b[?u");
        assert.equal(replyText(e), "\x1b[?3u");

        e.write("\x1b[=1;0u\x1b[?u");
        assert.equal(replyText(e), "\x1b[?1u");

        e.write("\x1b[=31;4u\x1b[?u");
        assert.equal(replyText(e), "\x1b[?1u");

        e.write("\x1b[=63;1u\x1b[?u");
        assert.equal(replyText(e), "\x1b[?31u");

        e.write("\x1b[<1u\x1b[?u");
        assert.equal(replyText(e), "\x1b[?0u");

        e.write("\x1b[=9;2u\x1b[?u");
        assert.equal(replyText(e), "\x1b[?9u");
        e.write("\x1b[<1u\x1b[=5;3u\x1b[?u");
        assert.equal(replyText(e), "\x1b[?0u");
        e.write("\x1b[>2u\x1b[=1;2u\x1b[?u\x1b[<1u\x1b[?u");
        assert.equal(replyText(e), "\x1b[?3u\x1b[?0u");
    });

    await withEngine(mod, (e) => {
        for (let i = 1; i <= 20; i++) {
            e.write(`\x1b[>${i}u`);
        }
        e.write("\x1b[=25;1u\x1b[?u");
        assert.equal(replyText(e), "\x1b[?25u");

        const popped = [];
        for (let i = 0; i < 17; i++) {
            e.write("\x1b[<1u\x1b[?u");
            popped.push(replyText(e));
        }
        assert.deepEqual(popped, [
            "\x1b[?19u",
            "\x1b[?18u",
            "\x1b[?17u",
            "\x1b[?16u",
            "\x1b[?15u",
            "\x1b[?14u",
            "\x1b[?13u",
            "\x1b[?12u",
            "\x1b[?11u",
            "\x1b[?10u",
            "\x1b[?9u",
            "\x1b[?8u",
            "\x1b[?7u",
            "\x1b[?6u",
            "\x1b[?5u",
            "\x1b[?0u",
            "\x1b[?0u",
        ]);
    });

    await withEngine(mod, (e) => {
        e.write("\x1b[>1u\x1b[>9u");
        e.write("\x1b[?1049h\x1b[?u");
        assert.equal(replyText(e), "\x1b[?0u");
        assert.deepEqual(keyBytes(e, { key: "Enter", shift: true }), [13]);

        e.write("\x1b[>8u\x1b[?u");
        assert.equal(replyText(e), "\x1b[?8u");
        assert.equal(keyText(e, { key: "Enter" }), "\x1b[13u");

        e.write("\x1b[?1049l\x1b[?u");
        assert.equal(replyText(e), "\x1b[?9u");
        assert.equal(keyText(e, { key: "Enter", shift: true }), "\x1b[13;2u");

        e.write("\x1b[<1u\x1b[?u");
        assert.equal(replyText(e), "\x1b[?1u");
        assert.deepEqual(keyBytes(e, { key: "Enter" }), [13]);

        e.write("\x1b[?47h\x1b[?u");
        assert.equal(replyText(e), "\x1b[?8u");
        e.write("\x1b[<1u\x1b[?u");
        assert.equal(replyText(e), "\x1b[?0u");

        e.write("\x1b[?47l\x1b[?u");
        assert.equal(replyText(e), "\x1b[?1u");
    });

    await withEngine(mod, (e) => {
        e.write("\x1b[>1u\x1b[3;6H\x1b[s\x1b[1;1H\x1b[u");
        const f = e.render(0, false);
        assert.equal(f.cursorRow, 2);
        assert.equal(f.cursorCol, 5);
        e.write("\x1b[?u");
        assert.equal(replyText(e), "\x1b[?1u");

        e.write("\x1b[>5$u\x1b[=5$u\x1b[<1$u\x1b[?$u\x1b[?1u\x1b[>4;2$m\x1b[?4$m\x1b[>0;2m\x1b[>4;3m\x1b[>4;1;2m\x1b[?0m");
        assert.equal(replyText(e), "");
        e.write("\x1b[?u\x1b[?4m");
        assert.equal(replyText(e), "\x1b[?1u\x1b[>4;0m");
    });

    await withEngine(mod, (e) => {
        e.write("\x1b[>1u");

        assert.equal(keyText(e, { key: "Escape" }), "\x1b[27u");
        assert.equal(keyText(e, { key: "Escape", shift: true }), "\x1b[27;2u");
        assert.equal(keyText(e, { key: "Escape", alt: true }), "\x1b[27;3u");
        assert.equal(keyText(e, { key: "Escape", ctrl: true }), "\x1b[27;5u");

        assert.deepEqual(keyBytes(e, { key: "Enter" }), [13]);
        assert.equal(keyText(e, { key: "Enter", shift: true }), "\x1b[13;2u");
        assert.equal(keyText(e, { key: "Enter", alt: true }), "\x1b[13;3u");
        assert.equal(keyText(e, { key: "Enter", ctrl: true }), "\x1b[13;5u");
        assert.equal(keyText(e, { key: "Enter", ctrl: true, shift: true }), "\x1b[13;6u");
        assert.equal(keyText(e, { key: "Enter", meta: true }), "\x1b[13;9u");

        assert.deepEqual(keyBytes(e, { key: "Tab" }), [9]);
        assert.equal(keyText(e, { key: "Tab", shift: true }), "\x1b[9;2u");
        assert.equal(keyText(e, { key: "Tab", alt: true }), "\x1b[9;3u");
        assert.equal(keyText(e, { key: "Tab", ctrl: true }), "\x1b[9;5u");
        assert.equal(keyText(e, { key: "Tab", ctrl: true, shift: true }), "\x1b[9;6u");

        assert.deepEqual(keyBytes(e, { key: "Backspace" }), [127]);
        assert.equal(keyText(e, { key: "Backspace", shift: true }), "\x1b[127;2u");
        assert.equal(keyText(e, { key: "Backspace", alt: true }), "\x1b[127;3u");
        assert.equal(keyText(e, { key: "Backspace", ctrl: true }), "\x1b[127;5u");
        assert.equal(keyText(e, { key: "Backspace", ctrl: true, shift: true }), "\x1b[127;6u");

        assert.equal(keyText(e, { key: "i", ctrl: true }), "\x1b[105;5u");
        assert.equal(keyText(e, { key: "I", ctrl: true }), "\x1b[105;5u");
        assert.equal(keyText(e, { key: "I", ctrl: true, shift: true }), "\x1b[105;6u");
        assert.notEqual(keyText(e, { key: "i", ctrl: true }), keyText(e, { key: "Tab" }));

        assert.equal(keyText(e, { key: "[", ctrl: true }), "\x1b[91;5u");
        assert.notEqual(keyText(e, { key: "[", ctrl: true }), keyText(e, { key: "Escape" }));

        assert.equal(keyText(e, { key: "c", ctrl: true }), "\x1b[99;5u");
        assert.equal(keyText(e, { key: "a", alt: true }), "\x1b[97;3u");
        assert.equal(keyText(e, { key: "a", ctrl: true, shift: true }), "\x1b[97;6u");
        assert.equal(keyText(e, { key: "A", ctrl: true, shift: true }), "\x1b[97;6u");
        assert.equal(keyText(e, { key: "a", meta: true }), "\x1b[97;9u");
        assert.equal(keyText(e, { key: "a", shift: true, alt: true, ctrl: true, meta: true }), "\x1b[97;16u");
        assert.equal(keyText(e, { key: "1", ctrl: true }), "\x1b[49;5u");
        assert.equal(keyText(e, { key: " ", ctrl: true }), "\x1b[32;5u");
        assert.equal(keyText(e, { key: "é", ctrl: true }), "\x1b[233;5u");
        assert.equal(keyText(e, { key: "é", alt: true }), "\x1b[233;3u");
        assert.equal(keyText(e, { key: "é" }), "é");

        assert.equal(keyText(e, { key: "a" }), "a");
        assert.equal(keyText(e, { key: "A", shift: true }), "A");
        assert.equal(keyText(e, { key: " " }), " ");
        assert.equal(keyText(e, { key: " ", shift: true }), " ");
        assert.deepEqual(keyBytes(e, { key: "ContextMenu", alt: true }), []);
        assert.deepEqual(keyBytes(e, { key: "", ctrl: true }), []);

        e.write("\x1b[?1h");
        assert.equal(keyText(e, { key: "ArrowUp" }), "\x1bOA");
        assert.equal(keyText(e, { key: "ArrowUp", meta: true }), "\x1b[1;9A");
        assert.equal(keyText(e, { key: "F5", meta: true }), "\x1b[15;9~");
        assert.equal(keyText(e, { key: "F1", meta: true }), "\x1b[1;9P");
    });

    await withEngine(mod, (e) => {
        e.write("\x1b[>8u");
        assert.equal(keyText(e, { key: "Enter" }), "\x1b[13u");
        assert.equal(keyText(e, { key: "Tab" }), "\x1b[9u");
        assert.equal(keyText(e, { key: "Backspace" }), "\x1b[127u");
        assert.equal(keyText(e, { key: "Escape" }), "\x1b[27u");
        assert.equal(keyText(e, { key: "a" }), "\x1b[97u");
        assert.equal(keyText(e, { key: "A", shift: true }), "\x1b[97;2u");
        assert.equal(keyText(e, { key: " " }), "\x1b[32u");
        assert.equal(keyText(e, { key: " ", shift: true }), "\x1b[32;2u");
        assert.equal(keyText(e, { key: "é" }), "\x1b[233u");
    });

    await withEngine(mod, (e) => {
        e.write("\x1b[>22u\x1b[?u");
        assert.equal(replyText(e), "\x1b[?22u");
        assert.deepEqual(keyBytes(e, { key: "Enter", shift: true }), [13]);
        assert.deepEqual(keyBytes(e, { key: "Escape" }), [27]);

        e.write("\x1b[>4;1m");
        assert.equal(keyText(e, { key: "Enter", shift: true }), "\x1b[27;2;13~");
    });

    await withEngine(mod, (e) => {
        e.write("\x1b[>4;1m\x1b[?4m");
        assert.equal(replyText(e), "\x1b[>4;1m");

        assert.deepEqual(keyBytes(e, { key: "Enter" }), [13]);
        assert.equal(keyText(e, { key: "Enter", shift: true }), "\x1b[27;2;13~");
        assert.equal(keyText(e, { key: "Enter", ctrl: true }), "\x1b[27;5;13~");
        assert.equal(keyText(e, { key: "Enter", ctrl: true, shift: true }), "\x1b[27;6;13~");

        assert.deepEqual(keyBytes(e, { key: "Tab" }), [9]);
        assert.equal(keyText(e, { key: "Tab", shift: true }), "\x1b[Z");
        assert.equal(keyText(e, { key: "Tab", ctrl: true }), "\x1b[27;5;9~");
        assert.equal(keyText(e, { key: "Tab", ctrl: true, shift: true }), "\x1b[27;6;9~");

        assert.deepEqual(keyBytes(e, { key: "Backspace" }), [127]);
        assert.equal(keyText(e, { key: "Backspace", shift: true }), "\x1b[27;2;127~");
        assert.equal(keyText(e, { key: "Backspace", ctrl: true }), "\x1b[27;5;127~");
        assert.equal(keyText(e, { key: "Backspace", ctrl: true, shift: true }), "\x1b[27;6;127~");

        assert.deepEqual(keyBytes(e, { key: "Escape" }), [27]);
        assert.equal(keyText(e, { key: "Escape", shift: true }), "\x1b[27;2;27~");
        assert.equal(keyText(e, { key: "Escape", ctrl: true }), "\x1b[27;5;27~");

        assert.equal(keyText(e, { key: "1", ctrl: true }), "\x1b[27;5;49~");
        assert.deepEqual(keyBytes(e, { key: "i", ctrl: true }), [9]);
        assert.deepEqual(keyBytes(e, { key: "[", ctrl: true }), [27]);
        assert.deepEqual(keyBytes(e, { key: "c", ctrl: true }), [3]);
        assert.equal(keyText(e, { key: "a", alt: true }), "\x1ba");

        e.write("\x1b[>4;2m\x1b[?4m");
        assert.equal(replyText(e), "\x1b[>4;2m");
        assert.equal(keyText(e, { key: "i", ctrl: true }), "\x1b[27;5;105~");
        assert.equal(keyText(e, { key: "[", ctrl: true }), "\x1b[27;5;91~");
        assert.equal(keyText(e, { key: "c", ctrl: true }), "\x1b[27;5;99~");
        assert.equal(keyText(e, { key: "a", alt: true }), "\x1b[27;3;97~");
        assert.equal(keyText(e, { key: "A", ctrl: true, shift: true }), "\x1b[27;6;65~");
        assert.equal(keyText(e, { key: " ", shift: true }), "\x1b[27;2;32~");
        assert.equal(keyText(e, { key: "a" }), "a");
        assert.equal(keyText(e, { key: "A", shift: true }), "A");

        e.write("\x1b[>1u");
        assert.equal(keyText(e, { key: "Enter", shift: true }), "\x1b[13;2u");
        assert.equal(keyText(e, { key: "i", ctrl: true }), "\x1b[105;5u");

        e.write("\x1b[<1u");
        assert.equal(keyText(e, { key: "Enter", shift: true }), "\x1b[27;2;13~");
        assert.equal(keyText(e, { key: "i", ctrl: true }), "\x1b[27;5;105~");

        e.write("\x1b[>4;0m\x1b[?4m");
        assert.equal(replyText(e), "\x1b[>4;0m");
        assert.deepEqual(keyBytes(e, { key: "Enter", shift: true }), [13]);

        e.write("\x1b[>4;2m\x1b[>4m\x1b[?4m");
        assert.equal(replyText(e), "\x1b[>4;0m");

        e.write("\x1b[>4;2m\x1b[>4;m\x1b[?4m");
        assert.equal(replyText(e), "\x1b[>4;0m");
    });

    await withEngine(mod, (e) => {
        e.write("\x1b[>1u\x1b[?1049h\x1b[>8u\x1b[>4;2m");
        e.reset();
        e.write("\x1b[?u\x1b[?4m\x1b[?1049h\x1b[?u");
        assert.equal(replyText(e), "\x1b[?0u\x1b[>4;0m\x1b[?0u");

        e.write("\x1b[>9u\x1b[?1049l\x1b[>1u\x1b[>4;1m\x1bc");
        e.write("\x1b[?u\x1b[?4m\x1b[?1049h\x1b[?u");
        assert.equal(replyText(e), "\x1b[?0u\x1b[>4;0m\x1b[?0u");
    });

    const input = new InputController({ isMac: false });
    input.onFocus();
    const routedCases = [
        { ev: { key: "Enter", shiftKey: true }, expected: { key: "Enter", ctrl: false, alt: false, shift: true, meta: false } },
        { ev: { key: "Enter", ctrlKey: true }, expected: { key: "Enter", ctrl: true, alt: false, shift: false, meta: false } },
        { ev: { key: "Enter", ctrlKey: true, shiftKey: true }, expected: { key: "Enter", ctrl: true, alt: false, shift: true, meta: false } },
        { ev: { key: "Tab", ctrlKey: true }, expected: { key: "Tab", ctrl: true, alt: false, shift: false, meta: false } },
        { ev: { key: "Tab", ctrlKey: true, shiftKey: true }, expected: { key: "Tab", ctrl: true, alt: false, shift: true, meta: false } },
        { ev: { key: "Tab", shiftKey: true }, expected: { key: "Tab", ctrl: false, alt: false, shift: true, meta: false } },
        { ev: { key: "Escape", shiftKey: true }, expected: { key: "Escape", ctrl: false, alt: false, shift: true, meta: false } },
        { ev: { key: "Backspace", shiftKey: true }, expected: { key: "Backspace", ctrl: false, alt: false, shift: true, meta: false } },
        { ev: { key: "Backspace", ctrlKey: true }, expected: { key: "Backspace", ctrl: true, alt: false, shift: false, meta: false } },
        { ev: { key: " ", shiftKey: true }, expected: { key: " ", ctrl: false, alt: false, shift: true, meta: false } },
        { ev: { key: "i", ctrlKey: true }, expected: { key: "i", ctrl: true, alt: false, shift: false, meta: false } },
        { ev: { key: "[", ctrlKey: true }, expected: { key: "[", ctrl: true, alt: false, shift: false, meta: false } },
    ];
    for (const tc of routedCases) {
        const res = input.routeKeyDown(keyEvent(tc.ev), { hasSelection: false });
        assert.deepEqual(res, { action: "encode_key", keySpec: tc.expected });
    }

    console.log("Wave 1 T17 Kitty keyboard and modifyOtherKeys tests passed.");
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
