import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import { performance } from "node:perf_hooks";
import { WasmTerminalEngine, decodeFrame, loadTermiganModule } from "../web/wasm-bridge.js";

const wasmUrl = new URL("../dist/termigan.wasm", import.meta.url);
const wasmBytes = fs.readFileSync(wasmUrl);
const encoder = new TextEncoder();

const CHUNK_SIZE = 4096;
const SCROLLBACK_CAP = 10000;
const SCROLLBACK_BATCH_LINES = 2000;
const SCROLLBACK_SLOW_LINE_BUDGET_MS = 8000;

function makeAsciiPayload(targetBytes) {
    const line = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!@#$%^&*()-_=+[]\r\n";
    const lineBytes = encoder.encode(line);
    const out = new Uint8Array(targetBytes);
    let offset = 0;
    while (offset < targetBytes) {
        const remaining = targetBytes - offset;
        if (remaining >= lineBytes.byteLength) {
            out.set(lineBytes, offset);
            offset += lineBytes.byteLength;
        } else {
            out.set(lineBytes.subarray(0, remaining), offset);
            offset += remaining;
        }
    }
    return out;
}

function makeSgrPayload(targetBytes) {
    const chunks = [];
    let total = 0;
    let i = 0;
    while (total < targetBytes) {
        const r = (i * 37) % 256;
        const g = (i * 73) % 256;
        const b = (i * 109) % 256;
        const bg = (i * 13) % 256;
        const line = `\x1b[1;4;38;2;${r};${g};${b};48;5;${bg}mLOG ${String(i).padStart(6, "0")}\x1b[0m \x1b[38;5;${(bg + 40) % 256}mstatus=ok payload=abcdefghij\x1b[0m\r\n`;
        const encoded = encoder.encode(line);
        chunks.push(encoded);
        total += encoded.byteLength;
        i += 1;
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
        out.set(c, offset);
        offset += c.byteLength;
    }
    return out;
}

function makeNumberedLines(startIndex, count, bodyLen) {
    const filler = "abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ".repeat(4);
    const parts = new Array(count);
    for (let i = 0; i < count; i++) {
        const prefix = `L${String(startIndex + i).padStart(6, "0")}:`;
        const body = filler.slice(0, Math.max(0, bodyLen - prefix.length));
        parts[i] = `${prefix}${body}\r\n`;
    }
    return encoder.encode(parts.join(""));
}

function writeInChunks(engine, bytes, chunkSize = CHUNK_SIZE) {
    for (let off = 0; off < bytes.byteLength; off += chunkSize) {
        const end = Math.min(off + chunkSize, bytes.byteLength);
        engine.write(bytes.subarray(off, end));
    }
}

async function createIsolatedEngine(mod, opts) {
    const instance = await WebAssembly.instantiate(mod, {});
    const engine = new WasmTerminalEngine(instance, opts.cols, opts.rows, opts.scrollbackCap);
    return { engine, instance };
}

function linearMemBytes(instance) {
    return instance.exports.memory.buffer.byteLength;
}

function disposeAndVerify(engine) {
    engine.dispose();
    const after = engine.liveBytes();
    assert.equal(after, 0, `expected 0 live bytes after dispose, got ${after}`);
    return after;
}

function round(val, digits = 3) {
    const factor = 10 ** digits;
    return Math.round(val * factor) / factor;
}

async function warmup(mod) {
    const { engine } = await createIsolatedEngine(mod, { cols: 80, rows: 24, scrollbackCap: 256 });
    const data = makeAsciiPayload(32768);
    writeInChunks(engine, data);
    engine.render(0, true);
    engine.resize(40, 24);
    engine.resize(80, 24);
    disposeAndVerify(engine);
}

async function benchPlainAscii(mod) {
    const targetBytes = 2 * 1024 * 1024;
    const payload = makeAsciiPayload(targetBytes);
    const { engine, instance } = await createIsolatedEngine(mod, {
        cols: 80,
        rows: 24,
        scrollbackCap: 1000,
    });
    let peakLinear = linearMemBytes(instance);
    const t0 = performance.now();
    writeInChunks(engine, payload, CHUNK_SIZE);
    const elapsedMs = performance.now() - t0;
    peakLinear = Math.max(peakLinear, linearMemBytes(instance));
    const liveBeforeDispose = engine.liveBytes();
    const liveAfterDispose = disposeAndVerify(engine);
    const mb = payload.byteLength / (1024 * 1024);
    return {
        name: "plain_ascii_throughput",
        bytes: payload.byteLength,
        chunkSize: CHUNK_SIZE,
        cols: 80,
        rows: 24,
        scrollbackCap: 1000,
        elapsedMs: round(elapsedMs),
        throughputMBs: round(mb / (elapsedMs / 1000)),
        liveBytesBeforeDispose: liveBeforeDispose,
        peakLinearBytes: peakLinear,
        liveBytesAfterDispose: liveAfterDispose,
    };
}

async function benchSgrThroughput(mod) {
    const targetBytes = 2 * 1024 * 1024;
    const payload = makeSgrPayload(targetBytes);
    const { engine, instance } = await createIsolatedEngine(mod, {
        cols: 80,
        rows: 24,
        scrollbackCap: 1000,
    });
    let peakLinear = linearMemBytes(instance);
    const t0 = performance.now();
    writeInChunks(engine, payload, CHUNK_SIZE);
    const elapsedMs = performance.now() - t0;
    peakLinear = Math.max(peakLinear, linearMemBytes(instance));
    const liveBeforeDispose = engine.liveBytes();
    const liveAfterDispose = disposeAndVerify(engine);
    const mb = payload.byteLength / (1024 * 1024);
    return {
        name: "sgr_colored_throughput",
        bytes: payload.byteLength,
        chunkSize: CHUNK_SIZE,
        cols: 80,
        rows: 24,
        scrollbackCap: 1000,
        elapsedMs: round(elapsedMs),
        throughputMBs: round(mb / (elapsedMs / 1000)),
        liveBytesBeforeDispose: liveBeforeDispose,
        peakLinearBytes: peakLinear,
        liveBytesAfterDispose: liveAfterDispose,
    };
}

async function benchScrollbackEviction(mod) {
    const emptyBatch = makeNumberedLines(0, SCROLLBACK_BATCH_LINES, 78);
    const { engine: emptyEngine, instance: emptyInst } = await createIsolatedEngine(mod, {
        cols: 80,
        rows: 24,
        scrollbackCap: SCROLLBACK_CAP,
    });
    const tEmpty0 = performance.now();
    writeInChunks(emptyEngine, emptyBatch, CHUNK_SIZE);
    const emptyElapsedMs = performance.now() - tEmpty0;
    const emptyPeakLinear = linearMemBytes(emptyInst);
    const emptyLive = emptyEngine.liveBytes();
    const emptyAfter = disposeAndVerify(emptyEngine);

    const fillBatchSize = 500;
    const targetFill = SCROLLBACK_CAP + 24;
    const fillBatches = [];
    for (let start = 0; start < targetFill; start += fillBatchSize) {
        const count = Math.min(fillBatchSize, targetFill - start);
        fillBatches.push({ count, bytes: makeNumberedLines(start, count, 78) });
    }

    const evictChunkLines = 200;
    const evictBatches = [];
    for (let start = 0; start < SCROLLBACK_BATCH_LINES; start += evictChunkLines) {
        const count = Math.min(evictChunkLines, SCROLLBACK_BATCH_LINES - start);
        evictBatches.push({ count, bytes: makeNumberedLines(targetFill + start, count, 78) });
    }

    const { engine, instance } = await createIsolatedEngine(mod, {
        cols: 80,
        rows: 24,
        scrollbackCap: SCROLLBACK_CAP,
    });
    let filledLines = 0;
    let fillCapped = false;
    const tFill0 = performance.now();
    for (const batch of fillBatches) {
        writeInChunks(engine, batch.bytes, CHUNK_SIZE);
        filledLines += batch.count;
        if (performance.now() - tFill0 > SCROLLBACK_SLOW_LINE_BUDGET_MS && filledLines < targetFill) {
            fillCapped = true;
            break;
        }
    }
    const fillElapsedMs = performance.now() - tFill0;
    const fullFrame = engine.render(0, false);
    const scrollbackLenAfterFill = fullFrame.scrollbackLen;
    const liveAtFull = engine.liveBytes();
    const linearAtFull = linearMemBytes(instance);

    let evictedLines = 0;
    let evictBytes = 0;
    let evictCapped = false;
    const tEvict0 = performance.now();
    for (const batch of evictBatches) {
        writeInChunks(engine, batch.bytes, CHUNK_SIZE);
        evictedLines += batch.count;
        evictBytes += batch.bytes.byteLength;
        if (performance.now() - tEvict0 > SCROLLBACK_SLOW_LINE_BUDGET_MS && evictedLines < SCROLLBACK_BATCH_LINES) {
            evictCapped = true;
            break;
        }
    }
    const evictElapsedMs = performance.now() - tEvict0;
    const afterEvictFrame = engine.render(0, false);
    const peakLinear = linearMemBytes(instance);
    const liveBeforeDispose = engine.liveBytes();
    const liveAfterDispose = disposeAndVerify(engine);

    const emptyUsPerLine = (emptyElapsedMs * 1000) / SCROLLBACK_BATCH_LINES;
    const evictUsPerLine = (evictElapsedMs * 1000) / evictedLines;

    return {
        name: "scrollback_10k_eviction",
        cols: 80,
        rows: 24,
        scrollbackCap: SCROLLBACK_CAP,
        emptyBatchLines: SCROLLBACK_BATCH_LINES,
        emptyBatchBytes: emptyBatch.byteLength,
        emptyElapsedMs: round(emptyElapsedMs),
        emptyUsPerLine: round(emptyUsPerLine),
        emptyThroughputMBs: round((emptyBatch.byteLength / (1024 * 1024)) / (emptyElapsedMs / 1000)),
        emptyLiveBytes: emptyLive,
        emptyPeakLinearBytes: emptyPeakLinear,
        emptyLiveAfterDispose: emptyAfter,
        prefillLines: filledLines,
        prefillCapped: fillCapped,
        prefillElapsedMs: round(fillElapsedMs),
        scrollbackLenAfterFill,
        liveBytesAtFull: liveAtFull,
        linearBytesAtFull: linearAtFull,
        evictLines: evictedLines,
        evictCapped,
        evictBytes,
        evictElapsedMs: round(evictElapsedMs),
        evictUsPerLine: round(evictUsPerLine),
        evictThroughputMBs: round((evictBytes / (1024 * 1024)) / (evictElapsedMs / 1000)),
        scrollbackLenAfterEvict: afterEvictFrame.scrollbackLen,
        evictionSlowdownRatio: round(evictUsPerLine / emptyUsPerLine, 2),
        liveBytesBeforeDispose: liveBeforeDispose,
        peakLinearBytes: peakLinear,
        liveBytesAfterDispose: liveAfterDispose,
    };
}

async function benchResizeReflow(mod) {
    const lineCount = 2000;
    const payload = makeNumberedLines(0, lineCount, 110);
    const { engine, instance } = await createIsolatedEngine(mod, {
        cols: 80,
        rows: 24,
        scrollbackCap: SCROLLBACK_CAP,
    });
    writeInChunks(engine, payload, CHUNK_SIZE);
    const initialFrame = engine.render(0, false);
    const initialScrollback = initialFrame.scrollbackLen;

    const transitions = [
        [40, 24],
        [120, 36],
        [80, 24],
    ];
    let prevCols = 80;
    let prevRows = 24;
    let peakLinear = linearMemBytes(instance);
    let totalMs = 0;
    const steps = [];

    for (const [cols, rows] of transitions) {
        const t0 = performance.now();
        engine.resize(cols, rows);
        const dt = performance.now() - t0;
        totalMs += dt;
        peakLinear = Math.max(peakLinear, linearMemBytes(instance));
        const frame = engine.render(0, false);
        steps.push({
            transition: `${prevCols}x${prevRows}->${cols}x${rows}`,
            elapsedMs: round(dt),
            scrollbackLen: frame.scrollbackLen,
            liveBytes: engine.liveBytes(),
        });
        prevCols = cols;
        prevRows = rows;
    }

    const liveBeforeDispose = engine.liveBytes();
    const liveAfterDispose = disposeAndVerify(engine);

    return {
        name: "resize_reflow_latency",
        logicalLines: lineCount,
        lineBodyChars: 110,
        initialScrollbackLen: initialScrollback,
        totalElapsedMs: round(totalMs),
        steps,
        liveBytesBeforeDispose: liveBeforeDispose,
        peakLinearBytes: peakLinear,
        liveBytesAfterDispose: liveAfterDispose,
    };
}

function writeRaw(exports, handle, bytes) {
    for (let off = 0; off < bytes.byteLength; off += CHUNK_SIZE) {
        const slice = bytes.subarray(off, Math.min(off + CHUNK_SIZE, bytes.byteLength));
        const ptr = exports.term_alloc_in(slice.byteLength);
        new Uint8Array(exports.memory.buffer, ptr, slice.byteLength).set(slice);
        exports.term_write(handle, slice.byteLength);
    }
}

function measureRenderLoop(exports, handle, iterations, forceFull, mutations) {
    let wasmMs = 0;
    let decodeMs = 0;
    let lastByteLen = 0;
    let lastDirtyRows = 0;
    const fullFlag = forceFull ? 1 : 0;

    for (let i = 0; i < iterations; i++) {
        if (mutations) {
            writeRaw(exports, handle, mutations[i % mutations.length]);
        }
        const t0 = performance.now();
        const len = exports.term_render(handle, 0, fullFlag);
        const ptr = exports.term_out_ptr();
        const copy = new Uint8Array(len);
        copy.set(new Uint8Array(exports.memory.buffer, ptr, len));
        exports.term_out_free();
        const t1 = performance.now();
        const frame = decodeFrame(copy);
        const t2 = performance.now();
        wasmMs += t1 - t0;
        decodeMs += t2 - t1;
        lastByteLen = len;
        lastDirtyRows = frame.dirtyRows.length;
    }

    return {
        iterations,
        frameBytes: lastByteLen,
        dirtyRows: lastDirtyRows,
        wasmRenderTotalMs: round(wasmMs),
        decodeFrameTotalMs: round(decodeMs),
        combinedTotalMs: round(wasmMs + decodeMs),
        wasmRenderUsPerOp: round((wasmMs * 1000) / iterations),
        decodeFrameUsPerOp: round((decodeMs * 1000) / iterations),
        combinedUsPerOp: round(((wasmMs + decodeMs) * 1000) / iterations),
    };
}

async function benchFrameRender(mod) {
    const dirtyInst = await WebAssembly.instantiate(mod, {});
    const dirtyExports = dirtyInst.exports;
    const dirtyHandle = dirtyExports.term_create(80, 24, 1000);
    writeRaw(dirtyExports, dirtyHandle, makeNumberedLines(0, 24, 78));
    dirtyExports.term_render(dirtyHandle, 0, 1);
    dirtyExports.term_out_free();
    const mutations = Array.from({ length: 26 }, (_, i) => encoder.encode(`\r${String.fromCharCode(65 + i)}`));
    const dirtyMetrics = measureRenderLoop(dirtyExports, dirtyHandle, 500, false, mutations);
    assert.equal(dirtyMetrics.dirtyRows, 1);
    const dirtyPeakLinear = linearMemBytes(dirtyInst);
    dirtyExports.term_destroy(dirtyHandle);
    const dirtyAfter = dirtyExports.term_live_bytes();
    assert.equal(dirtyAfter, 0, `expected 0 live bytes after dispose, got ${dirtyAfter}`);

    const fullInst = await WebAssembly.instantiate(mod, {});
    const fullExports = fullInst.exports;
    const fullHandle = fullExports.term_create(200, 60, 1000);
    writeRaw(fullExports, fullHandle, makeSgrPayload(16384));
    fullExports.term_render(fullHandle, 0, 1);
    fullExports.term_out_free();
    const fullMetrics = measureRenderLoop(fullExports, fullHandle, 100, true, null);
    assert.equal(fullMetrics.dirtyRows, 60);
    const fullPeakLinear = linearMemBytes(fullInst);
    const fullLive = fullExports.term_live_bytes();
    fullExports.term_destroy(fullHandle);
    const fullAfter = fullExports.term_live_bytes();
    assert.equal(fullAfter, 0, `expected 0 live bytes after dispose, got ${fullAfter}`);

    return {
        name: "frame_render_and_decode",
        dirtySingleRow80x24: {
            ...dirtyMetrics,
            peakLinearBytes: dirtyPeakLinear,
            liveBytesAfterDispose: dirtyAfter,
        },
        fullFrame200x60: {
            ...fullMetrics,
            liveBytesBeforeDispose: fullLive,
            peakLinearBytes: fullPeakLinear,
            liveBytesAfterDispose: fullAfter,
        },
    };
}

function formatBytes(bytes) {
    if (bytes >= 1024 * 1024) {
        return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
    }
    if (bytes >= 1024) {
        return `${(bytes / 1024).toFixed(1)} KiB`;
    }
    return `${bytes} B`;
}

function printTable(report) {
    const rows = [
        [
            "Plain ASCII 2 MiB (80x24, cap=1000)",
            `${report.benchmarks.plainAscii.elapsedMs.toFixed(1)} ms`,
            `${report.benchmarks.plainAscii.throughputMBs.toFixed(2)} MB/s`,
            formatBytes(report.benchmarks.plainAscii.peakLinearBytes),
        ],
        [
            "SGR colored 2 MiB (80x24, cap=1000)",
            `${report.benchmarks.sgrColored.elapsedMs.toFixed(1)} ms`,
            `${report.benchmarks.sgrColored.throughputMBs.toFixed(2)} MB/s`,
            formatBytes(report.benchmarks.sgrColored.peakLinearBytes),
        ],
        [
            `Scrollback empty (${report.benchmarks.scrollback.emptyBatchLines} lines)`,
            `${report.benchmarks.scrollback.emptyElapsedMs.toFixed(1)} ms`,
            `${report.benchmarks.scrollback.emptyUsPerLine.toFixed(1)} us/line`,
            formatBytes(report.benchmarks.scrollback.emptyPeakLinearBytes),
        ],
        [
            `Scrollback prefill (${report.benchmarks.scrollback.prefillLines} lines${report.benchmarks.scrollback.prefillCapped ? ", CAPPED" : ""})`,
            `${report.benchmarks.scrollback.prefillElapsedMs.toFixed(1)} ms`,
            `${report.benchmarks.scrollback.scrollbackLenAfterFill} rows live=${formatBytes(report.benchmarks.scrollback.liveBytesAtFull)}`,
            formatBytes(report.benchmarks.scrollback.linearBytesAtFull),
        ],
        [
            `Scrollback evict @${report.benchmarks.scrollback.scrollbackLenAfterFill} (${report.benchmarks.scrollback.evictLines} lines${report.benchmarks.scrollback.evictCapped ? ", CAPPED" : ""})`,
            `${report.benchmarks.scrollback.evictElapsedMs.toFixed(1)} ms`,
            `${report.benchmarks.scrollback.evictUsPerLine.toFixed(1)} us/line (${report.benchmarks.scrollback.evictionSlowdownRatio}x)`,
            formatBytes(report.benchmarks.scrollback.peakLinearBytes),
        ],
        [
            `Resize reflow (${report.benchmarks.resizeReflow.logicalLines} x 110c lines)`,
            `${report.benchmarks.resizeReflow.totalElapsedMs.toFixed(1)} ms`,
            report.benchmarks.resizeReflow.steps.map((s) => `${s.transition}: ${s.elapsedMs.toFixed(1)}ms`).join(", "),
            formatBytes(report.benchmarks.resizeReflow.peakLinearBytes),
        ],
        [
            `Render dirty 1-row 80x24 (${report.benchmarks.frameRender.dirtySingleRow80x24.iterations}x)`,
            `${report.benchmarks.frameRender.dirtySingleRow80x24.combinedTotalMs.toFixed(1)} ms`,
            `${report.benchmarks.frameRender.dirtySingleRow80x24.combinedUsPerOp.toFixed(1)} us/op (wasm ${report.benchmarks.frameRender.dirtySingleRow80x24.wasmRenderUsPerOp.toFixed(1)} + decode ${report.benchmarks.frameRender.dirtySingleRow80x24.decodeFrameUsPerOp.toFixed(1)})`,
            formatBytes(report.benchmarks.frameRender.dirtySingleRow80x24.peakLinearBytes),
        ],
        [
            `Render full 200x60 (${report.benchmarks.frameRender.fullFrame200x60.iterations}x)`,
            `${report.benchmarks.frameRender.fullFrame200x60.combinedTotalMs.toFixed(1)} ms`,
            `${report.benchmarks.frameRender.fullFrame200x60.combinedUsPerOp.toFixed(1)} us/op (wasm ${report.benchmarks.frameRender.fullFrame200x60.wasmRenderUsPerOp.toFixed(1)} + decode ${report.benchmarks.frameRender.fullFrame200x60.decodeFrameUsPerOp.toFixed(1)})`,
            formatBytes(report.benchmarks.frameRender.fullFrame200x60.peakLinearBytes),
        ],
    ];

    const headers = ["Benchmark", "Elapsed", "Rate / Detail", "Peak WASM Mem"];
    const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
    const sep = widths.map((w) => "-".repeat(w)).join("-+-");
    const fmt = (cols) => cols.map((c, i) => c.padEnd(widths[i])).join(" | ");

    console.log(`Termigan WASM Benchmark (${report.meta.arch} ${report.meta.platform}, Node ${report.meta.nodeVersion}, wasm ${report.meta.wasmBytes} B)`);
    console.log(fmt(headers));
    console.log(sep);
    for (const r of rows) {
        console.log(fmt(r));
    }
    console.log(`Max peak WASM linear memory: ${formatBytes(report.summary.maxPeakLinearBytes)} (${report.summary.maxPeakLinearBytes} B)`);
    console.log(`Post-dispose liveBytes() === 0: ${report.summary.allDisposedCleanly ? "PASS" : "FAIL"}`);
    console.log(`Total wall time: ${report.summary.totalElapsedMs.toFixed(1)} ms`);
}

async function main() {
    const jsonMode = process.argv.includes("--json");
    const totalStart = performance.now();
    const mod = await loadTermiganModule(wasmBytes);
    await warmup(mod);

    const plainAscii = await benchPlainAscii(mod);
    const sgrColored = await benchSgrThroughput(mod);
    const scrollback = await benchScrollbackEviction(mod);
    const resizeReflow = await benchResizeReflow(mod);
    const frameRender = await benchFrameRender(mod);

    const maxPeakLinearBytes = Math.max(
        plainAscii.peakLinearBytes,
        sgrColored.peakLinearBytes,
        scrollback.emptyPeakLinearBytes,
        scrollback.peakLinearBytes,
        resizeReflow.peakLinearBytes,
        frameRender.dirtySingleRow80x24.peakLinearBytes,
        frameRender.fullFrame200x60.peakLinearBytes,
    );

    const allDisposedCleanly = [
        plainAscii.liveBytesAfterDispose,
        sgrColored.liveBytesAfterDispose,
        scrollback.emptyLiveAfterDispose,
        scrollback.liveBytesAfterDispose,
        resizeReflow.liveBytesAfterDispose,
        frameRender.dirtySingleRow80x24.liveBytesAfterDispose,
        frameRender.fullFrame200x60.liveBytesAfterDispose,
    ].every((v) => v === 0);

    assert.equal(allDisposedCleanly, true);

    const cpus = os.cpus();
    const report = {
        meta: {
            timestamp: new Date().toISOString(),
            nodeVersion: process.version,
            platform: process.platform,
            arch: process.arch,
            cpuModel: cpus.length > 0 ? cpus[0].model : "unknown",
            cpuCount: cpus.length,
            wasmBytes: wasmBytes.byteLength,
        },
        benchmarks: {
            plainAscii,
            sgrColored,
            scrollback,
            resizeReflow,
            frameRender,
        },
        summary: {
            maxPeakLinearBytes,
            allDisposedCleanly,
            totalElapsedMs: round(performance.now() - totalStart),
        },
    };

    if (jsonMode) {
        console.log(JSON.stringify(report, null, 2));
    } else {
        printTable(report);
    }
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
