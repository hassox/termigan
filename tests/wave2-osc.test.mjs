import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { WasmTerminalEngine, loadTermiganModule, readCell } from "../web/wasm-bridge.js";

const wasmBytes = fs.readFileSync(path.resolve("dist/termigan.wasm"));
const textDecoder = new TextDecoder();
const HYPERLINK_BIT = 4096;

function readOut(exports, len) {
    if (len === 0) {
        exports.term_out_free();
        return new Uint8Array(0);
    }
    const ptr = exports.term_out_ptr();
    const copy = new Uint8Array(len);
    copy.set(new Uint8Array(exports.memory.buffer, ptr, len));
    exports.term_out_free();
    return copy;
}

function getHyperlink(engine, absRow, col) {
    const len = engine._exports.term_get_hyperlink(engine._handle, absRow >>> 0, col >>> 0);
    const bytes = readOut(engine._exports, len);
    if (bytes.byteLength === 0) {
        return null;
    }
    const sep = bytes.indexOf(0);
    assert.ok(sep >= 0, "expected NUL separator in hyperlink payload");
    return {
        id: textDecoder.decode(bytes.subarray(0, sep)),
        url: textDecoder.decode(bytes.subarray(sep + 1)),
    };
}

function takeOsc52(engine) {
    const len = engine._exports.term_take_osc52(engine._handle);
    const bytes = readOut(engine._exports, len);
    assert.ok(bytes.byteLength >= 4, "expected at least 4-byte OSC 52 header");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const count = view.getUint32(0, true);
    const out = [];
    let offset = 4;
    for (let i = 0; i < count; i++) {
        const selLen = view.getUint16(offset, true);
        offset += 2;
        const selection = textDecoder.decode(bytes.subarray(offset, offset + selLen));
        offset += selLen;
        const textLen = view.getUint32(offset, true);
        offset += 4;
        const text = textDecoder.decode(bytes.subarray(offset, offset + textLen));
        offset += textLen;
        out.push({ selection, text });
    }
    assert.equal(offset, bytes.byteLength, "unexpected trailing bytes in OSC 52 payload");
    return out;
}

function decodePromptMarks(bytes) {
    assert.ok(bytes.byteLength >= 4, "expected at least 4-byte prompt marks header");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const count = view.getUint32(0, true);
    assert.equal(bytes.byteLength, 4 + count * 20, "unexpected prompt marks byte length");
    const marks = [];
    for (let i = 0; i < count; i++) {
        const off = 4 + i * 20;
        const kind = String.fromCharCode(view.getUint8(off));
        const hasExit = view.getUint8(off + 1) !== 0;
        const reserved = view.getUint16(off + 2, true);
        assert.equal(reserved, 0, "expected reserved bytes to be zero");
        const exitCode = view.getInt32(off + 4, true);
        const rowLo = view.getUint32(off + 8, true);
        const rowHi = view.getUint32(off + 12, true);
        const row = rowHi * 0x100000000 + rowLo;
        const col = view.getUint32(off + 16, true);
        marks.push({ kind, hasExit, exitCode: hasExit ? exitCode : null, row, col });
    }
    return marks;
}

function getPromptMarks(engine) {
    const len = engine._exports.term_get_prompt_marks(engine._handle);
    return decodePromptMarks(readOut(engine._exports, len));
}

function takePromptMarks(engine) {
    const len = engine._exports.term_take_prompt_marks(engine._handle);
    return decodePromptMarks(readOut(engine._exports, len));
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

async function testOsc8OpenCloseParamsAndAttrs(mod) {
    await withEngine(mod, { cols: 24, rows: 4, scrollbackCap: 20 }, (engine) => {
        engine.write("\x1b]8;;https://example.com\x07click\x1b]8;;\x07 plain");
        const frame = engine.render(0, true);
        const row0 = frame.dirtyRows[0];
        for (let c = 0; c < 5; c++) {
            assert.equal(readCell(row0, c).attrs & HYPERLINK_BIT, HYPERLINK_BIT);
            assert.deepEqual(getHyperlink(engine, 0, c), { id: "", url: "https://example.com" });
        }
        for (let c = 5; c < 11; c++) {
            assert.equal(readCell(row0, c).attrs & HYPERLINK_BIT, 0);
            assert.equal(getHyperlink(engine, 0, c), null);
        }
        assert.equal(getHyperlink(engine, 99, 0), null);
        assert.equal(getHyperlink(engine, 0, 99), null);

        engine.write("\r\n\x1b]8;foo=1:id=first:id=doc-42:bar=2;https://roc-lang.org\x1b\\\x1b[32mR\x1b[0mO中\x1b]8;;\x1b\\");
        const frame2 = engine.render(0, true);
        const row1 = frame2.dirtyRows[1];
        for (let c = 0; c < 4; c++) {
            assert.equal(readCell(row1, c).attrs & HYPERLINK_BIT, HYPERLINK_BIT);
            assert.deepEqual(getHyperlink(engine, 1, c), { id: "doc-42", url: "https://roc-lang.org" });
        }
        assert.equal(readCell(row1, 0).fgKind, 1);
        assert.equal(readCell(row1, 1).fgKind, 0);
        assert.equal(getHyperlink(engine, 1, 4), null);

        engine.write("\x1b[1;3HX");
        assert.deepEqual(getHyperlink(engine, 0, 0), { id: "", url: "https://example.com" });
        assert.deepEqual(getHyperlink(engine, 0, 1), { id: "", url: "https://example.com" });
        assert.equal(getHyperlink(engine, 0, 2), null);
        assert.deepEqual(getHyperlink(engine, 0, 3), { id: "", url: "https://example.com" });
        assert.deepEqual(getHyperlink(engine, 0, 4), { id: "", url: "https://example.com" });

        engine.write("\x1b[1;4H\x1b[1X");
        assert.equal(getHyperlink(engine, 0, 3), null);
        assert.deepEqual(getHyperlink(engine, 0, 4), { id: "", url: "https://example.com" });

        engine.write("\x1b[3;1H\x1b]8;id=sp");
        engine.write("lit;https://split.dev\x07OK\x1b]8;;\x07");
        assert.deepEqual(getHyperlink(engine, 2, 0), { id: "split", url: "https://split.dev" });
        assert.deepEqual(getHyperlink(engine, 2, 1), { id: "split", url: "https://split.dev" });
        assert.equal(getHyperlink(engine, 2, 2), null);
    });
}

async function testOsc8BoundsValidationAndEdits(mod) {
    await withEngine(mod, { cols: 20, rows: 4, scrollbackCap: 10 }, (engine) => {
        const longId = "a".repeat(300);
        engine.write(`\x1b]8;id=${longId};https://id.test\x07A\x1b]8;;\x07`);
        const capped = getHyperlink(engine, 0, 0);
        assert.equal(capped.url, "https://id.test");
        assert.equal(capped.id.length, 256);

        const utf8Id = "x".repeat(255) + "é";
        engine.write(`\x1b]8;id=${utf8Id};https://utf8.test\x07B\x1b]8;;\x07`);
        const utf8Link = getHyperlink(engine, 0, 1);
        assert.equal(utf8Link.url, "https://utf8.test");
        assert.equal(utf8Link.id, "x".repeat(255));

        const exactUrl = "https://e.co/" + "u".repeat(2048 - 13);
        assert.equal(exactUrl.length, 2048);
        engine.write(`\x1b]8;;${exactUrl}\x07C\x1b]8;;\x07`);
        assert.deepEqual(getHyperlink(engine, 0, 2), { id: "", url: exactUrl });

        const overUrl = exactUrl + "z";
        assert.equal(overUrl.length, 2049);
        engine.write(`\x1b]8;;https://prev.test\x07P\x1b]8;;${overUrl}\x07O\x1b]8;;\x07`);
        assert.deepEqual(getHyperlink(engine, 0, 3), { id: "", url: "https://prev.test" });
        assert.equal(getHyperlink(engine, 0, 4), null);

        engine.write("\x1b]8;;https://ok.test\x07K\x1b]8;;https://bad\x09tab.test\x07T\x1b]8;;https://bad\x7fdel.test\x07D");
        assert.deepEqual(getHyperlink(engine, 0, 5), { id: "", url: "https://ok.test" });
        assert.equal(getHyperlink(engine, 0, 6), null);
        assert.equal(getHyperlink(engine, 0, 7), null);

        const c1Seq = Buffer.concat([
            Buffer.from("\x1b]8;;https://ok2.test\x07Q\x1b]8;;https://bad"),
            Buffer.from([0xc2, 0x85]),
            Buffer.from(".test\x07W"),
        ]);
        engine.write(c1Seq);
        assert.deepEqual(getHyperlink(engine, 0, 8), { id: "", url: "https://ok2.test" });
        assert.equal(getHyperlink(engine, 0, 9), null);

        engine.write("\x1b]8;;https://stay.test\x07\x1b]8;no-second-semi\x07S\x1b]8;;\x07");
        assert.deepEqual(getHyperlink(engine, 0, 10), { id: "", url: "https://stay.test" });

        engine.write("\x1b[2;1H\x1b]8;;https://shift.test\x07ABCD\x1b]8;;\x07\x1b[2;2H\x1b[2@");
        assert.deepEqual(getHyperlink(engine, 1, 0), { id: "", url: "https://shift.test" });
        assert.equal(getHyperlink(engine, 1, 1), null);
        assert.equal(getHyperlink(engine, 1, 2), null);
        assert.deepEqual(getHyperlink(engine, 1, 3), { id: "", url: "https://shift.test" });
        assert.deepEqual(getHyperlink(engine, 1, 5), { id: "", url: "https://shift.test" });

        engine.write("\x1b[2;2H\x1b[2P");
        assert.deepEqual(getHyperlink(engine, 1, 0), { id: "", url: "https://shift.test" });
        assert.deepEqual(getHyperlink(engine, 1, 1), { id: "", url: "https://shift.test" });
        assert.deepEqual(getHyperlink(engine, 1, 3), { id: "", url: "https://shift.test" });
        assert.equal(getHyperlink(engine, 1, 4), null);
    });
}

async function testOsc8TableCapGcScrollbackAltAndReset(mod) {
    await withEngine(mod, { cols: 8, rows: 2, scrollbackCap: 400 }, (engine) => {
        for (let i = 0; i < 300; i++) {
            const prefix = i === 0 ? "" : "\r\n";
            engine.write(`${prefix}\x1b]8;id=k${i};https://l.test/${i}\x07L\x1b]8;;\x07`);
        }
        for (let i = 0; i < 44; i++) {
            assert.equal(getHyperlink(engine, i, 0), null, `expected evicted link ${i} to be null`);
        }
        for (let i = 44; i < 300; i++) {
            assert.deepEqual(getHyperlink(engine, i, 0), { id: `k${i}`, url: `https://l.test/${i}` });
        }
    });

    await withEngine(mod, { cols: 8, rows: 2, scrollbackCap: 300 }, (engine) => {
        for (let i = 0; i < 256; i++) {
            const prefix = i === 0 ? "" : "\r\n";
            engine.write(`${prefix}\x1b]8;id=d${i};https://dedup.test/${i}\x07D\x1b]8;;\x07`);
        }
        engine.write("\r\n\x1b]8;id=d0;https://dedup.test/0\x07R\x1b]8;;\x07");
        assert.deepEqual(getHyperlink(engine, 0, 0), { id: "d0", url: "https://dedup.test/0" });
        assert.deepEqual(getHyperlink(engine, 256, 0), { id: "d0", url: "https://dedup.test/0" });
    });

    await withEngine(mod, { cols: 16, rows: 2, scrollbackCap: 3 }, (engine) => {
        engine.write("\x1b]8;;https://r0.test\x07R0\x1b]8;;\x07\r\n");
        engine.write("\x1b]8;;https://r1.test\x07R1\x1b]8;;\x07\r\n");
        engine.write("\x1b]8;;https://r2.test\x07R2\x1b]8;;\x07\r\n");
        engine.write("\x1b]8;;https://r3.test\x07R3\x1b]8;;\x07");

        assert.deepEqual(getHyperlink(engine, 0, 0), { id: "", url: "https://r0.test" });
        assert.deepEqual(getHyperlink(engine, 1, 0), { id: "", url: "https://r1.test" });
        assert.deepEqual(getHyperlink(engine, 2, 0), { id: "", url: "https://r2.test" });
        assert.deepEqual(getHyperlink(engine, 3, 0), { id: "", url: "https://r3.test" });

        engine.write("\x1b[?1049h\x1b]8;id=alt;https://alt.test\x07ALT\x1b]8;;\x07");
        assert.deepEqual(getHyperlink(engine, 0, 0), { id: "alt", url: "https://alt.test" });
        assert.equal(getHyperlink(engine, 2, 0), null);

        engine.write("\x1b[?1049l");
        assert.deepEqual(getHyperlink(engine, 0, 0), { id: "", url: "https://r0.test" });
        assert.deepEqual(getHyperlink(engine, 3, 0), { id: "", url: "https://r3.test" });

        engine.write("\x1b[2J");
        assert.deepEqual(getHyperlink(engine, 0, 0), { id: "", url: "https://r0.test" });
        assert.deepEqual(getHyperlink(engine, 1, 0), { id: "", url: "https://r1.test" });
        assert.equal(getHyperlink(engine, 2, 0), null);
        assert.equal(getHyperlink(engine, 3, 0), null);

        engine.write("\x1b[3J");
        assert.equal(getHyperlink(engine, 0, 0), null);
        assert.equal(getHyperlink(engine, 1, 0), null);

        engine.write("\x1b[1;1H\x1b]8;;https://open.test\x07X");
        assert.deepEqual(getHyperlink(engine, 0, 0), { id: "", url: "https://open.test" });
        engine.reset();
        assert.equal(getHyperlink(engine, 0, 0), null);
        engine.write("Y");
        assert.equal(readCell(engine.render(0, true).dirtyRows[0], 0).attrs & HYPERLINK_BIT, 0);

        engine.write("\x1b]8;;https://ris.test\x07Z\x1bcN");
        assert.equal(getHyperlink(engine, 0, 0), null);
        assert.equal(readCell(engine.render(0, true).dirtyRows[0], 0).attrs & HYPERLINK_BIT, 0);
    });
}

async function testOsc52WriteOnlyAndBounds(mod) {
    await withEngine(mod, { cols: 16, rows: 4, scrollbackCap: 10 }, (engine) => {
        assert.deepEqual(takeOsc52(engine), []);

        engine.write("\x1b]52;c;?\x07\x1b]52;p;?\x1b\\\x1b]52;;?\x07");
        assert.deepEqual(takeOsc52(engine), []);
        assert.equal(engine.takeReplies().byteLength, 0);

        const cafeB64 = Buffer.from("café", "utf8").toString("base64");
        engine.write(`\x1b]52;c;SGVsbG8sIHdvcmxkIQ==\x07\x1b]52;p;${cafeB64}\x1b\\\x1b]52;;b2s=\x07\x1b]52;c;\x07`);
        assert.deepEqual(takeOsc52(engine), [
            { selection: "c", text: "Hello, world!" },
            { selection: "p", text: "café" },
            { selection: "", text: "ok" },
            { selection: "c", text: "" },
        ]);
        assert.deepEqual(takeOsc52(engine), []);

        engine.write("\x1b[?1049h\x1b]52;c;YWx0\x07\x1b[?1049l");
        assert.deepEqual(takeOsc52(engine), [{ selection: "c", text: "alt" }]);

        engine.write("\x1b]52;c;abc\x07");
        engine.write("\x1b]52;c;!!!=\x07");
        engine.write("\x1b]52;c;A=AA\x07");
        engine.write("\x1b]52;c;===A\x07");
        engine.write("\x1b]52;c;====\x07");
        engine.write("\x1b]52;c;//8=\x07");
        engine.write(`\x1b]52;${"c".repeat(65)};b2s=\x07`);
        assert.deepEqual(takeOsc52(engine), []);
        assert.equal(engine.takeReplies().byteLength, 0);

        const hugeB64 = Buffer.from("A".repeat(6000), "utf8").toString("base64");
        engine.write(`\x1b]52;c;${hugeB64}\x07`);
        const hugeOutC = takeOsc52(engine);
        for (const item of hugeOutC) {
            assert.ok(Buffer.byteLength(item.text, "utf8") <= 4096);
        }
        engine.write(`\x1b]52;;${hugeB64}\x07`);
        const hugeOutEmpty = takeOsc52(engine);
        for (const item of hugeOutEmpty) {
            assert.ok(Buffer.byteLength(item.text, "utf8") <= 4096);
        }

        for (let i = 0; i < 20; i++) {
            const b64 = Buffer.from(`item-${i}`, "utf8").toString("base64");
            engine.write(`\x1b]52;c;${b64}\x07`);
        }
        const drained = takeOsc52(engine);
        assert.equal(drained.length, 16);
        assert.equal(drained[0].text, "item-4");
        assert.equal(drained[15].text, "item-19");

        engine.write("\x1b]52;c;b2s=\x07");
        engine.reset();
        assert.deepEqual(takeOsc52(engine), []);

        engine.write("\x1b]52;c;b2s=\x07\x1bc");
        assert.deepEqual(takeOsc52(engine), []);
    });
}

async function testOsc133MarksPruningAndCap(mod) {
    await withEngine(mod, { cols: 20, rows: 3, scrollbackCap: 2 }, (engine) => {
        assert.deepEqual(getPromptMarks(engine), []);
        assert.deepEqual(takePromptMarks(engine), []);

        engine.write("\x1b]133;A;cl=line\x07$ \x1b]133;B\x07ls\x1b]133;C\x1b\\\r\n");
        engine.write("out\r\n");
        engine.write("\x1b]133;D;0\x07\x1b]133;D;127\x07\x1b]133;D;-1\x07\x1b]133;D;1;aid=42\x07\x1b]133;D\x07\x1b]133;D;aid=9\x07\x1b]133;D;\x07\x1b]133;D;999999999999\x07");
        engine.write("\x1b]133;E\x07\x1b]133;AB\x07\x1b]133;\x07\x1b]133;a\x07");

        const expected = [
            { kind: "A", hasExit: false, exitCode: null, row: 0, col: 0 },
            { kind: "B", hasExit: false, exitCode: null, row: 0, col: 2 },
            { kind: "C", hasExit: false, exitCode: null, row: 0, col: 4 },
            { kind: "D", hasExit: true, exitCode: 0, row: 2, col: 0 },
            { kind: "D", hasExit: true, exitCode: 127, row: 2, col: 0 },
            { kind: "D", hasExit: true, exitCode: -1, row: 2, col: 0 },
            { kind: "D", hasExit: true, exitCode: 1, row: 2, col: 0 },
            { kind: "D", hasExit: false, exitCode: null, row: 2, col: 0 },
            { kind: "D", hasExit: false, exitCode: null, row: 2, col: 0 },
            { kind: "D", hasExit: false, exitCode: null, row: 2, col: 0 },
            { kind: "D", hasExit: false, exitCode: null, row: 2, col: 0 },
        ];
        assert.deepEqual(takePromptMarks(engine), expected);
        assert.deepEqual(takePromptMarks(engine), []);
        assert.deepEqual(getPromptMarks(engine), expected);

        engine.write("\x1b[?1049h\x1b]133;A\x07\x1b]133;D;9\x07\x1b[3J\x1b[?1049l");
        assert.deepEqual(getPromptMarks(engine), expected);
        assert.deepEqual(takePromptMarks(engine), []);

        engine.write("\r\n\x1b]133;A\x07L3\r\n\x1b]133;A\x07L4\r\n\x1b]133;A\x07L5");
        const frame = engine.render(0, false);
        assert.equal(frame.evictedCount, 1);
        const afterEvict = getPromptMarks(engine);
        assert.ok(afterEvict.every((m) => m.row >= 1));
        assert.equal(afterEvict[0].kind, "D");
        assert.equal(afterEvict[0].row, 2);
        assert.deepEqual(afterEvict.slice(-3), [
            { kind: "A", hasExit: false, exitCode: null, row: 3, col: 0 },
            { kind: "A", hasExit: false, exitCode: null, row: 4, col: 0 },
            { kind: "A", hasExit: false, exitCode: null, row: 5, col: 0 },
        ]);

        engine.write("\x1b[3J");
        const frameCleared = engine.render(0, false);
        assert.equal(frameCleared.evictedCount, 3);
        const afterClear = getPromptMarks(engine);
        assert.deepEqual(afterClear, [
            { kind: "A", hasExit: false, exitCode: null, row: 3, col: 0 },
            { kind: "A", hasExit: false, exitCode: null, row: 4, col: 0 },
            { kind: "A", hasExit: false, exitCode: null, row: 5, col: 0 },
        ]);
        const pendingAfterClear = takePromptMarks(engine);
        assert.deepEqual(pendingAfterClear, afterClear);

        engine.reset();
        assert.deepEqual(getPromptMarks(engine), []);
        assert.deepEqual(takePromptMarks(engine), []);
    });

    await withEngine(mod, { cols: 16, rows: 3, scrollbackCap: 10 }, (engine) => {
        for (let i = 0; i < 1100; i++) {
            engine.write(`\x1b]133;D;${i}\x07`);
        }
        const retained = getPromptMarks(engine);
        const pending = takePromptMarks(engine);
        assert.equal(retained.length, 1024);
        assert.equal(pending.length, 1024);
        assert.equal(retained[0].exitCode, 76);
        assert.equal(retained[1023].exitCode, 1099);
        assert.equal(pending[0].exitCode, 76);
        assert.equal(pending[1023].exitCode, 1099);

        engine.write("\x1bc");
        assert.deepEqual(getPromptMarks(engine), []);
        assert.deepEqual(takePromptMarks(engine), []);
    });

    await withEngine(mod, { cols: 8, rows: 2, scrollbackCap: 2 }, (engine) => {
        engine.write("\x1b]133;A\x07ABCDEF\r\n\x1b]133;A\x07GHIJKL\r\n\x1b]133;A\x07MNOPQR\r\n\x1b]133;D;0\x07STUVWX");
        engine.resize(3, 2);
        const frame = engine.render(0, false);
        const afterReflow = getPromptMarks(engine);
        assert.ok(frame.evictedCount >= 4);
        assert.ok(afterReflow.every((m) => m.row >= frame.evictedCount));
    });
}

async function testInvalidHandles(mod) {
    const instance = await WebAssembly.instantiate(mod, {});
    const e = instance.exports;
    assert.equal(e.term_get_hyperlink(0, 0, 0), 0);
    assert.equal(e.term_get_hyperlink(999, 0, 0), 0);
    assert.equal(e.term_take_osc52(0), 0);
    assert.equal(e.term_take_osc52(999), 0);
    assert.equal(e.term_get_prompt_marks(0), 0);
    assert.equal(e.term_get_prompt_marks(999), 0);
    assert.equal(e.term_take_prompt_marks(0), 0);
    assert.equal(e.term_take_prompt_marks(999), 0);
    assert.equal(e.term_live_bytes(), 0);
}

async function run() {
    const mod = await loadTermiganModule(wasmBytes);
    await testOsc8OpenCloseParamsAndAttrs(mod);
    await testOsc8BoundsValidationAndEdits(mod);
    await testOsc8TableCapGcScrollbackAltAndReset(mod);
    await testOsc52WriteOnlyAndBounds(mod);
    await testOsc133MarksPruningAndCap(mod);
    await testInvalidHandles(mod);
    console.log("Wave 2 OSC 8 / OSC 52 / OSC 133 tests passed.");
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
