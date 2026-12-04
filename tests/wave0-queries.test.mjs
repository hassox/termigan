import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { WasmTerminalEngine, parseCssColorToRgb } from "../web/wasm-bridge.js";

const wasmBytes = fs.readFileSync(path.resolve("dist/termigan.wasm"));
const decoder = new TextDecoder();

function replyText(engine) {
    return decoder.decode(engine.takeReplies());
}

async function run() {
    assert.deepEqual(parseCssColorToRgb("#0f1117", [0, 0, 0]), [15, 17, 23]);
    assert.deepEqual(parseCssColorToRgb("#e6edf3", [0, 0, 0]), [230, 237, 243]);
    assert.deepEqual(parseCssColorToRgb("#abc", [0, 0, 0]), [170, 187, 204]);
    assert.deepEqual(parseCssColorToRgb("#12345680", [0, 0, 0]), [18, 52, 86]);
    assert.deepEqual(parseCssColorToRgb("rgb(12, 34, 56)", [0, 0, 0]), [12, 34, 56]);
    assert.deepEqual(parseCssColorToRgb("rgba(255, 0, 128, 0.5)", [0, 0, 0]), [255, 0, 128]);
    assert.deepEqual(parseCssColorToRgb("rgb(1 2 3 / 0.5)", [0, 0, 0]), [1, 2, 3]);
    assert.deepEqual(parseCssColorToRgb("invalid", [9, 8, 7]), [9, 8, 7]);

    const engine = await WasmTerminalEngine.create(wasmBytes, { cols: 40, rows: 10, scrollbackCap: 50 });

    engine.write("\x1b]10;?\x07");
    assert.equal(replyText(engine), "\x1b]10;rgb:e6e6/eded/f3f3\x07");

    engine.write("\x1b]11;?\x1b\\");
    assert.equal(replyText(engine), "\x1b]11;rgb:0f0f/1111/1717\x1b\\");

    engine.setDefaultColors([0x12, 0xab, 0x00], [0xff, 0xfe, 0x05]);
    engine.write("\x1b]10;?\x1b\\\x1b]11;?\x07");
    assert.equal(
        replyText(engine),
        "\x1b]10;rgb:1212/abab/0000\x1b\\\x1b]11;rgb:ffff/fefe/0505\x07",
    );

    engine.reset();
    engine.write("\x1b]10;?\x07");
    assert.equal(replyText(engine), "\x1b]10;rgb:1212/abab/0000\x07");

    engine.write("\x1bc\x1b]11;?\x07");
    assert.equal(replyText(engine), "\x1b]11;rgb:ffff/fefe/0505\x07");

    engine.write("\x1b]10;rgb:0000/0000/0000\x07");
    assert.equal(replyText(engine), "");

    engine.write("HI");
    const before = engine.render(0, true);
    engine.write(
        "\x1b[?1$p\x1b[?6$p\x1b[?7$p\x1b[?25$p\x1b[?1000$p\x1b[?1002$p\x1b[?1003$p\x1b[?1004$p\x1b[?1006$p\x1b[?1048$p\x1b[?1049$p\x1b[?2004$p\x1b[?2026$p\x1b[?9999$p\x1b[4$p\x1b[99$p",
    );
    assert.equal(
        replyText(engine),
        "\x1b[?1;2$y\x1b[?6;2$y\x1b[?7;1$y\x1b[?25;1$y\x1b[?1000;2$y\x1b[?1002;2$y\x1b[?1003;2$y\x1b[?1004;2$y\x1b[?1006;2$y\x1b[?1048;2$y\x1b[?1049;2$y\x1b[?2004;2$y\x1b[?2026;2$y\x1b[?9999;0$y\x1b[4;2$y\x1b[99;0$y",
    );

    const after = engine.render(0, false);
    assert.equal(after.cursorRow, before.cursorRow);
    assert.equal(after.cursorCol, before.cursorCol);
    assert.equal(after.dirtyRows.length, 0);

    engine.write("\x1b[?1h\x1b[?6h\x1b[?7l\x1b[?25l\x1b[?1003h\x1b[?1006h\x1b[?1049h\x1b[?2004h\x1b[4h");
    engine.write("\x1b[?1$p\x1b[?6$p\x1b[?7$p\x1b[?25$p\x1b[?1000$p\x1b[?1003$p\x1b[?1006$p\x1b[?1047$p\x1b[?1049$p\x1b[?2004$p\x1b[4$p");
    assert.equal(
        replyText(engine),
        "\x1b[?1;1$y\x1b[?6;1$y\x1b[?7;2$y\x1b[?25;2$y\x1b[?1000;2$y\x1b[?1003;1$y\x1b[?1006;1$y\x1b[?1047;1$y\x1b[?1049;1$y\x1b[?2004;1$y\x1b[4;1$y",
    );

    engine.write("\x1b[?1$l\x1b[?1$p");
    assert.equal(replyText(engine), "\x1b[?1;1$y");

    engine.dispose();
    assert.equal(engine.liveBytes(), 0);
    console.log("Wave 0 T18 color and DECRQM query tests passed.");
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
