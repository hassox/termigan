import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { WasmTerminalEngine, readCell } from "../web/wasm-bridge.js";

const wasmBytes = fs.readFileSync(path.resolve("dist/termigan.wasm"));

function rowToString(row) {
    let s = "";
    for (let i = 0; i < row.cols; i++) {
        const c = readCell(row, i);
        if (c.width > 0) {
            s += String.fromCodePoint(c.cp);
        }
    }
    return s.trimEnd();
}

async function run() {
    const engine = await WasmTerminalEngine.create(wasmBytes, { cols: 20, rows: 6, scrollbackCap: 200 });

    for (let i = 0; i < 60; i++) {
        engine.write(`row-${String(i).padStart(3, "0")}-abcdefghijklmnopqrstuvwxyz\r\n`);
    }
    const f0 = engine.render(0, true);
    assert.ok(f0.scrollbackLen > 50, `expected scrollback > 50, got ${f0.scrollbackLen}`);

    const sizes = [
        [10, 4], [40, 12], [5, 3], [80, 24], [18, 6], [120, 30], [7, 2], [50, 10], [20, 6],
    ];
    for (const [cols, rows] of sizes) {
        engine.resize(cols, rows);
        const frame = engine.render(0, true);
        assert.equal(frame.cols, cols);
        assert.equal(frame.rows, rows);
        assert.equal(frame.dirtyRows.length, rows);
        assert.ok(frame.cursorRow >= 0 && frame.cursorRow < rows);
        assert.ok(frame.cursorCol >= 0 && frame.cursorCol < cols);
        for (const r of frame.dirtyRows) {
            assert.equal(r.cols, cols);
        }
    }

    const wide = await WasmTerminalEngine.create(wasmBytes, { cols: 80, rows: 10, scrollbackCap: 200 });
    wide.write("0123456789ABCDEF");
    wide.resize(8, 10);
    let wf = wide.render(0, true);
    assert.equal(rowToString(wf.dirtyRows[0]), "01234567");
    assert.equal(rowToString(wf.dirtyRows[1]), "89ABCDEF");
    assert.equal(wf.dirtyRows[0].wrapped, true);
    assert.equal(wf.dirtyRows[1].wrapped, false);
    assert.equal(wide.getText(0, 0, 1, 7), "0123456789ABCDEF");

    wide.resize(20, 10);
    wf = wide.render(0, true);
    assert.equal(rowToString(wf.dirtyRows[0]), "0123456789ABCDEF");
    assert.equal(wf.dirtyRows[0].wrapped, false);

    wide.write("\x1b]2;Termigan Title\x07\x1b[?1h\x1b[?2004h");
    wf = wide.render(0, false);
    assert.equal(wf.titleSeq, 1);
    assert.equal(wide.getTitle(), "Termigan Title");
    assert.equal(wf.appCursorKeys, true);
    assert.equal(wf.bracketedPaste, true);
    assert.deepEqual(Array.from(wide.encodeKey({ key: "ArrowDown" })), [27, 79, 66]);
    assert.equal(
        new TextDecoder().decode(wide.encodePaste("hello\nworld")),
        "\x1b[200~hello\rworld\x1b[201~",
    );

    wide.write("\x1b[?1049h\x1b[2J\x1b[1;1HALT_SCREEN");
    wf = wide.render(0, true);
    assert.equal(wf.altScreen, true);
    assert.equal(rowToString(wf.dirtyRows[0]), "ALT_SCREEN");
    assert.deepEqual(Array.from(wide.encodeWheel(-2, 0, 0)), [27, 79, 65, 27, 79, 65]);

    wide.write("\x1b[?1049l");
    wf = wide.render(0, true);
    assert.equal(wf.altScreen, false);
    assert.equal(rowToString(wf.dirtyRows[0]), "0123456789ABCDEF");

    wide.dispose();
    engine.dispose();
    assert.equal(wide.liveBytes(), 0);
    assert.equal(engine.liveBytes(), 0);
    console.log("Layer 2 WASM stress & reflow tests passed.");
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
