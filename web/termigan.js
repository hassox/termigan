import { WasmTerminalEngine, encodeModifiers, parseCssColorToRgb, readCell } from "./wasm-bridge.js";
import { CanvasRenderer, DEFAULT_THEME } from "./canvas-renderer.js";
import { ViewportController, MAX_COLS, MAX_ROWS, clampDimension } from "./viewport-controller.js";
import { InputController } from "./input-controller.js";
export { attachPtySocket } from "./pty-socket.js";

const textEncoder = new TextEncoder();
const DEFAULT_WASM_URL = new URL("../dist/termigan.wasm", import.meta.url);
const SYNC_OUTPUT_TIMEOUT_MS = 200;
const AUTO_SCROLL_INTERVAL_MS = 50;
const AUTO_SCROLL_MAX_LINES = 4;
const TOUCH_TAP_SLOP_PX = 8;
const SR_FLUSH_DELAY_MS = 100;
const SR_MAX_LINES = 64;
const SR_MAX_CHARS = 4096;
const MAX_SEARCH_HIGHLIGHTS = 4096;
const NON_ASCII_WORD_RE = /[\p{L}\p{N}]/u;
const OBSERVED_ATTRIBUTES = Object.freeze([
    "cols",
    "rows",
    "size-mode",
    "font-size",
    "min-font-size",
    "font-family",
    "expanded",
]);

function isWordCp(cp) {
    if (cp <= 32 || cp === 127 || cp > 0x10ffff) {
        return false;
    }
    if (cp < 127) {
        return (
            (cp >= 0x30 && cp <= 0x39) ||
            (cp >= 0x41 && cp <= 0x5a) ||
            (cp >= 0x61 && cp <= 0x7a) ||
            cp === 0x5f ||
            cp === 0x2e ||
            cp === 0x2f ||
            cp === 0x3a ||
            cp === 0x2d
        );
    }
    return NON_ASCII_WORD_RE.test(String.fromCodePoint(cp));
}

function isWordCell(cell, rowGraphemes) {
    if (!cell || cell.width === 0) {
        return false;
    }
    if ((cell.cp & 0x80000000) !== 0) {
        const cluster = rowGraphemes ? rowGraphemes.get(cell.cp & 0x7fffffff) : "";
        if (!cluster) {
            return false;
        }
        const firstCp = cluster.codePointAt(0);
        return NON_ASCII_WORD_RE.test(cluster) || (firstCp !== undefined && isWordCp(firstCp));
    }
    return isWordCp(cell.cp);
}

function shiftSelectionForEviction(sel, evictedDelta, normalize) {
    if (!sel || evictedDelta === 0) {
        return sel;
    }
    let sRow = sel.startAbsRow - evictedDelta;
    let eRow = sel.endAbsRow - evictedDelta;
    if (Math.max(sRow, eRow) < 0) {
        return null;
    }
    let sCol = sel.startCol;
    let eCol = sel.endCol;
    if (sRow < 0) {
        sRow = 0;
        sCol = 0;
    }
    if (eRow < 0) {
        eRow = 0;
        eCol = 0;
    }
    if (normalize && (sRow > eRow || (sRow === eRow && sCol > eCol))) {
        [sRow, sCol, eRow, eCol] = [eRow, eCol, sRow, sCol];
    }
    return {
        startAbsRow: sRow,
        startCol: sCol,
        endAbsRow: eRow,
        endCol: eCol,
        dragged: sel.dragged,
    };
}

function extractRowPlainText(row, rowGraphemes) {
    if (!row || row.cols === 0) {
        return "";
    }
    let out = "";
    for (let c = 0; c < row.cols; c++) {
        const cell = readCell(row, c);
        if (!cell || cell.width === 0) {
            continue;
        }
        if ((cell.cp & 0x80000000) !== 0) {
            out += (rowGraphemes && rowGraphemes.get(cell.cp & 0x7fffffff)) || "";
        } else if (cell.cp >= 32 && cell.cp <= 0x10ffff) {
            out += String.fromCodePoint(cell.cp);
        }
    }
    return out.trimEnd();
}

function normalizeSearchHighlights(matches) {
    if (!Array.isArray(matches) || matches.length === 0) {
        return [];
    }
    const count = Math.min(matches.length, MAX_SEARCH_HIGHLIGHTS);
    const out = [];
    for (let i = 0; i < count; i++) {
        const m = matches[i];
        if (!m || typeof m !== "object") {
            continue;
        }
        let sRow = Number(m.startRow);
        let sCol = Number(m.startCol);
        let eRow = Number(m.endRow);
        let eCol = Number(m.endCol);
        if (!Number.isFinite(sRow) || !Number.isFinite(sCol) || !Number.isFinite(eRow) || !Number.isFinite(eCol)) {
            continue;
        }
        sRow = Math.max(0, Math.trunc(sRow));
        sCol = Math.max(0, Math.trunc(sCol));
        eRow = Math.max(0, Math.trunc(eRow));
        eCol = Math.max(0, Math.trunc(eCol));
        if (sRow > eRow || (sRow === eRow && sCol > eCol)) {
            [sRow, sCol, eRow, eCol] = [eRow, eCol, sRow, sCol];
        }
        out.push({ startRow: sRow, startCol: sCol, endRow: eRow, endCol: eCol });
    }
    return out;
}

function clampNonNegU32(value) {
    if (value === null || value === "" || typeof value === "boolean") {
        return 0;
    }
    const num = Number(value);
    if (!Number.isFinite(num) || num <= 0) {
        return 0;
    }
    return Math.min(0xffffffff, Math.trunc(num));
}

function parseScrollbackCapAttr(raw) {
    if (raw === null || raw.trim() === "") {
        return undefined;
    }
    const num = Number(raw);
    if (!Number.isFinite(num) || num < 0) {
        return undefined;
    }
    return Math.trunc(num);
}

function parseExpandedAttr(raw) {
    return raw !== null && raw !== "false";
}

function detectMac() {
    if (typeof navigator === "undefined") {
        return false;
    }
    const platform = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "";
    return /mac|iphone|ipad|ipod/i.test(platform);
}

export async function createTermiganViewer(container, options = {}) {
    const wasmUrl = options.wasmUrl || DEFAULT_WASM_URL;
    const initialCols = clampDimension(options.cols || 80, 1, MAX_COLS, 80);
    const initialRows = clampDimension(options.rows || 24, 2, MAX_ROWS, 24);
    const scrollbackCap = options.scrollbackCap ?? 10000;
    const baseFontSize = options.fontSize || 13;
    const minFontSize = options.minFontSize || 6;
    const isMac = options.isMac !== undefined ? Boolean(options.isMac) : detectMac();

    const engine = await WasmTerminalEngine.create(wasmUrl, {
        cols: initialCols,
        rows: initialRows,
        scrollbackCap,
    });
    const themeFg = (options.theme && options.theme.foreground) || DEFAULT_THEME.foreground;
    const themeBg = (options.theme && options.theme.background) || DEFAULT_THEME.background;
    engine.setDefaultColors(
        parseCssColorToRgb(themeFg, [0xe6, 0xed, 0xf3]),
        parseCssColorToRgb(themeBg, [0x0f, 0x11, 0x17]),
    );

    const viewport = new ViewportController({
        remoteCols: initialCols,
        remoteRows: initialRows,
        baseFontSize,
        minFontSize,
    });

    const input = new InputController({ isMac });
    if (typeof options.shouldHandleKey === "function") {
        input.setKeyInterceptor(options.shouldHandleKey);
    }

    const root = document.createElement("div");
    root.className = "termigan-root";
    root.style.position = "relative";
    root.style.overflow = "hidden";
    root.style.width = "100%";
    root.style.height = "100%";
    root.style.boxSizing = "border-box";
    root.style.outline = "none";
    root.style.background = (options.theme && options.theme.background) || DEFAULT_THEME.background;
    root.style.userSelect = "none";
    root.style.cursor = "text";

    const canvas = document.createElement("canvas");
    canvas.style.display = "block";
    root.appendChild(canvas);

    const textarea = document.createElement("textarea");
    textarea.className = "termigan-input";
    textarea.setAttribute("aria-label", "Terminal input");
    textarea.setAttribute("autocapitalize", "off");
    textarea.setAttribute("autocomplete", "off");
    textarea.setAttribute("autocorrect", "off");
    textarea.setAttribute("spellcheck", "false");
    textarea.rows = 1;
    textarea.cols = 1;
    textarea.style.position = "absolute";
    textarea.style.top = "0";
    textarea.style.left = "0";
    textarea.style.width = "1px";
    textarea.style.height = "1px";
    textarea.style.padding = "0";
    textarea.style.border = "0";
    textarea.style.margin = "0";
    textarea.style.opacity = "0";
    textarea.style.overflow = "hidden";
    textarea.style.resize = "none";
    textarea.style.pointerEvents = "none";
    textarea.style.zIndex = "-1";
    root.appendChild(textarea);

    container.appendChild(root);

    const renderer = new CanvasRenderer(canvas, {
        fontFamily: options.fontFamily,
        fontSize: baseFontSize,
        theme: options.theme,
        boldIsBright: options.boldIsBright,
    });

    const listeners = {
        input: new Set(),
        focus: new Set(),
        blur: new Set(),
        resize: new Set(),
        expanded: new Set(),
        title: new Set(),
        bell: new Set(),
        linkClick: new Set(),
        clipboardWrite: new Set(),
        commandMark: new Set(),
        scroll: new Set(),
        selection: new Set(),
    };

    let rafId = 0;
    let forceFull = true;
    let disposed = false;
    let lastTitleSeq = 0;
    let lastBellSeq = 0;
    let syncTimerId = null;
    let syncTimedOut = false;
    let currentCols = initialCols;
    let currentRows = initialRows;
    let lastFrame = null;
    let lastEvictedCount = null;
    let evictedTotal = 0;
    let visibleRows = new Array(initialRows);
    let visibleRowGraphemes = new Array(initialRows);
    let hoveredLink = null;
    let pointerInside = false;
    let lastPointerClientX = 0;
    let lastPointerClientY = 0;
    let draggingScrollbar = false;
    let autoScrollTimer = 0;
    let autoScrollDir = 0;
    let autoScrollSpeed = 1;
    let lastDragClientX = 0;
    let touchId = null;
    let touchStartX = 0;
    let touchStartY = 0;
    let touchLastY = 0;
    let touchAccumY = 0;
    let touchMoved = false;
    let touchScrolled = false;
    let screenReaderEnabled = false;
    let srRegion = null;
    let srTimer = null;
    let srPendingLines = [];
    let srLastRows = [];
    let mouseButtonDown = -1;
    let lastMotionKey = null;
    let lastDpr = window.devicePixelRatio || 1;
    let dprMediaQuery = null;
    let selecting = false;
    let selection = null;
    let lastCopiedText = "";
    let lastEmittedScrollOffset = 0;
    let lastEmittedScrollbackLen = 0;
    let lastEmittedSelectionKey = "";

    function emit(kind, ...args) {
        for (const fn of listeners[kind]) {
            fn(...args);
        }
    }

    function isAltScreen() {
        return Boolean(lastFrame && lastFrame.altScreen);
    }

    function emitScrollIfChanged() {
        const scrollOffset = viewport.scrollOffset;
        const scrollbackLen = viewport.scrollbackLen;
        if (scrollOffset === lastEmittedScrollOffset && scrollbackLen === lastEmittedScrollbackLen) {
            return;
        }
        lastEmittedScrollOffset = scrollOffset;
        lastEmittedScrollbackLen = scrollbackLen;
        emit("scroll", { scrollOffset, scrollbackLen });
    }

    function scrollToBottomForInput() {
        if (viewport.scrollOffset > 0 && viewport.scrollToBottom()) {
            emitScrollIfChanged();
            scheduleRender(true);
        }
    }

    function selectionKey() {
        if (!hasActiveSelection()) {
            return "";
        }
        let sRow = selection.startAbsRow;
        let sCol = selection.startCol;
        let eRow = selection.endAbsRow;
        let eCol = selection.endCol;
        if (sRow > eRow || (sRow === eRow && sCol > eCol)) {
            [sRow, sCol, eRow, eCol] = [eRow, eCol, sRow, sCol];
        }
        return `${sRow}:${sCol}:${eRow}:${eCol}`;
    }

    function emitSelectionIfChanged() {
        const key = selectionKey();
        if (key === lastEmittedSelectionKey) {
            return;
        }
        lastEmittedSelectionKey = key;
        emit("selection", key.length > 0);
    }

    function absRowFromVisible(visRow) {
        if (!lastFrame || lastFrame.altScreen) {
            return visRow;
        }
        return lastFrame.scrollbackLen - lastFrame.scrollOffset + visRow;
    }

    function hasActiveSelection() {
        if (!selection) {
            return false;
        }
        return (
            selection.startAbsRow !== selection.endAbsRow ||
            selection.startCol !== selection.endCol ||
            selection.dragged
        );
    }

    function getSelectedText() {
        if (!hasActiveSelection()) {
            return "";
        }
        return engine.getText(
            selection.startAbsRow,
            selection.startCol,
            selection.endAbsRow,
            selection.endCol,
        );
    }

    function repaintCached() {
        const dpr = window.devicePixelRatio || 1;
        if (renderer.resizeCanvas(currentCols, currentRows, dpr).changed) {
            lastDpr = dpr;
            scheduleRender(true);
            return;
        }
        if (forceFull) {
            scheduleRender(true);
            return;
        }
        renderer.repaintCached();
    }

    function hasLinkModifier(event) {
        return isMac ? Boolean(event.metaKey) : Boolean(event.ctrlKey);
    }

    function clearHoveredLink(repaint = true) {
        if (!hoveredLink) {
            return;
        }
        hoveredLink = null;
        root.style.cursor = "text";
        renderer.setHoveredLink(null);
        if (repaint && !disposed) {
            repaintCached();
        }
    }

    function resolveHoveredLinkAt(clientX, clientY) {
        if (disposed || !lastFrame || !isPointInCanvas(clientX, clientY)) {
            return null;
        }
        const cell = renderer.clientToCell(clientX, clientY);
        const row = visibleRows[cell.row];
        if (!row) {
            return null;
        }
        const rowCols = Math.min(currentCols, row.cols);
        if (cell.col < 0 || cell.col >= rowCols) {
            return null;
        }
        const cellData = readCell(row, cell.col);
        if (!cellData || (cellData.attrs & 4096) === 0) {
            return null;
        }
        const absRow = absRowFromVisible(cell.row);
        const info = engine.getHyperlinkAt(absRow, cell.col);
        if (!info) {
            return null;
        }
        let startCol = cell.col;
        while (startCol > 0) {
            const prev = readCell(row, startCol - 1);
            if (!prev || (prev.attrs & 4096) === 0) {
                break;
            }
            const prevInfo = engine.getHyperlinkAt(absRow, startCol - 1);
            if (!prevInfo || prevInfo.url !== info.url || prevInfo.id !== info.id) {
                break;
            }
            startCol--;
        }
        let endCol = cell.col;
        while (endCol + 1 < rowCols) {
            const next = readCell(row, endCol + 1);
            if (!next || (next.attrs & 4096) === 0) {
                break;
            }
            const nextInfo = engine.getHyperlinkAt(absRow, endCol + 1);
            if (!nextInfo || nextInfo.url !== info.url || nextInfo.id !== info.id) {
                break;
            }
            endCol++;
        }
        return { absRow, startCol, endCol, url: info.url, id: info.id };
    }

    function updateHoveredLink(event) {
        if (!pointerInside || !hasLinkModifier(event) || draggingScrollbar || selecting || mouseButtonDown >= 0) {
            clearHoveredLink();
            return;
        }
        const next = resolveHoveredLinkAt(lastPointerClientX, lastPointerClientY);
        if (
            hoveredLink &&
            next &&
            hoveredLink.absRow === next.absRow &&
            hoveredLink.startCol === next.startCol &&
            hoveredLink.endCol === next.endCol &&
            hoveredLink.url === next.url &&
            hoveredLink.id === next.id
        ) {
            return;
        }
        if (!hoveredLink && !next) {
            return;
        }
        hoveredLink = next;
        root.style.cursor = next ? "pointer" : "text";
        renderer.setHoveredLink(next);
        repaintCached();
    }

    function stopAutoScroll() {
        if (autoScrollTimer !== 0) {
            clearInterval(autoScrollTimer);
            autoScrollTimer = 0;
        }
        autoScrollDir = 0;
    }

    function runAutoScrollTick() {
        if (disposed || !selecting || !selection || isAltScreen() || autoScrollDir === 0) {
            stopAutoScroll();
            return;
        }
        if (!viewport.scrollLines(autoScrollDir * autoScrollSpeed)) {
            return;
        }
        emitScrollIfChanged();
        const edgeVisRow = autoScrollDir < 0 ? 0 : Math.max(0, currentRows - 1);
        const cell = renderer.clientToCell(lastDragClientX, 0);
        const absRow = viewport.scrollbackLen - viewport.scrollOffset + edgeVisRow;
        if (absRow !== selection.endAbsRow || cell.col !== selection.endCol || !selection.dragged) {
            selection.endAbsRow = absRow;
            selection.endCol = cell.col;
            selection.dragged = true;
            renderer.setSelection(selection);
            emitSelectionIfChanged();
        }
        scheduleRender(true);
    }

    function updateAutoScroll(clientX, clientY) {
        if (disposed || !selecting || !selection || isAltScreen()) {
            stopAutoScroll();
            return;
        }
        const rect = canvas.getBoundingClientRect();
        if (rect.height <= 0) {
            stopAutoScroll();
            return;
        }
        const bottom = rect.bottom !== undefined ? rect.bottom : rect.top + rect.height;
        const ch = Math.max(1, renderer.metrics.cellHeight);
        let dir = 0;
        let dist = 0;
        if (clientY < rect.top) {
            dir = -1;
            dist = rect.top - clientY;
        } else if (clientY > bottom) {
            dir = 1;
            dist = clientY - bottom;
        }
        if (dir === 0) {
            stopAutoScroll();
            return;
        }
        lastDragClientX = clientX;
        autoScrollDir = dir;
        autoScrollSpeed = Math.min(AUTO_SCROLL_MAX_LINES, Math.max(1, Math.ceil(dist / ch)));
        if (autoScrollTimer === 0) {
            autoScrollTimer = setInterval(runAutoScrollTick, AUTO_SCROLL_INTERVAL_MS);
        }
    }

    function clearSrTimer() {
        if (srTimer !== null) {
            clearTimeout(srTimer);
            srTimer = null;
        }
    }

    function flushSrQueue() {
        srTimer = null;
        if (disposed || !screenReaderEnabled || !srRegion || srPendingLines.length === 0) {
            srPendingLines = [];
            return;
        }
        let joined = srPendingLines.join("\n");
        if (joined.length > SR_MAX_CHARS) {
            joined = joined.slice(joined.length - SR_MAX_CHARS);
        }
        srRegion.textContent = joined;
        srPendingLines = [];
    }

    function enqueueSrFrame(frame) {
        if (!screenReaderEnabled || !srRegion || frame.dirtyRows.length === 0) {
            return;
        }
        if (srLastRows.length !== frame.rows) {
            srLastRows = new Array(frame.rows).fill("");
        }
        const frameGraphemes = frame.graphemes && frame.graphemes.size > 0 ? frame.graphemes : null;
        let added = false;
        for (const row of frame.dirtyRows) {
            const idx = row.rowIndex;
            if (idx < 0 || idx >= frame.rows) {
                continue;
            }
            const text = extractRowPlainText(row, frameGraphemes);
            if (text === srLastRows[idx]) {
                continue;
            }
            srLastRows[idx] = text;
            if (text.length > 0) {
                srPendingLines.push(text);
                added = true;
            }
        }
        if (srPendingLines.length > SR_MAX_LINES) {
            srPendingLines = srPendingLines.slice(srPendingLines.length - SR_MAX_LINES);
        }
        if (added && srTimer === null) {
            srTimer = setTimeout(flushSrQueue, SR_FLUSH_DELAY_MS);
        }
    }

    function applyScreenReaderMode(enabled) {
        const next = Boolean(enabled);
        if (next === screenReaderEnabled) {
            return;
        }
        screenReaderEnabled = next;
        if (next) {
            const region = document.createElement("div");
            region.className = "termigan-sr-live";
            region.setAttribute("role", "region");
            region.setAttribute("aria-label", "Terminal output");
            region.setAttribute("aria-live", "polite");
            region.setAttribute("aria-atomic", "false");
            region.style.position = "absolute";
            region.style.width = "1px";
            region.style.height = "1px";
            region.style.overflow = "hidden";
            region.style.clip = "rect(0 0 0 0)";
            region.style.clipPath = "inset(50%)";
            region.style.whiteSpace = "pre";
            region.style.border = "0";
            region.style.padding = "0";
            region.style.margin = "-1px";
            region.style.pointerEvents = "none";
            root.appendChild(region);
            srRegion = region;
            srPendingLines = [];
            srLastRows = new Array(currentRows).fill("");
        } else {
            clearSrTimer();
            srPendingLines = [];
            srLastRows = [];
            if (srRegion) {
                srRegion.remove();
                srRegion = null;
            }
        }
    }

    function clearSelection() {
        selecting = false;
        stopAutoScroll();
        if (!selection) {
            emitSelectionIfChanged();
            return;
        }
        selection = null;
        renderer.setSelection(null);
        repaintCached();
        emitSelectionIfChanged();
    }

    function reconcileSelectionWithFrame(frame, prevAltScreen, prevScrollbackLen) {
        if (prevAltScreen !== null && prevAltScreen !== frame.altScreen) {
            const hadSelection = selection !== null;
            selecting = false;
            stopAutoScroll();
            selection = null;
            renderer.setSelection(null);
            if (!frame.altScreen) {
                if (lastEvictedCount !== null) {
                    evictedTotal += (frame.evictedCount - lastEvictedCount) >>> 0;
                } else {
                    evictedTotal = frame.evictedCount;
                }
                lastEvictedCount = frame.evictedCount;
            }
            return hadSelection;
        }
        if (frame.altScreen) {
            return false;
        }
        if (lastEvictedCount === null) {
            lastEvictedCount = frame.evictedCount;
            evictedTotal = frame.evictedCount;
            return false;
        }
        const evictedDelta = (frame.evictedCount - lastEvictedCount) >>> 0;
        lastEvictedCount = frame.evictedCount;
        evictedTotal += evictedDelta;
        if (prevScrollbackLen - frame.scrollbackLen > evictedDelta) {
            const hadSelection = selection !== null;
            selecting = false;
            selection = null;
            renderer.setSelection(null);
            return hadSelection;
        }
        if (evictedDelta > 0 && selection !== null) {
            selection = shiftSelectionForEviction(selection, evictedDelta, !selecting);
            if (!selection) {
                selecting = false;
            }
            renderer.setSelection(hasActiveSelection() ? selection : null);
            return true;
        }
        return false;
    }

    function positionTextareaAtCursor(frame) {
        const m = renderer.metrics;
        const rect = canvas.getBoundingClientRect();
        const rootRect = root.getBoundingClientRect();
        const scaleX = rect.width > 0 ? rect.width / Math.max(1, m.padX * 2 + m.scrollbarWidth + frame.cols * m.cellWidth) : 1;
        const scaleY = rect.height > 0 ? rect.height / Math.max(1, m.padY * 2 + frame.rows * m.cellHeight) : 1;
        const x = Math.max(0, Math.round((m.padX + frame.cursorCol * m.cellWidth) * scaleX));
        const y = Math.max(0, Math.round((m.padY + frame.cursorRow * m.cellHeight) * scaleY));
        const maxX = Math.max(0, Math.floor(rootRect.width - 2));
        const maxY = Math.max(0, Math.floor(rootRect.height - 2));
        textarea.style.left = `${Math.min(x, maxX)}px`;
        textarea.style.top = `${Math.min(y, maxY)}px`;
    }

    async function copySelectionToClipboard() {
        const text = getSelectedText();
        if (!text) {
            return false;
        }
        lastCopiedText = text;
        if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
            try {
                await navigator.clipboard.writeText(text);
                return true;
            } catch {}
        }
        return true;
    }

    async function pasteFromClipboardApi() {
        if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.readText === "function") {
            try {
                const text = await navigator.clipboard.readText();
                if (disposed || !text) {
                    return;
                }
                clearSelection();
                scrollToBottomForInput();
                const bytes = engine.encodePaste(text);
                if (bytes.byteLength > 0) {
                    emit("input", bytes);
                }
            } catch {}
        }
    }

    function measureBox() {
        if (viewport.expanded) {
            return {
                width: Math.max(1, window.innerWidth),
                height: Math.max(1, window.innerHeight),
            };
        }
        const rect = root.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
            return { width: rect.width, height: rect.height };
        }
        const parentRect = container.getBoundingClientRect();
        if (parentRect.width > 0 && parentRect.height > 0) {
            return { width: parentRect.width, height: parentRect.height };
        }
        return null;
    }

    function syncLayout() {
        if (disposed) {
            return;
        }
        const box = measureBox();
        if (!box) {
            return;
        }
        const layout = viewport.computeLayout(box.width, box.height, renderer.baseMetrics);
        const fontChanged = renderer.setFontSize(layout.fontSize);
        const gridChanged = layout.cols !== currentCols || layout.rows !== currentRows;
        if (gridChanged) {
            currentCols = layout.cols;
            currentRows = layout.rows;
            engine.resize(currentCols, currentRows);
            visibleRows = new Array(currentRows);
            visibleRowGraphemes = new Array(currentRows);
            clearHoveredLink(false);
            clearSelection();
        }
        const dpr = window.devicePixelRatio || 1;
        lastDpr = dpr;
        const canvasResize = renderer.resizeCanvas(currentCols, currentRows, dpr);
        const actualW = renderer.metrics.padX * 2 + renderer.metrics.scrollbarWidth + currentCols * renderer.metrics.cellWidth;
        const actualH = renderer.metrics.padY * 2 + currentRows * renderer.metrics.cellHeight;
        const cssScale = viewport.sizeMode === "mirror"
            ? Math.min(1, box.width / Math.max(1, actualW), box.height / Math.max(1, actualH))
            : 1;
        renderer.setCssScale(cssScale);
        if (layout.emitResize) {
            emit("resize", currentCols, currentRows);
        }
        if (fontChanged || gridChanged || canvasResize.changed) {
            scheduleRender(true);
        } else {
            scheduleRender(false);
        }
    }

    function clearSyncOutputTimer() {
        if (syncTimerId !== null) {
            clearTimeout(syncTimerId);
            syncTimerId = null;
        }
    }

    function onSyncOutputTimeout() {
        syncTimerId = null;
        if (disposed) {
            return;
        }
        syncTimedOut = true;
        scheduleRender(true);
    }

    function emitFrameEvents(frame) {
        if (frame.titleSeq !== lastTitleSeq) {
            lastTitleSeq = frame.titleSeq;
            emit("title", engine.getTitle());
        }
        if (frame.bellSeq !== lastBellSeq) {
            const bellRang = frame.bellSeq > 0;
            lastBellSeq = frame.bellSeq;
            if (bellRang) {
                emit("bell");
            }
        }
    }

    function flushRender() {
        rafId = 0;
        if (disposed) {
            return;
        }
        const dpr = window.devicePixelRatio || 1;
        if (dpr !== lastDpr) {
            armDprListener();
        }
        const canvasResize = renderer.resizeCanvas(currentCols, currentRows, dpr);
        if (canvasResize.changed) {
            forceFull = true;
        }
        const prevScrollbackLen = viewport.scrollbackLen;
        const prevAltScreen = lastFrame ? lastFrame.altScreen : null;
        const needFull = forceFull;
        const probeFrame = engine.render(viewport.scrollOffset, needFull);
        if (!probeFrame) {
            return;
        }
        viewport.onScrollbackUpdated(probeFrame.scrollbackLen, probeFrame.altScreen);
        const selectionChanged = reconcileSelectionWithFrame(probeFrame, prevAltScreen, prevScrollbackLen);
        if (probeFrame.syncOutput && !syncTimedOut) {
            forceFull = true;
            if (syncTimerId === null) {
                syncTimerId = setTimeout(onSyncOutputTimeout, SYNC_OUTPUT_TIMEOUT_MS);
            }
            if (lastFrame && lastFrame.mouseMode !== probeFrame.mouseMode) {
                lastMotionKey = null;
            }
            lastFrame = viewport.scrollOffset !== probeFrame.scrollOffset
                ? { ...probeFrame, scrollOffset: viewport.scrollOffset }
                : probeFrame;
            emitScrollIfChanged();
            if (selectionChanged) {
                emitSelectionIfChanged();
            }
            emitFrameEvents(probeFrame);
            return;
        }
        if (!probeFrame.syncOutput) {
            clearSyncOutputTimer();
            syncTimedOut = false;
        }
        let frame = probeFrame;
        if (!probeFrame.altScreen && probeFrame.scrollbackLen !== prevScrollbackLen && viewport.scrollOffset !== probeFrame.scrollOffset) {
            frame = engine.render(viewport.scrollOffset, true) || probeFrame;
        }
        if (lastFrame && lastFrame.mouseMode !== frame.mouseMode) {
            lastMotionKey = null;
        }
        if (visibleRows.length !== frame.rows || (prevAltScreen !== null && prevAltScreen !== frame.altScreen)) {
            visibleRows = new Array(frame.rows);
            visibleRowGraphemes = new Array(frame.rows);
        }
        const frameGraphemes = frame.graphemes && frame.graphemes.size > 0 ? frame.graphemes : null;
        for (const row of frame.dirtyRows) {
            if (row.rowIndex >= 0 && row.rowIndex < frame.rows) {
                visibleRows[row.rowIndex] = row;
                visibleRowGraphemes[row.rowIndex] = frameGraphemes;
            }
        }
        const frameWithEvicted = { ...frame, evictedTotal };
        lastFrame = frameWithEvicted;
        renderer.renderFrame(frameWithEvicted, needFull || frame.scrollOffset > 0 || selectionChanged);
        positionTextareaAtCursor(frame);
        forceFull = false;
        emitScrollIfChanged();
        if (selectionChanged) {
            emitSelectionIfChanged();
        }
        enqueueSrFrame(frame);
        emitFrameEvents(frame);
    }

    function scheduleRender(full = false) {
        if (disposed) {
            return;
        }
        if (full) {
            forceFull = true;
        }
        if (rafId === 0) {
            rafId = requestAnimationFrame(flushRender);
        }
    }

    function onTextareaFocus() {
        if (input.onFocus()) {
            renderer.setFocused(true);
            repaintCached();
            emit("focus");
            if (!disposed && lastFrame && lastFrame.focusReporting) {
                emit("input", textEncoder.encode("\x1b[I"));
            }
        }
    }

    function onTextareaBlur() {
        if (input.onBlur()) {
            textarea.value = "";
            renderer.setFocused(false);
            repaintCached();
            emit("blur");
            if (!disposed && lastFrame && lastFrame.focusReporting) {
                emit("input", textEncoder.encode("\x1b[O"));
            }
        }
    }

    function onTextareaKeyDown(event) {
        if (disposed) {
            return;
        }
        const decision = input.routeKeyDown(event, { hasSelection: hasActiveSelection() });
        if (decision.action === "ignore" || decision.action === "host" || decision.action === "native_paste" || decision.action === "textarea") {
            return;
        }
        if (decision.action === "copy") {
            if (hasActiveSelection()) {
                event.preventDefault();
                copySelectionToClipboard();
                clearSelection();
            }
            return;
        }
        if (decision.action === "paste_clipboard") {
            event.preventDefault();
            pasteFromClipboardApi();
            return;
        }
        if (decision.action === "encode_key") {
            const bytes = engine.encodeKey(decision.keySpec);
            if (bytes.byteLength > 0) {
                event.preventDefault();
                clearSelection();
                scrollToBottomForInput();
                emit("input", bytes);
            }
        }
    }

    function onTextareaInput(event) {
        if (disposed) {
            return;
        }
        const text = textarea.value;
        textarea.value = "";
        if (!input.shouldEmitTextareaInput(Boolean(event.isComposing))) {
            return;
        }
        if (!text) {
            return;
        }
        clearSelection();
        scrollToBottomForInput();
        emit("input", textEncoder.encode(text));
    }

    function onCompositionStart() {
        if (disposed) {
            return;
        }
        input.onCompositionStart();
    }

    function onCompositionEnd(event) {
        if (disposed) {
            return;
        }
        const committed = input.onCompositionEnd(event.data || textarea.value);
        textarea.value = "";
        if (!committed) {
            return;
        }
        clearSelection();
        scrollToBottomForInput();
        emit("input", textEncoder.encode(committed));
    }

    function onPaste(event) {
        if (disposed || !input.focused) {
            return;
        }
        const text = event.clipboardData ? event.clipboardData.getData("text/plain") : "";
        event.preventDefault();
        textarea.value = "";
        if (!text) {
            return;
        }
        clearSelection();
        scrollToBottomForInput();
        const bytes = engine.encodePaste(text);
        if (bytes.byteLength > 0) {
            emit("input", bytes);
        }
    }

    function onCopy(event) {
        if (disposed || !hasActiveSelection()) {
            return;
        }
        const text = getSelectedText();
        if (!text) {
            return;
        }
        lastCopiedText = text;
        if (event.clipboardData) {
            event.clipboardData.setData("text/plain", text);
            event.preventDefault();
        }
    }

    function onWheel(event) {
        if (disposed) {
            return;
        }
        event.preventDefault();
        const rawLines = event.deltaMode === 1
            ? Math.round(event.deltaY)
            : event.deltaMode === 2
                ? Math.round(event.deltaY * currentRows)
                : Math.round(event.deltaY / 28) || (event.deltaY < 0 ? -1 : event.deltaY > 0 ? 1 : 0);
        const altScreen = Boolean(lastFrame && lastFrame.altScreen);
        const mouseActive = Boolean(lastFrame && lastFrame.mouseActive);
        const outcome = viewport.handleWheel(rawLines, altScreen, mouseActive, Boolean(event.shiftKey));
        if (outcome.handledAsNormalScroll) {
            if (outcome.changed) {
                emitScrollIfChanged();
                scheduleRender(true);
            }
        } else if (outcome.forwardWheelLines !== 0) {
            const cell = renderer.clientToCell(event.clientX, event.clientY);
            const bytes = engine.encodeWheel(outcome.forwardWheelLines, cell.col, cell.row);
            if (bytes.byteLength > 0) {
                emit("input", bytes);
            }
        }
    }

    function selectWordAt(visRow, absRow, col) {
        const row = visibleRows[visRow];
        const rowGraphemes = visibleRowGraphemes[visRow] || null;
        const rowCols = row ? Math.min(currentCols, row.cols) : 0;
        let start = Math.max(0, Math.min(currentCols - 1, col));
        let end = start;
        if (row && rowCols > 0) {
            const leadColAt = (idx) => {
                let c = idx;
                while (c > 0) {
                    const cell = readCell(row, c);
                    if (!cell || cell.width !== 0) {
                        break;
                    }
                    c--;
                }
                return c;
            };
            const spanEndAt = (idx) => {
                const cell = readCell(row, idx);
                return cell && cell.width === 2 && idx + 1 < rowCols ? idx + 1 : idx;
            };
            const anchor = leadColAt(Math.max(0, Math.min(rowCols - 1, col)));
            const anchorCell = readCell(row, anchor);
            if (isWordCell(anchorCell, rowGraphemes)) {
                start = anchor;
                while (start > 0) {
                    const prevLead = leadColAt(start - 1);
                    const prevCell = readCell(row, prevLead);
                    if (!isWordCell(prevCell, rowGraphemes)) {
                        break;
                    }
                    start = prevLead;
                }
                end = spanEndAt(anchor);
                while (end + 1 < rowCols) {
                    const nextCol = end + 1;
                    const nextCell = readCell(row, nextCol);
                    if (!nextCell) {
                        break;
                    }
                    if (nextCell.width === 0) {
                        end = nextCol;
                        continue;
                    }
                    if (!isWordCell(nextCell, rowGraphemes)) {
                        break;
                    }
                    end = spanEndAt(nextCol);
                }
            } else {
                start = anchor;
                end = spanEndAt(anchor);
            }
        }
        selection = {
            startAbsRow: absRow,
            startCol: start,
            endAbsRow: absRow,
            endCol: Math.min(currentCols - 1, end),
            dragged: true,
        };
        renderer.setSelection(selection);
        repaintCached();
        emitSelectionIfChanged();
    }

    function selectLogicalLineAt(visRow) {
        let startVis = Math.max(0, Math.min(currentRows - 1, visRow));
        let endVis = startVis;
        while (startVis > 0) {
            const prevRow = visibleRows[startVis - 1];
            if (!prevRow || !prevRow.wrapped) {
                break;
            }
            startVis--;
        }
        while (endVis + 1 < currentRows) {
            const curRow = visibleRows[endVis];
            if (!curRow || !curRow.wrapped) {
                break;
            }
            endVis++;
        }
        selection = {
            startAbsRow: absRowFromVisible(startVis),
            startCol: 0,
            endAbsRow: absRowFromVisible(endVis),
            endCol: currentCols - 1,
            dragged: true,
        };
        renderer.setSelection(selection);
        repaintCached();
        emitSelectionIfChanged();
    }

    function mouseEventMods(event) {
        return encodeModifiers({
            shift: event.shiftKey,
            alt: event.altKey,
            ctrl: event.ctrlKey,
            meta: event.metaKey,
        });
    }

    function isPointInCanvas(clientX, clientY) {
        const rect = canvas.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
            return false;
        }
        return (
            clientX >= rect.left &&
            clientX < rect.left + rect.width &&
            clientY >= rect.top &&
            clientY < rect.top + rect.height
        );
    }

    function emitMouseMotion(btn, event) {
        const cell = renderer.clientToCell(event.clientX, event.clientY);
        const mods = mouseEventMods(event);
        const key = `${cell.col},${cell.row},${btn},${mods}`;
        if (key === lastMotionKey) {
            return;
        }
        const bytes = engine.encodeMouse(btn, cell.col, cell.row, 2, mods);
        if (bytes.byteLength > 0) {
            lastMotionKey = key;
            emit("input", bytes);
        }
    }

    function onMouseDown(event) {
        if (disposed) {
            return;
        }
        event.preventDefault();
        textarea.focus({ preventScroll: true });
        if (event.button === 0 && renderer.isInScrollbar(event.clientX, event.clientY)) {
            draggingScrollbar = true;
            clearHoveredLink();
            const offset = renderer.clientYToScrollOffset(event.clientY);
            if (viewport.setScrollOffset(offset)) {
                emitScrollIfChanged();
                scheduleRender(true);
            }
            return;
        }
        if (event.button === 0 && hasLinkModifier(event)) {
            const link = resolveHoveredLinkAt(event.clientX, event.clientY);
            if (link) {
                emit("linkClick", { url: link.url, id: link.id, event });
                return;
            }
        }
        const cell = renderer.clientToCell(event.clientX, event.clientY);
        if (lastFrame && lastFrame.mouseActive && !event.shiftKey) {
            const btn = event.button === 0 ? 0 : event.button === 1 ? 1 : 2;
            mouseButtonDown = btn;
            lastMotionKey = null;
            const bytes = engine.encodeMouse(btn, cell.col, cell.row, 0, mouseEventMods(event));
            if (bytes.byteLength > 0) {
                emit("input", bytes);
            }
            return;
        }
        if (event.button !== 0) {
            return;
        }
        const absRow = absRowFromVisible(cell.row);
        if (event.detail === 2) {
            selectWordAt(cell.row, absRow, cell.col);
            selecting = false;
            return;
        }
        if (event.detail >= 3) {
            selectLogicalLineAt(cell.row);
            selecting = false;
            return;
        }
        selecting = true;
        selection = {
            startAbsRow: absRow,
            startCol: cell.col,
            endAbsRow: absRow,
            endCol: cell.col,
            dragged: false,
        };
        renderer.setSelection(null);
        repaintCached();
        emitSelectionIfChanged();
    }

    function onWindowMouseMove(event) {
        if (disposed) {
            return;
        }
        if (draggingScrollbar) {
            const offset = renderer.clientYToScrollOffset(event.clientY);
            if (viewport.setScrollOffset(offset)) {
                emitScrollIfChanged();
                scheduleRender(true);
            }
            return;
        }
        if (mouseButtonDown >= 0) {
            if (lastFrame && lastFrame.mouseActive && !event.shiftKey) {
                emitMouseMotion(mouseButtonDown, event);
            }
            return;
        }
        if (selecting && selection) {
            const cell = renderer.clientToCell(event.clientX, event.clientY);
            const absRow = absRowFromVisible(cell.row);
            if (absRow !== selection.endAbsRow || cell.col !== selection.endCol) {
                selection.endAbsRow = absRow;
                selection.endCol = cell.col;
                selection.dragged = true;
                renderer.setSelection(selection);
                repaintCached();
                emitSelectionIfChanged();
            }
            updateAutoScroll(event.clientX, event.clientY);
            return;
        }
        if (lastFrame && lastFrame.mouseMode === 3 && !event.shiftKey && isPointInCanvas(event.clientX, event.clientY)) {
            emitMouseMotion(3, event);
        } else {
            lastMotionKey = null;
        }
        lastPointerClientX = event.clientX;
        lastPointerClientY = event.clientY;
        pointerInside = isPointInCanvas(event.clientX, event.clientY);
        updateHoveredLink(event);
    }

    function onWindowMouseUp(event) {
        if (draggingScrollbar) {
            draggingScrollbar = false;
        }
        if (mouseButtonDown >= 0) {
            const btn = mouseButtonDown;
            mouseButtonDown = -1;
            lastMotionKey = null;
            if (lastFrame && lastFrame.mouseActive && !disposed) {
                const cell = renderer.clientToCell(event.clientX, event.clientY);
                const bytes = engine.encodeMouse(btn, cell.col, cell.row, 1, mouseEventMods(event));
                if (bytes.byteLength > 0) {
                    emit("input", bytes);
                }
            }
            return;
        }
        if (selecting) {
            selecting = false;
            stopAutoScroll();
            if (selection && !selection.dragged) {
                clearSelection();
            }
        }
    }

    function onMouseLeave() {
        pointerInside = false;
        lastMotionKey = null;
        clearHoveredLink();
    }

    function onWindowModifierChange(event) {
        if (disposed || !pointerInside) {
            return;
        }
        updateHoveredLink(event);
    }

    function onWindowBlur() {
        stopAutoScroll();
        clearHoveredLink();
    }

    function resetTouchTracking() {
        touchId = null;
        touchAccumY = 0;
        touchMoved = false;
        touchScrolled = false;
    }

    function findTouch(list, id) {
        if (!list) {
            return null;
        }
        for (let i = 0; i < list.length; i++) {
            if (list[i].identifier === id) {
                return list[i];
            }
        }
        return null;
    }

    function onTouchStart(event) {
        if (disposed || !event.touches || event.touches.length !== 1) {
            resetTouchTracking();
            return;
        }
        const t = event.touches[0];
        touchId = t.identifier;
        touchStartX = t.clientX;
        touchStartY = t.clientY;
        touchLastY = t.clientY;
        touchAccumY = 0;
        touchMoved = false;
        touchScrolled = false;
    }

    function onTouchMove(event) {
        if (disposed || touchId === null) {
            return;
        }
        if (!event.touches || event.touches.length !== 1) {
            resetTouchTracking();
            return;
        }
        const t = findTouch(event.touches, touchId);
        if (!t) {
            return;
        }
        if (
            Math.abs(t.clientX - touchStartX) >= TOUCH_TAP_SLOP_PX ||
            Math.abs(t.clientY - touchStartY) >= TOUCH_TAP_SLOP_PX
        ) {
            touchMoved = true;
        }
        const dy = touchLastY - t.clientY;
        touchLastY = t.clientY;
        touchAccumY += dy;
        const ch = Math.max(1, renderer.metrics.cellHeight);
        const lines = Math.trunc(touchAccumY / ch);
        if (lines === 0) {
            return;
        }
        touchAccumY -= lines * ch;
        touchScrolled = true;
        if (typeof event.preventDefault === "function") {
            event.preventDefault();
        }
        const altScreen = isAltScreen();
        const mouseActive = Boolean(lastFrame && lastFrame.mouseActive);
        const outcome = viewport.handleWheel(lines, altScreen, mouseActive, false);
        if (outcome.handledAsNormalScroll) {
            if (outcome.changed) {
                emitScrollIfChanged();
                scheduleRender(true);
            }
        } else if (outcome.forwardWheelLines !== 0) {
            const cell = renderer.clientToCell(t.clientX, t.clientY);
            const bytes = engine.encodeWheel(outcome.forwardWheelLines, cell.col, cell.row);
            if (bytes.byteLength > 0) {
                emit("input", bytes);
            }
        }
    }

    function onTouchEnd(event) {
        if (disposed || touchId === null) {
            resetTouchTracking();
            return;
        }
        const ended = findTouch(event.changedTouches, touchId);
        if (!ended) {
            return;
        }
        const dx = Math.abs(ended.clientX - touchStartX);
        const dy = Math.abs(ended.clientY - touchStartY);
        const isTap = !touchScrolled && !touchMoved && dx < TOUCH_TAP_SLOP_PX && dy < TOUCH_TAP_SLOP_PX;
        resetTouchTracking();
        if (isTap) {
            textarea.focus({ preventScroll: true });
        }
    }

    function onTouchCancel() {
        resetTouchTracking();
    }

    function onContextMenu(event) {
        if (disposed) {
            return;
        }
        if (lastFrame && lastFrame.mouseActive && !event.shiftKey) {
            event.preventDefault();
        }
    }

    function applyExpandedStyle(expanded) {
        const wasFocused = input.focused;
        if (expanded) {
            root.setAttribute("popover", "manual");
            if (typeof root.showPopover === "function") {
                try {
                    root.showPopover();
                } catch {}
            }
            root.style.position = "fixed";
            root.style.inset = "0";
            root.style.width = "100vw";
            root.style.height = "100vh";
            root.style.maxWidth = "none";
            root.style.maxHeight = "none";
            root.style.margin = "0";
            root.style.padding = "0";
            root.style.border = "none";
            root.style.zIndex = "2147483647";
        } else {
            if (typeof root.hidePopover === "function") {
                try {
                    root.hidePopover();
                } catch {}
            }
            root.removeAttribute("popover");
            root.style.position = "relative";
            root.style.inset = "";
            root.style.width = "100%";
            root.style.height = "100%";
            root.style.maxWidth = "";
            root.style.maxHeight = "";
            root.style.margin = "";
            root.style.padding = "";
            root.style.border = "";
            root.style.zIndex = "";
        }
        if (wasFocused) {
            textarea.focus({ preventScroll: true });
        }
    }

    const resizeObserver = new ResizeObserver(() => syncLayout());
    resizeObserver.observe(root);

    function detachDprListener() {
        if (!dprMediaQuery) {
            return;
        }
        if (typeof dprMediaQuery.removeEventListener === "function") {
            dprMediaQuery.removeEventListener("change", onDprChange);
        } else if (typeof dprMediaQuery.removeListener === "function") {
            dprMediaQuery.removeListener(onDprChange);
        }
        dprMediaQuery = null;
    }

    function armDprListener() {
        detachDprListener();
        if (disposed || typeof window.matchMedia !== "function") {
            return;
        }
        const dpr = window.devicePixelRatio || 1;
        lastDpr = dpr;
        const mq = window.matchMedia(`(resolution: ${dpr}dppx)`);
        if (!mq) {
            return;
        }
        dprMediaQuery = mq;
        if (typeof mq.addEventListener === "function") {
            mq.addEventListener("change", onDprChange);
        } else if (typeof mq.addListener === "function") {
            mq.addListener(onDprChange);
        }
    }

    function onDprChange() {
        if (disposed) {
            return;
        }
        armDprListener();
        syncLayout();
    }

    function onFontsLoaded() {
        if (disposed) {
            return;
        }
        if (renderer.refreshBaseMetrics()) {
            forceFull = true;
            syncLayout();
        } else {
            scheduleRender(true);
        }
    }

    function onWindowResize() {
        if (disposed) {
            return;
        }
        const nextDpr = window.devicePixelRatio || 1;
        const dprChanged = nextDpr !== lastDpr;
        if (dprChanged) {
            armDprListener();
        }
        if (viewport.expanded || dprChanged) {
            syncLayout();
        }
    }

    const fontSet = typeof document !== "undefined" ? document.fonts : null;
    if (fontSet) {
        if (typeof fontSet.addEventListener === "function") {
            fontSet.addEventListener("loadingdone", onFontsLoaded);
        }
        if (fontSet.ready && typeof fontSet.ready.then === "function") {
            fontSet.ready.then(onFontsLoaded, () => {});
        }
    }
    armDprListener();

    textarea.addEventListener("focus", onTextareaFocus);
    textarea.addEventListener("blur", onTextareaBlur);
    textarea.addEventListener("keydown", onTextareaKeyDown);
    textarea.addEventListener("input", onTextareaInput);
    textarea.addEventListener("compositionstart", onCompositionStart);
    textarea.addEventListener("compositionend", onCompositionEnd);
    textarea.addEventListener("paste", onPaste);
    textarea.addEventListener("copy", onCopy);
    root.addEventListener("wheel", onWheel, { passive: false });
    root.addEventListener("mousedown", onMouseDown);
    root.addEventListener("mouseleave", onMouseLeave);
    root.addEventListener("contextmenu", onContextMenu);
    root.addEventListener("touchstart", onTouchStart, { passive: true });
    root.addEventListener("touchmove", onTouchMove, { passive: false });
    root.addEventListener("touchend", onTouchEnd);
    root.addEventListener("touchcancel", onTouchCancel);
    window.addEventListener("mousemove", onWindowMouseMove);
    window.addEventListener("mouseup", onWindowMouseUp);
    window.addEventListener("resize", onWindowResize);
    window.addEventListener("keydown", onWindowModifierChange);
    window.addEventListener("keyup", onWindowModifierChange);
    window.addEventListener("blur", onWindowBlur);

    if (options.screenReaderMode) {
        applyScreenReaderMode(true);
    }

    syncLayout();
    flushRender();

    return {
        element: root,
        write(bytes) {
            if (disposed) {
                return;
            }
            engine.write(bytes);
            const replies = engine.takeReplies();
            if (replies.byteLength > 0) {
                emit("input", replies);
            }
            const clipboardWrites = engine.takeClipboardWrites();
            for (const entry of clipboardWrites) {
                emit("clipboardWrite", entry);
            }
            const promptMarks = engine.takePromptMarks();
            for (const mark of promptMarks) {
                emit("commandMark", mark);
            }
            scheduleRender(false);
        },
        reset() {
            if (disposed) {
                return;
            }
            engine.reset();
            lastMotionKey = null;
            lastBellSeq = 0;
            lastEvictedCount = 0;
            evictedTotal = 0;
            visibleRows = new Array(currentRows);
            visibleRowGraphemes = new Array(currentRows);
            renderer.setSearchHighlights([], -1);
            clearSrTimer();
            srPendingLines = [];
            srLastRows = screenReaderEnabled ? new Array(currentRows).fill("") : [];
            if (srRegion) {
                srRegion.textContent = "";
            }
            stopAutoScroll();
            clearHoveredLink(false);
            clearSyncOutputTimer();
            syncTimedOut = false;
            if (lastFrame) {
                lastFrame = {
                    ...lastFrame,
                    altScreen: false,
                    focusReporting: false,
                    syncOutput: false,
                    bellSeq: 0,
                    scrollbackLen: 0,
                    scrollOffset: 0,
                    evictedCount: 0,
                };
            }
            clearSelection();
            viewport.onScrollbackUpdated(0, false);
            viewport.scrollToBottom();
            emitScrollIfChanged();
            scheduleRender(true);
        },
        scrollLines(delta) {
            if (disposed || isAltScreen()) {
                return;
            }
            if (viewport.scrollLines(delta)) {
                emitScrollIfChanged();
                scheduleRender(true);
            }
        },
        scrollPages(delta) {
            if (disposed || isAltScreen()) {
                return;
            }
            if (viewport.scrollPages(delta, currentRows)) {
                emitScrollIfChanged();
                scheduleRender(true);
            }
        },
        scrollToTop() {
            if (disposed || isAltScreen()) {
                return;
            }
            if (viewport.scrollToTop()) {
                emitScrollIfChanged();
                scheduleRender(true);
            }
        },
        scrollToOffset(offset) {
            if (disposed || isAltScreen()) {
                return;
            }
            if (viewport.scrollToOffset(offset)) {
                emitScrollIfChanged();
                scheduleRender(true);
            }
        },
        scrollToBottom() {
            if (disposed) {
                return;
            }
            if (viewport.scrollToBottom()) {
                emitScrollIfChanged();
                scheduleRender(true);
            }
        },
        refit() {
            if (disposed) {
                return;
            }
            if (renderer.refreshBaseMetrics()) {
                forceFull = true;
            }
            syncLayout();
        },
        setRemoteSize(cols, rows) {
            if (disposed) {
                return;
            }
            if (viewport.setRemoteSize(cols, rows)) {
                syncLayout();
            }
        },
        setSizeMode(mode) {
            if (disposed) {
                return;
            }
            if (viewport.setSizeMode(mode)) {
                syncLayout();
            }
        },
        setExpanded(expanded) {
            if (disposed) {
                return;
            }
            const next = Boolean(expanded);
            if (!viewport.setExpanded(next)) {
                return;
            }
            applyExpandedStyle(next);
            syncLayout();
            flushRender();
            emit("expanded", next);
        },
        setTheme(theme) {
            if (disposed) {
                return;
            }
            renderer.setTheme(theme);
            const activeTheme = renderer.theme;
            root.style.background = activeTheme.background;
            engine.setDefaultColors(
                parseCssColorToRgb(activeTheme.foreground, [0xe6, 0xed, 0xf3]),
                parseCssColorToRgb(activeTheme.background, [0x0f, 0x11, 0x17]),
            );
            scheduleRender(true);
        },
        setFontSize(px) {
            if (disposed) {
                return;
            }
            const vpChanged = viewport.setBaseFontSize(px);
            const rChanged = renderer.setBaseFontSize(px);
            if (vpChanged || rChanged) {
                syncLayout();
                scheduleRender(true);
            }
        },
        setMinFontSize(px) {
            if (disposed) {
                return;
            }
            if (viewport.setMinFontSize(px)) {
                syncLayout();
                scheduleRender(true);
            }
        },
        setFontFamily(family) {
            if (disposed) {
                return;
            }
            if (renderer.setFontFamily(family)) {
                syncLayout();
                scheduleRender(true);
            }
        },
        setBoldIsBright(enabled) {
            if (disposed) {
                return;
            }
            if (renderer.setBoldIsBright(enabled)) {
                scheduleRender(true);
            }
        },
        setScreenReaderMode(enabled) {
            if (disposed) {
                return;
            }
            applyScreenReaderMode(enabled);
        },
        setKeyInterceptor(fn) {
            input.setKeyInterceptor(fn);
        },
        sendKey(keySpec) {
            if (disposed) {
                return;
            }
            const bytes = engine.encodeKey(keySpec);
            if (bytes.byteLength > 0) {
                emit("input", bytes);
            }
        },
        paste(text) {
            if (disposed || typeof text !== "string" || !text) {
                return;
            }
            clearSelection();
            scrollToBottomForInput();
            const bytes = engine.encodePaste(text);
            if (bytes.byteLength > 0) {
                emit("input", bytes);
            }
        },
        proposeFitSize() {
            const box = measureBox();
            if (!box) {
                return { cols: currentCols, rows: currentRows };
            }
            return viewport.proposeFitSize(box.width, box.height, renderer.baseMetrics);
        },
        focus() {
            if (!disposed) {
                textarea.focus({ preventScroll: true });
            }
        },
        blur() {
            if (!disposed) {
                textarea.blur();
            }
        },
        onInput(fn) {
            listeners.input.add(fn);
            return () => listeners.input.delete(fn);
        },
        onFocus(fn) {
            listeners.focus.add(fn);
            return () => listeners.focus.delete(fn);
        },
        onBlur(fn) {
            listeners.blur.add(fn);
            return () => listeners.blur.delete(fn);
        },
        onResize(fn) {
            listeners.resize.add(fn);
            return () => listeners.resize.delete(fn);
        },
        onExpandedChange(fn) {
            listeners.expanded.add(fn);
            return () => listeners.expanded.delete(fn);
        },
        onTitleChange(fn) {
            listeners.title.add(fn);
            return () => listeners.title.delete(fn);
        },
        onBell(fn) {
            listeners.bell.add(fn);
            return () => listeners.bell.delete(fn);
        },
        onLinkClick(fn) {
            listeners.linkClick.add(fn);
            return () => listeners.linkClick.delete(fn);
        },
        onClipboardWrite(fn) {
            listeners.clipboardWrite.add(fn);
            return () => listeners.clipboardWrite.delete(fn);
        },
        onCommandMark(fn) {
            listeners.commandMark.add(fn);
            return () => listeners.commandMark.delete(fn);
        },
        onScroll(fn) {
            listeners.scroll.add(fn);
            return () => listeners.scroll.delete(fn);
        },
        onSelectionChange(fn) {
            listeners.selection.add(fn);
            return () => listeners.selection.delete(fn);
        },
        getPromptMarks() {
            if (disposed) {
                return [];
            }
            return engine.getPromptMarks();
        },
        getBufferText() {
            if (disposed) {
                return "";
            }
            return engine.getText(0, 0, 0xffffffff, 0xffffffff);
        },
        getText(range) {
            if (disposed || !range || typeof range !== "object") {
                return "";
            }
            return engine.getText(
                clampNonNegU32(range.startRow),
                clampNonNegU32(range.startCol),
                clampNonNegU32(range.endRow),
                clampNonNegU32(range.endCol),
            );
        },
        selectAll() {
            if (disposed) {
                return;
            }
            const totalRows = isAltScreen() ? currentRows : viewport.scrollbackLen + currentRows;
            selecting = false;
            selection = {
                startAbsRow: 0,
                startCol: 0,
                endAbsRow: Math.max(0, totalRows - 1),
                endCol: Math.max(0, currentCols - 1),
                dragged: true,
            };
            renderer.setSelection(selection);
            repaintCached();
            emitSelectionIfChanged();
        },
        clearSelection() {
            if (disposed) {
                return;
            }
            clearSelection();
        },
        findText(query, searchOptions) {
            if (disposed) {
                return [];
            }
            return engine.findText(query, searchOptions);
        },
        setSearchHighlights(matches, activeIndex = -1) {
            if (disposed) {
                return;
            }
            renderer.setSearchHighlights(normalizeSearchHighlights(matches), activeIndex);
            repaintCached();
        },
        clearSearchHighlights() {
            if (disposed) {
                return;
            }
            renderer.setSearchHighlights([], -1);
            repaintCached();
        },
        getSelectedText() {
            return getSelectedText();
        },
        getLastCopiedText() {
            return lastCopiedText;
        },
        getState() {
            return {
                cols: currentCols,
                rows: currentRows,
                sizeMode: viewport.sizeMode,
                expanded: viewport.expanded,
                scrollOffset: viewport.scrollOffset,
                scrollbackLen: viewport.scrollbackLen,
                fontSize: renderer.metrics.fontSize,
                altScreen: Boolean(lastFrame && lastFrame.altScreen),
                focused: input.focused,
            };
        },
        dispose() {
            if (disposed) {
                return;
            }
            disposed = true;
            if (rafId !== 0) {
                cancelAnimationFrame(rafId);
                rafId = 0;
            }
            clearSyncOutputTimer();
            resizeObserver.disconnect();
            detachDprListener();
            if (fontSet && typeof fontSet.removeEventListener === "function") {
                fontSet.removeEventListener("loadingdone", onFontsLoaded);
            }
            textarea.removeEventListener("focus", onTextareaFocus);
            textarea.removeEventListener("blur", onTextareaBlur);
            textarea.removeEventListener("keydown", onTextareaKeyDown);
            textarea.removeEventListener("input", onTextareaInput);
            textarea.removeEventListener("compositionstart", onCompositionStart);
            textarea.removeEventListener("compositionend", onCompositionEnd);
            textarea.removeEventListener("paste", onPaste);
            textarea.removeEventListener("copy", onCopy);
            root.removeEventListener("wheel", onWheel);
            root.removeEventListener("mousedown", onMouseDown);
            root.removeEventListener("mouseleave", onMouseLeave);
            root.removeEventListener("contextmenu", onContextMenu);
            root.removeEventListener("touchstart", onTouchStart);
            root.removeEventListener("touchmove", onTouchMove);
            root.removeEventListener("touchend", onTouchEnd);
            root.removeEventListener("touchcancel", onTouchCancel);
            window.removeEventListener("mousemove", onWindowMouseMove);
            window.removeEventListener("mouseup", onWindowMouseUp);
            window.removeEventListener("resize", onWindowResize);
            window.removeEventListener("keydown", onWindowModifierChange);
            window.removeEventListener("keyup", onWindowModifierChange);
            window.removeEventListener("blur", onWindowBlur);
            stopAutoScroll();
            resetTouchTracking();
            applyScreenReaderMode(false);
            hoveredLink = null;
            renderer.setSearchHighlights([], -1);
            renderer.dispose();
            engine.dispose();
            root.remove();
        },
    };
}

const HTMLElementBase = typeof HTMLElement === "function" ? HTMLElement : class {};

export class TermiganViewerElement extends HTMLElementBase {
    static get observedAttributes() {
        return OBSERVED_ATTRIBUTES;
    }

    constructor() {
        super();
        this._viewer = null;
        this._readyPromise = null;
        this._disconnected = false;
        this._connectGen = 0;
    }

    _applyAttribute(viewer, name, newValue) {
        if (name === "cols") {
            viewer.setRemoteSize(newValue, null);
        } else if (name === "rows") {
            viewer.setRemoteSize(null, newValue);
        } else if (name === "size-mode") {
            if (newValue === "mirror" || newValue === "fit") {
                viewer.setSizeMode(newValue);
            }
        } else if (name === "font-size") {
            viewer.setFontSize(newValue);
        } else if (name === "min-font-size") {
            viewer.setMinFontSize(newValue);
        } else if (name === "font-family") {
            if (newValue !== null) {
                viewer.setFontFamily(newValue);
            }
        } else if (name === "expanded") {
            viewer.setExpanded(parseExpandedAttr(newValue));
        }
    }

    connectedCallback() {
        this._disconnected = false;
        if (!this._readyPromise) {
            this.style.display = this.style.display || "block";
            this.style.overflow = "hidden";
            const generation = ++this._connectGen;
            const wasmUrl = this.getAttribute("wasm-url") || DEFAULT_WASM_URL;
            const colsAttr = this.getAttribute("cols");
            const rowsAttr = this.getAttribute("rows");
            const fontSizeAttr = this.getAttribute("font-size");
            const minFontSizeAttr = this.getAttribute("min-font-size");
            const scrollbackCapAttr = this.getAttribute("scrollback-cap");
            const fontFamilyAttr = this.getAttribute("font-family");
            const options = {
                wasmUrl,
                cols: Number(colsAttr) || 80,
                rows: Number(rowsAttr) || 24,
                fontSize: Number(fontSizeAttr) || 13,
                minFontSize: Number(minFontSizeAttr) || 6,
            };
            const scrollbackCap = parseScrollbackCapAttr(scrollbackCapAttr);
            if (scrollbackCap !== undefined) {
                options.scrollbackCap = scrollbackCap;
            }
            if (fontFamilyAttr && fontFamilyAttr.trim()) {
                options.fontFamily = fontFamilyAttr.trim();
            }
            const initialSnapshots = {
                cols: colsAttr,
                rows: rowsAttr,
                "font-size": fontSizeAttr,
                "min-font-size": minFontSizeAttr,
                "font-family": fontFamilyAttr,
            };
            this._readyPromise = createTermiganViewer(this, options).then((v) => {
                if (this._disconnected || this._connectGen !== generation) {
                    v.dispose();
                    return null;
                }
                this._viewer = v;
                for (const key of ["cols", "rows", "font-size", "min-font-size", "font-family"]) {
                    const current = this.getAttribute(key);
                    if (current !== initialSnapshots[key]) {
                        this._applyAttribute(v, key, current);
                    }
                }
                this._applyAttribute(v, "size-mode", this.getAttribute("size-mode"));
                this._applyAttribute(v, "expanded", this.getAttribute("expanded"));
                return v;
            });
        }
    }

    attributeChangedCallback(name, oldValue, newValue) {
        if (oldValue === newValue || !this._viewer) {
            return;
        }
        this._applyAttribute(this._viewer, name, newValue);
    }

    disconnectedCallback() {
        this._disconnected = true;
        this._connectGen++;
        if (this._viewer) {
            this._viewer.dispose();
            this._viewer = null;
        }
        this._readyPromise = null;
    }

    ready() {
        return this._readyPromise;
    }
}

if (typeof customElements !== "undefined" && !customElements.get("termigan-viewer")) {
    customElements.define("termigan-viewer", TermiganViewerElement);
}
