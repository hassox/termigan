import { readCell } from "./wasm-bridge.js";
import { MIN_FONT_SIZE, normalizeFontSize } from "./viewport-controller.js";

const DEFAULT_FONT_FAMILY = "'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
const THEME_STRING_KEYS = [
    "background",
    "foreground",
    "cursor",
    "cursorAccent",
    "selection",
    "scrollbarTrack",
    "scrollbarThumb",
];

export const DEFAULT_THEME = {
    background: "#0f1117",
    foreground: "#e6edf3",
    cursor: "#58a6ff",
    cursorAccent: "#0f1117",
    selection: "rgba(88, 166, 255, 0.32)",
    scrollbarTrack: "rgba(255, 255, 255, 0.06)",
    scrollbarThumb: "rgba(255, 255, 255, 0.28)",
    palette: [
        "#1f242c", "#f85149", "#3fb950", "#d29922",
        "#58a6ff", "#bc8cff", "#39c5cf", "#b1bac4",
        "#6e7681", "#ff7b72", "#56d364", "#e3b341",
        "#79c0ff", "#d2a8ff", "#56d4dd", "#f0f6fc",
    ],
};

function normalizeTheme(theme) {
    const merged = { ...DEFAULT_THEME };
    if (theme && typeof theme === "object") {
        for (const key of THEME_STRING_KEYS) {
            if (typeof theme[key] === "string" && theme[key]) {
                merged[key] = theme[key];
            }
        }
    }
    const basePalette = DEFAULT_THEME.palette;
    const customPalette = theme && Array.isArray(theme.palette) ? theme.palette : null;
    const palette = new Array(16);
    for (let i = 0; i < 16; i++) {
        palette[i] = (customPalette && typeof customPalette[i] === "string" && customPalette[i]) || basePalette[i];
    }
    merged.palette = palette;
    return merged;
}

function buildFontCache(fontFamily, fontSizePx) {
    return [
        `normal 400 ${fontSizePx}px ${fontFamily}`,
        `normal 700 ${fontSizePx}px ${fontFamily}`,
        `italic 400 ${fontSizePx}px ${fontFamily}`,
        `italic 700 ${fontSizePx}px ${fontFamily}`,
    ];
}

function buildAnsi256Palette(base16) {
    const out = new Array(256);
    for (let i = 0; i < 16; i++) {
        out[i] = base16[i];
    }
    const levels = [0, 95, 135, 175, 215, 255];
    let idx = 16;
    for (let r = 0; r < 6; r++) {
        for (let g = 0; g < 6; g++) {
            for (let b = 0; b < 6; b++) {
                out[idx++] = `rgb(${levels[r]},${levels[g]},${levels[b]})`;
            }
        }
    }
    for (let i = 0; i < 24; i++) {
        const v = 8 + i * 10;
        out[idx++] = `rgb(${v},${v},${v})`;
    }
    return out;
}

export function measureFontMetrics(fontFamily, fontSizePx) {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    ctx.font = `${fontSizePx}px ${fontFamily}`;
    const sample = ctx.measureText("MMMMMMMMMM");
    const cellWidth = Math.max(4, sample.width / 10);
    const cellHeight = Math.max(8, Math.ceil(fontSizePx * 1.32));
    return { fontSize: fontSizePx, cellWidth, cellHeight };
}

export class CanvasRenderer {
    constructor(canvas, options = {}) {
        this._canvas = canvas;
        this._ctx = canvas.getContext("2d", { alpha: false });
        this._theme = normalizeTheme(options.theme);
        this._palette256 = buildAnsi256Palette(this._theme.palette);
        this._boldIsBright = options.boldIsBright !== undefined ? Boolean(options.boldIsBright) : true;
        const rawFamily = typeof options.fontFamily === "string" ? options.fontFamily.trim() : "";
        this._fontFamily = rawFamily || DEFAULT_FONT_FAMILY;
        this._fontSize = normalizeFontSize(options.fontSize) ?? 13;
        this._fontCache = buildFontCache(this._fontFamily, this._fontSize);
        this._cellWidth = 8;
        this._cellHeight = 18;
        this._cols = 80;
        this._rows = 24;
        this._dpr = 1;
        this._rowCache = [];
        this._lastCursor = null;
        this._focused = false;
        this._selection = null;
        this._padX = 6;
        this._padY = 6;
        this._scrollbarWidth = 8;
        this._cssWidth = 0;
        this._cssHeight = 0;
        this._cssScale = 1;
        this._lastFrameMeta = null;
        this._baseFontSize = this._fontSize;
        this._baseMetrics = this._computeMetrics(this._fontSize);
        this._cellWidth = this._baseMetrics.cellWidth;
        this._cellHeight = this._baseMetrics.cellHeight;
    }

    _computeMetrics(fontSizePx) {
        const m = measureFontMetrics(this._fontFamily, fontSizePx);
        return {
            fontSize: m.fontSize,
            cellWidth: m.cellWidth,
            cellHeight: m.cellHeight,
            padX: this._padX,
            padY: this._padY,
            scrollbarWidth: this._scrollbarWidth,
        };
    }

    get theme() {
        return this._theme;
    }

    get boldIsBright() {
        return this._boldIsBright;
    }

    get baseMetrics() {
        return this._baseMetrics;
    }

    get metrics() {
        return {
            fontSize: this._fontSize,
            cellWidth: this._cellWidth,
            cellHeight: this._cellHeight,
            padX: this._padX,
            padY: this._padY,
            scrollbarWidth: this._scrollbarWidth,
        };
    }

    setTheme(theme) {
        this._theme = normalizeTheme(theme);
        this._palette256 = buildAnsi256Palette(this._theme.palette);
    }

    setBoldIsBright(enabled) {
        const next = Boolean(enabled);
        if (next === this._boldIsBright) {
            return false;
        }
        this._boldIsBright = next;
        return true;
    }

    setBaseFontSize(fontSizePx) {
        const next = normalizeFontSize(fontSizePx);
        if (next === null || next === this._baseFontSize) {
            return false;
        }
        this._baseFontSize = next;
        this._baseMetrics = this._computeMetrics(next);
        return true;
    }

    setFontFamily(family) {
        if (typeof family !== "string") {
            return false;
        }
        const next = family.trim();
        if (!next || next === this._fontFamily) {
            return false;
        }
        this._fontFamily = next;
        this._fontCache = buildFontCache(this._fontFamily, this._fontSize);
        this.refreshBaseMetrics();
        return true;
    }

    refreshBaseMetrics() {
        const nextBase = this._computeMetrics(this._baseFontSize);
        const nextActive = Math.abs(this._fontSize - this._baseFontSize) < 0.05
            ? nextBase
            : this._computeMetrics(this._fontSize);
        const changed =
            nextBase.cellWidth !== this._baseMetrics.cellWidth ||
            nextBase.cellHeight !== this._baseMetrics.cellHeight ||
            nextActive.cellWidth !== this._cellWidth ||
            nextActive.cellHeight !== this._cellHeight;
        this._baseMetrics = nextBase;
        this._cellWidth = nextActive.cellWidth;
        this._cellHeight = nextActive.cellHeight;
        return changed;
    }

    setFontSize(fontSizePx) {
        const next = Math.max(MIN_FONT_SIZE, Number(fontSizePx) || this._baseFontSize);
        if (next === this._fontSize && this._cellWidth > 0) {
            return false;
        }
        if (Math.abs(next - this._fontSize) < 0.05 && next !== this._baseFontSize && this._cellWidth > 0) {
            return false;
        }
        this._fontSize = next;
        this._fontCache = buildFontCache(this._fontFamily, next);
        const m = next === this._baseFontSize
            ? this._baseMetrics
            : measureFontMetrics(this._fontFamily, next);
        this._cellWidth = m.cellWidth;
        this._cellHeight = m.cellHeight;
        return true;
    }

    setCssScale(scale) {
        const next = Math.max(0.05, Math.min(1, Number(scale) || 1));
        this._cssScale = next;
        this._canvas.style.transform = "";
        if (this._cssWidth > 0 && this._cssHeight > 0) {
            this._canvas.style.width = `${Math.floor(this._cssWidth * next)}px`;
            this._canvas.style.height = `${Math.floor(this._cssHeight * next)}px`;
        }
    }

    setFocused(focused) {
        this._focused = Boolean(focused);
    }

    setSelection(selection) {
        this._selection = selection;
    }

    resizeCanvas(cols, rows, dpr = window.devicePixelRatio || 1) {
        const cssW = Math.ceil(cols * this._cellWidth + this._padX * 2 + this._scrollbarWidth);
        const cssH = Math.ceil(rows * this._cellHeight + this._padY * 2);
        const pxW = Math.max(1, Math.round(cssW * dpr));
        const pxH = Math.max(1, Math.round(cssH * dpr));
        const changed =
            this._cols !== cols ||
            this._rows !== rows ||
            this._dpr !== dpr ||
            this._canvas.width !== pxW ||
            this._canvas.height !== pxH;
        this._cols = cols;
        this._rows = rows;
        this._dpr = dpr;
        this._cssWidth = cssW;
        this._cssHeight = cssH;
        if (changed) {
            this._canvas.width = pxW;
            this._canvas.height = pxH;
            this._canvas.style.width = `${Math.floor(cssW * this._cssScale)}px`;
            this._canvas.style.height = `${Math.floor(cssH * this._cssScale)}px`;
            this._rowCache = new Array(rows);
            this._ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            this._ctx.fillStyle = this._theme.background;
            this._ctx.fillRect(0, 0, cssW, cssH);
        }
        return { cssW, cssH, changed };
    }

    clientToLogical(clientX, clientY) {
        const rect = this._canvas.getBoundingClientRect();
        const scaleX = rect.width > 0 ? this._cssWidth / rect.width : 1;
        const scaleY = rect.height > 0 ? this._cssHeight / rect.height : 1;
        return {
            x: (clientX - rect.left) * scaleX,
            y: (clientY - rect.top) * scaleY,
        };
    }

    clientToCell(clientX, clientY) {
        const pt = this.clientToLogical(clientX, clientY);
        return this.pixelToCell(pt.x, pt.y);
    }

    isInScrollbar(clientX, clientY) {
        if (!this._lastFrameMeta || this._lastFrameMeta.altScreen || this._lastFrameMeta.scrollbackLen === 0) {
            return false;
        }
        const pt = this.clientToLogical(clientX, clientY);
        const trackX = this._padX * 2 + this._cols * this._cellWidth - 2;
        return pt.x >= trackX && pt.y >= 0 && pt.y <= this._cssHeight;
    }

    clientYToScrollOffset(clientY) {
        if (!this._lastFrameMeta || this._lastFrameMeta.scrollbackLen === 0) {
            return 0;
        }
        const pt = this.clientToLogical(0, clientY);
        const trackY = this._padY;
        const trackH = Math.max(1, this._rows * this._cellHeight);
        const ratio = Math.max(0, Math.min(1, (pt.y - trackY) / trackH));
        return Math.round((1 - ratio) * this._lastFrameMeta.scrollbackLen);
    }

    pixelToCell(localX, localY) {
        const col = Math.floor((localX - this._padX) / this._cellWidth);
        const row = Math.floor((localY - this._padY) / this._cellHeight);
        return {
            col: Math.max(0, Math.min(this._cols - 1, col)),
            row: Math.max(0, Math.min(this._rows - 1, row)),
        };
    }

    _resolveColor(kind, r, g, b, isFg, isBold) {
        if (kind === 0) {
            return isFg ? this._theme.foreground : this._theme.background;
        }
        if (kind === 1) {
            const idx = isFg && isBold && this._boldIsBright && r < 8 ? r + 8 : r;
            return this._palette256[idx] || this._theme.foreground;
        }
        return `rgb(${r},${g},${b})`;
    }

    _resolveForeground(w1, w2, attrs) {
        if ((attrs & 32) !== 0) {
            return this._resolveColor(w2 & 0xff, (w2 >>> 8) & 0xff, (w2 >>> 16) & 0xff, (w2 >>> 24) & 0xff, false, false);
        }
        const fgKind = w1 & 0xff;
        if (fgKind === 0) {
            return this._theme.foreground;
        }
        return this._resolveColor(fgKind, (w1 >>> 8) & 0xff, (w1 >>> 16) & 0xff, (w1 >>> 24) & 0xff, true, (attrs & 1) !== 0);
    }

    _rowSelectionBounds(absRow, cols) {
        const sel = this._selection;
        if (!sel || cols <= 0) {
            return null;
        }
        let sRow = sel.startAbsRow;
        let sCol = sel.startCol;
        let eRow = sel.endAbsRow;
        let eCol = sel.endCol;
        if (sRow > eRow || (sRow === eRow && sCol > eCol)) {
            [sRow, sCol, eRow, eCol] = [eRow, eCol, sRow, sCol];
        }
        if (absRow < sRow || absRow > eRow) {
            return null;
        }
        const start = absRow === sRow ? Math.max(0, sCol) : 0;
        const end = absRow === eRow ? Math.min(cols - 1, eCol) : cols - 1;
        if (start > end) {
            return null;
        }
        return { start, end };
    }

    _paintRow(rowIndex, rowData, meta) {
        const ctx = this._ctx;
        const cw = this._cellWidth;
        const ch = this._cellHeight;
        const padX = this._padX;
        const y = this._padY + rowIndex * ch;
        const totalW = this._cols * cw;
        const rowRight = padX + totalW;
        const defaultBg = this._theme.background;

        let activeFill = defaultBg;
        const setFill = (color) => {
            if (activeFill !== color) {
                ctx.fillStyle = color;
                activeFill = color;
            }
        };

        ctx.fillStyle = defaultBg;
        ctx.fillRect(0, y, padX * 2 + totalW, ch);

        if (!rowData || rowData.cols === 0) {
            return;
        }

        const cols = rowData.cols;
        const u32 = rowData.u32;
        const view = u32 ? null : (rowData.view || new DataView(rowData.data.buffer, rowData.data.byteOffset, rowData.data.byteLength));
        const absRow = meta.altScreen
            ? rowIndex
            : meta.scrollbackLen - meta.scrollOffset + rowIndex;
        const selBounds = this._rowSelectionBounds(absRow, cols);

        let bgRunColor = null;
        let bgRunStart = 0;
        let bgRunEnd = 0;
        let selRunStart = -1;
        let selRunEnd = -1;
        let selRanges = null;

        const flushBg = () => {
            if (bgRunColor === null) {
                return;
            }
            setFill(bgRunColor);
            const rx = padX + bgRunStart * cw;
            const rw = (bgRunEnd - bgRunStart) * cw;
            const drawW = bgRunEnd < cols ? rw + 0.5 : Math.min(rw, rowRight - rx);
            ctx.fillRect(rx, y, drawW, ch);
            bgRunColor = null;
        };

        for (let c = 0; c < cols; c++) {
            let w1;
            let w2;
            let w3;
            if (u32) {
                const base = c * 4;
                w1 = u32[base + 1];
                w2 = u32[base + 2];
                w3 = u32[base + 3];
            } else {
                const p = c * 16;
                w1 = view.getUint32(p + 4, true);
                w2 = view.getUint32(p + 8, true);
                w3 = view.getUint32(p + 12, true);
            }
            const width = (w3 >>> 16) & 0xff;
            if (width === 0) {
                continue;
            }
            const span = width === 2 ? 2 : 1;
            const attrs = w3 & 0xffff;
            let bg;
            if ((attrs & 32) !== 0) {
                bg = this._resolveColor(w1 & 0xff, (w1 >>> 8) & 0xff, (w1 >>> 16) & 0xff, (w1 >>> 24) & 0xff, true, (attrs & 1) !== 0);
            } else {
                const bgKind = w2 & 0xff;
                bg = bgKind === 0
                    ? defaultBg
                    : this._resolveColor(bgKind, (w2 >>> 8) & 0xff, (w2 >>> 16) & 0xff, (w2 >>> 24) & 0xff, false, false);
            }

            if (bg !== defaultBg) {
                if (bgRunColor === bg && bgRunEnd === c) {
                    bgRunEnd = c + span;
                } else {
                    flushBg();
                    bgRunColor = bg;
                    bgRunStart = c;
                    bgRunEnd = c + span;
                }
            } else {
                flushBg();
            }

            if (selBounds) {
                const cellSelected =
                    (c >= selBounds.start && c <= selBounds.end) ||
                    (span === 2 && c + 1 >= selBounds.start && c + 1 <= selBounds.end);
                if (cellSelected) {
                    if (selRunStart < 0) {
                        selRunStart = c;
                        selRunEnd = c + span;
                    } else if (selRunEnd === c) {
                        selRunEnd = c + span;
                    } else {
                        if (!selRanges) {
                            selRanges = [];
                        }
                        selRanges.push(selRunStart, selRunEnd);
                        selRunStart = c;
                        selRunEnd = c + span;
                    }
                }
            }
        }
        flushBg();

        if (selBounds && (selRunStart >= 0 || selRanges)) {
            setFill(this._theme.selection);
            if (selRanges) {
                for (let i = 0; i < selRanges.length; i += 2) {
                    const sx = padX + selRanges[i] * cw;
                    const sw = Math.min(rowRight - sx, Math.ceil((selRanges[i + 1] - selRanges[i]) * cw));
                    ctx.fillRect(sx, y, sw, ch);
                }
            }
            if (selRunStart >= 0) {
                const sx = padX + selRunStart * cw;
                const sw = Math.min(rowRight - sx, Math.ceil((selRunEnd - selRunStart) * cw));
                ctx.fillRect(sx, y, sw, ch);
            }
        }

        const baseline = y + Math.floor(ch * 0.78);
        const fontCache = this._fontCache;
        let activeFont = null;
        let activeAlpha = 1;
        let hasDecorations = false;
        let runText = "";
        let runStart = -1;
        let runEnd = -1;
        let runFontIdx = -1;
        let runFg = null;
        let runAlpha = 1;
        let pendingSpaces = 0;

        const applyGlyphState = (fontIdx, fg, alpha) => {
            const fontStr = fontCache[fontIdx];
            if (activeFont !== fontStr) {
                ctx.font = fontStr;
                activeFont = fontStr;
            }
            setFill(fg);
            if (activeAlpha !== alpha) {
                ctx.globalAlpha = alpha;
                activeAlpha = alpha;
            }
        };

        const flushRun = () => {
            if (runText.length === 0) {
                return;
            }
            applyGlyphState(runFontIdx, runFg, runAlpha);
            ctx.fillText(runText, padX + runStart * cw, baseline);
            runText = "";
            runStart = -1;
            runEnd = -1;
            pendingSpaces = 0;
        };

        for (let c = 0; c < cols; c++) {
            let cp;
            let w1;
            let w2;
            let w3;
            if (u32) {
                const base = c * 4;
                cp = u32[base];
                w1 = u32[base + 1];
                w2 = u32[base + 2];
                w3 = u32[base + 3];
            } else {
                const p = c * 16;
                cp = view.getUint32(p, true);
                w1 = view.getUint32(p + 4, true);
                w2 = view.getUint32(p + 8, true);
                w3 = view.getUint32(p + 12, true);
            }
            const width = (w3 >>> 16) & 0xff;
            if (width === 0) {
                continue;
            }
            const attrs = w3 & 0xffff;
            if ((attrs & 136) !== 0) {
                hasDecorations = true;
            }
            if ((attrs & 64) !== 0 || cp < 32) {
                flushRun();
                continue;
            }
            if (cp === 32) {
                if (width === 1 && runText.length > 0 && runEnd === c) {
                    const fontIdx = ((attrs & 1) !== 0 ? 1 : 0) | ((attrs & 4) !== 0 ? 2 : 0);
                    const alpha = (attrs & 2) !== 0 ? 0.55 : 1;
                    const fg = this._resolveForeground(w1, w2, attrs);
                    if (fontIdx === runFontIdx && alpha === runAlpha && fg === runFg) {
                        pendingSpaces++;
                        runEnd = c + 1;
                        continue;
                    }
                }
                flushRun();
                continue;
            }

            const fontIdx = ((attrs & 1) !== 0 ? 1 : 0) | ((attrs & 4) !== 0 ? 2 : 0);
            const alpha = (attrs & 2) !== 0 ? 0.55 : 1;
            const fg = this._resolveForeground(w1, w2, attrs);
            if (width === 1 && cp >= 33 && cp <= 126) {
                if (runText.length > 0 && runEnd === c && fontIdx === runFontIdx && alpha === runAlpha && fg === runFg) {
                    if (pendingSpaces > 0) {
                        runText += pendingSpaces === 1 ? " " : " ".repeat(pendingSpaces);
                        pendingSpaces = 0;
                    }
                    runText += String.fromCharCode(cp);
                    runEnd = c + 1;
                } else {
                    flushRun();
                    runText = String.fromCharCode(cp);
                    runStart = c;
                    runEnd = c + 1;
                    runFontIdx = fontIdx;
                    runFg = fg;
                    runAlpha = alpha;
                    pendingSpaces = 0;
                }
            } else {
                flushRun();
                applyGlyphState(fontIdx, fg, alpha);
                ctx.fillText(String.fromCodePoint(cp), padX + c * cw, baseline);
            }
        }
        flushRun();

        if (activeAlpha !== 1) {
            ctx.globalAlpha = 1;
        }

        if (!hasDecorations) {
            return;
        }

        const ulY = y + ch - 2;
        const stY = y + Math.floor(ch * 0.52);
        let ulColor = null;
        let ulStart = 0;
        let ulEnd = 0;
        let stColor = null;
        let stStart = 0;
        let stEnd = 0;

        const flushUl = () => {
            if (ulColor === null) {
                return;
            }
            setFill(ulColor);
            ctx.fillRect(padX + ulStart * cw, ulY, (ulEnd - ulStart) * cw, 1);
            ulColor = null;
        };

        const flushSt = () => {
            if (stColor === null) {
                return;
            }
            setFill(stColor);
            ctx.fillRect(padX + stStart * cw, stY, (stEnd - stStart) * cw, 1);
            stColor = null;
        };

        for (let c = 0; c < cols; c++) {
            let w1;
            let w2;
            let w3;
            if (u32) {
                const base = c * 4;
                w1 = u32[base + 1];
                w2 = u32[base + 2];
                w3 = u32[base + 3];
            } else {
                const p = c * 16;
                w1 = view.getUint32(p + 4, true);
                w2 = view.getUint32(p + 8, true);
                w3 = view.getUint32(p + 12, true);
            }
            const width = (w3 >>> 16) & 0xff;
            if (width === 0) {
                continue;
            }
            const span = width === 2 ? 2 : 1;
            const attrs = w3 & 0xffff;
            const hasUl = (attrs & 8) !== 0;
            const hasSt = (attrs & 128) !== 0;
            const fg = hasUl || hasSt ? this._resolveForeground(w1, w2, attrs) : null;

            if (hasUl) {
                if (ulColor === fg && ulEnd === c) {
                    ulEnd = c + span;
                } else {
                    flushUl();
                    ulColor = fg;
                    ulStart = c;
                    ulEnd = c + span;
                }
            } else {
                flushUl();
            }

            if (hasSt) {
                if (stColor === fg && stEnd === c) {
                    stEnd = c + span;
                } else {
                    flushSt();
                    stColor = fg;
                    stStart = c;
                    stEnd = c + span;
                }
            } else {
                flushSt();
            }
        }
        flushUl();
        flushSt();
    }

    _paintCursor(meta) {
        if (!meta.cursorVisible || meta.scrollOffset !== 0) {
            return;
        }
        const ctx = this._ctx;
        const cw = this._cellWidth;
        const ch = this._cellHeight;
        const x = this._padX + meta.cursorCol * cw;
        const y = this._padY + meta.cursorRow * ch;
        const style = meta.cursorStyle;

        ctx.save();
        if (!this._focused) {
            ctx.strokeStyle = this._theme.cursor;
            ctx.lineWidth = 1.5;
            ctx.strokeRect(x + 0.75, y + 0.75, cw - 1.5, ch - 1.5);
        } else if (style === 3 || style === 4) {
            ctx.fillStyle = this._theme.cursor;
            ctx.fillRect(x, y + ch - 2.5, cw, 2.5);
        } else if (style === 5 || style === 6) {
            ctx.fillStyle = this._theme.cursor;
            ctx.fillRect(x, y + 1, 2, ch - 2);
        } else {
            ctx.fillStyle = this._theme.cursor;
            ctx.fillRect(x, y, cw, ch);
            const row = this._rowCache[meta.cursorRow];
            const cell = readCell(row, meta.cursorCol);
            if (cell && cell.cp > 32) {
                ctx.fillStyle = this._theme.cursorAccent;
                ctx.font = this._fontCache[0];
                ctx.fillText(String.fromCodePoint(cell.cp), x, y + Math.floor(ch * 0.78));
            }
        }
        ctx.restore();
    }

    _paintScrollbar(meta) {
        const ctx = this._ctx;
        const trackX = this._padX * 2 + this._cols * this._cellWidth;
        const trackY = this._padY;
        const trackH = this._rows * this._cellHeight;
        const trackW = this._scrollbarWidth - 2;

        ctx.fillStyle = this._theme.background;
        ctx.fillRect(trackX, 0, Math.max(this._scrollbarWidth, this._cssWidth - trackX), Math.max(trackH + this._padY * 2, this._cssHeight));

        if (meta.altScreen || meta.scrollbackLen === 0) {
            return;
        }

        ctx.fillStyle = this._theme.scrollbarTrack;
        ctx.fillRect(trackX, trackY, trackW, trackH);

        const totalLines = meta.scrollbackLen + meta.rows;
        const thumbH = Math.max(18, Math.floor((meta.rows / totalLines) * trackH));
        const maxTravel = Math.max(0, trackH - thumbH);
        const ratio = meta.scrollbackLen > 0 ? 1 - meta.scrollOffset / meta.scrollbackLen : 1;
        const thumbY = trackY + Math.round(maxTravel * ratio);

        ctx.fillStyle = this._theme.scrollbarThumb;
        ctx.fillRect(trackX, thumbY, trackW, thumbH);
    }

    renderFrame(frame, forceRepaintAll = false) {
        const resized = this.resizeCanvas(frame.cols, frame.rows, window.devicePixelRatio || 1);
        if (forceRepaintAll && !resized.changed) {
            const ctx = this._ctx;
            ctx.fillStyle = this._theme.background;
            if (this._padY > 0) {
                ctx.fillRect(0, 0, this._cssWidth, this._padY);
            }
            const bottomY = this._padY + frame.rows * this._cellHeight;
            if (this._cssHeight > bottomY) {
                ctx.fillRect(0, bottomY, this._cssWidth, this._cssHeight - bottomY);
            }
        }
        const rowsToRepaint = new Set();

        if (this._lastCursor) {
            rowsToRepaint.add(this._lastCursor.row);
        }
        rowsToRepaint.add(frame.cursorRow);

        for (const r of frame.dirtyRows) {
            this._rowCache[r.rowIndex] = r;
            rowsToRepaint.add(r.rowIndex);
        }

        if (forceRepaintAll) {
            for (let i = 0; i < frame.rows; i++) {
                rowsToRepaint.add(i);
            }
        }

        this._lastFrameMeta = frame;
        for (const idx of rowsToRepaint) {
            if (idx >= 0 && idx < frame.rows) {
                this._paintRow(idx, this._rowCache[idx], frame);
            }
        }
        this._paintCursor(frame);
        this._paintScrollbar(frame);
        this._lastCursor = { row: frame.cursorRow, col: frame.cursorCol };
    }

    repaintCached() {
        if (!this._lastFrameMeta) {
            return;
        }
        this.renderFrame({ ...this._lastFrameMeta, dirtyRows: [] }, true);
    }
}
