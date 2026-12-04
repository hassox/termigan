export const MAX_COLS = 1024;
export const MAX_ROWS = 512;
export const MIN_FONT_SIZE = 4;

export function normalizeFontSize(value) {
    if (value === null || value === "" || typeof value === "boolean") {
        return null;
    }
    const num = Number(value);
    if (!Number.isFinite(num) || num <= 0) {
        return null;
    }
    return Math.max(MIN_FONT_SIZE, num);
}

export function clampDimension(value, min, max, fallback) {
    if (value === null || value === "" || typeof value === "boolean") {
        return fallback;
    }
    const num = Number(value);
    if (!Number.isFinite(num)) {
        return fallback;
    }
    return Math.max(min, Math.min(max, Math.trunc(num)));
}

export class ViewportController {
    constructor({
        remoteCols = 80,
        remoteRows = 24,
        baseFontSize = 13,
        minFontSize = 6,
    } = {}) {
        this._sizeMode = "mirror";
        this._expanded = false;
        this._remoteCols = clampDimension(remoteCols, 1, MAX_COLS, 80);
        this._remoteRows = clampDimension(remoteRows, 2, MAX_ROWS, 24);
        this._baseFontSize = normalizeFontSize(baseFontSize) ?? 13;
        this._minFontSize = normalizeFontSize(minFontSize) ?? 6;
        this._scrollbackLen = 0;
        this._scrollOffset = 0;
        this._lastEmittedFitCols = 0;
        this._lastEmittedFitRows = 0;
    }

    get sizeMode() {
        return this._sizeMode;
    }

    get expanded() {
        return this._expanded;
    }

    get remoteCols() {
        return this._remoteCols;
    }

    get remoteRows() {
        return this._remoteRows;
    }

    get baseFontSize() {
        return this._baseFontSize;
    }

    get minFontSize() {
        return this._minFontSize;
    }

    get scrollbackLen() {
        return this._scrollbackLen;
    }

    get scrollOffset() {
        return this._scrollOffset;
    }

    setRemoteSize(cols, rows) {
        const nextCols = clampDimension(cols, 1, MAX_COLS, this._remoteCols);
        const nextRows = clampDimension(rows, 2, MAX_ROWS, this._remoteRows);
        const changed = nextCols !== this._remoteCols || nextRows !== this._remoteRows;
        this._remoteCols = nextCols;
        this._remoteRows = nextRows;
        return changed;
    }

    setBaseFontSize(px) {
        const next = normalizeFontSize(px);
        if (next === null || next === this._baseFontSize) {
            return false;
        }
        this._baseFontSize = next;
        return true;
    }

    setMinFontSize(px) {
        const next = normalizeFontSize(px);
        if (next === null || next === this._minFontSize) {
            return false;
        }
        this._minFontSize = next;
        return true;
    }

    setSizeMode(mode) {
        if (mode !== "mirror" && mode !== "fit") {
            throw new Error(`Invalid size mode: ${mode}`);
        }
        const changed = this._sizeMode !== mode;
        this._sizeMode = mode;
        if (mode === "mirror") {
            this._lastEmittedFitCols = 0;
            this._lastEmittedFitRows = 0;
        }
        return changed;
    }

    setExpanded(expanded) {
        const next = Boolean(expanded);
        const changed = this._expanded !== next;
        this._expanded = next;
        return changed;
    }

    proposeFitSize(containerW, containerH, baseMetrics) {
        const padW = baseMetrics.padX * 2 + baseMetrics.scrollbarWidth;
        const padH = baseMetrics.padY * 2;
        const availW = Math.max(baseMetrics.cellWidth, containerW - padW);
        const availH = Math.max(baseMetrics.cellHeight * 2, containerH - padH);
        const cols = clampDimension(Math.floor(availW / baseMetrics.cellWidth), 1, MAX_COLS, 1);
        const rows = clampDimension(Math.floor(availH / baseMetrics.cellHeight), 2, MAX_ROWS, 2);
        return { cols, rows };
    }

    computeLayout(containerW, containerH, baseMetrics) {
        const safeW = Math.max(1, containerW);
        const safeH = Math.max(1, containerH);
        const padW = baseMetrics.padX * 2 + baseMetrics.scrollbarWidth;
        const padH = baseMetrics.padY * 2;

        if (this._sizeMode === "fit") {
            const fit = this.proposeFitSize(safeW, safeH, baseMetrics);
            const emitResize =
                fit.cols !== this._lastEmittedFitCols ||
                fit.rows !== this._lastEmittedFitRows;
            if (emitResize) {
                this._lastEmittedFitCols = fit.cols;
                this._lastEmittedFitRows = fit.rows;
            }
            const renderedWidth = fit.cols * baseMetrics.cellWidth + padW;
            const renderedHeight = fit.rows * baseMetrics.cellHeight + padH;
            return {
                cols: fit.cols,
                rows: fit.rows,
                fontSize: this._baseFontSize,
                cssScale: 1,
                renderedWidth,
                renderedHeight,
                emitResize,
            };
        }

        const cols = this._remoteCols;
        const rows = this._remoteRows;
        const baseGridW = cols * baseMetrics.cellWidth + padW;
        const baseGridH = rows * baseMetrics.cellHeight + padH;

        const scaleW = safeW / baseGridW;
        const scaleH = safeH / baseGridH;
        const targetScale = Math.min(1, scaleW, scaleH);

        const desiredFont = this._baseFontSize * targetScale;
        const effectiveMinFont = Math.min(this._minFontSize, this._baseFontSize);
        const fontSize = Math.max(effectiveMinFont, Math.min(this._baseFontSize, desiredFont));
        const fontRatio = fontSize / this._baseFontSize;
        const nativeW = cols * (baseMetrics.cellWidth * fontRatio) + padW;
        const nativeH = rows * (baseMetrics.cellHeight * fontRatio) + padH;
        const cssScale = Math.min(1, safeW / nativeW, safeH / nativeH);

        return {
            cols,
            rows,
            fontSize,
            cssScale,
            renderedWidth: nativeW * cssScale,
            renderedHeight: nativeH * cssScale,
            emitResize: false,
        };
    }

    onScrollbackUpdated(nextLen, altScreen) {
        const clampedLen = Number.isFinite(nextLen) ? Math.max(0, Math.trunc(nextLen)) : 0;
        if (altScreen) {
            this._scrollbackLen = clampedLen;
            if (this._scrollOffset > clampedLen) {
                this._scrollOffset = clampedLen;
            }
            return;
        }
        const delta = clampedLen - this._scrollbackLen;
        this._scrollbackLen = clampedLen;
        if (this._scrollOffset === 0) {
            return;
        }
        if (delta > 0) {
            this._scrollOffset = Math.min(clampedLen, this._scrollOffset + delta);
        } else {
            this._scrollOffset = Math.min(clampedLen, this._scrollOffset);
        }
    }

    handleWheel(deltaLines, altScreen, mouseActive = false, shiftKey = false) {
        const forward = Boolean(altScreen) || (Boolean(mouseActive) && !Boolean(shiftKey));
        if (deltaLines === 0) {
            return { handledAsNormalScroll: !forward, changed: false, forwardWheelLines: 0 };
        }
        if (forward) {
            return { handledAsNormalScroll: false, changed: false, forwardWheelLines: deltaLines };
        }
        const prev = this._scrollOffset;
        const next = Math.max(0, Math.min(this._scrollbackLen, prev - deltaLines));
        this._scrollOffset = next;
        return { handledAsNormalScroll: true, changed: next !== prev, forwardWheelLines: 0 };
    }

    setScrollOffset(offset) {
        const next = clampDimension(offset, 0, this._scrollbackLen, this._scrollOffset);
        const changed = next !== this._scrollOffset;
        this._scrollOffset = next;
        return changed;
    }

    scrollLines(delta) {
        if (delta === null || delta === "" || typeof delta === "boolean") {
            return false;
        }
        const num = Number(delta);
        if (!Number.isFinite(num)) {
            return false;
        }
        const lines = Math.trunc(num);
        if (lines === 0) {
            return false;
        }
        return this.setScrollOffset(this._scrollOffset - lines);
    }

    scrollPages(delta, pageRows) {
        if (delta === null || delta === "" || typeof delta === "boolean") {
            return false;
        }
        const num = Number(delta);
        if (!Number.isFinite(num)) {
            return false;
        }
        const pages = Math.trunc(num);
        if (pages === 0) {
            return false;
        }
        const rows = Number.isFinite(pageRows) ? Math.max(1, Math.trunc(pageRows)) : 1;
        return this.scrollLines(pages * rows);
    }

    scrollToTop() {
        return this.setScrollOffset(this._scrollbackLen);
    }

    scrollToOffset(offset) {
        return this.setScrollOffset(offset);
    }

    scrollToBottom() {
        const changed = this._scrollOffset !== 0;
        this._scrollOffset = 0;
        return changed;
    }
}
