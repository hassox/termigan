import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { WasmTerminalEngine, decodeFrame, loadTermiganModule, readCell } from "../web/wasm-bridge.js";

const wasmBytes = fs.readFileSync(path.resolve("dist/termigan.wasm"));
const textDecoder = new TextDecoder();

function ulKey(row, col) {
    return ((row << 16) | col) >>> 0;
}

function renderRaw(engine, scrollOffset = 0, forceFull = false) {
    const len = engine._exports.term_render(engine._handle, scrollOffset >>> 0, forceFull ? 1 : 0);
    return engine._readAndFreeOut(len);
}

function cellText(frame, row, col) {
    const cell = readCell(row, col);
    assert.ok(cell, `missing cell at col ${col}`);
    if ((cell.cp & 0x80000000) !== 0) {
        return frame.graphemes.get(cell.cp & 0x7fffffff);
    }
    return String.fromCodePoint(cell.cp);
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

async function testUnicodeWidths(mod) {
    const wideSamples = [
        0x2705,
        0x274c,
        0x26a1,
        0x2b50,
        0x23f3,
        0x231a,
        0x231b,
        0x23e9,
        0x23f0,
        0x2728,
        0x270a,
        0x270b,
        0x274e,
        0x2753,
        0x2757,
        0x2795,
        0x27b0,
        0x27bf,
        0x2b1b,
        0x2b55,
        0x1f004,
        0x1f0cf,
        0x1f170,
        0x1f1fa,
        0x1f600,
        0x1fa70,
        0x1faf8,
        0x4e2d,
        0xac00,
        0xff21,
        0x20000,
    ];
    await withEngine(mod, { cols: 8, rows: 2, scrollbackCap: 4 }, (engine) => {
        for (const cp of wideSamples) {
            engine.reset();
            engine.write(String.fromCodePoint(cp));
            const frame = engine.render(0, true);
            const c0 = readCell(frame.dirtyRows[0], 0);
            const c1 = readCell(frame.dirtyRows[0], 1);
            assert.equal(c0.cp, cp, `expected cp 0x${cp.toString(16)}`);
            assert.equal(c0.width, 2, `expected width 2 for 0x${cp.toString(16)}`);
            assert.equal(c1.width, 0, `expected continuation width 0 for 0x${cp.toString(16)}`);
            assert.equal(frame.cursorCol, 2, `expected cursor at col 2 for 0x${cp.toString(16)}`);
        }

        const narrowSamples = [0x0041, 0x00ad, 0x2500, 0x250c, 0x2588, 0x2592, 0x303f];
        for (const cp of narrowSamples) {
            engine.reset();
            engine.write(String.fromCodePoint(cp));
            const frame = engine.render(0, true);
            assert.equal(readCell(frame.dirtyRows[0], 0).width, 1, `expected width 1 for 0x${cp.toString(16)}`);
            assert.equal(frame.cursorCol, 1, `expected cursor at col 1 for 0x${cp.toString(16)}`);
        }

        const zeroWidthSamples = [
            0x0301,
            0x05b0,
            0x064e,
            0x094d,
            0x0e34,
            0x1161,
            0x1ab0,
            0x1dc0,
            0x200b,
            0x200d,
            0x2060,
            0x20d0,
            0x302a,
            0x3099,
            0xfe0f,
            0xfe20,
            0xfeff,
            0xe0100,
        ];
        for (const cp of zeroWidthSamples) {
            engine.reset();
            engine.write("a" + String.fromCodePoint(cp));
            const frame = engine.render(0, true);
            assert.equal(frame.cursorCol, 1, `expected zero-width advance for 0x${cp.toString(16)}`);
            assert.equal(cellText(frame, frame.dirtyRows[0], 0), "a" + String.fromCodePoint(cp));
        }
    });
}

async function testGraphemeClustersAndReflow(mod) {
    await withEngine(mod, { cols: 16, rows: 4, scrollbackCap: 20 }, (engine) => {
        engine.write("\u0301");
        let frame = engine.render(0, true);
        assert.equal(frame.cursorCol, 0);
        assert.equal(frame.graphemes.size, 0);

        engine.reset();
        const asciiRaw = renderRaw(engine, 0, true);
        assert.equal(asciiRaw[31], 0);
        assert.equal(asciiRaw.byteLength, 44 + 4 * (5 + 16 * 16));
        const asciiFrame = decodeFrame(asciiRaw);
        assert.equal(asciiFrame.reverseVideo, false);
        assert.equal(asciiFrame.graphemes.size, 0);
        assert.equal(asciiFrame.ulColors.size, 0);

        engine.write("e\u0301a\u0302\u0301\u304b\u3099");
        frame = engine.render(0, true);
        const r0 = frame.dirtyRows[0];
        assert.equal(frame.cursorCol, 4);
        assert.equal(cellText(frame, r0, 0), "e\u0301");
        assert.equal(cellText(frame, r0, 1), "a\u0302\u0301");
        assert.equal(cellText(frame, r0, 2), "\u304b\u3099");
        assert.equal(readCell(r0, 2).width, 2);
        assert.equal(readCell(r0, 3).width, 0);
        assert.equal(engine.getText(0, 0, 0, 15), "e\u0301a\u0302\u0301\u304b\u3099");

        engine.reset();
        const coder = "\u{1f468}\u200d\u{1f4bb}";
        const kiss = "\u{1f469}\u200d\u2764\ufe0f\u200d\u{1f48b}\u200d\u{1f468}";
        const wave = "\u{1f44b}\u{1f3fd}";
        const sun = "\u2600\ufe0f";
        engine.write(`${coder}${kiss}${wave}${sun} \u0301`);
        const raw = renderRaw(engine, 0, true);
        assert.equal(raw[31] & 2, 2);
        assert.throws(() => decodeFrame(raw.subarray(0, raw.byteLength - 1)), /Truncated/);
        frame = decodeFrame(raw);
        const er = frame.dirtyRows[0];
        assert.equal(frame.cursorCol, 8);
        assert.equal(readCell(er, 0).width, 2);
        assert.equal(readCell(er, 1).width, 0);
        assert.equal(cellText(frame, er, 0), coder);
        assert.equal(cellText(frame, er, 2), kiss);
        assert.equal(cellText(frame, er, 4), wave);
        assert.equal(readCell(er, 6).width, 1);
        assert.equal(cellText(frame, er, 6), sun);
        assert.equal(cellText(frame, er, 7), " \u0301");
        assert.equal(engine.getText(0, 0, 0, 15), `${coder}${kiss}${wave}${sun} \u0301`);

        engine.resize(5, 4);
        engine.resize(16, 4);
        assert.equal(engine.getText(0, 0, 0, 15), `${coder}${kiss}${wave}${sun} \u0301`);
        const afterReflow = engine.render(0, true);
        assert.equal(readCell(afterReflow.dirtyRows[0], 1).cp, 0);
        assert.equal(readCell(afterReflow.dirtyRows[0], 1).width, 0);

        engine.reset();
        engine.write("\u{1f3fd}A\u{1f3fd}");
        frame = engine.render(0, true);
        assert.equal(readCell(frame.dirtyRows[0], 0).cp, 0x1f3fd);
        assert.equal(readCell(frame.dirtyRows[0], 0).width, 2);
        assert.equal(readCell(frame.dirtyRows[0], 2).cp, 0x41);
        assert.equal(readCell(frame.dirtyRows[0], 3).cp, 0x1f3fd);
        assert.equal(readCell(frame.dirtyRows[0], 3).width, 2);

        engine.reset();
        engine.resize(4, 3);
        engine.write("abce\u0301");
        frame = engine.render(0, true);
        assert.equal(frame.cursorRow, 0);
        assert.equal(frame.cursorCol, 3);
        assert.equal(cellText(frame, frame.dirtyRows[0], 3), "e\u0301");

        engine.reset();
        engine.write("ab\u{1f468}\u200d\u{1f4bb}");
        frame = engine.render(0, true);
        assert.equal(frame.cursorRow, 0);
        assert.equal(frame.cursorCol, 3);
        assert.equal(readCell(frame.dirtyRows[0], 2).width, 2);
        assert.equal(readCell(frame.dirtyRows[0], 3).width, 0);
        assert.equal(cellText(frame, frame.dirtyRows[0], 2), coder);

        engine.reset();
        engine.write("x" + "\u0301".repeat(25));
        frame = engine.render(0, true);
        assert.equal(cellText(frame, frame.dirtyRows[0], 0), "x" + "\u0301".repeat(15));
    });

    await withEngine(mod, { cols: 80, rows: 4, scrollbackCap: 10 }, (engine) => {
        engine.write("e\u0301");
        const chunk = "a\u0300".repeat(40);
        for (let i = 0; i < 110; i++) {
            engine.write("\x1b[2;1H" + chunk);
        }
        const full = engine.render(0, true);
        assert.equal(cellText(full, full.dirtyRows[0], 0), "e\u0301");
        assert.equal(readCell(full.dirtyRows[1], 39).cp, 0x61);

        engine.write("\x1bcZ\u0308");
        const afterRis = engine.render(0, true);
        assert.equal(cellText(afterRis, afterRis.dirtyRows[0], 0), "Z\u0308");
    });
}

async function testExtendedSgrAndUlColor(mod) {
    await withEngine(mod, { cols: 24, rows: 3, scrollbackCap: 10 }, (engine) => {
        engine.write(
            "\x1b[4mA" +
            "\x1b[4:1mB" +
            "\x1b[4:2mC" +
            "\x1b[21mD" +
            "\x1b[4:3mE" +
            "\x1b[4:4mF" +
            "\x1b[4:5mG" +
            "\x1b[4:6mH" +
            "\x1b[4:0mI" +
            "\x1b[4:3m\x1b[24mJ" +
            "\x1b[4:3m\x1b[4:mK" +
            "\x1b[53mL" +
            "\x1b[55mM",
        );
        const f = engine.render(0, true);
        const r0 = f.dirtyRows[0];
        assert.equal(readCell(r0, 0).attrs, 8 | (1 << 9));
        assert.equal(readCell(r0, 1).attrs, 8 | (1 << 9));
        assert.equal(readCell(r0, 2).attrs, 8 | (2 << 9));
        assert.equal(readCell(r0, 3).attrs, 8 | (2 << 9));
        assert.equal(readCell(r0, 4).attrs, 8 | (3 << 9));
        assert.equal(readCell(r0, 5).attrs, 8 | (4 << 9));
        assert.equal(readCell(r0, 6).attrs, 8 | (5 << 9));
        assert.equal(readCell(r0, 7).attrs, 8 | (5 << 9));
        assert.equal(readCell(r0, 8).attrs, 0);
        assert.equal(readCell(r0, 9).attrs, 0);
        assert.equal(readCell(r0, 10).attrs, 0);
        assert.equal(readCell(r0, 11).attrs, 256);
        assert.equal(readCell(r0, 12).attrs, 0);
        for (let c = 0; c <= 12; c++) {
            assert.equal(readCell(r0, c).attrs & 4096, 0);
        }

        engine.reset();
        engine.write(
            "\x1b[58;5;196mA" +
            "\x1b[58;2;10;20;30mB" +
            "\x1b[58:5:42mC" +
            "\x1b[58:2:40;1m" +
            "\x1b[0;58:2:50:60:70mD" +
            "\x1b[58:2:0:80:90:100mE" +
            "\x1b[59mF" +
            "\x1b[58;5;9m\x1b[0mG" +
            "\x1b[58;5mH" +
            "\x1b[58;2;1;2mI",
        );
        const raw = renderRaw(engine, 0, true);
        assert.equal(raw[31] & 4, 4);
        const uf = decodeFrame(raw);
        assert.deepEqual(uf.ulColors.get(ulKey(0, 0)), { kind: 1, r: 196, g: 0, b: 0 });
        assert.deepEqual(uf.ulColors.get(ulKey(0, 1)), { kind: 2, r: 10, g: 20, b: 30 });
        assert.deepEqual(uf.ulColors.get(ulKey(0, 2)), { kind: 1, r: 42, g: 0, b: 0 });
        assert.deepEqual(uf.ulColors.get(ulKey(0, 3)), { kind: 2, r: 50, g: 60, b: 70 });
        assert.deepEqual(uf.ulColors.get(ulKey(0, 4)), { kind: 2, r: 80, g: 90, b: 100 });
        assert.equal(uf.ulColors.has(ulKey(0, 5)), false);
        assert.equal(uf.ulColors.has(ulKey(0, 6)), false);
        assert.equal(uf.ulColors.has(ulKey(0, 7)), false);
        assert.equal(uf.ulColors.has(ulKey(0, 8)), false);
        assert.equal(uf.ulColors.size, 5);

        engine.resize(4, 4);
        const reflowed = engine.render(0, true);
        assert.deepEqual(reflowed.ulColors.get(ulKey(1, 0)), { kind: 2, r: 80, g: 90, b: 100 });

        engine.reset();
        engine.write("\x1b[?5h\x1b[4:3;58:2::255:128:0me\u0301\x1b[0m");
        const combinedRaw = renderRaw(engine, 0, true);
        assert.equal(combinedRaw[31], 7);
        const combined = decodeFrame(combinedRaw);
        assert.equal(combined.reverseVideo, true);
        assert.equal(cellText(combined, combined.dirtyRows[0], 0), "e\u0301");
        assert.deepEqual(combined.ulColors.get(ulKey(0, 0)), { kind: 2, r: 255, g: 128, b: 0 });
        assert.throws(() => decodeFrame(combinedRaw.subarray(0, combinedRaw.byteLength - 1)), /Truncated/);

        const emptyAfterClean = renderRaw(engine, 0, false);
        assert.equal(emptyAfterClean.byteLength, 44);
        assert.equal(emptyAfterClean[31], 1);
    });
}

async function testReverseVideoTabStopsAndDecstr(mod) {
    await withEngine(mod, { cols: 20, rows: 5, scrollbackCap: 10 }, (engine) => {
        engine.write("\x1b[?5$p");
        assert.equal(textDecoder.decode(engine.takeReplies()), "\x1b[?5;2$y");
        engine.render(0, true);

        engine.write("\x1b[?5h\x1b[?5$p");
        assert.equal(textDecoder.decode(engine.takeReplies()), "\x1b[?5;1$y");
        const fRev = engine.render(0, false);
        assert.equal(fRev.reverseVideo, true);
        assert.equal(fRev.dirtyRows.length, 5);

        engine.write("\x1b[?5l\x1b[?5$p");
        assert.equal(textDecoder.decode(engine.takeReplies()), "\x1b[?5;2$y");
        const fNorm = engine.render(0, false);
        assert.equal(fNorm.reverseVideo, false);
        assert.equal(fNorm.dirtyRows.length, 5);

        engine.reset();
        engine.write("\t");
        assert.equal(engine.render(0, false).cursorCol, 8);
        engine.write("\t");
        assert.equal(engine.render(0, false).cursorCol, 16);
        engine.write("\t");
        assert.equal(engine.render(0, false).cursorCol, 19);

        engine.write("\x1b[3g\r\t");
        assert.equal(engine.render(0, false).cursorCol, 19);

        engine.write("\x1b[1;4H\x1bH\x1b[1;12H\x1bH\r");
        engine.write("\t");
        assert.equal(engine.render(0, false).cursorCol, 3);
        engine.write("\t");
        assert.equal(engine.render(0, false).cursorCol, 11);
        engine.write("\x1b[Z");
        assert.equal(engine.render(0, false).cursorCol, 3);
        engine.write("\x1b[Z");
        assert.equal(engine.render(0, false).cursorCol, 0);
        engine.write("\x1b[2I");
        assert.equal(engine.render(0, false).cursorCol, 11);
        engine.write("\x1b[1;19H\x1b[2Z");
        assert.equal(engine.render(0, false).cursorCol, 3);

        engine.write("\x1b[0g\r\t");
        assert.equal(engine.render(0, false).cursorCol, 11);
        engine.write("\x1b[g\r\t");
        assert.equal(engine.render(0, false).cursorCol, 19);

        engine.write("\x1b[1;6H\x1bH");
        engine.resize(28, 5);
        engine.write("\r\t");
        assert.equal(engine.render(0, false).cursorCol, 5);
        engine.write("\t");
        assert.equal(engine.render(0, false).cursorCol, 24);
        engine.resize(10, 5);
        engine.write("\r\x1b[999999I");
        assert.equal(engine.render(0, false).cursorCol, 9);
        engine.write("\x1b[999999Z");
        assert.equal(engine.render(0, false).cursorCol, 0);

        engine.reset();
        engine.resize(20, 4);
        engine.setDefaultColors([0x11, 0x22, 0x33], [0xaa, 0xbb, 0xcc]);
        engine.write("SB0\r\nSB1\r\nSB2\r\nLIVEe\u0301\r\nKEEP");
        engine.write("\x1b[2;3r\x1b[2;5H\x1b[1;4:3;53;31;58;5;9m\x1b7");
        engine.write("\x1b[?1h\x1b[?5h\x1b[?7l\x1b[?25l\x1b[?1004h\x1b[?2004h\x1b[?2026h\x1b[4h\x1b(0");
        engine.write("\x1b[>1u\x1b[>4;2m\x1b[3g\x1b[1;4H\x1bH");
        engine.render(0, false);

        engine.write("\x1b[!p");
        const afterDecstr = engine.render(0, false);
        assert.equal(afterDecstr.altScreen, false);
        assert.equal(afterDecstr.scrollbackLen, 1);
        assert.equal(afterDecstr.cursorRow, 0);
        assert.equal(afterDecstr.cursorCol, 3);
        assert.equal(afterDecstr.reverseVideo, false);
        assert.equal(afterDecstr.cursorVisible, true);
        assert.equal(afterDecstr.appCursorKeys, false);
        assert.equal(afterDecstr.bracketedPaste, false);
        assert.equal(afterDecstr.focusReporting, false);
        assert.equal(afterDecstr.syncOutput, false);
        assert.equal(afterDecstr.dirtyRows.length, 4);
        assert.equal(engine.getText(0, 0, 0, 19), "SB0");
        assert.equal(engine.getText(3, 0, 3, 19), "LIVEe\u0301");

        engine.write("\x1b[?u\x1b[?4m\x1b]10;?\x07\x1b]11;?\x07\x1b[4$p");
        assert.equal(
            textDecoder.decode(engine.takeReplies()),
            "\x1b[?0u\x1b[>4;0m\x1b]10;rgb:1111/2222/3333\x07\x1b]11;rgb:aaaa/bbbb/cccc\x07\x1b[4;2$y",
        );

        engine.write("\r\t");
        assert.equal(engine.render(0, false).cursorCol, 8);
        engine.write("\x1b8q");
        const qFrame = engine.render(0, true);
        assert.equal(readCell(qFrame.dirtyRows[0], 0).cp, 0x71);
        assert.equal(readCell(qFrame.dirtyRows[0], 0).attrs, 0);
        assert.equal(readCell(qFrame.dirtyRows[0], 0).fgKind, 0);
        assert.equal(qFrame.ulColors.size, 0);

        engine.write("\x1b[4;1H\n");
        assert.equal(engine.render(0, false).scrollbackLen, 2);

        engine.write("\x1b[?1049hALT\x1b[?5h\x1b[!p");
        const altDecstr = engine.render(0, false);
        assert.equal(altDecstr.altScreen, true);
        assert.equal(altDecstr.reverseVideo, false);
        assert.equal(engine.getText(0, 0, 0, 19), "ALT");
    });
}

async function run() {
    const mod = await loadTermiganModule(wasmBytes);
    await testUnicodeWidths(mod);
    await testGraphemeClustersAndReflow(mod);
    await testExtendedSgrAndUlColor(mod);
    await testReverseVideoTabStopsAndDecstr(mod);
    console.log("Wave 2 Track 3 (T16, T23) tests passed.");
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
