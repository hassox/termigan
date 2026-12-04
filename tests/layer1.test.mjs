import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { WasmTerminalEngine, readCell } from "../web/wasm-bridge.js";

const wasmBytes = fs.readFileSync(path.resolve("dist/termigan.wasm"));

async function run() {
    const engine = await WasmTerminalEngine.create(wasmBytes, { cols: 20, rows: 5, scrollbackCap: 50 });

    engine.write("Hello\r\n\x1b[31;44mWorld\x1b[0m \u00e9");
    const frame1 = engine.render(0, true);
    assert.equal(frame1.cols, 20);
    assert.equal(frame1.rows, 5);
    assert.equal(frame1.cursorRow, 1);
    assert.equal(frame1.cursorCol, 7);
    assert.equal(frame1.dirtyRows.length, 5);

    const row0 = frame1.dirtyRows[0];
    assert.equal(
        String.fromCodePoint(
            readCell(row0, 0).cp,
            readCell(row0, 1).cp,
            readCell(row0, 2).cp,
            readCell(row0, 3).cp,
            readCell(row0, 4).cp,
        ),
        "Hello",
    );

    const row1 = frame1.dirtyRows[1];
    assert.equal(
        String.fromCodePoint(
            readCell(row1, 0).cp,
            readCell(row1, 1).cp,
            readCell(row1, 2).cp,
            readCell(row1, 3).cp,
            readCell(row1, 4).cp,
        ),
        "World",
    );
    const r1c0 = readCell(row1, 0);
    assert.equal(r1c0.fgKind, 1);
    assert.equal(r1c0.fgR, 1);
    assert.equal(r1c0.bgKind, 1);
    assert.equal(r1c0.bgR, 4);
    assert.equal(readCell(row1, 6).cp, 233);

    const frame2 = engine.render(0, false);
    assert.equal(frame2.dirtyRows.length, 0);

    engine.write("!");
    const frame3 = engine.render(0, false);
    assert.equal(frame3.dirtyRows.length, 1);
    assert.equal(frame3.dirtyRows[0].rowIndex, 1);
    assert.equal(readCell(frame3.dirtyRows[0], 7).cp, 33);

    assert.deepEqual(Array.from(engine.encodeKey({ key: "c", ctrl: true })), [3]);
    assert.deepEqual(Array.from(engine.encodeKey({ key: "w", ctrl: true })), [23]);
    assert.deepEqual(Array.from(engine.encodeKey({ key: "Enter" })), [13]);
    assert.deepEqual(Array.from(engine.encodeKey({ key: "ArrowUp" })), [27, 91, 65]);

    const other = await WasmTerminalEngine.create(wasmBytes, { cols: 10, rows: 3, scrollbackCap: 10 });
    other.write("XYZ");
    const otherFrame = other.render(0, true);
    assert.equal(readCell(otherFrame.dirtyRows[0], 0).cp, 88);
    assert.equal(readCell(frame3.dirtyRows[0], 0).cp, 87);
    other.dispose();

    const baselineMem = engine.liveBytes();
    for (let i = 0; i < 200; i++) {
        engine.write(`line ${i}\r\n`);
        engine.render(0, false);
    }
    engine.reset();
    engine.render(0, true);
    const afterResetMem = engine.liveBytes();
    assert.ok(afterResetMem <= baselineMem + 4096, `allocator leaked: baseline=${baselineMem}, afterReset=${afterResetMem}`);

    engine.dispose();
    assert.equal(engine.liveBytes(), 0, `expected 0 live bytes after dispose, got ${engine.liveBytes()}`);

    console.log("Layer 1 WASM tests passed:", {
        wasmSizeBytes: wasmBytes.byteLength,
        baselineMem,
        afterResetMem,
        afterDisposeMem: engine.liveBytes(),
    });
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
