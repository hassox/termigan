import { readCell } from "./wasm-bridge.js";
import { MIN_FONT_SIZE, normalizeFontSize } from "./viewport-controller.js";

const DEFAULT_FONT_FAMILY = "'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
const DEFAULT_BLINK_INTERVAL_MS = 530;
const RGB_CACHE_LIMIT = 4096;
const BOX_DRAWING_ARMS = new Uint8Array([
    0x11, 0x22, 0x44, 0x88, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x14, 0x24, 0x18, 0x28,
    0x05, 0x06, 0x09, 0x0a, 0x50, 0x60, 0x90, 0xa0, 0x41, 0x42, 0x81, 0x82, 0x54, 0x64, 0x94, 0x58,
    0x98, 0xa4, 0x68, 0xa8, 0x45, 0x46, 0x85, 0x49, 0x89, 0x86, 0x4a, 0x8a, 0x15, 0x16, 0x25, 0x26,
    0x19, 0x1a, 0x29, 0x2a, 0x51, 0x52, 0x61, 0x62, 0x91, 0x92, 0xa1, 0xa2, 0x55, 0x56, 0x65, 0x66,
    0x95, 0x59, 0x99, 0x96, 0xa5, 0x5a, 0x69, 0xa6, 0x6a, 0x9a, 0xa9, 0xaa, 0x00, 0x00, 0x00, 0x00,
    0x33, 0xcc, 0x34, 0x1c, 0x3c, 0x07, 0x0d, 0x0f, 0x70, 0xd0, 0xf0, 0x43, 0xc1, 0xc3, 0x74, 0xdc,
    0xfc, 0x47, 0xcd, 0xcf, 0x37, 0x1d, 0x3f, 0x73, 0xd1, 0xf3, 0x77, 0xdd, 0xff, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x01, 0x40, 0x10, 0x04, 0x02, 0x80, 0x20, 0x08, 0x21, 0x48, 0x12, 0x84,
]);
const QUADRANT_MASKS = new Uint8Array([4, 8, 1, 13, 9, 7, 11, 2, 6, 14]);
const SHADE_ALPHAS = [0.25, 0.5, 0.75];

function isGeometricCodepoint(cp) {
    return (cp >= 0x2500 && cp <= 0x259f) || (cp >= 0xe0b0 && cp <= 0xe0b4);
}

function fillBox(ctx, x0, y0, x1, y1) {
    if (x1 > x0 && y1 > y0) {
        ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
}

function drawDashedLine(ctx, vertical, count, thick, x, y, cw, ch, lx, rx, ty, by, vx, hy, dpr, snap) {
    const minPx = 1 / dpr;
    if (vertical) {
        const period = ch / count;
        for (let i = 0; i < count; i++) {
            const d0 = Math.max(ty, Math.min(by - minPx, snap(y + (i + 0.175) * period)));
            const d1 = Math.min(by, Math.max(d0 + minPx, snap(y + (i + 0.825) * period)));
            fillBox(ctx, vx, d0, vx + thick, d1);
        }
    } else {
        const period = cw / count;
        for (let i = 0; i < count; i++) {
            const d0 = Math.max(lx, Math.min(rx - minPx, snap(x + (i + 0.175) * period)));
            const d1 = Math.min(rx, Math.max(d0 + minPx, snap(x + (i + 0.825) * period)));
            fillBox(ctx, d0, hy, d1, hy + thick);
        }
    }
}

function drawSingleBox(ctx, u, r, d, l, lx, rx, ty, by, mx, my, vxL, vxH, hyL, hyH, lightT, heavyT) {
    if (u === 0 && d === 0 && l > 0 && l === r) {
        const hy = l === 2 ? hyH : hyL;
        const t = l === 2 ? heavyT : lightT;
        fillBox(ctx, lx, hy, rx, hy + t);
        return;
    }
    if (l === 0 && r === 0 && u > 0 && u === d) {
        const vx = u === 2 ? vxH : vxL;
        const t = u === 2 ? heavyT : lightT;
        fillBox(ctx, vx, ty, vx + t, by);
        return;
    }
    const hasV = u > 0 || d > 0;
    const hasH = l > 0 || r > 0;
    const jLeft = u === 2 || d === 2 ? vxH : vxL;
    const jRight = u === 2 || d === 2 ? vxH + heavyT : vxL + lightT;
    const jTop = l === 2 || r === 2 ? hyH : hyL;
    const jBottom = l === 2 || r === 2 ? hyH + heavyT : hyL + lightT;

    if (l > 0 && l === r) {
        const hy = l === 2 ? hyH : hyL;
        const t = l === 2 ? heavyT : lightT;
        fillBox(ctx, lx, hy, rx, hy + t);
    } else {
        if (l > 0) {
            const hy = l === 2 ? hyH : hyL;
            const t = l === 2 ? heavyT : lightT;
            const endX = !hasV ? mx : (r === 0 || l >= r ? jRight : jLeft);
            fillBox(ctx, lx, hy, endX, hy + t);
        }
        if (r > 0) {
            const hy = r === 2 ? hyH : hyL;
            const t = r === 2 ? heavyT : lightT;
            const startX = !hasV ? mx : (l === 0 || r >= l ? jLeft : jRight);
            fillBox(ctx, startX, hy, rx, hy + t);
        }
    }

    if (u > 0 && u === d) {
        const vx = u === 2 ? vxH : vxL;
        const t = u === 2 ? heavyT : lightT;
        fillBox(ctx, vx, ty, vx + t, by);
    } else {
        if (u > 0) {
            const vx = u === 2 ? vxH : vxL;
            const t = u === 2 ? heavyT : lightT;
            const endY = !hasH ? my : (d === 0 || u >= d ? jBottom : jTop);
            fillBox(ctx, vx, ty, vx + t, endY);
        }
        if (d > 0) {
            const vx = d === 2 ? vxH : vxL;
            const t = d === 2 ? heavyT : lightT;
            const startY = !hasH ? my : (u === 0 || d >= u ? jTop : jBottom);
            fillBox(ctx, vx, startY, vx + t, by);
        }
    }
}

function drawDoubleBox(ctx, u, r, d, l, x, y, cw, ch, lx, rx, ty, by, vxL, hyL, lightT, dpr, snap) {
    const w = rx - lx;
    const h = by - ty;
    const minPx = 1 / dpr;
    const gapX = w >= 3 * lightT ? lightT : Math.max(minPx, snap(Math.max(minPx, w - 2 * lightT)));
    const gapY = h >= 3 * lightT ? lightT : Math.max(minPx, snap(Math.max(minPx, h - 2 * lightT)));
    const vx0 = Math.max(lx, Math.min(rx - lightT, snap(x + (cw - (2 * lightT + gapX)) * 0.5)));
    const vx1 = Math.min(rx - lightT, vx0 + lightT + gapX);
    const hy0 = Math.max(ty, Math.min(by - lightT, snap(y + (ch - (2 * lightT + gapY)) * 0.5)));
    const hy1 = Math.min(by - lightT, hy0 + lightT + gapY);

    if (l === 3 && r === 3) {
        if (u !== 3) {
            fillBox(ctx, lx, hy0, rx, hy0 + lightT);
        } else {
            fillBox(ctx, lx, hy0, vx0 + lightT, hy0 + lightT);
            fillBox(ctx, vx1, hy0, rx, hy0 + lightT);
        }
        if (d !== 3) {
            fillBox(ctx, lx, hy1, rx, hy1 + lightT);
        } else {
            fillBox(ctx, lx, hy1, vx0 + lightT, hy1 + lightT);
            fillBox(ctx, vx1, hy1, rx, hy1 + lightT);
        }
    } else if (l === 3) {
        const topEnd = u === 3 ? vx0 + lightT : (u === 1 ? vxL + lightT : (d === 3 ? vx1 + lightT : vxL + lightT));
        const botEnd = d === 3 ? vx0 + lightT : (d === 1 ? vxL + lightT : (u === 3 ? vx1 + lightT : vxL + lightT));
        fillBox(ctx, lx, hy0, topEnd, hy0 + lightT);
        fillBox(ctx, lx, hy1, botEnd, hy1 + lightT);
    } else if (r === 3) {
        const topStart = u === 3 ? vx1 : (u === 1 ? vxL : (d === 3 ? vx0 : vxL));
        const botStart = d === 3 ? vx1 : (d === 1 ? vxL : (u === 3 ? vx0 : vxL));
        fillBox(ctx, topStart, hy0, rx, hy0 + lightT);
        fillBox(ctx, botStart, hy1, rx, hy1 + lightT);
    } else if (l === 1 && r === 1) {
        fillBox(ctx, lx, hyL, rx, hyL + lightT);
    } else if (l === 1) {
        const endX = u === 3 && d === 3 ? vx0 + lightT : vx1 + lightT;
        fillBox(ctx, lx, hyL, endX, hyL + lightT);
    } else if (r === 1) {
        const startX = u === 3 && d === 3 ? vx1 : vx0;
        fillBox(ctx, startX, hyL, rx, hyL + lightT);
    }

    if (u === 3 && d === 3) {
        if (l !== 3) {
            fillBox(ctx, vx0, ty, vx0 + lightT, by);
        } else {
            fillBox(ctx, vx0, ty, vx0 + lightT, hy0 + lightT);
            fillBox(ctx, vx0, hy1, vx0 + lightT, by);
        }
        if (r !== 3) {
            fillBox(ctx, vx1, ty, vx1 + lightT, by);
        } else {
            fillBox(ctx, vx1, ty, vx1 + lightT, hy0 + lightT);
            fillBox(ctx, vx1, hy1, vx1 + lightT, by);
        }
    } else if (u === 3) {
        const leftEnd = l === 3 ? hy0 + lightT : (l === 1 ? hyL + lightT : (r === 3 ? hy1 + lightT : hyL + lightT));
        const rightEnd = r === 3 ? hy0 + lightT : (r === 1 ? hyL + lightT : (l === 3 ? hy1 + lightT : hyL + lightT));
        fillBox(ctx, vx0, ty, vx0 + lightT, leftEnd);
        fillBox(ctx, vx1, ty, vx1 + lightT, rightEnd);
    } else if (d === 3) {
        const leftStart = l === 3 ? hy1 : (l === 1 ? hyL : (r === 3 ? hy0 : hyL));
        const rightStart = r === 3 ? hy1 : (r === 1 ? hyL : (l === 3 ? hy0 : hyL));
        fillBox(ctx, vx0, leftStart, vx0 + lightT, by);
        fillBox(ctx, vx1, rightStart, vx1 + lightT, by);
    } else if (u === 1 && d === 1) {
        fillBox(ctx, vxL, ty, vxL + lightT, by);
    } else if (u === 1) {
        const endY = l === 3 && r === 3 ? hy0 + lightT : hy1 + lightT;
        fillBox(ctx, vxL, ty, vxL + lightT, endY);
    } else if (d === 1) {
        const startY = l === 3 && r === 3 ? hy1 : hy0;
        fillBox(ctx, vxL, startY, vxL + lightT, by);
    }
}
const THEME_STRING_KEYS = [
    "background",
    "foreground",
    "cursor",
    "cursorAccent",
    "selection",
    "searchMatch",
    "searchMatchActive",
    "scrollbarTrack",
    "scrollbarThumb",
];

export const DEFAULT_THEME = {
    background: "#0f1117",
    foreground: "#e6edf3",
    cursor: "#58a6ff",
    cursorAccent: "#0f1117",
    selection: "rgba(88, 166, 255, 0.32)",
    searchMatch: "rgba(210, 153, 34, 0.35)",
    searchMatchActive: "rgba(210, 153, 34, 0.72)",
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
        this._rowGraphemes = [];
        this._rowUlColors = [];
        this._dirtyMarks = new Uint8Array(24);
        this._rgbCache = new Map();
        this._hoveredLink = null;
        this._lastCursorRow = -1;
        this._lastCursorCol = -1;
        this._hasLastCursor = false;
        this._lastSbValid = false;
        this._lastSbAlt = false;
        this._lastSbLen = -1;
        this._lastSbOffset = -1;
        this._lastSbRows = -1;
        this._lastSbRev = false;
        this._focused = false;
        this._selection = null;
        this._searchHighlights = [];
        this._searchHighlightsByRow = null;
        this._activeSearchIndex = -1;
        this._padX = 6;
        this._padY = 6;
        this._scrollbarWidth = 8;
        this._cssWidth = 0;
        this._cssHeight = 0;
        this._cssScale = 1;
        this._lastFrameMeta = null;
        this._cursorBlinkOn = true;
        this._blinkTimer = 0;
        this._blinkIntervalMs = DEFAULT_BLINK_INTERVAL_MS;
        this._disposed = false;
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
        this._lastSbValid = false;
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
        const next = Boolean(focused);
        if (next === this._focused) {
            return;
        }
        this._focused = next;
        if (!next) {
            this._stopBlinkTimer();
        } else if (this._lastFrameMeta) {
            this._syncBlink(this._lastFrameMeta, true);
        }
    }

    _prefersReducedMotion() {
        return (
            typeof window !== "undefined" &&
            typeof window.matchMedia === "function" &&
            Boolean(window.matchMedia("(prefers-reduced-motion: reduce)")?.matches)
        );
    }

    _shouldBlink(meta) {
        return Boolean(
            !this._disposed &&
            this._focused &&
            meta &&
            meta.cursorVisible &&
            meta.scrollOffset === 0 &&
            (meta.cursorStyle === 1 || meta.cursorStyle === 3 || meta.cursorStyle === 5) &&
            !this._prefersReducedMotion(),
        );
    }

    _stopBlinkTimer() {
        if (this._blinkTimer !== 0) {
            clearInterval(this._blinkTimer);
            this._blinkTimer = 0;
        }
        this._cursorBlinkOn = true;
    }

    _startBlinkTimer() {
        if (this._blinkTimer !== 0) {
            clearInterval(this._blinkTimer);
        }
        this._cursorBlinkOn = true;
        this._blinkTimer = setInterval(() => this._onBlinkTick(), this._blinkIntervalMs);
    }

    _syncBlink(meta, resetPhase = false) {
        if (!this._shouldBlink(meta)) {
            this._stopBlinkTimer();
            return;
        }
        if (this._blinkTimer === 0 || resetPhase) {
            this._startBlinkTimer();
        }
    }

    _onBlinkTick() {
        const meta = this._lastFrameMeta;
        if (!this._shouldBlink(meta)) {
            const wasOff = !this._cursorBlinkOn;
            this._stopBlinkTimer();
            if (wasOff && !this._disposed && meta && meta.cursorRow >= 0 && meta.cursorRow < meta.rows) {
                this._paintRow(meta.cursorRow, this._rowCache[meta.cursorRow], meta);
                this._paintCursor(meta);
            }
            return;
        }
        this._cursorBlinkOn = !this._cursorBlinkOn;
        if (meta.cursorRow >= 0 && meta.cursorRow < meta.rows) {
            this._paintRow(meta.cursorRow, this._rowCache[meta.cursorRow], meta);
            if (this._cursorBlinkOn) {
                this._paintCursor(meta);
            }
        }
    }

    dispose() {
        this._disposed = true;
        this._stopBlinkTimer();
    }

    setSelection(selection) {
        this._selection = selection;
    }

    setHoveredLink(link) {
        this._hoveredLink = link || null;
    }

    setSearchHighlights(matches, activeIndex = -1) {
        this._searchHighlights = Array.isArray(matches) ? matches : [];
        this._activeSearchIndex = Number.isInteger(activeIndex) ? activeIndex : -1;
        if (this._searchHighlights.length === 0) {
            this._searchHighlightsByRow = null;
            return;
        }
        const byRow = new Map();
        for (let i = 0; i < this._searchHighlights.length; i++) {
            const m = this._searchHighlights[i];
            if (!m || !Number.isFinite(m.startRow) || !Number.isFinite(m.endRow) || m.startRow > m.endRow) {
                continue;
            }
            if (m.endRow - m.startRow > 4096) {
                this._searchHighlightsByRow = null;
                return;
            }
            const active = i === this._activeSearchIndex;
            for (let r = m.startRow; r <= m.endRow; r++) {
                let list = byRow.get(r);
                if (!list) {
                    list = [];
                    byRow.set(r, list);
                }
                list.push({
                    startCol: r === m.startRow ? m.startCol : 0,
                    endCol: r === m.endRow ? m.endCol : Infinity,
                    active,
                });
            }
        }
        this._searchHighlightsByRow = byRow;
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
            this._rowGraphemes = new Array(rows);
            this._rowUlColors = new Array(rows);
            if (this._dirtyMarks.length < rows) {
                this._dirtyMarks = new Uint8Array(rows);
            }
            this._lastSbValid = false;
            this._ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            this._ctx.fillStyle = this._lastFrameMeta && this._lastFrameMeta.reverseVideo
                ? this._theme.foreground
                : this._theme.background;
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

    _resolveColor(kind, r, g, b, isFg, isBold, reverseVideo = false) {
        if (kind === 0) {
            const useFg = reverseVideo ? !isFg : isFg;
            return useFg ? this._theme.foreground : this._theme.background;
        }
        if (kind === 1) {
            const idx = isFg && isBold && this._boldIsBright && r < 8 ? r + 8 : r;
            return this._palette256[idx] || this._theme.foreground;
        }
        const key = (r << 16) | (g << 8) | b;
        const cached = this._rgbCache.get(key);
        if (cached !== undefined) {
            return cached;
        }
        if (this._rgbCache.size >= RGB_CACHE_LIMIT) {
            this._rgbCache.clear();
        }
        const css = `rgb(${r},${g},${b})`;
        this._rgbCache.set(key, css);
        return css;
    }

    _resolveForeground(w1, w2, attrs, reverseVideo = false) {
        if ((attrs & 32) !== 0) {
            return this._resolveColor(w2 & 0xff, (w2 >>> 8) & 0xff, (w2 >>> 16) & 0xff, (w2 >>> 24) & 0xff, false, false, reverseVideo);
        }
        const fgKind = w1 & 0xff;
        if (fgKind === 0) {
            return reverseVideo ? this._theme.background : this._theme.foreground;
        }
        return this._resolveColor(fgKind, (w1 >>> 8) & 0xff, (w1 >>> 16) & 0xff, (w1 >>> 24) & 0xff, true, (attrs & 1) !== 0, reverseVideo);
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

    _drawGeometricGlyph(ctx, cp, x, y, cw, ch, fg) {
        if (!isGeometricCodepoint(cp)) {
            return false;
        }
        const dpr = this._dpr > 0 ? this._dpr : 1;
        const snap = (v) => Math.round(v * dpr + 1e-9) / dpr;
        const lx = snap(x);
        const rx = snap(x + cw);
        const ty = snap(y);
        const by = snap(y + ch);
        const w = rx - lx;
        const h = by - ty;
        if (w <= 0 || h <= 0) {
            return true;
        }
        const minPx = 1 / dpr;
        const lightT = Math.max(minPx, Math.round(Math.max(1, ch / 12) * dpr) / dpr);
        const heavyT = lightT * 2;
        ctx.fillStyle = fg;

        if (cp <= 0x257f) {
            const mx = snap(x + cw * 0.5);
            const my = snap(y + ch * 0.5);
            const vxL = snap(x + (cw - lightT) * 0.5);
            const vxH = snap(x + (cw - heavyT) * 0.5);
            const hyL = snap(y + (ch - lightT) * 0.5);
            const hyH = snap(y + (ch - heavyT) * 0.5);
            const arms = BOX_DRAWING_ARMS[cp - 0x2500];
            if (arms !== 0) {
                const u = (arms >>> 6) & 3;
                const r = (arms >>> 4) & 3;
                const d = (arms >>> 2) & 3;
                const l = arms & 3;
                if (u === 3 || r === 3 || d === 3 || l === 3) {
                    drawDoubleBox(ctx, u, r, d, l, x, y, cw, ch, lx, rx, ty, by, vxL, hyL, lightT, dpr, snap);
                } else {
                    drawSingleBox(ctx, u, r, d, l, lx, rx, ty, by, mx, my, vxL, vxH, hyL, hyH, lightT, heavyT);
                }
                return true;
            }
            if ((cp >= 0x2504 && cp <= 0x250b) || (cp >= 0x254c && cp <= 0x254f)) {
                const isHeavy = (cp & 1) === 1;
                const isVertical = cp >= 0x254e || (cp >= 0x2506 && cp <= 0x2507) || (cp >= 0x250a && cp <= 0x250b);
                const count = cp >= 0x254c ? 2 : (cp <= 0x2507 ? 3 : 4);
                const thick = isHeavy ? heavyT : lightT;
                drawDashedLine(
                    ctx,
                    isVertical,
                    count,
                    thick,
                    x,
                    y,
                    cw,
                    ch,
                    lx,
                    rx,
                    ty,
                    by,
                    isHeavy ? vxH : vxL,
                    isHeavy ? hyH : hyL,
                    dpr,
                    snap,
                );
                return true;
            }
            if (cp >= 0x256d && cp <= 0x2570) {
                const cx = vxL + lightT * 0.5;
                const cy = hyL + lightT * 0.5;
                const rad = Math.max(0, Math.min(cx - lx, rx - cx, cy - ty, by - cy));
                ctx.strokeStyle = fg;
                ctx.lineWidth = lightT;
                ctx.lineCap = "butt";
                ctx.beginPath();
                if (cp === 0x256d) {
                    ctx.moveTo(rx, cy);
                    ctx.lineTo(cx + rad, cy);
                    ctx.quadraticCurveTo(cx, cy, cx, cy + rad);
                    ctx.lineTo(cx, by);
                } else if (cp === 0x256e) {
                    ctx.moveTo(lx, cy);
                    ctx.lineTo(cx - rad, cy);
                    ctx.quadraticCurveTo(cx, cy, cx, cy + rad);
                    ctx.lineTo(cx, by);
                } else if (cp === 0x256f) {
                    ctx.moveTo(lx, cy);
                    ctx.lineTo(cx - rad, cy);
                    ctx.quadraticCurveTo(cx, cy, cx, cy - rad);
                    ctx.lineTo(cx, ty);
                } else {
                    ctx.moveTo(rx, cy);
                    ctx.lineTo(cx + rad, cy);
                    ctx.quadraticCurveTo(cx, cy, cx, cy - rad);
                    ctx.lineTo(cx, ty);
                }
                ctx.stroke();
                return true;
            }
            ctx.strokeStyle = fg;
            ctx.lineWidth = lightT;
            ctx.lineCap = "butt";
            ctx.beginPath();
            if (cp === 0x2571 || cp === 0x2573) {
                ctx.moveTo(rx, ty);
                ctx.lineTo(lx, by);
            }
            if (cp === 0x2572 || cp === 0x2573) {
                ctx.moveTo(lx, ty);
                ctx.lineTo(rx, by);
            }
            ctx.stroke();
            return true;
        }

        if (cp <= 0x259f) {
            if (cp === 0x2588) {
                ctx.fillRect(lx, ty, w, h);
                return true;
            }
            if (cp === 0x2580) {
                fillBox(ctx, lx, ty, rx, Math.max(ty + minPx, snap(y + ch * 0.5)));
                return true;
            }
            if (cp <= 0x2587) {
                const k = cp - 0x2580;
                const top = Math.min(by - minPx, snap(y + (ch * (8 - k)) / 8));
                fillBox(ctx, lx, top, rx, by);
                return true;
            }
            if (cp <= 0x258f) {
                const k = 0x2590 - cp;
                const right = Math.max(lx + minPx, snap(x + (cw * k) / 8));
                fillBox(ctx, lx, ty, right, by);
                return true;
            }
            if (cp === 0x2590) {
                const left = Math.min(rx - minPx, snap(x + cw * 0.5));
                fillBox(ctx, left, ty, rx, by);
                return true;
            }
            if (cp <= 0x2593) {
                const prevAlpha = ctx.globalAlpha;
                ctx.globalAlpha = prevAlpha * SHADE_ALPHAS[cp - 0x2591];
                ctx.fillRect(lx, ty, w, h);
                ctx.globalAlpha = prevAlpha;
                return true;
            }
            if (cp === 0x2594) {
                const bottom = Math.max(ty + minPx, snap(y + ch / 8));
                fillBox(ctx, lx, ty, rx, bottom);
                return true;
            }
            if (cp === 0x2595) {
                const left = Math.min(rx - minPx, snap(x + (cw * 7) / 8));
                fillBox(ctx, left, ty, rx, by);
                return true;
            }
            const mask = QUADRANT_MASKS[cp - 0x2596];
            const mx = snap(x + cw * 0.5);
            const my = snap(y + ch * 0.5);
            if ((mask & 1) !== 0) {
                fillBox(ctx, lx, ty, mx, my);
            }
            if ((mask & 2) !== 0) {
                fillBox(ctx, mx, ty, rx, my);
            }
            if ((mask & 4) !== 0) {
                fillBox(ctx, lx, my, mx, by);
            }
            if ((mask & 8) !== 0) {
                fillBox(ctx, mx, my, rx, by);
            }
            return true;
        }

        const midY = ty + h * 0.5;
        if (cp === 0xe0b0) {
            ctx.beginPath();
            ctx.moveTo(lx, ty);
            ctx.lineTo(rx, midY);
            ctx.lineTo(lx, by);
            ctx.closePath();
            ctx.fill();
            return true;
        }
        if (cp === 0xe0b2) {
            ctx.beginPath();
            ctx.moveTo(rx, ty);
            ctx.lineTo(lx, midY);
            ctx.lineTo(rx, by);
            ctx.closePath();
            ctx.fill();
            return true;
        }
        if (cp === 0xe0b1 || cp === 0xe0b3) {
            ctx.strokeStyle = fg;
            ctx.lineWidth = lightT;
            ctx.lineCap = "butt";
            ctx.lineJoin = "miter";
            ctx.beginPath();
            if (cp === 0xe0b1) {
                ctx.moveTo(lx, ty);
                ctx.lineTo(rx, midY);
                ctx.lineTo(lx, by);
            } else {
                ctx.moveTo(rx, ty);
                ctx.lineTo(lx, midY);
                ctx.lineTo(rx, by);
            }
            ctx.stroke();
            return true;
        }
        if (cp === 0xe0b4) {
            ctx.beginPath();
            ctx.moveTo(lx, ty);
            ctx.ellipse(lx, midY, w, h * 0.5, 0, -Math.PI * 0.5, Math.PI * 0.5);
            ctx.closePath();
            ctx.fill();
            return true;
        }
        return false;
    }

    _paintRow(rowIndex, rowData, meta) {
        const ctx = this._ctx;
        const cw = this._cellWidth;
        const ch = this._cellHeight;
        const padX = this._padX;
        const y = this._padY + rowIndex * ch;
        const totalW = this._cols * cw;
        const rowRight = padX + totalW;
        const rev = Boolean(meta.reverseVideo);
        const defaultBg = rev ? this._theme.foreground : this._theme.background;
        const rowGraphemes = this._rowGraphemes[rowIndex] || null;
        const rowUlColors = this._rowUlColors[rowIndex] || null;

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
        const hoveredLink = this._hoveredLink && this._hoveredLink.absRow === absRow ? this._hoveredLink : null;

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
                bg = this._resolveColor(w1 & 0xff, (w1 >>> 8) & 0xff, (w1 >>> 16) & 0xff, (w1 >>> 24) & 0xff, true, (attrs & 1) !== 0, rev);
            } else {
                const bgKind = w2 & 0xff;
                bg = bgKind === 0
                    ? defaultBg
                    : this._resolveColor(bgKind, (w2 >>> 8) & 0xff, (w2 >>> 16) & 0xff, (w2 >>> 24) & 0xff, false, false, rev);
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

        if (this._searchHighlightsByRow) {
            const monoRow = meta.altScreen
                ? rowIndex
                : (meta.evictedTotal !== undefined ? meta.evictedTotal : (meta.evictedCount || 0)) + absRow;
            const rowMatches = this._searchHighlightsByRow.get(monoRow);
            if (rowMatches) {
                for (let i = 0; i < rowMatches.length; i++) {
                    const m = rowMatches[i];
                    const hs = Math.max(0, m.startCol);
                    const he = Math.min(cols - 1, m.endCol);
                    if (hs > he) {
                        continue;
                    }
                    setFill(m.active ? this._theme.searchMatchActive : this._theme.searchMatch);
                    const hx = padX + hs * cw;
                    const hw = Math.min(rowRight - hx, Math.ceil((he - hs + 1) * cw));
                    ctx.fillRect(hx, y, hw, ch);
                }
            }
        } else if (this._searchHighlights.length > 0) {
            const monoRow = meta.altScreen
                ? rowIndex
                : (meta.evictedTotal !== undefined ? meta.evictedTotal : (meta.evictedCount || 0)) + absRow;
            for (let i = 0; i < this._searchHighlights.length; i++) {
                const m = this._searchHighlights[i];
                if (monoRow < m.startRow || monoRow > m.endRow) {
                    continue;
                }
                const hs = monoRow === m.startRow ? Math.max(0, m.startCol) : 0;
                const he = monoRow === m.endRow ? Math.min(cols - 1, m.endCol) : cols - 1;
                if (hs > he) {
                    continue;
                }
                setFill(i === this._activeSearchIndex ? this._theme.searchMatchActive : this._theme.searchMatch);
                const hx = padX + hs * cw;
                const hw = Math.min(rowRight - hx, Math.ceil((he - hs + 1) * cw));
                ctx.fillRect(hx, y, hw, ch);
            }
        }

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
            if ((attrs & 392) !== 0 || (hoveredLink && (attrs & 4096) !== 0 && c >= hoveredLink.startCol && c <= hoveredLink.endCol)) {
                hasDecorations = true;
            }
            const isGrapheme = (cp & 0x80000000) !== 0;
            if ((attrs & 64) !== 0 || (!isGrapheme && cp < 32)) {
                flushRun();
                continue;
            }
            if (!isGrapheme && cp === 32) {
                if (width === 1 && runText.length > 0 && runEnd === c) {
                    const fontIdx = ((attrs & 1) !== 0 ? 1 : 0) | ((attrs & 4) !== 0 ? 2 : 0);
                    const alpha = (attrs & 2) !== 0 ? 0.55 : 1;
                    const fg = this._resolveForeground(w1, w2, attrs, rev);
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
            const fg = this._resolveForeground(w1, w2, attrs, rev);
            if (!isGrapheme && width === 1 && cp >= 33 && cp <= 126) {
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
            } else if (isGrapheme) {
                flushRun();
                const cluster = rowGraphemes ? rowGraphemes.get(cp & 0x7fffffff) : "";
                if (cluster) {
                    applyGlyphState(fontIdx, fg, alpha);
                    ctx.fillText(cluster, padX + c * cw, baseline);
                }
            } else {
                flushRun();
                if (activeAlpha !== alpha) {
                    ctx.globalAlpha = alpha;
                    activeAlpha = alpha;
                }
                if (width === 1 && isGeometricCodepoint(cp) && this._drawGeometricGlyph(ctx, cp, padX + c * cw, y, cw, ch, fg)) {
                    activeFill = fg;
                } else {
                    applyGlyphState(fontIdx, fg, alpha);
                    ctx.fillText(String.fromCodePoint(cp), padX + c * cw, baseline);
                }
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
        const olY = y + 1;
        let ulColor = null;
        let ulStyle = 0;
        let ulStart = 0;
        let ulEnd = 0;
        let stColor = null;
        let stStart = 0;
        let stEnd = 0;
        let olColor = null;
        let olStart = 0;
        let olEnd = 0;

        const flushUl = () => {
            if (ulColor === null) {
                return;
            }
            const ux = padX + ulStart * cw;
            const uw = (ulEnd - ulStart) * cw;
            if (ulStyle === 2) {
                setFill(ulColor);
                ctx.fillRect(ux, ulY - 2, uw, 1);
                ctx.fillRect(ux, ulY, uw, 1);
            } else if (ulStyle === 3) {
                const half = Math.max(2, cw * 0.25);
                const midY = ulY - 0.5;
                const amp = 1.25;
                ctx.strokeStyle = ulColor;
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(ux, midY);
                let px = ux;
                let dir = -1;
                const endX = ux + uw;
                while (px < endX) {
                    const nextX = Math.min(endX, px + half);
                    const ctrlX = (px + nextX) * 0.5;
                    ctx.quadraticCurveTo(ctrlX, midY + dir * amp, nextX, midY);
                    px = nextX;
                    dir = -dir;
                }
                ctx.stroke();
            } else if (ulStyle === 4 || ulStyle === 5) {
                const hasDash = typeof ctx.setLineDash === "function";
                ctx.strokeStyle = ulColor;
                ctx.lineWidth = 1;
                if (hasDash) {
                    ctx.setLineDash(
                        ulStyle === 4
                            ? [1, 2]
                            : [Math.max(2, cw * 0.5), Math.max(2, cw * 0.3)],
                    );
                }
                ctx.beginPath();
                ctx.moveTo(ux, ulY + 0.5);
                ctx.lineTo(ux + uw, ulY + 0.5);
                ctx.stroke();
                if (hasDash) {
                    ctx.setLineDash([]);
                }
            } else {
                setFill(ulColor);
                ctx.fillRect(ux, ulY, uw, 1);
            }
            ulColor = null;
            ulStyle = 0;
        };

        const flushSt = () => {
            if (stColor === null) {
                return;
            }
            setFill(stColor);
            ctx.fillRect(padX + stStart * cw, stY, (stEnd - stStart) * cw, 1);
            stColor = null;
        };

        const flushOl = () => {
            if (olColor === null) {
                return;
            }
            setFill(olColor);
            ctx.fillRect(padX + olStart * cw, olY, (olEnd - olStart) * cw, 1);
            olColor = null;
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
            const hasAttrUl = (attrs & 8) !== 0;
            const isHoveredLink = Boolean(
                hoveredLink && (attrs & 4096) !== 0 && c >= hoveredLink.startCol && c <= hoveredLink.endCol,
            );
            const hasUl = hasAttrUl || isHoveredLink;
            const hasSt = (attrs & 128) !== 0;
            const hasOl = (attrs & 256) !== 0;
            const fg = hasUl || hasSt || hasOl ? this._resolveForeground(w1, w2, attrs, rev) : null;

            if (hasUl) {
                const nextStyle = hasAttrUl ? (((attrs >>> 9) & 7) || 1) : 1;
                const ulSpec = hasAttrUl && rowUlColors ? rowUlColors.get(c) : null;
                const nextUlColor = ulSpec
                    ? this._resolveColor(ulSpec.kind, ulSpec.r, ulSpec.g, ulSpec.b, true, false, rev)
                    : fg;
                if (ulColor === nextUlColor && ulStyle === nextStyle && ulEnd === c) {
                    ulEnd = c + span;
                } else {
                    flushUl();
                    ulColor = nextUlColor;
                    ulStyle = nextStyle;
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

            if (hasOl) {
                if (olColor === fg && olEnd === c) {
                    olEnd = c + span;
                } else {
                    flushOl();
                    olColor = fg;
                    olStart = c;
                    olEnd = c + span;
                }
            } else {
                flushOl();
            }
        }
        flushUl();
        flushSt();
        flushOl();
    }

    _paintCursor(meta) {
        if (!meta.cursorVisible || meta.scrollOffset !== 0) {
            return;
        }
        if (this._shouldBlink(meta) && !this._cursorBlinkOn) {
            return;
        }
        const ctx = this._ctx;
        const cw = this._cellWidth;
        const ch = this._cellHeight;
        const x = this._padX + meta.cursorCol * cw;
        const y = this._padY + meta.cursorRow * ch;
        const style = meta.cursorStyle;
        const row = this._rowCache[meta.cursorRow];
        const cell = readCell(row, meta.cursorCol);
        const span = cell && cell.width === 2 ? 2 : 1;
        const cursorW = cw * span;

        ctx.save();
        if (!this._focused) {
            ctx.strokeStyle = this._theme.cursor;
            ctx.lineWidth = 1.5;
            ctx.strokeRect(x + 0.75, y + 0.75, cursorW - 1.5, ch - 1.5);
        } else if (style === 3 || style === 4) {
            ctx.fillStyle = this._theme.cursor;
            ctx.fillRect(x, y + ch - 2.5, cursorW, 2.5);
        } else if (style === 5 || style === 6) {
            ctx.fillStyle = this._theme.cursor;
            ctx.fillRect(x, y + 1, 2, ch - 2);
        } else {
            ctx.fillStyle = this._theme.cursor;
            ctx.fillRect(x, y, cursorW, ch);
            if (cell && (cell.attrs & 64) === 0) {
                const isGrapheme = (cell.cp & 0x80000000) !== 0;
                if (isGrapheme) {
                    const rowGraphemes = this._rowGraphemes[meta.cursorRow];
                    const cluster = rowGraphemes ? rowGraphemes.get(cell.cp & 0x7fffffff) : "";
                    if (cluster) {
                        const fontIdx = ((cell.attrs & 1) !== 0 ? 1 : 0) | ((cell.attrs & 4) !== 0 ? 2 : 0);
                        ctx.fillStyle = this._theme.cursorAccent;
                        ctx.font = this._fontCache[fontIdx];
                        ctx.fillText(cluster, x, y + Math.floor(ch * 0.78));
                    }
                } else if (cell.cp > 32) {
                    const accent = this._theme.cursorAccent;
                    if (!(span === 1 && isGeometricCodepoint(cell.cp) && this._drawGeometricGlyph(ctx, cell.cp, x, y, cw, ch, accent))) {
                        const fontIdx = ((cell.attrs & 1) !== 0 ? 1 : 0) | ((cell.attrs & 4) !== 0 ? 2 : 0);
                        ctx.fillStyle = accent;
                        ctx.font = this._fontCache[fontIdx];
                        ctx.fillText(String.fromCodePoint(cell.cp), x, y + Math.floor(ch * 0.78));
                    }
                }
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

        ctx.fillStyle = meta.reverseVideo ? this._theme.foreground : this._theme.background;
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
        this._renderFrame(frame, forceRepaintAll, false);
    }

    _renderFrame(frame, forceRepaintAll, ignoreDirtyRows) {
        const prevMeta = this._lastFrameMeta;
        const reverseChanged = Boolean(prevMeta && Boolean(prevMeta.reverseVideo) !== Boolean(frame.reverseVideo));
        const fullPaint = forceRepaintAll || reverseChanged;
        const frameBg = frame.reverseVideo ? this._theme.foreground : this._theme.background;
        const resized = this.resizeCanvas(frame.cols, frame.rows, window.devicePixelRatio || 1);
        if ((fullPaint && !resized.changed) || (resized.changed && frame.reverseVideo)) {
            const ctx = this._ctx;
            ctx.fillStyle = frameBg;
            if (this._padY > 0) {
                ctx.fillRect(0, 0, this._cssWidth, this._padY);
            }
            const bottomY = this._padY + frame.rows * this._cellHeight;
            if (this._cssHeight > bottomY) {
                ctx.fillRect(0, bottomY, this._cssWidth, this._cssHeight - bottomY);
            }
        }

        const rows = frame.rows;
        if (this._dirtyMarks.length < rows) {
            this._dirtyMarks = new Uint8Array(rows);
        }
        const dirtyMarks = this._dirtyMarks;
        if (!fullPaint) {
            dirtyMarks.fill(0, 0, rows);
            if (this._hasLastCursor && this._lastCursorRow >= 0 && this._lastCursorRow < rows) {
                dirtyMarks[this._lastCursorRow] = 1;
            }
            if (frame.cursorRow >= 0 && frame.cursorRow < rows) {
                dirtyMarks[frame.cursorRow] = 1;
            }
        }

        const dirtyRows = ignoreDirtyRows ? null : frame.dirtyRows;
        const dirtyCount = dirtyRows ? dirtyRows.length : 0;
        if (dirtyCount > 0) {
            const frameGraphemes = frame.graphemes && frame.graphemes.size > 0 ? frame.graphemes : null;
            for (let i = 0; i < dirtyCount; i++) {
                const r = dirtyRows[i];
                const idx = r.rowIndex;
                this._rowCache[idx] = r;
                this._rowGraphemes[idx] = frameGraphemes;
                this._rowUlColors[idx] = null;
                if (!fullPaint && idx >= 0 && idx < rows) {
                    dirtyMarks[idx] = 1;
                }
            }
            if (frame.ulColors && frame.ulColors.size > 0) {
                for (const [key, color] of frame.ulColors) {
                    const rowIdx = key >>> 16;
                    if (rowIdx >= 0 && rowIdx < rows) {
                        let map = this._rowUlColors[rowIdx];
                        if (!map) {
                            map = new Map();
                            this._rowUlColors[rowIdx] = map;
                        }
                        map.set(key & 0xffff, color);
                    }
                }
            }
        }

        const cursorMoved =
            !this._hasLastCursor ||
            this._lastCursorRow !== frame.cursorRow ||
            this._lastCursorCol !== frame.cursorCol;
        const styleChanged =
            !prevMeta ||
            prevMeta.cursorStyle !== frame.cursorStyle ||
            prevMeta.cursorVisible !== frame.cursorVisible ||
            prevMeta.scrollOffset !== frame.scrollOffset;
        const hasActivity = dirtyCount > 0 || cursorMoved || styleChanged;

        this._lastFrameMeta = frame;
        this._syncBlink(frame, hasActivity);
        if (fullPaint) {
            for (let idx = 0; idx < rows; idx++) {
                this._paintRow(idx, this._rowCache[idx], frame);
            }
        } else {
            for (let idx = 0; idx < rows; idx++) {
                if (dirtyMarks[idx] !== 0) {
                    this._paintRow(idx, this._rowCache[idx], frame);
                }
            }
        }
        this._paintCursor(frame);
        const sbAlt = Boolean(frame.altScreen);
        const sbRev = Boolean(frame.reverseVideo);
        if (
            fullPaint ||
            resized.changed ||
            !this._lastSbValid ||
            this._lastSbAlt !== sbAlt ||
            this._lastSbLen !== frame.scrollbackLen ||
            this._lastSbOffset !== frame.scrollOffset ||
            this._lastSbRows !== rows ||
            this._lastSbRev !== sbRev
        ) {
            this._paintScrollbar(frame);
            this._lastSbValid = true;
            this._lastSbAlt = sbAlt;
            this._lastSbLen = frame.scrollbackLen;
            this._lastSbOffset = frame.scrollOffset;
            this._lastSbRows = rows;
            this._lastSbRev = sbRev;
        }
        this._lastCursorRow = frame.cursorRow;
        this._lastCursorCol = frame.cursorCol;
        this._hasLastCursor = true;
    }

    repaintCached() {
        if (!this._lastFrameMeta) {
            return;
        }
        this._renderFrame(this._lastFrameMeta, true, true);
    }
}
