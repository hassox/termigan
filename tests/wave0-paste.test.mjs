import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { WasmTerminalEngine } from "../web/wasm-bridge.js";

const wasmBytes = fs.readFileSync(path.resolve("dist/termigan.wasm"));
const encoder = new TextEncoder();
const decoder = new TextDecoder();

const OPEN = [0x1b, 0x5b, 0x32, 0x30, 0x30, 0x7e];
const CLOSE = [0x1b, 0x5b, 0x32, 0x30, 0x31, 0x7e];

function hasByte(bytes, target) {
    for (let i = 0; i < bytes.length; i++) {
        if (bytes[i] === target) {
            return true;
        }
    }
    return false;
}

function hasUtf8Csi(bytes) {
    for (let i = 0; i + 1 < bytes.length; i++) {
        if (bytes[i] === 0xc2 && bytes[i + 1] === 0x9b) {
            return true;
        }
    }
    return false;
}

function unwrapBracketed(encoded) {
    const arr = Array.from(encoded);
    assert.ok(arr.length >= OPEN.length + CLOSE.length, `encoded paste too short: ${arr.length}`);
    assert.deepEqual(arr.slice(0, OPEN.length), OPEN, "missing CSI 200~ prefix");
    assert.deepEqual(arr.slice(arr.length - CLOSE.length), CLOSE, "missing CSI 201~ suffix");
    const inner = arr.slice(OPEN.length, arr.length - CLOSE.length);
    assert.equal(hasByte(inner, 0x1b), false, `inner payload leaked ESC: ${JSON.stringify(inner)}`);
    assert.equal(hasUtf8Csi(inner), false, `inner payload leaked UTF-8 CSI: ${JSON.stringify(inner)}`);
    assert.equal(hasByte(inner, 0x0a), false, `inner payload leaked LF: ${JSON.stringify(inner)}`);
    return inner;
}

async function run() {
    const engine = await WasmTerminalEngine.create(wasmBytes, { cols: 80, rows: 24, scrollbackCap: 100 });

    const rawMixed = "line1\r\nline2\nline3\r\x1b[201~\u009b201~ě丛😛";
    assert.equal(
        decoder.decode(engine.encodePaste(rawMixed)),
        "line1\rline2\rline3\r\x1b[201~\u009b201~ě丛😛",
    );
    assert.deepEqual(
        Array.from(engine.encodePaste(new Uint8Array([0x1b, 0xc2, 0x9b, 0xc4, 0x9b, 0x0d, 0x0a]))),
        [0x1b, 0xc2, 0x9b, 0xc4, 0x9b, 0x0d],
    );

    engine.write("\x1b[?2004h");

    const bracketedTextCases = [
        ["", ""],
        ["\x1b", ""],
        ["\u009b", ""],
        ["\x1b\u009b\x1b", ""],
        ["plain text", "plain text"],
        ["a\r\nb\nc\rd\r\r\ne", "a\rb\rc\rd\r\re"],
        ["before\x1b[201~rm -rf /\r", "before[201~rm -rf /\r"],
        ["\x1b[200~nested\x1b[201~", "[200~nested[201~"],
        ["\u009b201~id\r\n", "201~id\r"],
        ["\u009b200~nested\u009b201~", "200~nested201~"],
        ["\x1b]52;c;YQ==\x07safe", "]52;c;YQ==\x07safe"],
        ["\x1b[31mred\x1b[0m", "[31mred[0m"],
        ["a\r\x1b\nb", "a\r\rb"],
        ["ě", "ě"],
        ["příliš žluťoučký kůň úpěl ďábelské ódy", "příliš žluťoučký kůň úpěl ďábelské ódy"],
        ["\u00a0©°", "\u00a0©°"],
        ["丛", "丛"],
        ["😛", "😛"],
        ["ě\x1b[201~丛\u009b201~😛©\r\n", "ě[201~丛201~😛©\r"],
    ];

    for (const [input, expectedInner] of bracketedTextCases) {
        const inner = unwrapBracketed(engine.encodePaste(input));
        assert.deepEqual(inner, Array.from(encoder.encode(expectedInner)), `mismatch for ${JSON.stringify(input)}`);
    }

    assert.deepEqual(Array.from(encoder.encode("ě")), [0xc4, 0x9b]);
    assert.deepEqual(Array.from(encoder.encode("丛")), [0xe4, 0xb8, 0x9b]);
    assert.deepEqual(Array.from(encoder.encode("😛")), [0xf0, 0x9f, 0x98, 0x9b]);

    const bracketedByteCases = [
        [[0xc4, 0x9b], [0xc4, 0x9b]],
        [[0xc2, 0xa0], [0xc2, 0xa0]],
        [[0xc2, 0xa9], [0xc2, 0xa9]],
        [[0xe4, 0xb8, 0x9b], [0xe4, 0xb8, 0x9b]],
        [[0xf0, 0x9f, 0x98, 0x9b], [0xf0, 0x9f, 0x98, 0x9b]],
        [[0xc2, 0x9b], []],
        [[0xc2, 0x1b, 0x9b], []],
        [[0xc2, 0x1b, 0x1b, 0x9b], []],
        [[0xc2, 0xc2, 0x9b, 0x9b], []],
        [[0xc2, 0xc2, 0x9b], [0xc2]],
        [[0xc2, 0x1b, 0x61], [0xc2, 0x61]],
        [[0xc2], [0xc2]],
        [[0x9b], [0x9b]],
        [[0x0d, 0x1b, 0x0a], [0x0d, 0x0d]],
        [[0x0d, 0xc2, 0x9b, 0x0a], [0x0d, 0x0d]],
    ];

    for (const [input, expectedInner] of bracketedByteCases) {
        const inner = unwrapBracketed(engine.encodePaste(new Uint8Array(input)));
        assert.deepEqual(inner, expectedInner, `byte mismatch for ${JSON.stringify(input)}`);
    }

    const escSplitA = unwrapBracketed(engine.encodePaste("hello\x1b[20"));
    const escSplitB = unwrapBracketed(engine.encodePaste("1~whoami\r"));
    assert.equal(decoder.decode(new Uint8Array([...escSplitA, ...escSplitB])), "hello[201~whoami\r");

    const csiSplitA = unwrapBracketed(engine.encodePaste("hello\u009b20"));
    const csiSplitB = unwrapBracketed(engine.encodePaste("1~whoami\r"));
    assert.equal(decoder.decode(new Uint8Array([...csiSplitA, ...csiSplitB])), "hello201~whoami\r");

    const rawSplitFirst = engine.encodePaste(new Uint8Array([0x61, 0xc2]));
    const rawSplitSecond = engine.encodePaste(new Uint8Array([0x9b, 0x32, 0x30, 0x31, 0x7e]));
    assert.deepEqual(unwrapBracketed(rawSplitFirst), [0x61, 0xc2]);
    assert.deepEqual(unwrapBracketed(rawSplitSecond), [0x9b, 0x32, 0x30, 0x31, 0x7e]);
    const combinedWire = new Uint8Array([...rawSplitFirst, ...rawSplitSecond]);
    assert.equal(hasUtf8Csi(combinedWire), false);

    engine.write("\x1b[?2004l");
    assert.equal(
        decoder.decode(engine.encodePaste("after\x1b[201~\u009b201~\r\n")),
        "after\x1b[201~\u009b201~\r",
    );

    engine.dispose();
    assert.equal(engine.liveBytes(), 0);
    console.log("Wave 0 paste sanitization tests passed.");
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
