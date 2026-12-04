import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { WasmTerminalEngine, readCell } from "../web/wasm-bridge.js";

const wasmBytes = fs.readFileSync(path.resolve("dist/termigan.wasm"));

function rowCodepoints(row, count) {
    const out = [];
    for (let i = 0; i < count; i++) {
        out.push(readCell(row, i).cp);
    }
    return out;
}

function visibleCodepoints(row) {
    const out = [];
    for (let i = 0; i < row.cols; i++) {
        const cell = readCell(row, i);
        if (cell.width > 0) {
            out.push(cell.cp);
        }
    }
    while (out.length > 0 && out[out.length - 1] === 0x20) {
        out.pop();
    }
    return out;
}

async function run() {
    const engine = await WasmTerminalEngine.create(wasmBytes, { cols: 40, rows: 12, scrollbackCap: 50 });

    engine.write(new Uint8Array([
        0xc2, 0x80,
        0xdf, 0xbf,
        0xe0, 0xa0, 0x80,
        0xed, 0x9f, 0xbf,
        0xee, 0x80, 0x80,
        0xf0, 0x90, 0x80, 0x80,
        0xf4, 0x8f, 0xbf, 0xbf,
    ]));
    let frame = engine.render(0, true);
    assert.deepEqual(
        visibleCodepoints(frame.dirtyRows[0]),
        [0x0080, 0x07ff, 0x0800, 0xd7ff, 0xe000, 0x10000, 0x10ffff],
    );

    const invalidCases = [
        { bytes: [0xc0, 0xaf], expected: [0xfffd, 0xfffd] },
        { bytes: [0xc1, 0xbf], expected: [0xfffd, 0xfffd] },
        { bytes: [0xe0, 0x80, 0xaf], expected: [0xfffd, 0xfffd, 0xfffd] },
        { bytes: [0xe0, 0x9f, 0xbf], expected: [0xfffd, 0xfffd, 0xfffd] },
        { bytes: [0xf0, 0x80, 0x80, 0xaf], expected: [0xfffd, 0xfffd, 0xfffd, 0xfffd] },
        { bytes: [0xf0, 0x8f, 0xbf, 0xbf], expected: [0xfffd, 0xfffd, 0xfffd, 0xfffd] },
        { bytes: [0xed, 0xa0, 0x80], expected: [0xfffd, 0xfffd, 0xfffd] },
        { bytes: [0xed, 0xbf, 0xbf], expected: [0xfffd, 0xfffd, 0xfffd] },
        { bytes: [0xf4, 0x90, 0x80, 0x80], expected: [0xfffd, 0xfffd, 0xfffd, 0xfffd] },
        { bytes: [0xf4, 0x90, 0x41], expected: [0xfffd, 0xfffd, 0x41] },
        { bytes: [0xe0, 0xc3, 0xa9], expected: [0xfffd, 0x00e9] },
    ];

    for (const tc of invalidCases) {
        engine.reset();
        engine.write(new Uint8Array(tc.bytes));
        frame = engine.render(0, true);
        assert.deepEqual(rowCodepoints(frame.dirtyRows[0], tc.expected.length), tc.expected);
    }

    engine.reset();
    engine.write(new Uint8Array([0xc3, 0x1b, 0x5b, 0x33, 0x31, 0x6d, 0x41]));
    frame = engine.render(0, true);
    assert.equal(readCell(frame.dirtyRows[0], 0).cp, 0xfffd);
    assert.equal(readCell(frame.dirtyRows[0], 0).fgKind, 0);
    assert.equal(readCell(frame.dirtyRows[0], 1).cp, 0x41);
    assert.equal(readCell(frame.dirtyRows[0], 1).fgKind, 1);
    assert.equal(readCell(frame.dirtyRows[0], 1).fgR, 1);

    engine.reset();
    engine.write(new Uint8Array([0xe2, 0x82]));
    engine.write(new Uint8Array([0x1b, 0x5b, 0x31, 0x6d, 0x42]));
    frame = engine.render(0, true);
    assert.equal(readCell(frame.dirtyRows[0], 0).cp, 0xfffd);
    assert.equal(readCell(frame.dirtyRows[0], 0).attrs, 0);
    assert.equal(readCell(frame.dirtyRows[0], 1).cp, 0x42);
    assert.equal(readCell(frame.dirtyRows[0], 1).attrs, 1);

    engine.reset();
    engine.write(new Uint8Array([0xed]));
    engine.write(new Uint8Array([0xa0]));
    engine.write(new Uint8Array([0x43]));
    frame = engine.render(0, true);
    assert.deepEqual(rowCodepoints(frame.dirtyRows[0], 3), [0xfffd, 0xfffd, 0x43]);

    engine.reset();
    engine.write("\x1b[38:2::255:0:128mA");
    engine.write("\x1b[38:2:1:12:34:56mB");
    engine.write("\x1b[38:2:255:0:128mC");
    engine.write("\x1b[48:2::10:20:30mD");
    engine.write("\x1b[48:2:40:50:60mE");
    engine.write("\x1b[38:5:196;48:5:27mF");
    frame = engine.render(0, true);
    const r0 = frame.dirtyRows[0];
    assert.deepEqual([readCell(r0, 0).fgKind, readCell(r0, 0).fgR, readCell(r0, 0).fgG, readCell(r0, 0).fgB], [2, 255, 0, 128]);
    assert.deepEqual([readCell(r0, 1).fgKind, readCell(r0, 1).fgR, readCell(r0, 1).fgG, readCell(r0, 1).fgB], [2, 12, 34, 56]);
    assert.deepEqual([readCell(r0, 2).fgKind, readCell(r0, 2).fgR, readCell(r0, 2).fgG, readCell(r0, 2).fgB], [2, 255, 0, 128]);
    assert.deepEqual([readCell(r0, 3).bgKind, readCell(r0, 3).bgR, readCell(r0, 3).bgG, readCell(r0, 3).bgB], [2, 10, 20, 30]);
    assert.deepEqual([readCell(r0, 4).bgKind, readCell(r0, 4).bgR, readCell(r0, 4).bgG, readCell(r0, 4).bgB], [2, 40, 50, 60]);
    assert.deepEqual([readCell(r0, 5).fgKind, readCell(r0, 5).fgR, readCell(r0, 5).bgKind, readCell(r0, 5).bgR], [1, 196, 1, 27]);

    engine.reset();
    for (let style = 1; style <= 5; style++) {
        engine.write(`\x1b[0;4:${style}mU`);
    }
    engine.write("\x1b[4:0mN");
    engine.write("\x1b[4:3mC\x1b[4:mO\x1b[4:6mK");
    frame = engine.render(0, true);
    const uRow = frame.dirtyRows[0];
    for (let i = 0; i < 5; i++) {
        assert.equal(readCell(uRow, i).attrs, 8 | ((i + 1) << 9));
    }
    assert.equal(readCell(uRow, 5).attrs, 0);
    assert.equal(readCell(uRow, 6).attrs, 8 | (3 << 9));
    assert.equal(readCell(uRow, 7).attrs, 0);
    assert.equal(readCell(uRow, 8).attrs, 0);

    engine.reset();
    engine.write("\x1b[1;4:3;38:2::255:100:0;48;5;200mX");
    engine.write("\x1b[0;1;4:3;58:2::255:0:0;38:2::0:200:50mY");
    engine.write("\x1b[0;38:2;1mZ");
    engine.write("\x1b[0;38:2:10:20;3mW");
    engine.write("\x1b[0;38:5;7mV");
    engine.write("\x1b[1;3;38:2::1:2:3m\x1b[:2;1mQ");
    engine.write("\x1b[0;1;38;2;11;22;33;48;5;99mT");
    frame = engine.render(0, true);
    const mRow = frame.dirtyRows[0];
    assert.equal(readCell(mRow, 0).attrs, 9 | (3 << 9));
    assert.deepEqual([readCell(mRow, 0).fgKind, readCell(mRow, 0).fgR, readCell(mRow, 0).fgG, readCell(mRow, 0).fgB], [2, 255, 100, 0]);
    assert.deepEqual([readCell(mRow, 0).bgKind, readCell(mRow, 0).bgR], [1, 200]);
    assert.equal(readCell(mRow, 1).attrs, 9 | (3 << 9));
    assert.deepEqual([readCell(mRow, 1).fgKind, readCell(mRow, 1).fgR, readCell(mRow, 1).fgG, readCell(mRow, 1).fgB], [2, 0, 200, 50]);
    assert.equal(readCell(mRow, 2).fgKind, 0);
    assert.equal(readCell(mRow, 2).attrs, 1);
    assert.equal(readCell(mRow, 3).fgKind, 0);
    assert.equal(readCell(mRow, 3).attrs, 4);
    assert.equal(readCell(mRow, 4).fgKind, 0);
    assert.equal(readCell(mRow, 4).attrs, 32);
    assert.equal(readCell(mRow, 5).fgKind, 0);
    assert.equal(readCell(mRow, 5).attrs, 1);
    assert.equal(readCell(mRow, 6).attrs, 1);
    assert.deepEqual([readCell(mRow, 6).fgKind, readCell(mRow, 6).fgR, readCell(mRow, 6).fgG, readCell(mRow, 6).fgB], [2, 11, 22, 33]);
    assert.deepEqual([readCell(mRow, 6).bgKind, readCell(mRow, 6).bgR], [1, 99]);

    engine.reset();
    const chunked = new TextEncoder().encode("\x1b[38:2::7:8:9mS");
    for (const byte of chunked) {
        engine.write(new Uint8Array([byte]));
    }
    engine.write("\x1b[0;38:2:0:9:8:7:1:2:3:4:5:6;1mP");
    engine.write("\x1b[0;1;2;3;4;5;6;7;8;9;1;2;3;4;5;6;38:2::99:88:77mR");
    frame = engine.render(0, true);
    const cRow = frame.dirtyRows[0];
    assert.deepEqual([readCell(cRow, 0).cp, readCell(cRow, 0).fgKind, readCell(cRow, 0).fgR, readCell(cRow, 0).fgG, readCell(cRow, 0).fgB], [0x53, 2, 7, 8, 9]);
    assert.deepEqual([readCell(cRow, 1).cp, readCell(cRow, 1).attrs, readCell(cRow, 1).fgKind, readCell(cRow, 1).fgR, readCell(cRow, 1).fgG, readCell(cRow, 1).fgB], [0x50, 1, 2, 9, 8, 7]);
    assert.equal(readCell(cRow, 2).cp, 0x52);
    assert.equal(readCell(cRow, 2).fgKind, 0);

    engine.dispose();
    assert.equal(engine.liveBytes(), 0);
    console.log("Wave 0 parser (T04 & T05) WASM tests passed.");
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
