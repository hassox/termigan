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
        this._theme = {
            ...DEFAULT_THEME,
            ...(options.theme || {}),
            palette: (options.theme && options.theme.palette) || DEFAULT_THEME.palette,
        };
        this._palette256 = buildAnsi256Palette(this._theme.palette);
        this._fontFamily = options.fontFamily || "'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
        this._fontSize = options.fontSize || 13;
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
        const next = Math.max(4, Number(fontSizePx) || this._baseFontSize);
        if (Math.abs(next - this._fontSize) < 0.05 && this._cellWidth > 0) {
            return false;
        }
        this._fontSize = next;
        const m = measureFontMetrics(this._fontFamily, next);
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
            const idx = isFg && isBold && r < 8 ? r + 8 : r;
            return this._palette256[idx] || this._theme.foreground;
        }
        return `rgb(${r},${g},${b})`;
    }

    _isCellSelected(absRow, col) {
        const sel = this._selection;
        if (!sel) {
            return false;
        }
        let sRow = sel.startAbsRow;
        let sCol = sel.startCol;
        let eRow = sel.endAbsRow;
        let eCol = sel.endCol;
        if (sRow > eRow || (sRow === eRow && sCol > eCol)) {
            [sRow, sCol, eRow, eCol] = [eRow, eCol, sRow, sCol];
        }
        if (absRow < sRow || absRow > eRow) {
            return false;
        }
        if (sRow === eRow) {
            return col >= sCol && col <= eCol;
        }
        if (absRow === sRow) {
            return col >= sCol;
        }
        if (absRow === eRow) {
            return col <= eCol;
        }
        return true;
    }

    _paintRow(rowIndex, rowData, meta) {
        const ctx = this._ctx;
        const cw = this._cellWidth;
        const ch = this._cellHeight;
        const y = this._padY + rowIndex * ch;
        const totalW = this._cols * cw;

        ctx.fillStyle = this._theme.background;
        ctx.fillRect(0, y, this._padX * 2 + totalW, ch);

        if (!rowData) {
            return;
        }

        const absRow = meta.altScreen
            ? rowIndex
            : meta.scrollbackLen - meta.scrollOffset + rowIndex;
        const baseline = y + Math.floor(ch * 0.78);

        for (let c = 0; c < rowData.cells.length; c++) {
            const cell = rowData.cells[c];
            if (cell.width === 0) {
                continue;
            }
            const span = cell.width === 2 ? 2 : 1;
            const x = this._padX + c * cw;
            const w = cw * span;
            const bold = (cell.attrs & 1) !== 0;
            const dim = (cell.attrs & 2) !== 0;
            const italic = (cell.attrs & 4) !== 0;
            const underline = (cell.attrs & 8) !== 0;
            const inverse = (cell.attrs & 32) !== 0;
            const invisible = (cell.attrs & 64) !== 0;
            const strike = (cell.attrs & 128) !== 0;

            let fg = this._resolveColor(cell.fgKind, cell.fgR, cell.fgG, cell.fgB, true, bold);
            let bg = this._resolveColor(cell.bgKind, cell.bgR, cell.bgG, cell.bgB, false, false);
            if (inverse) {
                const tmp = fg;
                fg = bg;
                bg = tmp;
            }

            if (bg !== this._theme.background) {
                ctx.fillStyle = bg;
                ctx.fillRect(x, y, w + 0.5, ch);
            }

            const cellSelected = this._isCellSelected(absRow, c) || (span === 2 && this._isCellSelected(absRow, c + 1));
            if (cellSelected) {
                ctx.fillStyle = this._theme.selection;
                ctx.fillRect(x, y, Math.ceil(w), ch);
            }

            if (!invisible && cell.cp > 32) {
                ctx.save();
                if (dim) {
                    ctx.globalAlpha = 0.55;
                }
                const weight = bold ? "700" : "400";
                const slant = italic ? "italic" : "normal";
                ctx.font = `${slant} ${weight} ${this._fontSize}px ${this._fontFamily}`;
                ctx.fillStyle = fg;
                ctx.fillText(String.fromCodePoint(cell.cp), x, baseline);
                ctx.restore();
            }

            if (underline) {
                ctx.fillStyle = fg;
                ctx.fillRect(x, y + ch - 2, w, 1);
            }
            if (strike) {
                ctx.fillStyle = fg;
                ctx.fillRect(x, y + Math.floor(ch * 0.52), w, 1);
            }
        }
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
            const cell = row && row.cells[meta.cursorCol];
            if (cell && cell.cp > 32) {
                ctx.fillStyle = this._theme.cursorAccent;
                ctx.font = `400 ${this._fontSize}px ${this._fontFamily}`;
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
        ctx.fillRect(trackX, 0, this._scrollbarWidth, trackH + this._padY * 2);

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
        this.resizeCanvas(frame.cols, frame.rows, window.devicePixelRatio || 1);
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
