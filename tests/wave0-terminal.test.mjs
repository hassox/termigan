import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { WasmTerminalEngine, decodeFrame, readCell } from "../web/wasm-bridge.js";

const MAX_COLS = 1024;
const MAX_ROWS = 512;
const wasmBytes = fs.readFileSync(path.resolve("dist/termigan.wasm"));

function rowToString(row) {
    let out = "";
    for (let i = 0; i < row.cols; i++) {
        const cell = readCell(row, i);
        if (cell.width > 0) {
            out += String.fromCodePoint(cell.cp);
        }
    }
    return out.trimEnd();
}

function readRawFrame(exports, handle) {
    const len = exports.term_render(handle, 0, 1);
    const ptr = exports.term_out_ptr();
    const copy = new Uint8Array(len);
    copy.set(new Uint8Array(exports.memory.buffer, ptr, len));
    exports.term_out_free();
    return decodeFrame(copy);
}

async function testDimensionClampingInit() {
    const cases = [
        [0, 0, 1, 2],
        [1, 1, 1, 2],
        [800, 24, 800, 24],
        [MAX_COLS, MAX_ROWS, MAX_COLS, MAX_ROWS],
        [MAX_COLS + 1, MAX_ROWS + 1, MAX_COLS, MAX_ROWS],
        [4000, 2000, MAX_COLS, MAX_ROWS],
    ];
    for (const [rawCols, rawRows, expCols, expRows] of cases) {
        const engine = await WasmTerminalEngine.create(wasmBytes, {
            cols: rawCols,
            rows: rawRows,
            scrollbackCap: 0,
        });
        const frame = engine.render(0, true);
        assert.equal(frame.cols, expCols, `init cols(${rawCols}) expected ${expCols}, got ${frame.cols}`);
        assert.equal(frame.rows, expRows, `init rows(${rawRows}) expected ${expRows}, got ${frame.rows}`);
        assert.equal(frame.dirtyRows.length, expRows);
        assert.equal(frame.dirtyRows[0].cols, expCols);
        engine.dispose();
        assert.equal(engine.liveBytes(), 0);
    }
}

async function testDimensionClampingResize() {
    const engine = await WasmTerminalEngine.create(wasmBytes, {
        cols: 12,
        rows: 4,
        scrollbackCap: 20,
    });
    engine.write("hello");

    engine.resize(0, 1);
    let frame = engine.render(0, true);
    assert.equal(frame.cols, 1);
    assert.equal(frame.rows, 2);

    engine.resize(MAX_COLS + 1, MAX_ROWS + 1);
    frame = engine.render(0, true);
    assert.equal(frame.cols, MAX_COLS);
    assert.equal(frame.rows, MAX_ROWS);

    engine.resize(50000, 20000);
    frame = engine.render(0, false);
    assert.equal(frame.cols, MAX_COLS);
    assert.equal(frame.rows, MAX_ROWS);
    assert.equal(frame.dirtyRows.length, 0);

    engine.resize(10, 4);
    engine.write("\x1b[?1049hALT");
    engine.resize(MAX_COLS + 50, MAX_ROWS + 50);
    frame = engine.render(0, true);
    assert.equal(frame.altScreen, true);
    assert.equal(frame.cols, MAX_COLS);
    assert.equal(frame.rows, MAX_ROWS);

    engine.resize(0, 0);
    frame = engine.render(0, true);
    assert.equal(frame.cols, 1);
    assert.equal(frame.rows, 2);

    engine.dispose();
    assert.equal(engine.liveBytes(), 0);
}

async function testRawU32MaxDimensions() {
    const mod = await WebAssembly.compile(wasmBytes);
    const instance = await WebAssembly.instantiate(mod, {});
    const exports = instance.exports;

    const handle = exports.term_create(0xffffffff, 0xffffffff, 0);
    assert.ok(handle >= 1);
    let frame = readRawFrame(exports, handle);
    assert.equal(frame.cols, MAX_COLS);
    assert.equal(frame.rows, MAX_ROWS);

    exports.term_resize(handle, 4, 3);
    exports.term_resize(handle, 0x80000000, 0xffffffff);
    frame = readRawFrame(exports, handle);
    assert.equal(frame.cols, MAX_COLS);
    assert.equal(frame.rows, MAX_ROWS);

    exports.term_resize(handle, 0, 1);
    frame = readRawFrame(exports, handle);
    assert.equal(frame.cols, 1);
    assert.equal(frame.rows, 2);

    exports.term_destroy(handle);
    assert.equal(exports.term_live_bytes(), 0);
}

async function testRepOverflowSafety() {
    const small = await WasmTerminalEngine.create(wasmBytes, {
        cols: 10,
        rows: 4,
        scrollbackCap: 50,
    });
    small.write("A\x1b[999999b");
    const smallFrame = small.render(0, true);
    assert.equal(smallFrame.scrollbackLen, 1);
    assert.equal(smallFrame.cursorRow, 3);
    assert.equal(smallFrame.cursorCol, 1);
    assert.equal(rowToString(smallFrame.dirtyRows[0]), "AAAAAAAAAA");
    assert.equal(rowToString(smallFrame.dirtyRows[3]), "A");
    small.dispose();
    assert.equal(small.liveBytes(), 0);

    const maxSized = await WasmTerminalEngine.create(wasmBytes, {
        cols: 99999,
        rows: 99999,
        scrollbackCap: 4,
    });
    maxSized.write("Z\x1b[9b");
    const maxFrame = maxSized.render(0, true);
    assert.equal(maxFrame.cols, MAX_COLS);
    assert.equal(maxFrame.rows, MAX_ROWS);
    assert.equal(maxFrame.cursorRow, 0);
    assert.equal(maxFrame.cursorCol, 10);
    assert.equal(rowToString(maxFrame.dirtyRows[0]), "ZZZZZZZZZZ");
    maxSized.dispose();
    assert.equal(maxSized.liveBytes(), 0);
}

async function testScrollbackPolicy() {
    const engine = await WasmTerminalEngine.create(wasmBytes, {
        cols: 8,
        rows: 5,
        scrollbackCap: 50,
    });

    engine.write("L0\r\nL1\r\nL2\r\nL3\r\nL4");
    assert.equal(engine.render(0, true).scrollbackLen, 0);

    engine.write("\r\nL5");
    assert.equal(engine.render(0, true).scrollbackLen, 1);

    engine.write("\x1bD");
    assert.equal(engine.render(0, true).scrollbackLen, 2);

    engine.write("\x1bE");
    assert.equal(engine.render(0, true).scrollbackLen, 3);

    engine.write("\x1b[2S");
    assert.equal(engine.render(0, true).scrollbackLen, 5);

    engine.write("\x1b[1;1H\x1b[2M");
    let frame = engine.render(0, true);
    assert.equal(frame.scrollbackLen, 5);

    engine.reset();
    engine.write("T0\r\nT1\r\nT2\r\nSTAT1\r\nSTAT2");
    engine.write("\x1b[1;3r\x1b[3;1H\n\x1bD\x1bE\x1b[2S");
    frame = engine.render(0, true);
    assert.equal(frame.scrollbackLen, 0);
    assert.equal(rowToString(frame.dirtyRows[3]), "STAT1");
    assert.equal(rowToString(frame.dirtyRows[4]), "STAT2");

    engine.write("\x1b[3;1H123456789");
    frame = engine.render(0, true);
    assert.equal(frame.scrollbackLen, 0);
    assert.equal(rowToString(frame.dirtyRows[3]), "STAT1");
    assert.equal(rowToString(frame.dirtyRows[4]), "STAT2");

    engine.reset();
    engine.write("HDR\r\nB1\r\nB2\r\nB3\r\nB4");
    engine.write("\x1b[2;5r\x1b[5;1H\n\x1b[2S");
    frame = engine.render(0, true);
    assert.equal(frame.scrollbackLen, 0);
    assert.equal(rowToString(frame.dirtyRows[0]), "HDR");

    engine.reset();
    engine.write("R0\r\nR1\r\nR2\r\nR3\r\nR4");
    engine.write("\x1b[1;5r\x1b[1;1H\x1b[2M");
    frame = engine.render(0, true);
    assert.equal(frame.scrollbackLen, 0);
    assert.equal(rowToString(frame.dirtyRows[0]), "R2");
    assert.equal(rowToString(frame.dirtyRows[1]), "R3");
    assert.equal(rowToString(frame.dirtyRows[2]), "R4");
    assert.equal(rowToString(frame.dirtyRows[3]), "");
    assert.equal(rowToString(frame.dirtyRows[4]), "");

    engine.write("\x1b[?1049hA\r\nB\r\nC\r\nD\r\nE\r\nF\x1b[2S");
    frame = engine.render(0, true);
    assert.equal(frame.altScreen, true);
    assert.equal(frame.scrollbackLen, 0);

    engine.dispose();
    assert.equal(engine.liveBytes(), 0);
}

async function run() {
    await testDimensionClampingInit();
    await testDimensionClampingResize();
    await testRawU32MaxDimensions();
    await testRepOverflowSafety();
    await testScrollbackPolicy();
    console.log("Wave 0 terminal core tests passed.");
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
