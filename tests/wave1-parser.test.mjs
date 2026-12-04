import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { WasmTerminalEngine, loadTermiganModule, readCell } from "../web/wasm-bridge.js";

const wasmBytes = fs.readFileSync(path.resolve("dist/termigan.wasm"));
const encoder = new TextEncoder();

function concatBytes(parts) {
    const encoded = parts.map((p) => (typeof p === "string" ? encoder.encode(p) : new Uint8Array(p)));
    const total = encoded.reduce((sum, p) => sum + p.byteLength, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const part of encoded) {
        out.set(part, offset);
        offset += part.byteLength;
    }
    return out;
}

function snapshotEngine(engine, replies) {
    const frame = engine.render(0, true);
    return {
        cols: frame.cols,
        rows: frame.rows,
        cursorRow: frame.cursorRow,
        cursorCol: frame.cursorCol,
        scrollbackLen: frame.scrollbackLen,
        cursorVisible: frame.cursorVisible,
        altScreen: frame.altScreen,
        appCursorKeys: frame.appCursorKeys,
        bracketedPaste: frame.bracketedPaste,
        mouseActive: frame.mouseActive,
        mouseMode: frame.mouseMode,
        sgrMouse: frame.sgrMouse,
        cursorStyle: frame.cursorStyle,
        titleSeq: frame.titleSeq,
        title: engine.getTitle(),
        replies: Array.from(replies),
        rowsData: frame.dirtyRows.map((row) => {
            const cells = new Array(row.cols);
            for (let i = 0; i < row.cols; i++) {
                const c = readCell(row, i);
                cells[i] = [
                    c.cp,
                    c.fgKind,
                    c.fgR,
                    c.fgG,
                    c.fgB,
                    c.bgKind,
                    c.bgR,
                    c.bgG,
                    c.bgB,
                    c.attrs,
                    c.width,
                ];
            }
            return {
                rowIndex: row.rowIndex,
                wrapped: row.wrapped,
                cells,
            };
        }),
    };
}

function runWithChunks(mod, bytes, chunkSizes, opts = { cols: 40, rows: 12, scrollbackCap: 100 }) {
    const instance = new WebAssembly.Instance(mod, {});
    const engine = new WasmTerminalEngine(instance, opts.cols, opts.rows, opts.scrollbackCap);
    const replyParts = [];
    let offset = 0;
    let sizeIdx = 0;
    while (offset < bytes.byteLength) {
        const size = chunkSizes[sizeIdx % chunkSizes.length];
        sizeIdx += 1;
        const end = Math.min(offset + size, bytes.byteLength);
        engine.write(bytes.subarray(offset, end));
        const drained = engine.takeReplies();
        if (drained.byteLength > 0) {
            replyParts.push(drained);
        }
        offset = end;
    }
    const snap = snapshotEngine(engine, concatBytes(replyParts));
    const peakLinearBytes = instance.exports.memory.buffer.byteLength;
    engine.dispose();
    assert.equal(engine.liveBytes(), 0);
    return { snap, peakLinearBytes };
}

function rowCodepoints(row, count) {
    const out = [];
    for (let i = 0; i < count; i++) {
        out.push(readCell(row, i).cp);
    }
    return out;
}

function makeAsciiChunk(size) {
    const line = encoder.encode("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!@#$%^&*()-_=+[]\r\n");
    const out = new Uint8Array(size);
    let offset = 0;
    while (offset < size) {
        const take = Math.min(line.byteLength, size - offset);
        out.set(line.subarray(0, take), offset);
        offset += take;
    }
    return out;
}

function makeSgrChunk(size) {
    const parts = [];
    let total = 0;
    let i = 0;
    while (total < size) {
        const r = (i * 37) % 256;
        const g = (i * 73) % 256;
        const b = (i * 109) % 256;
        const line = encoder.encode(`\x1b[1;4:3;38:2::${r}:${g}:${b}mROW${String(i).padStart(4, "0")}\x1b[0m\r\n`);
        parts.push(line);
        total += line.byteLength;
        i += 1;
    }
    return concatBytes(parts).subarray(0, size);
}

async function run() {
    const mod = await loadTermiganModule(wasmBytes);

    const risCsiFull = encoder.encode("OLD\x1bc\x1b[31mA");
    const risCsiOneShot = runWithChunks(mod, risCsiFull, [risCsiFull.byteLength]).snap;
    const risCsiSplit = runWithChunks(mod, risCsiFull, [8, 100]).snap;
    assert.deepEqual(risCsiSplit, risCsiOneShot);
    assert.equal(risCsiSplit.rowsData[0].cells[0][0], 0x41);
    assert.equal(risCsiSplit.rowsData[0].cells[0][1], 1);
    assert.equal(risCsiSplit.rowsData[0].cells[0][2], 1);

    const risUtf8Full = concatBytes(["OLD\x1bc", [0xc3, 0xa9]]);
    const risUtf8OneShot = runWithChunks(mod, risUtf8Full, [risUtf8Full.byteLength]).snap;
    const risUtf8Split = runWithChunks(mod, risUtf8Full, [6, 100]).snap;
    assert.deepEqual(risUtf8Split, risUtf8OneShot);
    assert.equal(risUtf8Split.rowsData[0].cells[0][0], 0x00e9);

    const risOscFull = encoder.encode("OLD\x1bc\x1b]2;after-ris\x07Z");
    const risOscOneShot = runWithChunks(mod, risOscFull, [risOscFull.byteLength]).snap;
    const risOscSplit = runWithChunks(mod, risOscFull, [12, 100]).snap;
    assert.deepEqual(risOscSplit, risOscOneShot);
    assert.equal(risOscSplit.title, "after-ris");
    assert.equal(risOscSplit.titleSeq, 1);
    assert.equal(risOscSplit.rowsData[0].cells[0][0], 0x5a);

    const engine = await WasmTerminalEngine.create(wasmBytes, { cols: 40, rows: 12, scrollbackCap: 50 });

    const twoActionCases = [
        { bytes: [0xc3, 0x41], expected: [0xfffd, 0x41] },
        { bytes: [0xc3, 0x0d, 0x42], expected: [0x42] },
        { bytes: [0xe0, 0x80], expected: [0xfffd, 0xfffd] },
        { bytes: [0xed, 0xa0, 0x41], expected: [0xfffd, 0xfffd, 0x41] },
        { bytes: [0xf4, 0x90, 0x42], expected: [0xfffd, 0xfffd, 0x42] },
        { bytes: [0xc3, 0x7f, 0x43], expected: [0xfffd, 0x43] },
        { bytes: [0xe2, 0x82, 0x20, 0x44], expected: [0xfffd, 0x20, 0x44] },
        { bytes: [0xf0, 0x90, 0x80, 0x45], expected: [0xfffd, 0x45] },
    ];
    for (const tc of twoActionCases) {
        engine.reset();
        engine.write(new Uint8Array(tc.bytes));
        const frame = engine.render(0, true);
        assert.deepEqual(rowCodepoints(frame.dirtyRows[0], tc.expected.length), tc.expected);

        engine.reset();
        for (const b of tc.bytes) {
            engine.write(new Uint8Array([b]));
        }
        const byteFrame = engine.render(0, true);
        assert.deepEqual(rowCodepoints(byteFrame.dirtyRows[0], tc.expected.length), tc.expected);
    }

    const oscEscFallback = encoder.encode("\x1b]2;kept\x07\x1b]2;ignored\x1b[32mG\x1b]2;also-ignored\x1bMH");
    const oscEscFull = runWithChunks(mod, oscEscFallback, [oscEscFallback.byteLength]).snap;
    const oscEscByte = runWithChunks(mod, oscEscFallback, [1]).snap;
    assert.deepEqual(oscEscByte, oscEscFull);
    assert.equal(oscEscFull.title, "kept");
    assert.equal(oscEscFull.rowsData[0].cells[1][0], 0x48);
    assert.equal(oscEscFull.rowsData[1].cells[0][0], 0x47);
    assert.equal(oscEscFull.rowsData[1].cells[0][1], 1);
    assert.equal(oscEscFull.rowsData[1].cells[0][2], 2);

    const mixedPayload = concatBytes([
        "Hello ",
        [0xc3, 0xa9, 0xe2, 0x82, 0xac, 0xf0, 0x9f, 0x98, 0x80],
        "\r\n",
        [0xc3, 0x41, 0xe0, 0xc3, 0xa9, 0xc3, 0x1b, 0x5b, 0x33, 0x33, 0x6d, 0x59],
        "\x1b[1;4:3;38:2::12:34:56;48;5;200mRGB\x1b[0m",
        "\x1b(0q\x1b(Bx",
        "\x1b[3\x081mB\x1b[0m",
        "\x1b[31\x18OK",
        "\x1b]2;abort\x1a\x1b]2;final-title\x1b\\",
        "\x1bPignored-dcs-payload\x1b\\!",
        "\x1b[6n\x1b[c",
        "\x1b[?2004h\x1b[?1h",
        "\x1b[1;2;3;4;5;6;7;8;9;10;11;12;13;14;15;16;17;18m",
        "\x1b[0m\r\n",
        "END",
    ]);

    const baseline = runWithChunks(mod, mixedPayload, [mixedPayload.byteLength]).snap;
    for (const size of [1, 2, 3, 5, 7, 13, 64, 4096]) {
        const chunked = runWithChunks(mod, mixedPayload, [size]).snap;
        assert.deepEqual(chunked, baseline, `mismatch for chunk size ${size}`);
    }
    const irregular = runWithChunks(mod, mixedPayload, [1, 4, 1, 2, 9, 3]).snap;
    assert.deepEqual(irregular, baseline);
    assert.equal(baseline.title, "final-title");
    assert.equal(baseline.bracketedPaste, true);
    assert.equal(baseline.appCursorKeys, true);
    assert.ok(baseline.replies.length > 0);

    const oscOversized = concatBytes(["\x1b]2;", new Uint8Array(5000).fill(0x61), [0x07]]);
    engine.reset();
    engine.write(oscOversized);
    assert.equal(engine.getTitle().length, 4094);

    engine.dispose();
    assert.equal(engine.liveBytes(), 0);

    const bigAscii = makeAsciiChunk(262144);
    const bigInst = new WebAssembly.Instance(mod, {});
    const bigEngine = new WasmTerminalEngine(bigInst, 80, 24, 100);
    const asciiBeforeMem = bigInst.exports.memory.buffer.byteLength;
    const asciiStart = performance.now();
    bigEngine.write(bigAscii);
    const asciiElapsedMs = performance.now() - asciiStart;
    const asciiGrowth = bigInst.exports.memory.buffer.byteLength - asciiBeforeMem;
    assert.ok(
        asciiGrowth <= 1024 * 1024,
        `expected <= 1 MiB linear memory growth for single 256 KiB write, got ${asciiGrowth}`,
    );
    assert.ok(asciiElapsedMs < 5000, `expected 256 KiB ASCII write under 5000ms, got ${asciiElapsedMs.toFixed(1)}ms`);
    bigEngine.dispose();
    assert.equal(bigEngine.liveBytes(), 0);

    const bigSgr = makeSgrChunk(65536);
    const sgrInst = new WebAssembly.Instance(mod, {});
    const sgrEngine = new WasmTerminalEngine(sgrInst, 80, 24, 100);
    const sgrBeforeMem = sgrInst.exports.memory.buffer.byteLength;
    const sgrStart = performance.now();
    for (let i = 0; i < 8; i++) {
        sgrEngine.write(bigSgr);
    }
    const sgrElapsedMs = performance.now() - sgrStart;
    const sgrGrowth = sgrInst.exports.memory.buffer.byteLength - sgrBeforeMem;
    assert.ok(
        sgrGrowth <= 1024 * 1024,
        `expected <= 1 MiB linear memory growth for 64 KiB SGR writes, got ${sgrGrowth}`,
    );
    assert.ok(sgrElapsedMs < 5000, `expected 512 KiB SGR write under 5000ms, got ${sgrElapsedMs.toFixed(1)}ms`);
    sgrEngine.dispose();
    assert.equal(sgrEngine.liveBytes(), 0);

    console.log(
        `Wave 1 parser (T11) WASM tests passed (256 KiB ASCII growth=${asciiGrowth} B in ${asciiElapsedMs.toFixed(1)} ms, 64 KiB SGR growth=${sgrGrowth} B, 512 KiB SGR=${sgrElapsedMs.toFixed(1)} ms).`,
    );
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
