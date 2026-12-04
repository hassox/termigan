import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { WasmTerminalEngine, loadTermiganModule, readCell } from "../web/wasm-bridge.js";

const wasmBytes = fs.readFileSync(path.resolve("dist/termigan.wasm"));
const encoder = new TextEncoder();

function rowToString(row) {
    let out = "";
    for (let c = 0; c < row.cols; c++) {
        const cell = readCell(row, c);
        if (cell.width > 0) {
            out += String.fromCodePoint(cell.cp);
        }
    }
    return out.trimEnd();
}

function makeNumberedLines(start, count) {
    const parts = new Array(count);
    for (let i = 0; i < count; i++) {
        parts[i] = `L${String(start + i).padStart(6, "0")}\r\n`;
    }
    return encoder.encode(parts.join(""));
}

function makeFixedWidthLines(start, count, bodyLen) {
    const filler = "abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ".repeat(4);
    const parts = new Array(count);
    for (let i = 0; i < count; i++) {
        const prefix = `L${String(start + i).padStart(6, "0")}:`;
        const body = filler.slice(0, Math.max(0, bodyLen - prefix.length));
        parts[i] = `${prefix}${body}\r\n`;
    }
    return encoder.encode(parts.join(""));
}

function writeChunked(engine, bytes, chunkSize = 4096) {
    for (let off = 0; off < bytes.byteLength; off += chunkSize) {
        engine.write(bytes.subarray(off, Math.min(off + chunkSize, bytes.byteLength)));
    }
}

async function withEngine(mod, opts, fn) {
    const instance = await WebAssembly.instantiate(mod, {});
    const engine = new WasmTerminalEngine(instance, opts.cols, opts.rows, opts.scrollbackCap);
    try {
        await fn(engine);
    } finally {
        engine.dispose();
        assert.equal(engine.liveBytes(), 0, "expected 0 live bytes after dispose");
    }
}

async function testWraparoundExactOrder(mod) {
    await withEngine(mod, { cols: 16, rows: 3, scrollbackCap: 5 }, (engine) => {
        for (let i = 0; i < 20; i++) {
            const prefix = i === 0 ? "" : "\r\n";
            engine.write(`${prefix}ROW-${String(i).padStart(2, "0")}`);
        }
        const live = engine.render(0, true);
        assert.equal(live.scrollbackLen, 5);
        assert.deepEqual(
            live.dirtyRows.map(rowToString),
            ["ROW-17", "ROW-18", "ROW-19"],
        );

        const oldest = engine.render(5, true);
        assert.equal(oldest.scrollOffset, 5);
        assert.deepEqual(
            oldest.dirtyRows.map(rowToString),
            ["ROW-12", "ROW-13", "ROW-14"],
        );

        const boundary = engine.render(2, true);
        assert.equal(boundary.scrollOffset, 2);
        assert.deepEqual(
            boundary.dirtyRows.map(rowToString),
            ["ROW-15", "ROW-16", "ROW-17"],
        );

        const clamped = engine.render(99, true);
        assert.equal(clamped.scrollOffset, 5);
        assert.deepEqual(
            clamped.dirtyRows.map(rowToString),
            ["ROW-12", "ROW-13", "ROW-14"],
        );

        const extracted = engine.getText(0, 0, 7, 15);
        assert.equal(
            extracted,
            "ROW-12\nROW-13\nROW-14\nROW-15\nROW-16\nROW-17\nROW-18\nROW-19",
        );
    });

    await withEngine(mod, { cols: 12, rows: 2, scrollbackCap: 1 }, (engine) => {
        engine.write("A0\r\nA1\r\nA2\r\nA3\r\nA4");
        const live = engine.render(0, true);
        assert.equal(live.scrollbackLen, 1);
        assert.deepEqual(live.dirtyRows.map(rowToString), ["A3", "A4"]);
        const top = engine.render(1, true);
        assert.deepEqual(top.dirtyRows.map(rowToString), ["A2", "A3"]);
        assert.equal(engine.getText(0, 0, 2, 11), "A2\nA3\nA4");
    });

    await withEngine(mod, { cols: 12, rows: 3, scrollbackCap: 4 }, (engine) => {
        engine.write("S0\r\nS1\r\nS2\x1b[3S\x1b[1;1HS3\r\nS4\r\nS5\x1b[2S");
        const live = engine.render(0, true);
        assert.equal(live.scrollbackLen, 4);
        assert.equal(engine.getText(0, 0, 3, 11), "S1\nS2\nS3\nS4");
    });
}

async function testZeroCapacity(mod) {
    await withEngine(mod, { cols: 10, rows: 3, scrollbackCap: 0 }, (engine) => {
        engine.write("Z0\r\nZ1\r\nZ2\r\nZ3\r\nZ4\x1b[2S");
        let frame = engine.render(0, true);
        assert.equal(frame.scrollbackLen, 0);
        assert.equal(engine.render(5, true).scrollOffset, 0);

        engine.resize(4, 2);
        frame = engine.render(0, true);
        assert.equal(frame.scrollbackLen, 0);
        engine.write("\x1b[3J");
        assert.equal(engine.render(0, true).scrollbackLen, 0);
    });
}

async function testClearScrollbackNormalAndAlt(mod) {
    await withEngine(mod, { cols: 12, rows: 3, scrollbackCap: 4 }, (engine) => {
        engine.write("N0\r\nN1\r\nN2\r\nN3\r\nN4\r\nN5\r\nN6\r\nN7\r\nN8");
        assert.equal(engine.render(0, true).scrollbackLen, 4);
        assert.equal(engine.getText(0, 0, 6, 11), "N2\nN3\nN4\nN5\nN6\nN7\nN8");

        engine.write("\x1b[?1049hALT0\r\nALT1\r\nALT2\r\nALT3\x1b[3J\x1b[?1049l");
        const afterAltClear = engine.render(0, true);
        assert.equal(afterAltClear.altScreen, false);
        assert.equal(afterAltClear.scrollbackLen, 4);
        assert.equal(engine.getText(0, 0, 6, 11), "N2\nN3\nN4\nN5\nN6\nN7\nN8");

        engine.write("\x1b[3J");
        const afterClear = engine.render(0, true);
        assert.equal(afterClear.scrollbackLen, 0);
        assert.deepEqual(afterClear.dirtyRows.map(rowToString), ["N6", "N7", "N8"]);

        engine.write("\r\nP0\r\nP1\r\nP2\r\nP3\r\nP4\r\nP5");
        const afterRegrow = engine.render(0, true);
        assert.equal(afterRegrow.scrollbackLen, 4);
        assert.equal(engine.getText(0, 0, 6, 11), "N8\nP0\nP1\nP2\nP3\nP4\nP5");
    });
}

async function testResizeReflowWrappedRing(mod) {
    await withEngine(mod, { cols: 12, rows: 3, scrollbackCap: 6 }, (engine) => {
        const lines = [];
        for (let i = 0; i < 12; i++) {
            lines.push(`R${String(i).padStart(2, "0")}-ABCDEF`);
        }
        engine.write(lines.join("\r\n"));
        assert.equal(engine.render(0, true).scrollbackLen, 6);
        assert.equal(
            engine.getText(0, 0, 8, 11),
            lines.slice(3).join("\n"),
        );

        engine.resize(5, 3);
        const narrow = engine.render(0, true);
        assert.equal(narrow.scrollbackLen, 6);
        assert.equal(narrow.cols, 5);
        assert.equal(narrow.rows, 3);

        engine.resize(12, 3);
        const wide = engine.render(0, true);
        assert.equal(wide.cols, 12);
        assert.equal(wide.rows, 3);
        const text = engine.getText(0, 0, wide.scrollbackLen + wide.rows - 1, 11);
        assert.ok(text.includes("R09-ABCDEF"), `missing R09-ABCDEF in "${text}"`);
        assert.ok(text.includes("R10-ABCDEF"), `missing R10-ABCDEF in "${text}"`);
        assert.ok(text.includes("R11-ABCDEF"), `missing R11-ABCDEF in "${text}"`);
    });

    await withEngine(mod, { cols: 10, rows: 3, scrollbackCap: 5 }, (engine) => {
        engine.write("L0\r\nL1\r\nL2\r\nL3\r\nL4\r\nL5\r\nL6\r\nL7\r\nL8\r\nL9");
        assert.equal(engine.render(0, true).scrollbackLen, 5);
        engine.write("\x1b[?1049hALT");
        engine.resize(6, 2);
        engine.write("\x1b[?1049l");
        const restored = engine.render(0, true);
        assert.equal(restored.altScreen, false);
        assert.equal(restored.scrollbackLen, 5);
        assert.equal(engine.getText(0, 0, 6, 5), "L3\nL4\nL5\nL6\nL7\nL8\nL9");
    });
}

async function testOddWidthCjkReflowAndExtract(mod) {
    await withEngine(mod, { cols: 10, rows: 4, scrollbackCap: 20 }, (engine) => {
        engine.write("\u4e2d\u754c\u65e5\u672c");
        engine.resize(5, 4);
        let frame = engine.render(0, true);
        assert.equal(rowToString(frame.dirtyRows[0]), "\u4e2d\u754c");
        assert.equal(frame.dirtyRows[0].wrapped, true);
        assert.equal(readCell(frame.dirtyRows[0], 4).cp, 32);
        assert.equal(readCell(frame.dirtyRows[0], 4).width, 1);
        assert.equal(rowToString(frame.dirtyRows[1]), "\u65e5\u672c");
        assert.equal(frame.dirtyRows[1].wrapped, false);
        assert.equal(engine.getText(0, 0, 1, 4), "\u4e2d\u754c\u65e5\u672c");
        assert.equal(engine.getText(0, 4, 1, 3), "\u65e5\u672c");

        engine.resize(10, 4);
        frame = engine.render(0, true);
        assert.equal(rowToString(frame.dirtyRows[0]), "\u4e2d\u754c\u65e5\u672c");
        assert.equal(frame.dirtyRows[0].wrapped, false);

        engine.resize(3, 5);
        frame = engine.render(0, true);
        assert.equal(rowToString(frame.dirtyRows[0]), "\u4e2d");
        assert.equal(rowToString(frame.dirtyRows[1]), "\u754c");
        assert.equal(rowToString(frame.dirtyRows[2]), "\u65e5");
        assert.equal(rowToString(frame.dirtyRows[3]), "\u672c");
        assert.equal(engine.getText(0, 0, 3, 2), "\u4e2d\u754c\u65e5\u672c");

        engine.resize(10, 4);
        frame = engine.render(0, true);
        assert.equal(rowToString(frame.dirtyRows[0]), "\u4e2d\u754c\u65e5\u672c");
    });

    await withEngine(mod, { cols: 10, rows: 4, scrollbackCap: 20 }, (engine) => {
        engine.write("\u4e2d\u754c \u65e5\u672c");
        engine.resize(5, 4);
        assert.equal(engine.getText(0, 0, 1, 4), "\u4e2d\u754c \u65e5\u672c");
        engine.resize(10, 4);
        const frame = engine.render(0, true);
        assert.equal(rowToString(frame.dirtyRows[0]), "\u4e2d\u754c \u65e5\u672c");
    });

    await withEngine(mod, { cols: 10, rows: 4, scrollbackCap: 20 }, (engine) => {
        engine.write("a\u4e2db\u754cc");
        engine.resize(5, 4);
        assert.equal(engine.getText(0, 0, 1, 4), "a\u4e2db\u754cc");
        engine.resize(10, 4);
        const frame = engine.render(0, true);
        assert.equal(rowToString(frame.dirtyRows[0]), "a\u4e2db\u754cc");
    });

    await withEngine(mod, { cols: 5, rows: 4, scrollbackCap: 20 }, (engine) => {
        engine.write("\u4e2d\u754c\u65e5\u672c");
        assert.equal(engine.getText(0, 0, 1, 4), "\u4e2d\u754c\u65e5\u672c");
        engine.resize(10, 4);
        const frame = engine.render(0, true);
        assert.equal(rowToString(frame.dirtyRows[0]), "\u4e2d\u754c\u65e5\u672c");
    });

    await withEngine(mod, { cols: 5, rows: 4, scrollbackCap: 20 }, (engine) => {
        engine.write("\u4e2d\u754c\u65e5\u672c\x1b[1;5HX");
        assert.equal(engine.getText(0, 0, 1, 4), "\u4e2d\u754cX\u65e5\u672c");
        engine.resize(10, 4);
        const frame = engine.render(0, true);
        assert.equal(rowToString(frame.dirtyRows[0]), "\u4e2d\u754cX\u65e5\u672c");
    });

    await withEngine(mod, { cols: 5, rows: 3, scrollbackCap: 6 }, (engine) => {
        engine.write("X0\r\nX1\r\nX2\r\nX3\r\nX4\r\n\u4e2d\u754c\u65e5\u672c\r\nY1\r\nY2\r\nY3");
        engine.resize(10, 3);
        const frame = engine.render(0, true);
        const full = engine.getText(0, 0, frame.scrollbackLen + frame.rows - 1, 9);
        assert.ok(full.includes("\u4e2d\u754c\u65e5\u672c"), `expected unwrapped CJK in "${full}"`);
        assert.ok(!full.includes("\u4e2d\u754c \u65e5\u672c"), `unexpected space in "${full}"`);
    });
}

async function testO1EvictionAt10kRows(mod) {
    const cap = 10000;
    const rows = 24;
    const batchLines = 2000;
    const emptyPayload = makeFixedWidthLines(0, batchLines, 78);
    const fillPayload = makeFixedWidthLines(0, cap + rows, 78);
    const evictPayload = makeFixedWidthLines(cap + rows, batchLines, 78);

    let emptyMs = 0;
    await withEngine(mod, { cols: 80, rows, scrollbackCap: cap }, (engine) => {
        const t0 = performance.now();
        writeChunked(engine, emptyPayload);
        emptyMs = performance.now() - t0;
    });

    let evictMs = 0;
    await withEngine(mod, { cols: 80, rows, scrollbackCap: cap }, (engine) => {
        writeChunked(engine, fillPayload);
        assert.equal(engine.render(0, false).scrollbackLen, cap);

        const t0 = performance.now();
        writeChunked(engine, evictPayload);
        evictMs = performance.now() - t0;

        const live = engine.render(0, true);
        assert.equal(live.scrollbackLen, cap);
        const expectedOldest = rows + batchLines + 1 - rows;
        const oldest = engine.render(cap, true);
        assert.equal(oldest.scrollOffset, cap);
        assert.ok(
            rowToString(oldest.dirtyRows[0]).startsWith(`L${String(expectedOldest).padStart(6, "0")}:`),
            `unexpected oldest row: ${rowToString(oldest.dirtyRows[0])}`,
        );
        const newestSb = engine.render(1, true);
        assert.ok(
            rowToString(newestSb.dirtyRows[0]).startsWith(`L${String(expectedOldest + cap - 1).padStart(6, "0")}:`),
            `unexpected newest scrollback row: ${rowToString(newestSb.dirtyRows[0])}`,
        );
        assert.ok(
            rowToString(live.dirtyRows[0]).startsWith(`L${String(expectedOldest + cap).padStart(6, "0")}:`),
            `unexpected top live row: ${rowToString(live.dirtyRows[0])}`,
        );
    });

    const ratio = evictMs / Math.max(emptyMs, 0.1);
    assert.ok(
        ratio <= 2.0,
        `expected O(1) eviction ratio <= 2.0x, got ${ratio.toFixed(2)}x (empty=${emptyMs.toFixed(1)}ms, evict=${evictMs.toFixed(1)}ms)`,
    );

    await withEngine(mod, { cols: 16, rows: 4, scrollbackCap: 10000 }, (engine) => {
        writeChunked(engine, makeNumberedLines(0, 15000));
        const frame = engine.render(0, false);
        assert.equal(frame.scrollbackLen, 10000);
        const oldest = engine.getText(0, 0, 0, 15);
        const newestSb = engine.getText(9999, 0, 9999, 15);
        assert.equal(oldest, "L004997");
        assert.equal(newestSb, "L014996");
    });
}

async function run() {
    const mod = await loadTermiganModule(wasmBytes);
    await testWraparoundExactOrder(mod);
    await testZeroCapacity(mod);
    await testClearScrollbackNormalAndAlt(mod);
    await testResizeReflowWrappedRing(mod);
    await testOddWidthCjkReflowAndExtract(mod);
    await testO1EvictionAt10kRows(mod);
    console.log("Wave 1 scrollback and CJK reflow tests passed.");
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
