import { MAX_COLS, MAX_ROWS, clampDimension } from "./viewport-controller.js";

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();
const EMPTY_BYTES = new Uint8Array(0);
const IS_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([0x01020304]).buffer)[0] === 4;

const moduleCache = new Map();

async function fetchAndCompileModule(url) {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`Failed to fetch ${url}: ${response.status}`);
    }
    if (typeof WebAssembly.compileStreaming === "function") {
        if (typeof response.clone === "function") {
            const streamResponse = response.clone();
            try {
                const mod = await WebAssembly.compileStreaming(streamResponse);
                if (streamResponse !== response && response.body && typeof response.body.cancel === "function") {
                    response.body.cancel().catch(() => {});
                }
                return mod;
            } catch {
                const bytes = await response.arrayBuffer();
                return WebAssembly.compile(bytes);
            }
        }
        try {
            return await WebAssembly.compileStreaming(response);
        } catch (err) {
            if (typeof response.arrayBuffer === "function" && !response.bodyUsed) {
                const bytes = await response.arrayBuffer();
                return WebAssembly.compile(bytes);
            }
            throw err;
        }
    }
    const bytes = await response.arrayBuffer();
    return WebAssembly.compile(bytes);
}

export function loadTermiganModule(wasmSource) {
    if (wasmSource instanceof WebAssembly.Module) {
        return Promise.resolve(wasmSource);
    }
    if (wasmSource instanceof Uint8Array || wasmSource instanceof ArrayBuffer) {
        return WebAssembly.compile(wasmSource);
    }
    const url = String(wasmSource);
    const cached = moduleCache.get(url);
    if (cached) {
        return cached;
    }
    const promise = fetchAndCompileModule(url).catch((err) => {
        if (moduleCache.get(url) === promise) {
            moduleCache.delete(url);
        }
        throw err;
    });
    moduleCache.set(url, promise);
    return promise;
}

export function decodeFrame(bytes) {
    if (bytes.byteLength < 44) {
        throw new Error(`Truncated frame header: ${bytes.byteLength}`);
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const cols = view.getUint32(0, true);
    const rows = view.getUint32(4, true);
    const cursorRow = view.getUint32(8, true);
    const cursorCol = view.getUint32(12, true);
    const scrollbackLen = view.getUint32(16, true);
    const scrollOffset = view.getUint32(20, true);
    const dirtyRowCount = view.getUint32(24, true);
    const flags = view.getUint8(28);
    const cursorStyle = view.getUint8(29);
    const mouseMode = view.getUint8(30);
    const extFlags = view.getUint8(31);
    const titleSeq = view.getUint32(32, true);
    const bellSeq = view.getUint32(36, true);
    const evictedCount = view.getUint32(40, true);

    const dirtyRows = new Array(dirtyRowCount);
    let offset = 44;
    const cellByteLen = cols * 16;
    const rowStride = 5 + cellByteLen;
    for (let i = 0; i < dirtyRowCount; i++) {
        if (offset + rowStride > bytes.byteLength) {
            throw new Error(`Truncated frame row ${i}: ${bytes.byteLength}`);
        }
        const rowIndex = view.getUint32(offset, true);
        const rowFlags = view.getUint8(offset + 4);
        const cellStart = offset + 5;
        const data = bytes.slice(cellStart, cellStart + cellByteLen);
        dirtyRows[i] = {
            rowIndex,
            wrapped: (rowFlags & 1) !== 0,
            cols,
            data,
            u32: IS_LITTLE_ENDIAN ? new Uint32Array(data.buffer) : null,
            view: IS_LITTLE_ENDIAN ? null : new DataView(data.buffer),
        };
        offset += rowStride;
    }

    const graphemes = new Map();
    if ((extFlags & 2) !== 0) {
        if (offset + 4 > bytes.byteLength) {
            throw new Error(`Truncated frame grapheme count: ${bytes.byteLength}`);
        }
        const graphemeCount = view.getUint32(offset, true);
        offset += 4;
        for (let i = 0; i < graphemeCount; i++) {
            if (offset + 2 > bytes.byteLength) {
                throw new Error(`Truncated frame grapheme length ${i}: ${bytes.byteLength}`);
            }
            const byteLen = view.getUint16(offset, true);
            offset += 2;
            if (offset + byteLen > bytes.byteLength) {
                throw new Error(`Truncated frame grapheme payload ${i}: ${bytes.byteLength}`);
            }
            graphemes.set(i, textDecoder.decode(bytes.subarray(offset, offset + byteLen)));
            offset += byteLen;
        }
    }

    const ulColors = new Map();
    if ((extFlags & 4) !== 0) {
        if (offset + 4 > bytes.byteLength) {
            throw new Error(`Truncated frame underline color count: ${bytes.byteLength}`);
        }
        const ulCount = view.getUint32(offset, true);
        offset += 4;
        if (offset + ulCount * 8 > bytes.byteLength) {
            throw new Error(`Truncated frame underline color table: ${bytes.byteLength}`);
        }
        for (let i = 0; i < ulCount; i++) {
            const rowIdx = view.getUint16(offset, true);
            const colIdx = view.getUint16(offset + 2, true);
            const kind = view.getUint8(offset + 4);
            const r = view.getUint8(offset + 5);
            const g = view.getUint8(offset + 6);
            const b = view.getUint8(offset + 7);
            ulColors.set(((rowIdx << 16) | colIdx) >>> 0, { kind, r, g, b });
            offset += 8;
        }
    }

    return {
        cols,
        rows,
        cursorRow,
        cursorCol,
        scrollbackLen,
        scrollOffset,
        cursorVisible: (flags & 1) !== 0,
        altScreen: (flags & 2) !== 0,
        appCursorKeys: (flags & 4) !== 0,
        bracketedPaste: (flags & 8) !== 0,
        mouseActive: (flags & 16) !== 0,
        mouseMode,
        sgrMouse: (flags & 32) !== 0,
        syncOutput: (flags & 64) !== 0,
        focusReporting: (flags & 128) !== 0,
        reverseVideo: (extFlags & 1) !== 0,
        graphemes,
        ulColors,
        cursorStyle,
        titleSeq,
        bellSeq,
        evictedCount,
        dirtyRows,
    };
}

export function readCell(row, col) {
    if (!row || col < 0 || col >= row.cols) {
        return null;
    }
    const u32 = row.u32;
    if (u32) {
        const i = col * 4;
        const w1 = u32[i + 1];
        const w2 = u32[i + 2];
        const w3 = u32[i + 3];
        return {
            cp: u32[i],
            fgKind: w1 & 0xff,
            fgR: (w1 >>> 8) & 0xff,
            fgG: (w1 >>> 16) & 0xff,
            fgB: (w1 >>> 24) & 0xff,
            bgKind: w2 & 0xff,
            bgR: (w2 >>> 8) & 0xff,
            bgG: (w2 >>> 16) & 0xff,
            bgB: (w2 >>> 24) & 0xff,
            attrs: w3 & 0xffff,
            width: (w3 >>> 16) & 0xff,
        };
    }
    const view = row.view || new DataView(row.data.buffer, row.data.byteOffset, row.data.byteLength);
    const p = col * 16;
    return {
        cp: view.getUint32(p, true),
        fgKind: view.getUint8(p + 4),
        fgR: view.getUint8(p + 5),
        fgG: view.getUint8(p + 6),
        fgB: view.getUint8(p + 7),
        bgKind: view.getUint8(p + 8),
        bgR: view.getUint8(p + 9),
        bgG: view.getUint8(p + 10),
        bgB: view.getUint8(p + 11),
        attrs: view.getUint16(p + 12, true),
        width: view.getUint8(p + 14),
    };
}

function clampByte(value) {
    if (!Number.isFinite(value)) {
        return 0;
    }
    return Math.max(0, Math.min(255, Math.round(value)));
}

export function parseCssColorToRgb(color, fallback) {
    if (typeof color !== "string") {
        return fallback;
    }
    const trimmed = color.trim();
    const hexMatch = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(trimmed);
    if (hexMatch) {
        const hex = hexMatch[1];
        if (hex.length === 3 || hex.length === 4) {
            return [
                parseInt(hex[0] + hex[0], 16),
                parseInt(hex[1] + hex[1], 16),
                parseInt(hex[2] + hex[2], 16),
            ];
        }
        return [
            parseInt(hex.slice(0, 2), 16),
            parseInt(hex.slice(2, 4), 16),
            parseInt(hex.slice(4, 6), 16),
        ];
    }
    const rgbMatch = /^rgba?\(\s*([0-9.]+)\s*(?:,\s*|\s+)([0-9.]+)\s*(?:,\s*|\s+)([0-9.]+)(?:\s*(?:,|\/)\s*[0-9.%]+)?\s*\)$/i.exec(trimmed);
    if (rgbMatch) {
        return [
            clampByte(Number(rgbMatch[1])),
            clampByte(Number(rgbMatch[2])),
            clampByte(Number(rgbMatch[3])),
        ];
    }
    return fallback;
}

function decodePromptMarksBytes(bytes) {
    if (bytes.byteLength < 4) {
        return [];
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const count = view.getUint32(0, true);
    const marks = [];
    for (let i = 0; i < count; i++) {
        const off = 4 + i * 20;
        if (off + 20 > bytes.byteLength) {
            break;
        }
        const kind = String.fromCharCode(view.getUint8(off));
        const hasExit = view.getUint8(off + 1) !== 0;
        const exitCode = hasExit ? view.getInt32(off + 4, true) : null;
        const rowLo = view.getUint32(off + 8, true);
        const rowHi = view.getUint32(off + 12, true);
        const row = rowHi * 0x100000000 + rowLo;
        const col = view.getUint32(off + 16, true);
        marks.push({ kind, exitCode, row, col });
    }
    return marks;
}

export function encodeModifiers({ shift = false, alt = false, ctrl = false, meta = false } = {}) {
    return (shift ? 1 : 0) | (alt ? 2 : 0) | (ctrl ? 4 : 0) | (meta ? 8 : 0);
}

export class WasmTerminalEngine {
    constructor(instance, cols, rows, scrollbackCap) {
        this._instance = instance;
        this._exports = instance.exports;
        const safeCols = clampDimension(cols, 1, MAX_COLS, 80);
        const safeRows = clampDimension(rows, 2, MAX_ROWS, 24);
        this._handle = this._exports.term_create(safeCols, safeRows, scrollbackCap);
        this._disposed = false;
    }

    static async create(wasmSource, { cols = 80, rows = 24, scrollbackCap = 10000 } = {}) {
        const mod = await loadTermiganModule(wasmSource);
        const instance = await WebAssembly.instantiate(mod, {});
        return new WasmTerminalEngine(instance, cols, rows, scrollbackCap);
    }

    get disposed() {
        return this._disposed;
    }

    _stageBytes(bytes) {
        const ptr = this._exports.term_alloc_in(bytes.byteLength);
        if (bytes.byteLength > 0) {
            const mem = new Uint8Array(this._exports.memory.buffer, ptr, bytes.byteLength);
            mem.set(bytes);
        }
        return bytes.byteLength;
    }

    _readAndFreeOut(len) {
        if (len === 0) {
            this._exports.term_out_free();
            return EMPTY_BYTES;
        }
        const ptr = this._exports.term_out_ptr();
        const copy = new Uint8Array(len);
        copy.set(new Uint8Array(this._exports.memory.buffer, ptr, len));
        this._exports.term_out_free();
        return copy;
    }

    _withOutView(len, fn) {
        try {
            if (len === 0) {
                return fn(EMPTY_BYTES);
            }
            const ptr = this._exports.term_out_ptr();
            return fn(new Uint8Array(this._exports.memory.buffer, ptr, len));
        } finally {
            this._exports.term_out_free();
        }
    }

    write(data) {
        if (this._disposed) {
            return;
        }
        const bytes = typeof data === "string"
            ? textEncoder.encode(data)
            : data instanceof Uint8Array
                ? data
                : new Uint8Array(data);
        const len = this._stageBytes(bytes);
        this._exports.term_write(this._handle, len);
    }

    reset() {
        if (this._disposed) {
            return;
        }
        this._exports.term_reset(this._handle);
    }

    resize(cols, rows) {
        if (this._disposed) {
            return;
        }
        const safeCols = clampDimension(cols, 1, MAX_COLS, 1);
        const safeRows = clampDimension(rows, 2, MAX_ROWS, 2);
        this._exports.term_resize(this._handle, safeCols, safeRows);
    }

    setDefaultColors(fg, bg) {
        if (this._disposed) {
            return;
        }
        this._exports.term_set_default_colors(
            this._handle,
            clampByte(fg[0]),
            clampByte(fg[1]),
            clampByte(fg[2]),
            clampByte(bg[0]),
            clampByte(bg[1]),
            clampByte(bg[2]),
        );
    }

    render(scrollOffset = 0, forceFull = false) {
        if (this._disposed) {
            return null;
        }
        const len = this._exports.term_render(this._handle, scrollOffset >>> 0, forceFull ? 1 : 0);
        return this._withOutView(len, decodeFrame);
    }

    encodeKey(keySpec) {
        if (this._disposed) {
            return new Uint8Array(0);
        }
        const keyBytes = textEncoder.encode(keySpec.key || "");
        const len = this._stageBytes(keyBytes);
        const mods = encodeModifiers(keySpec);
        const outLen = this._exports.term_encode_key(this._handle, len, mods);
        return this._readAndFreeOut(outLen);
    }

    encodePaste(textOrBytes) {
        if (this._disposed) {
            return new Uint8Array(0);
        }
        const bytes = typeof textOrBytes === "string"
            ? textEncoder.encode(textOrBytes)
            : new Uint8Array(textOrBytes);
        const len = this._stageBytes(bytes);
        const outLen = this._exports.term_encode_paste(this._handle, len);
        return this._readAndFreeOut(outLen);
    }

    encodeWheel(delta, col, row) {
        if (this._disposed) {
            return new Uint8Array(0);
        }
        const outLen = this._exports.term_encode_wheel(this._handle, delta | 0, col >>> 0, row >>> 0);
        return this._readAndFreeOut(outLen);
    }

    encodeMouse(button, col, row, eventKind, mods = 0) {
        if (this._disposed) {
            return new Uint8Array(0);
        }
        const outLen = this._exports.term_encode_mouse(
            this._handle,
            button >>> 0,
            col >>> 0,
            row >>> 0,
            eventKind >>> 0,
            mods >>> 0,
        );
        return this._readAndFreeOut(outLen);
    }

    takeReplies() {
        if (this._disposed) {
            return EMPTY_BYTES;
        }
        const outLen = this._exports.term_take_replies(this._handle);
        return this._readAndFreeOut(outLen);
    }

    getTitle() {
        if (this._disposed) {
            return "";
        }
        const outLen = this._exports.term_get_title(this._handle);
        if (outLen === 0) {
            this._exports.term_out_free();
            return "";
        }
        return this._withOutView(outLen, (bytes) => textDecoder.decode(bytes));
    }

    getText(startAbsRow, startCol, endAbsRow, endCol) {
        if (this._disposed) {
            return "";
        }
        const outLen = this._exports.term_get_text(
            this._handle,
            startAbsRow >>> 0,
            startCol >>> 0,
            endAbsRow >>> 0,
            endCol >>> 0,
        );
        if (outLen === 0) {
            this._exports.term_out_free();
            return "";
        }
        return this._withOutView(outLen, (bytes) => textDecoder.decode(bytes));
    }

    getHyperlinkAt(absRow, col) {
        if (this._disposed) {
            return null;
        }
        const outLen = this._exports.term_get_hyperlink(this._handle, absRow >>> 0, col >>> 0);
        if (outLen === 0) {
            this._exports.term_out_free();
            return null;
        }
        return this._withOutView(outLen, (bytes) => {
            const sep = bytes.indexOf(0);
            if (sep < 0) {
                return null;
            }
            return {
                id: textDecoder.decode(bytes.subarray(0, sep)),
                url: textDecoder.decode(bytes.subarray(sep + 1)),
            };
        });
    }

    takeClipboardWrites() {
        if (this._disposed) {
            return [];
        }
        const outLen = this._exports.term_take_osc52(this._handle);
        if (outLen <= 4) {
            this._exports.term_out_free();
            return [];
        }
        return this._withOutView(outLen, (bytes) => {
            const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            const count = view.getUint32(0, true);
            const out = [];
            let offset = 4;
            for (let i = 0; i < count; i++) {
                if (offset + 2 > bytes.byteLength) {
                    break;
                }
                const selLen = view.getUint16(offset, true);
                offset += 2;
                if (offset + selLen + 4 > bytes.byteLength) {
                    break;
                }
                const selection = textDecoder.decode(bytes.subarray(offset, offset + selLen));
                offset += selLen;
                const textLen = view.getUint32(offset, true);
                offset += 4;
                if (offset + textLen > bytes.byteLength) {
                    break;
                }
                const text = textDecoder.decode(bytes.subarray(offset, offset + textLen));
                offset += textLen;
                out.push({ selection, text });
            }
            return out;
        });
    }

    getPromptMarks() {
        if (this._disposed) {
            return [];
        }
        const outLen = this._exports.term_get_prompt_marks(this._handle);
        if (outLen <= 4) {
            this._exports.term_out_free();
            return [];
        }
        return this._withOutView(outLen, decodePromptMarksBytes);
    }

    takePromptMarks() {
        if (this._disposed) {
            return [];
        }
        const outLen = this._exports.term_take_prompt_marks(this._handle);
        if (outLen <= 4) {
            this._exports.term_out_free();
            return [];
        }
        return this._withOutView(outLen, decodePromptMarksBytes);
    }

    findText(query, { caseSensitive = false, maxMatches = 1000 } = {}) {
        if (this._disposed || typeof query !== "string" || query.length === 0) {
            return [];
        }
        const numLimit = Number(maxMatches);
        if (!Number.isFinite(numLimit) || numLimit <= 0) {
            return [];
        }
        const limit = Math.min(4096, Math.trunc(numLimit));
        const queryBytes = textEncoder.encode(query);
        if (queryBytes.byteLength === 0 || queryBytes.byteLength > 256) {
            return [];
        }
        const len = this._stageBytes(queryBytes);
        const flags = caseSensitive ? 1 : 0;
        const outLen = this._exports.term_find_text(this._handle, len, flags, limit >>> 0);
        if (outLen <= 4) {
            this._exports.term_out_free();
            return [];
        }
        return this._withOutView(outLen, (bytes) => {
            const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            const count = view.getUint32(0, true);
            const matches = [];
            for (let i = 0; i < count; i++) {
                const off = 4 + i * 24;
                if (off + 24 > bytes.byteLength) {
                    break;
                }
                const startRowLo = view.getUint32(off, true);
                const startRowHi = view.getUint32(off + 4, true);
                const startCol = view.getUint32(off + 8, true);
                const endRowLo = view.getUint32(off + 12, true);
                const endRowHi = view.getUint32(off + 16, true);
                const endCol = view.getUint32(off + 20, true);
                matches.push({
                    startRow: startRowHi * 0x100000000 + startRowLo,
                    startCol,
                    endRow: endRowHi * 0x100000000 + endRowLo,
                    endCol,
                });
            }
            return matches;
        });
    }

    liveBytes() {
        return this._exports.term_live_bytes();
    }

    dispose() {
        if (this._disposed) {
            return;
        }
        this._disposed = true;
        this._exports.term_destroy(this._handle);
        this._handle = 0;
    }
}
