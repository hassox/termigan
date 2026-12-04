import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { WasmTerminalEngine } from "../web/wasm-bridge.js";

const DEFAULT_SEED = 0x5445524d;
const DEFAULT_ITERS = 10000;
const MIN_COLS = 1;
const MAX_COLS = 1024;
const MIN_ROWS = 2;
const MAX_ROWS = 512;

const textEncoder = new TextEncoder();

function parseNonNegativeInt(raw, flagName) {
    if (!/^(?:0x[0-9a-f]+|\d+)$/i.test(raw)) {
        throw new Error(`Invalid integer for ${flagName}: ${raw}`);
    }
    const parsed = Number(raw);
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
        throw new Error(`Out-of-range integer for ${flagName}: ${raw}`);
    }
    return parsed;
}

function parseArgs(argv) {
    let seed = DEFAULT_SEED;
    let iters = DEFAULT_ITERS;

    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg.startsWith("--seed=")) {
            seed = parseNonNegativeInt(arg.slice("--seed=".length), "--seed") >>> 0;
        } else if (arg === "--seed" && i + 1 < argv.length) {
            seed = parseNonNegativeInt(argv[++i], "--seed") >>> 0;
        } else if (arg.startsWith("--iters=")) {
            iters = parseNonNegativeInt(arg.slice("--iters=".length), "--iters");
        } else if (arg === "--iters" && i + 1 < argv.length) {
            iters = parseNonNegativeInt(argv[++i], "--iters");
        } else {
            throw new Error(`Unknown argument: ${arg}`);
        }
    }

    return { seed, iters };
}

function createPrng(initialSeed) {
    let state = initialSeed >>> 0;
    function nextU32() {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return (t ^ (t >>> 14)) >>> 0;
    }
    function int(min, maxInclusive) {
        const span = maxInclusive - min + 1;
        return min + (nextU32() % span);
    }
    function pick(items) {
        return items[nextU32() % items.length];
    }
    function bool(numerator = 1, denominator = 2) {
        return (nextU32() % denominator) < numerator;
    }
    return { nextU32, int, pick, bool };
}

const MALFORMED_UTF8 = [
    [0x80],
    [0xbf],
    [0x80, 0x80, 0xbf],
    [0xc0, 0x80],
    [0xc0, 0xaf],
    [0xc1, 0xbf],
    [0xc2],
    [0xc2, 0x20],
    [0xe0, 0x80, 0xaf],
    [0xe0, 0x9f, 0xbf],
    [0xe0, 0xa0],
    [0xe1, 0x80],
    [0xed, 0xa0, 0x80],
    [0xed, 0xad, 0xbf],
    [0xed, 0xb0, 0x80],
    [0xed, 0xbf, 0xbf],
    [0xf0, 0x80, 0x80, 0xaf],
    [0xf0, 0x8f, 0xbf, 0xbf],
    [0xf0, 0x90, 0x80],
    [0xf4, 0x90, 0x80, 0x80],
    [0xf5, 0x80, 0x80, 0x80],
    [0xf8, 0x88, 0x80, 0x80, 0x80],
    [0xfc, 0x84, 0x80, 0x80, 0x80, 0x80],
    [0xfe],
    [0xff],
    [0xfe, 0xff, 0xc0, 0xed, 0xa0, 0x80, 0xf4, 0x9f, 0xbf, 0xbf],
];

const VALID_UNICODE_SAMPLES = [
    "Hello, world!",
    "\u00e9\u00f1\u00fc\u00df",
    "\u6f22\u5b57\u65e5\u672c\u8a9e",
    "\ud83d\ude80\ud83d\udd25\u2728",
    "e\u0301a\u0300\u0302o\u0308",
    "\u2500\u2502\u250c\u2510\u2514\u2518",
    "\uff10\uff11\uff21\uff22",
    "a\t\r\nb\x08c\x0bd\x0ce",
];

const CSI_PREFIXES = ["", "?", ">", "<", "=", "!"];
const CSI_INTERMEDIATES = ["", " ", "!", '"', "$", "'"];
const CSI_FINALS = [
    "@", "A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M",
    "P", "S", "T", "X", "Z", "`", "a", "b", "c", "d", "e", "f", "g", "h",
    "l", "m", "n", "p", "q", "r", "s", "t", "u",
];
const HUGE_PARAMS = [
    "", "0", "1", "2", "7", "24", "80", "255", "1000", "1002", "1003", "1006",
    "1049", "2004", "65535", "999999", "2147483647", "4294967295",
    "99999999999999999999",
];
const COLON_SGR_SEQUENCES = [
    "\x1b[38:2::255:128:0m",
    "\x1b[48:2:0:12:34:56m",
    "\x1b[38:5:196m",
    "\x1b[48:5:999m",
    "\x1b[4:0m",
    "\x1b[4:3;58:2::10:20:30m",
    "\x1b[38:2:1:2:3:4:5:6:7m",
    "\x1b[:::::;38:99999999:0;1;3;4;7;9m",
    "\x1b[38:6:255:0:0:128;48:1m",
    "\x1b[0:1:2;38::255::0m",
];
const DEVICE_QUERIES = [
    "\x1b[c",
    "\x1b[0c",
    "\x1b[>c",
    "\x1b[>0c",
    "\x1b[5n",
    "\x1b[6n",
    "\x1b[?6n",
    "\x1b[?1$p",
    "\x1b[?7$p",
    "\x1b[?1000$p",
    "\x1b[?1006$p",
    "\x1b[?1049$p",
    "\x1b[?2004$p",
    "\x1b[?2026$p",
    "\x1b[?9999$p",
    "\x1b[4$p",
    "\x1b]10;?\x07",
    "\x1b]11;?\x1b\\",
    "\x1b]12;?\x07",
    "\x1b[18t",
];
const MODE_AND_ESC_SEQUENCES = [
    "\x1b[?1049h",
    "\x1b[?1049l",
    "\x1b[?47h",
    "\x1b[?47l",
    "\x1b[?1047h",
    "\x1b[?1047l",
    "\x1b[?1h",
    "\x1b[?1l",
    "\x1b[?6h",
    "\x1b[?6l",
    "\x1b[?7h",
    "\x1b[?7l",
    "\x1b[?25h",
    "\x1b[?25l",
    "\x1b[?1000h",
    "\x1b[?1002h",
    "\x1b[?1003h",
    "\x1b[?1006h",
    "\x1b[?1000l",
    "\x1b[?1002l",
    "\x1b[?1003l",
    "\x1b[?1006l",
    "\x1b[?2004h",
    "\x1b[?2004l",
    "\x1b7",
    "\x1b8",
    "\x1bD",
    "\x1bE",
    "\x1bH",
    "\x1bM",
    "\x1bc",
    "\x1b[!p",
    "\x1b(0",
    "\x1b(B",
    "\x1b=",
    "\x1b>",
];
const KEY_NAMES = [
    "", "a", "Z", "0", " ", "`", "\t", "Enter", "Escape", "Backspace", "Tab",
    "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End",
    "PageUp", "PageDown", "Insert", "Delete", "F1", "F4", "F5", "F12",
    "\u00e9", "\u6f22", "\ud83d\ude80", "UnknownKeyName", "x".repeat(64),
];
const PASTE_SAMPLES = [
    "",
    "plain paste",
    "line1\nline2\r\nline3",
    "escape\x1b[201~injected\x1b[200~text",
    "c1\x9b201~injected",
    "nul\x00bel\x07esc\x1bdel\x7f",
    "\u6f22\ud83d\ude80".repeat(32),
];

function generateRawBytes(rng, maxLen) {
    const len = rng.int(0, maxLen);
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
        out[i] = rng.nextU32() & 0xff;
    }
    return out;
}

function generateMalformedUtf8Chunk(rng) {
    const parts = [];
    const count = rng.int(1, 6);
    for (let i = 0; i < count; i++) {
        if (rng.bool(3, 5)) {
            parts.push(...rng.pick(MALFORMED_UTF8));
        } else if (rng.bool(1, 2)) {
            parts.push(...textEncoder.encode(rng.pick(VALID_UNICODE_SAMPLES)));
        } else {
            parts.push(rng.int(0, 255));
        }
    }
    return new Uint8Array(parts);
}

function generateCsiSequence(rng) {
    const useC1 = rng.bool(1, 6);
    const prefix = rng.pick(CSI_PREFIXES);
    const paramCount = rng.bool(1, 5) ? rng.int(16, 48) : rng.int(0, 6);
    const params = [];
    for (let i = 0; i < paramCount; i++) {
        const sep = rng.bool(1, 4) ? ":" : ";";
        const val = rng.bool(1, 2) ? rng.pick(HUGE_PARAMS) : String(rng.int(0, 300));
        if (i > 0) {
            params.push(sep);
        }
        params.push(val);
    }
    const inter = rng.bool(1, 4) ? rng.pick(CSI_INTERMEDIATES) : "";
    const final = rng.pick(CSI_FINALS);
    const body = `${prefix}${params.join("")}${inter}${final}`;
    const bodyBytes = textEncoder.encode(body);
    if (useC1) {
        const out = new Uint8Array(1 + bodyBytes.length);
        out[0] = 0x9b;
        out.set(bodyBytes, 1);
        return out;
    }
    const out = new Uint8Array(2 + bodyBytes.length);
    out[0] = 0x1b;
    out[1] = 0x5b;
    out.set(bodyBytes, 2);
    return out;
}

function generateStringSequence(rng) {
    const kind = rng.int(0, 4);
    const intro = kind === 0
        ? [0x1b, 0x5d]
        : kind === 1
            ? [0x1b, 0x50]
            : kind === 2
                ? [0x1b, 0x5f]
                : kind === 3
                    ? [0x9d]
                    : [0x90];
    const isLong = rng.bool(1, 10);
    const payloadLen = isLong ? rng.int(512, 4096) : rng.int(0, 96);
    const codePrefix = kind === 0 || kind === 3
        ? textEncoder.encode(`${rng.pick(["0", "1", "2", "4", "8", "10", "11", "52", "133", "999999"])};`)
        : new Uint8Array(0);
    const terminatorChoice = rng.int(0, 5);
    const terminator = terminatorChoice === 0
        ? [0x07]
        : terminatorChoice === 1
            ? [0x1b, 0x5c]
            : terminatorChoice === 2
                ? [0x9c]
                : terminatorChoice === 3
                    ? [0x18]
                    : terminatorChoice === 4
                        ? [0x1a]
                        : [];
    const out = new Uint8Array(intro.length + codePrefix.length + payloadLen + terminator.length);
    let pos = 0;
    out.set(intro, pos);
    pos += intro.length;
    out.set(codePrefix, pos);
    pos += codePrefix.length;
    for (let i = 0; i < payloadLen; i++) {
        out[pos++] = rng.bool(4, 5) ? rng.int(0x20, 0x7e) : rng.int(0, 0xff);
    }
    out.set(terminator, pos);
    return out;
}

function generateScrollOrPrintableBurst(rng) {
    const lines = rng.int(1, 12);
    const chunks = [];
    for (let i = 0; i < lines; i++) {
        chunks.push(rng.pick(VALID_UNICODE_SAMPLES));
        chunks.push(rng.bool(3, 4) ? "\r\n" : "\n");
    }
    return textEncoder.encode(chunks.join(""));
}

function generatePayload(rng) {
    const kind = rng.int(0, 8);
    if (kind === 0) {
        return generateRawBytes(rng, 192);
    }
    if (kind === 1) {
        return generateMalformedUtf8Chunk(rng);
    }
    if (kind === 2) {
        return generateCsiSequence(rng);
    }
    if (kind === 3) {
        return textEncoder.encode(rng.pick(COLON_SGR_SEQUENCES));
    }
    if (kind === 4) {
        return generateStringSequence(rng);
    }
    if (kind === 5) {
        return textEncoder.encode(rng.pick(DEVICE_QUERIES));
    }
    if (kind === 6) {
        return textEncoder.encode(rng.pick(MODE_AND_ESC_SEQUENCES));
    }
    if (kind === 7) {
        return generateScrollOrPrintableBurst(rng);
    }
    const left = generateCsiSequence(rng);
    const right = generateMalformedUtf8Chunk(rng);
    const cut = rng.int(0, left.length);
    const abortByte = rng.pick([0x18, 0x1a, 0x1b]);
    const combined = new Uint8Array(cut + 1 + right.length);
    combined.set(left.subarray(0, cut), 0);
    combined[cut] = abortByte;
    combined.set(right, cut + 1);
    return combined;
}

function writeSplit(engine, bytes, rng) {
    if (bytes.byteLength <= 1 || rng.bool(1, 2)) {
        engine.write(bytes);
        return;
    }
    if (bytes.byteLength <= 32 && rng.bool(1, 4)) {
        for (let i = 0; i < bytes.byteLength; i++) {
            engine.write(bytes.subarray(i, i + 1));
        }
        return;
    }
    const maxParts = Math.min(bytes.byteLength, 6);
    const parts = rng.int(2, maxParts);
    let offset = 0;
    for (let p = 0; p < parts - 1 && offset < bytes.byteLength; p++) {
        const remaining = bytes.byteLength - offset;
        const step = rng.int(1, Math.max(1, Math.min(remaining, Math.ceil(remaining / (parts - p)) + 2)));
        engine.write(bytes.subarray(offset, offset + step));
        offset += step;
    }
    if (offset < bytes.byteLength) {
        engine.write(bytes.subarray(offset));
    }
}

function assertFrameHeaderInBounds(frame, scrollbackCap, forceFull, context) {
    assert.ok(frame !== null && typeof frame === "object", `${context}: expected frame object`);
    assert.ok(
        Number.isInteger(frame.cols) && frame.cols >= MIN_COLS && frame.cols <= MAX_COLS,
        `${context}: cols out of bounds (${frame.cols})`,
    );
    assert.ok(
        Number.isInteger(frame.rows) && frame.rows >= MIN_ROWS && frame.rows <= MAX_ROWS,
        `${context}: rows out of bounds (${frame.rows})`,
    );
    assert.ok(
        Number.isInteger(frame.cursorRow) && frame.cursorRow >= 0 && frame.cursorRow < frame.rows,
        `${context}: cursorRow out of bounds (${frame.cursorRow} vs rows=${frame.rows})`,
    );
    assert.ok(
        Number.isInteger(frame.cursorCol) && frame.cursorCol >= 0 && frame.cursorCol < frame.cols,
        `${context}: cursorCol out of bounds (${frame.cursorCol} vs cols=${frame.cols})`,
    );
    assert.ok(
        Number.isInteger(frame.scrollbackLen) && frame.scrollbackLen >= 0 && frame.scrollbackLen <= scrollbackCap,
        `${context}: scrollbackLen out of bounds (${frame.scrollbackLen} vs cap=${scrollbackCap})`,
    );
    assert.ok(
        Number.isInteger(frame.scrollOffset) && frame.scrollOffset >= 0 && frame.scrollOffset <= frame.scrollbackLen,
        `${context}: scrollOffset out of bounds (${frame.scrollOffset} vs scrollbackLen=${frame.scrollbackLen})`,
    );
    const dirtyCount = frame.dirtyRows.length;
    assert.ok(
        Number.isInteger(dirtyCount) && dirtyCount >= 0 && dirtyCount <= frame.rows,
        `${context}: dirtyRows.length out of bounds (${dirtyCount} vs rows=${frame.rows})`,
    );
    if (forceFull) {
        assert.equal(dirtyCount, frame.rows, `${context}: full frame dirtyRows.length mismatch`);
    }
}

function disposeAndAssertZeroLiveBytes(slot, context) {
    slot.engine.dispose();
    assert.equal(slot.engine.disposed, true, `${context}: disposed flag must be true`);
    assert.equal(slot.engine.liveBytes(), 0, `${context}: liveBytes after dispose must be 0`);
    slot.engine.write("post-dispose");
    slot.engine.resize(40, 10);
    slot.engine.reset();
    assert.equal(slot.engine.render(0, true), null, `${context}: render after dispose must return null`);
    assert.equal(slot.engine.takeReplies().byteLength, 0, `${context}: takeReplies after dispose must be empty`);
    assert.equal(slot.engine.getTitle(), "", `${context}: getTitle after dispose must be empty`);
    assert.equal(slot.engine.getText(0, 0, 1, 1), "", `${context}: getText after dispose must be empty`);
    assert.equal(slot.engine.encodeKey({ key: "a" }).byteLength, 0);
    assert.equal(slot.engine.encodePaste("x").byteLength, 0);
    assert.equal(slot.engine.encodeWheel(1, 0, 0).byteLength, 0);
    assert.equal(slot.engine.encodeMouse(0, 0, 0, 0, 0).byteLength, 0);
    slot.engine.dispose();
    assert.equal(slot.engine.liveBytes(), 0, `${context}: liveBytes after double dispose must be 0`);
}

async function runExtremeDimensionChecks(mod) {
    const initCases = [
        { cols: 0, rows: 0, scrollbackCap: 0, expectedCols: 1, expectedRows: 2 },
        { cols: -50, rows: -50, scrollbackCap: 5, expectedCols: 1, expectedRows: 2 },
        { cols: 1, rows: 1, scrollbackCap: 0, expectedCols: 1, expectedRows: 2 },
        { cols: 1, rows: 2, scrollbackCap: 4, expectedCols: 1, expectedRows: 2 },
        { cols: 1024, rows: 2, scrollbackCap: 4, expectedCols: 1024, expectedRows: 2 },
        { cols: 1, rows: 512, scrollbackCap: 4, expectedCols: 1, expectedRows: 512 },
        { cols: 2048, rows: 2, scrollbackCap: 2, expectedCols: 1024, expectedRows: 2 },
        { cols: 2, rows: 2048, scrollbackCap: 2, expectedCols: 2, expectedRows: 512 },
        { cols: 999999, rows: 999999, scrollbackCap: 0, expectedCols: 1024, expectedRows: 512 },
        { cols: Number.NaN, rows: Number.POSITIVE_INFINITY, scrollbackCap: 10, expectedCols: 80, expectedRows: 24 },
        { cols: null, rows: "", scrollbackCap: 10, expectedCols: 80, expectedRows: 24 },
        { cols: true, rows: false, scrollbackCap: 10, expectedCols: 80, expectedRows: 24 },
    ];

    for (let i = 0; i < initCases.length; i++) {
        const tc = initCases[i];
        const ctx = `extreme-init[${i}]`;
        const engine = await WasmTerminalEngine.create(mod, {
            cols: tc.cols,
            rows: tc.rows,
            scrollbackCap: tc.scrollbackCap,
        });
        engine.write("AB\r\nCD\x1b[31m!\x1b[0m");
        const frame = engine.render(0, true);
        assertFrameHeaderInBounds(frame, tc.scrollbackCap, true, ctx);
        assert.equal(frame.cols, tc.expectedCols, `${ctx}: clamped cols mismatch`);
        assert.equal(frame.rows, tc.expectedRows, `${ctx}: clamped rows mismatch`);
        disposeAndAssertZeroLiveBytes({ engine, scrollbackCap: tc.scrollbackCap }, ctx);
    }

    const resizeCases = [
        [0, 0, 1, 2],
        [-100, -1, 1, 2],
        [1, 1, 1, 2],
        [1025, 2, 1024, 2],
        [1, 513, 1, 512],
        [0x7fffffff, 0x7fffffff, 1024, 512],
        [Number.NaN, Number.NEGATIVE_INFINITY, 1, 2],
        [null, "", 1, 2],
        [true, false, 1, 2],
        [80, 24, 80, 24],
    ];

    const engine = await WasmTerminalEngine.create(mod, { cols: 40, rows: 12, scrollbackCap: 32 });
    engine.write("wrapped line ".repeat(20) + "\r\nsecond\r\nthird");
    for (let i = 0; i < resizeCases.length; i++) {
        const [reqCols, reqRows, expectedCols, expectedRows] = resizeCases[i];
        const ctx = `extreme-resize[${i}]`;
        engine.resize(reqCols, reqRows);
        const frame = engine.render(0, false);
        assertFrameHeaderInBounds(frame, 32, false, ctx);
        assert.equal(frame.cols, expectedCols, `${ctx}: clamped cols mismatch`);
        assert.equal(frame.rows, expectedRows, `${ctx}: clamped rows mismatch`);
    }
    disposeAndAssertZeroLiveBytes({ engine, scrollbackCap: 32 }, "extreme-resize-final");
}

async function createRandomSlot(mod, rng) {
    const cols = rng.bool(1, 8)
        ? rng.pick([0, -3, 1, 2, 3, 200, 1024, 1500])
        : rng.int(4, 120);
    const rows = rng.bool(1, 8)
        ? rng.pick([0, -2, 1, 2, 3, 80, 128])
        : rng.int(2, 48);
    const boundedCols = cols > 256 && rows > 64 ? 64 : cols;
    const scrollbackCap = rng.pick([0, 1, 5, 16, 64, 256]);
    const engine = await WasmTerminalEngine.create(mod, {
        cols: boundedCols,
        rows,
        scrollbackCap,
    });
    return { engine, scrollbackCap };
}

async function run() {
    const { seed, iters } = parseArgs(process.argv.slice(2));
    const startedAt = performance.now();
    const rng = createPrng(seed);
    const wasmBytes = fs.readFileSync(path.resolve("dist/termigan.wasm"));
    const mod = await WebAssembly.compile(wasmBytes);

    let lastStep = "init";
    const stats = {
        writes: 0,
        bytesWritten: 0,
        resizes: 0,
        renders: 0,
        resets: 0,
        creates: 0,
        disposes: 0,
        encodings: 0,
        queriesDrained: 0,
        textReads: 0,
    };

    const poolSize = 4;
    const pool = new Array(poolSize).fill(null);

    try {
        lastStep = "extreme-dimensions";
        await runExtremeDimensionChecks(mod);
        stats.creates += 13;
        stats.disposes += 13;

        for (let i = 0; i < poolSize; i++) {
            pool[i] = await createRandomSlot(mod, rng);
            stats.creates++;
        }

        for (let iter = 0; iter < iters; iter++) {
            const slotIndex = rng.int(0, poolSize - 1);
            if (!pool[slotIndex]) {
                lastStep = `iter=${iter} slot=${slotIndex} create`;
                pool[slotIndex] = await createRandomSlot(mod, rng);
                stats.creates++;
            }
            const slot = pool[slotIndex];
            const engine = slot.engine;
            const op = rng.int(0, 99);

            if (op < 44) {
                const payload = generatePayload(rng);
                lastStep = `iter=${iter} slot=${slotIndex} write len=${payload.byteLength}`;
                writeSplit(engine, payload, rng);
                stats.writes++;
                stats.bytesWritten += payload.byteLength;
            } else if (op < 62) {
                const forceFull = rng.bool(1, 4);
                const scrollOffset = rng.bool(1, 3)
                    ? rng.pick([0, 1, slot.scrollbackCap, slot.scrollbackCap + 50, 0xffffffff])
                    : rng.int(0, Math.max(1, slot.scrollbackCap + 5));
                lastStep = `iter=${iter} slot=${slotIndex} render offset=${scrollOffset} full=${forceFull}`;
                const frame = engine.render(scrollOffset, forceFull);
                assertFrameHeaderInBounds(frame, slot.scrollbackCap, forceFull, lastStep);
                stats.renders++;
            } else if (op < 71) {
                const nextCols = rng.bool(1, 6)
                    ? rng.pick([-10, 0, 1, 2, 3, 256, Number.NaN])
                    : rng.int(1, 160);
                const nextRows = rng.bool(1, 6)
                    ? rng.pick([-5, 0, 1, 2, 3, 96, Number.POSITIVE_INFINITY])
                    : rng.int(2, 56);
                lastStep = `iter=${iter} slot=${slotIndex} resize ${nextCols}x${nextRows}`;
                engine.resize(nextCols, nextRows);
                stats.resizes++;
                if (rng.bool(1, 2)) {
                    const frame = engine.render(0, false);
                    assertFrameHeaderInBounds(frame, slot.scrollbackCap, false, `${lastStep} -> render`);
                    stats.renders++;
                }
            } else if (op < 79) {
                const encKind = rng.int(0, 3);
                if (encKind === 0) {
                    const key = rng.pick(KEY_NAMES);
                    lastStep = `iter=${iter} slot=${slotIndex} encodeKey`;
                    const out = engine.encodeKey({
                        key,
                        shift: rng.bool(),
                        alt: rng.bool(),
                        ctrl: rng.bool(),
                        meta: rng.bool(),
                    });
                    assert.ok(out instanceof Uint8Array);
                } else if (encKind === 1) {
                    lastStep = `iter=${iter} slot=${slotIndex} encodePaste`;
                    const input = rng.bool(2, 3) ? rng.pick(PASTE_SAMPLES) : generateRawBytes(rng, 128);
                    const out = engine.encodePaste(input);
                    assert.ok(out instanceof Uint8Array);
                } else if (encKind === 2) {
                    const delta = rng.pick([-0x80000000, -100, -1, 0, 1, 100, 0x7fffffff]);
                    const col = rng.pick([0, 1, 80, 223, 9999, 65535, 0xffffffdf, 0xffffffff]);
                    const row = rng.pick([0, 1, 24, 223, 9999, 65535, 0xffffffdf, 0xffffffff]);
                    lastStep = `iter=${iter} slot=${slotIndex} encodeWheel`;
                    const out = engine.encodeWheel(delta, col, row);
                    assert.ok(out instanceof Uint8Array);
                } else {
                    const button = rng.pick([0, 1, 2, 3, 4, 64, 65, 127, 255]);
                    const col = rng.pick([0, 1, 223, 500, 9999, 65535, 0xffffffdf, 0xffffffff]);
                    const row = rng.pick([0, 1, 223, 500, 9999, 65535, 0xffffffdf, 0xffffffff]);
                    const eventKind = rng.pick([0, 1, 2, 3, 4, 255]);
                    const mods = rng.int(0, 255);
                    lastStep = `iter=${iter} slot=${slotIndex} encodeMouse`;
                    const out = engine.encodeMouse(button, col, row, eventKind, mods);
                    assert.ok(out instanceof Uint8Array);
                }
                stats.encodings++;
            } else if (op < 85) {
                const sr = rng.pick([0, 1, rng.int(0, 200), 0xffffffff]);
                const sc = rng.pick([0, 1, rng.int(0, 200), 0xffffffff]);
                const er = rng.pick([0, 1, rng.int(0, 200), 0xffffffff]);
                const ec = rng.pick([0, 1, rng.int(0, 200), 0xffffffff]);
                lastStep = `iter=${iter} slot=${slotIndex} getText`;
                const text = engine.getText(sr, sc, er, ec);
                assert.equal(typeof text, "string");
                const title = engine.getTitle();
                assert.equal(typeof title, "string");
                stats.textReads++;
            } else if (op < 90) {
                lastStep = `iter=${iter} slot=${slotIndex} takeReplies`;
                const replies = engine.takeReplies();
                assert.ok(replies instanceof Uint8Array);
                const drained = engine.takeReplies();
                assert.equal(drained.byteLength, 0, `${lastStep}: second takeReplies must be empty`);
                stats.queriesDrained++;
            } else if (op < 94) {
                lastStep = `iter=${iter} slot=${slotIndex} setDefaultColors`;
                engine.setDefaultColors(
                    [rng.int(-5, 260), rng.int(0, 255), rng.int(0, 255)],
                    [rng.int(0, 255), Number.NaN, rng.int(0, 255)],
                );
            } else if (op < 97) {
                lastStep = `iter=${iter} slot=${slotIndex} reset`;
                engine.reset();
                const frame = engine.render(0, false);
                assertFrameHeaderInBounds(frame, slot.scrollbackCap, false, `${lastStep} -> render`);
                assert.equal(frame.cursorRow, 0, `${lastStep}: cursorRow after reset must be 0`);
                assert.equal(frame.cursorCol, 0, `${lastStep}: cursorCol after reset must be 0`);
                assert.equal(frame.scrollbackLen, 0, `${lastStep}: scrollbackLen after reset must be 0`);
                stats.resets++;
                stats.renders++;
            } else {
                lastStep = `iter=${iter} slot=${slotIndex} dispose-cycle`;
                const finalFrame = engine.render(0, true);
                assertFrameHeaderInBounds(finalFrame, slot.scrollbackCap, true, `${lastStep} -> render`);
                stats.renders++;
                disposeAndAssertZeroLiveBytes(slot, lastStep);
                stats.disposes++;
                pool[slotIndex] = null;
            }
        }

        for (let i = 0; i < poolSize; i++) {
            const slot = pool[i];
            if (slot) {
                lastStep = `cleanup slot=${i}`;
                const frame = slot.engine.render(0, true);
                assertFrameHeaderInBounds(frame, slot.scrollbackCap, true, lastStep);
                stats.renders++;
                disposeAndAssertZeroLiveBytes(slot, lastStep);
                stats.disposes++;
                pool[i] = null;
            }
        }

        const elapsedMs = Math.round(performance.now() - startedAt);
        console.log("WASM fuzz tests passed:", {
            seed,
            seedHex: `0x${seed.toString(16)}`,
            iters,
            elapsedMs,
            ...stats,
        });
    } catch (err) {
        console.error(`WASM fuzz failure (reproduce with: node tests/fuzz-wasm.test.mjs --seed=${seed} --iters=${iters}) at ${lastStep}`);
        throw err;
    }
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
