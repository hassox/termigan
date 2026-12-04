import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { WasmTerminalEngine, readCell } from "../web/wasm-bridge.js";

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

function pageCount(instance) {
    return instance.exports.memory.buffer.byteLength / 65536;
}

function writeHandle(exports, handle, text) {
    const encoded = new TextEncoder().encode(text);
    const ptr = exports.term_alloc_in(encoded.byteLength);
    if (encoded.byteLength > 0) {
        new Uint8Array(exports.memory.buffer, ptr, encoded.byteLength).set(encoded);
    }
    exports.term_write(handle, encoded.byteLength);
}

function readTextHandle(exports, handle, sr, sc, er, ec) {
    const len = exports.term_get_text(handle, sr, sc, er, ec);
    const ptr = exports.term_out_ptr();
    const copy = new Uint8Array(len);
    if (len > 0) {
        copy.set(new Uint8Array(exports.memory.buffer, ptr, len));
    }
    exports.term_out_free();
    return new TextDecoder().decode(copy);
}

function median(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

async function testZeroImports(mod) {
    const imports = WebAssembly.Module.imports(mod);
    assert.equal(imports.length, 0, `expected zero WASM imports, got ${imports.length}`);
}

async function testOverflowSafety(mod) {
    const overflowSizes = [
        0xFFFFFFFF,
        0xFFFFFFF0,
        0xFFFFFFE0,
        0xFFFFFFD0,
        0xFFFFFFC0,
        0xFFFF8000,
        0xFFFF0000,
        0xFFFEFFF0,
        0xFFFEFFE0,
    ];

    for (const size of overflowSizes) {
        const inst = await WebAssembly.instantiate(mod, {});
        const beforePages = pageCount(inst);
        let caught = null;
        try {
            inst.exports.term_alloc_in(size >>> 0);
        } catch (err) {
            caught = err;
        }
        assert.ok(caught instanceof WebAssembly.RuntimeError, `0x${size.toString(16)} should trap`);
        assert.match(
            caught.message,
            /unreachable/,
            `0x${size.toString(16)} should trap with unreachable, got: ${caught.message}`,
        );
        assert.equal(
            pageCount(inst),
            beforePages,
            `0x${size.toString(16)} grew memory from ${beforePages} to ${pageCount(inst)} pages`,
        );
        assert.equal(
            inst.exports.term_live_bytes() >>> 0,
            0,
            `0x${size.toString(16)} mutated live_bytes to ${inst.exports.term_live_bytes() >>> 0}`,
        );
    }

    const inst = await WebAssembly.instantiate(mod, {});
    const handle = inst.exports.term_create(40, 10, 100);
    writeHandle(inst.exports, handle, "SURVIVES_OVERFLOW_TRAP");
    const liveBefore = inst.exports.term_live_bytes() >>> 0;
    const pagesBefore = pageCount(inst);
    assert.throws(
        () => inst.exports.term_alloc_in(0xFFFFFFE0 >>> 0),
        (err) => err instanceof WebAssembly.RuntimeError && /unreachable/.test(err.message),
    );
    assert.equal(pageCount(inst), pagesBefore);
    assert.equal(inst.exports.term_live_bytes() >>> 0, liveBefore);
    assert.equal(readTextHandle(inst.exports, handle, 0, 0, 0, 21), "SURVIVES_OVERFLOW_TRAP");
    inst.exports.term_destroy(handle);
    assert.equal(inst.exports.term_live_bytes() >>> 0, 0);
}

async function testSizeClassesAndAlignment(mod) {
    const inst = await WebAssembly.instantiate(mod, {});
    const sizes = [
        0, 1, 15, 16, 31, 32, 48, 63, 64, 65,
        127, 128, 255, 256, 512, 1024, 2048,
        4096, 8192, 16384, 32768, 65536, 131072, 262144,
    ];
    for (const s of sizes) {
        const ptr = inst.exports.term_alloc_in(s);
        if (s > 0) {
            const view = new Uint8Array(inst.exports.memory.buffer, ptr, s);
            const marker = (s * 31 + 7) & 0xFF;
            view[0] = marker;
            if (s > 1) {
                view[s - 1] = marker ^ 0x5A;
                assert.equal(view[s - 1], marker ^ 0x5A);
            }
            assert.equal(view[0], marker);
        }
    }
    const warmupPages = pageCount(inst);
    for (let round = 0; round < 10; round++) {
        for (const s of sizes) {
            inst.exports.term_alloc_in(s);
        }
    }
    assert.equal(pageCount(inst), warmupPages, "repeated size-class reuse should not grow memory");
    const handle = inst.exports.term_create(10, 4, 10);
    inst.exports.term_destroy(handle);
    assert.equal(inst.exports.term_live_bytes() >>> 0, 0);
}

async function testCoalescingUnderFragmentation(mod) {
    const inst = await WebAssembly.instantiate(mod, {});
    const e = inst.exports;

    const handles = [];
    for (let i = 0; i < 8; i++) {
        const h = e.term_create(60, 12, 200);
        writeHandle(e, h, `HANDLE_${i}_START\r\n`);
        for (let r = 0; r < 120; r++) {
            writeHandle(e, h, `h${i}-row-${String(r).padStart(3, "0")}-payload-0123456789\r\n`);
        }
        handles.push(h);
    }

    for (let i = 1; i < handles.length; i += 2) {
        e.term_destroy(handles[i]);
    }
    for (let i = 0; i < handles.length; i += 2) {
        assert.equal(readTextHandle(e, handles[i], 0, 0, 0, 13), `HANDLE_${i}_START`);
    }
    for (let i = 2; i < handles.length; i += 2) {
        e.term_destroy(handles[i]);
    }
    assert.equal(readTextHandle(e, handles[0], 0, 0, 0, 13), "HANDLE_0_START");
    e.term_destroy(handles[0]);
    assert.equal(e.term_live_bytes() >>> 0, 0);

    let baselinePages = 0;
    for (let round = 0; round < 16; round++) {
        const wave = [];
        for (let i = 0; i < 4; i++) {
            const h = e.term_create(80, 20, 400);
            let chunk = "";
            for (let r = 0; r < 300; r++) {
                chunk += `round-${round}-h${i}-line-${r}-abcdefghijklmnopqrstuvwxyz\r\n`;
            }
            writeHandle(e, h, chunk);
            wave.push(h);
        }
        e.term_destroy(wave[1]);
        e.term_destroy(wave[2]);

        const merged = e.term_create(100, 24, 700);
        let bigChunk = "";
        for (let r = 0; r < 600; r++) {
            bigChunk += `merged-${round}-line-${r}-0123456789abcdefghijklmnopqrstuvwxyz\r\n`;
        }
        writeHandle(e, merged, bigChunk);
        e.term_resize(merged, 50, 24);
        e.term_resize(merged, 100, 24);

        e.term_destroy(wave[0]);
        e.term_destroy(wave[3]);
        e.term_destroy(merged);
        assert.equal(e.term_live_bytes() >>> 0, 0);

        if (round === 2) {
            baselinePages = pageCount(inst);
        }
    }
    const finalPages = pageCount(inst);
    assert.ok(
        finalPages <= baselinePages + 4,
        `fragmentation grew linear memory: round2=${baselinePages} pages, final=${finalPages} pages`,
    );

    const sameBinHandles = [];
    for (let i = 0; i < 40; i++) {
        const h = e.term_create(40, 2, 10);
        writeHandle(e, h, `SB_${i}`);
        sameBinHandles.push(h);
    }
    for (let i = 0; i < sameBinHandles.length; i += 2) {
        e.term_destroy(sameBinHandles[i]);
    }
    const largerHandles = [];
    for (let i = 0; i < 12; i++) {
        const h = e.term_create(56, 2, 10);
        writeHandle(e, h, `LG_${i}`);
        largerHandles.push(h);
    }
    for (let i = 1; i < sameBinHandles.length; i += 2) {
        assert.equal(readTextHandle(e, sameBinHandles[i], 0, 0, 0, 4), `SB_${i}`.slice(0, 5));
        e.term_destroy(sameBinHandles[i]);
    }
    for (let i = 0; i < largerHandles.length; i++) {
        assert.equal(readTextHandle(e, largerHandles[i], 0, 0, 0, 4), `LG_${i}`.slice(0, 5));
        e.term_destroy(largerHandles[i]);
    }
    assert.equal(e.term_live_bytes() >>> 0, 0);
}

async function testFlatLatencyAt10kRows(mod) {
    const engine = await WasmTerminalEngine.create(mod, { cols: 80, rows: 24, scrollbackCap: 10000 });
    const e = engine._exports;

    for (let i = 0; i < 500; i++) {
        e.term_alloc_in(4096);
    }
    const emptySamples = [];
    for (let s = 0; s < 5; s++) {
        const t0 = performance.now();
        for (let i = 0; i < 1000; i++) {
            e.term_alloc_in(4096);
        }
        emptySamples.push(performance.now() - t0);
    }
    const emptyAlloc4kMs = median(emptySamples);

    const lineBatchTimes = [];
    const tLines0 = performance.now();
    for (let b = 0; b < 12; b++) {
        const t0 = performance.now();
        for (let i = 0; i < 1000; i++) {
            const n = b * 1000 + i;
            engine.write(`line-${String(n).padStart(5, "0")}-abcdefghijklmnopqrstuvwxyz0123456789\r\n`);
        }
        lineBatchTimes.push(Number((performance.now() - t0).toFixed(2)));
    }
    const lineTotalMs = Number((performance.now() - tLines0).toFixed(2));

    const frame = engine.render(0, true);
    assert.equal(frame.scrollbackLen, 10000);
    const lastContent = rowToString(frame.dirtyRows[frame.cursorRow - 1]);
    assert.equal(lastContent, "line-11999-abcdefghijklmnopqrstuvwxyz0123456789");

    const fullSamples = [];
    for (let s = 0; s < 5; s++) {
        const t0 = performance.now();
        for (let i = 0; i < 1000; i++) {
            e.term_alloc_in(4096);
        }
        fullSamples.push(performance.now() - t0);
    }
    const fullAlloc4kMs = median(fullSamples);

    const tReflow0 = performance.now();
    engine.resize(40, 24);
    engine.resize(80, 24);
    const reflowMs = Number((performance.now() - tReflow0).toFixed(2));

    const postReflowFrame = engine.render(0, true);
    assert.equal(postReflowFrame.cols, 80);
    assert.equal(postReflowFrame.rows, 24);
    assert.equal(
        rowToString(postReflowFrame.dirtyRows[postReflowFrame.cursorRow - 1]),
        "line-11999-abcdefghijklmnopqrstuvwxyz0123456789",
    );

    const postReflowSamples = [];
    for (let s = 0; s < 5; s++) {
        const t0 = performance.now();
        for (let i = 0; i < 1000; i++) {
            e.term_alloc_in(4096);
        }
        postReflowSamples.push(performance.now() - t0);
    }
    const postReflowAlloc4kMs = median(postReflowSamples);

    const earlyBatchMs = median(lineBatchTimes.slice(1, 4));
    const latePreEvictMs = median(lineBatchTimes.slice(7, 10));
    const growthRatio = latePreEvictMs / Math.max(earlyBatchMs, 0.01);

    const fullAllocRatio = fullAlloc4kMs / Math.max(emptyAlloc4kMs, 0.05);
    const postReflowRatio = postReflowAlloc4kMs / Math.max(emptyAlloc4kMs, 0.05);

    engine.dispose();
    assert.equal(engine.liveBytes(), 0, `expected 0 live bytes after dispose, got ${engine.liveBytes()}`);

    const bulkEngine = await WasmTerminalEngine.create(mod, { cols: 80, rows: 24, scrollbackCap: 10000 });
    const bulkBatchTimes = [];
    const tBulk0 = performance.now();
    for (let b = 0; b < 12; b++) {
        let chunk = "";
        for (let i = 0; i < 1000; i++) {
            const n = b * 1000 + i;
            chunk += `line-${String(n).padStart(5, "0")}-abcdefghijklmnopqrstuvwxyz0123456789\r\n`;
        }
        const t0 = performance.now();
        bulkEngine.write(chunk);
        bulkBatchTimes.push(Number((performance.now() - t0).toFixed(2)));
    }
    const bulkTotalMs = Number((performance.now() - tBulk0).toFixed(2));
    bulkEngine.dispose();
    assert.equal(bulkEngine.liveBytes(), 0);

    const earlyBulkMs = median(bulkBatchTimes.slice(1, 4));
    const lateBulkPreEvictMs = median(bulkBatchTimes.slice(7, 10));
    const bulkGrowthRatio = lateBulkPreEvictMs / Math.max(earlyBulkMs, 0.01);

    const metrics = {
        wasmSizeBytes: wasmBytes.byteLength,
        emptyAlloc4kMs: Number(emptyAlloc4kMs.toFixed(3)),
        fullAlloc4kMs: Number(fullAlloc4kMs.toFixed(3)),
        postReflowAlloc4kMs: Number(postReflowAlloc4kMs.toFixed(3)),
        fullAllocRatio: Number(fullAllocRatio.toFixed(2)),
        postReflowRatio: Number(postReflowRatio.toFixed(2)),
        lineTotalMs,
        lineBatchTimes,
        earlyBatchMs: Number(earlyBatchMs.toFixed(2)),
        latePreEvictMs: Number(latePreEvictMs.toFixed(2)),
        growthRatio: Number(growthRatio.toFixed(2)),
        bulkTotalMs,
        bulkBatchTimes,
        earlyBulkMs: Number(earlyBulkMs.toFixed(2)),
        lateBulkPreEvictMs: Number(lateBulkPreEvictMs.toFixed(2)),
        bulkGrowthRatio: Number(bulkGrowthRatio.toFixed(2)),
        reflowMs,
    };

    assert.ok(
        fullAlloc4kMs <= Math.max(emptyAlloc4kMs * 2.5, 2.0),
        `10k-row alloc4k regressed: empty=${metrics.emptyAlloc4kMs}ms, full=${metrics.fullAlloc4kMs}ms`,
    );
    assert.ok(
        postReflowAlloc4kMs <= Math.max(emptyAlloc4kMs * 2.5, 2.0),
        `post-reflow alloc4k regressed: empty=${metrics.emptyAlloc4kMs}ms, postReflow=${metrics.postReflowAlloc4kMs}ms`,
    );
    assert.ok(
        growthRatio <= 1.6,
        `10k-row line write latency scaled linearly: early=${metrics.earlyBatchMs}ms, late=${metrics.latePreEvictMs}ms, ratio=${metrics.growthRatio}`,
    );
    assert.ok(
        bulkGrowthRatio <= 1.6,
        `10k-row bulk write latency scaled linearly: early=${metrics.earlyBulkMs}ms, late=${metrics.lateBulkPreEvictMs}ms, ratio=${metrics.bulkGrowthRatio}`,
    );

    return metrics;
}

async function run() {
    const mod = await WebAssembly.compile(wasmBytes);
    await testZeroImports(mod);
    await testOverflowSafety(mod);
    await testSizeClassesAndAlignment(mod);
    await testCoalescingUnderFragmentation(mod);
    const metrics = await testFlatLatencyAt10kRows(mod);
    console.log("Wave 0 allocator tests passed:", metrics);
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
