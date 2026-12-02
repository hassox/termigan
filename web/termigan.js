import { WasmTerminalEngine } from "./wasm-bridge.js";
import { CanvasRenderer, DEFAULT_THEME } from "./canvas-renderer.js";
import { ViewportController } from "./viewport-controller.js";

export async function createTermiganViewer(container, options = {}) {
    const wasmUrl = options.wasmUrl || "../dist/termigan.wasm";
    const initialCols = Math.max(1, (options.cols || 80) | 0);
    const initialRows = Math.max(2, (options.rows || 24) | 0);
    const scrollbackCap = options.scrollbackCap ?? 10000;
    const baseFontSize = options.fontSize || 13;
    const minFontSize = options.minFontSize || 6;

    const engine = await WasmTerminalEngine.create(wasmUrl, {
        cols: initialCols,
        rows: initialRows,
        scrollbackCap,
    });

    const viewport = new ViewportController({
        remoteCols: initialCols,
        remoteRows: initialRows,
        baseFontSize,
        minFontSize,
    });

    const root = document.createElement("div");
    root.className = "termigan-root";
    root.tabIndex = 0;
    root.style.position = "relative";
    root.style.overflow = "hidden";
    root.style.width = "100%";
    root.style.height = "100%";
    root.style.boxSizing = "border-box";
    root.style.outline = "none";
    root.style.background = (options.theme && options.theme.background) || DEFAULT_THEME.background;
    root.style.userSelect = "none";

    const canvas = document.createElement("canvas");
    canvas.style.display = "block";
    root.appendChild(canvas);
    container.appendChild(root);

    const renderer = new CanvasRenderer(canvas, {
        fontFamily: options.fontFamily,
        fontSize: baseFontSize,
        theme: options.theme,
    });

    const listeners = {
        input: new Set(),
        focus: new Set(),
        blur: new Set(),
        resize: new Set(),
        expanded: new Set(),
        title: new Set(),
    };

    let rafId = 0;
    let forceFull = true;
    let disposed = false;
    let focused = false;
    let lastTitleSeq = 0;
    let currentCols = initialCols;
    let currentRows = initialRows;
    let lastFrame = null;
    let draggingScrollbar = false;

    function emit(kind, ...args) {
        for (const fn of listeners[kind]) {
            fn(...args);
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
        return {
            width: Math.max(1, parentRect.width || 640),
            height: Math.max(1, parentRect.height || 360),
        };
    }

    function syncLayout() {
        if (disposed) {
            return;
        }
        const box = measureBox();
        const layout = viewport.computeLayout(box.width, box.height, renderer.baseMetrics);
        const fontChanged = renderer.setFontSize(layout.fontSize);
        const gridChanged = layout.cols !== currentCols || layout.rows !== currentRows;
        if (gridChanged) {
            currentCols = layout.cols;
            currentRows = layout.rows;
            engine.resize(currentCols, currentRows);
        }
        renderer.resizeCanvas(currentCols, currentRows, window.devicePixelRatio || 1);
        const actualW = renderer.metrics.padX * 2 + renderer.metrics.scrollbarWidth + currentCols * renderer.metrics.cellWidth;
        const actualH = renderer.metrics.padY * 2 + currentRows * renderer.metrics.cellHeight;
        const cssScale = viewport.sizeMode === "mirror"
            ? Math.min(1, box.width / Math.max(1, actualW), box.height / Math.max(1, actualH))
            : 1;
        renderer.setCssScale(cssScale);
        if (layout.emitResize) {
            emit("resize", currentCols, currentRows);
        }
        if (fontChanged || gridChanged) {
            scheduleRender(true);
        } else {
            scheduleRender(false);
        }
    }

    function flushRender() {
        rafId = 0;
        if (disposed) {
            return;
        }
        const prevScrollbackLen = viewport.scrollbackLen;
        const probeFrame = engine.render(viewport.scrollOffset, forceFull);
        if (!probeFrame) {
            return;
        }
        viewport.onScrollbackUpdated(probeFrame.scrollbackLen, probeFrame.altScreen);
        let frame = probeFrame;
        if (!probeFrame.altScreen && probeFrame.scrollbackLen !== prevScrollbackLen && viewport.scrollOffset !== probeFrame.scrollOffset) {
            frame = engine.render(viewport.scrollOffset, true) || probeFrame;
        }
        lastFrame = frame;
        renderer.renderFrame(frame, forceFull || frame.scrollOffset > 0);
        forceFull = false;
        if (frame.titleSeq !== lastTitleSeq) {
            lastTitleSeq = frame.titleSeq;
            emit("title", engine.getTitle());
        }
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

    function onFocusIn() {
        if (focused) {
            return;
        }
        focused = true;
        renderer.setFocused(true);
        renderer.repaintCached();
        emit("focus");
    }

    function onFocusOut() {
        if (!focused) {
            return;
        }
        focused = false;
        renderer.setFocused(false);
        renderer.repaintCached();
        emit("blur");
    }

    function onKeyDown(event) {
        if (!focused || disposed || event.isComposing) {
            return;
        }
        if (event.key === "Shift" || event.key === "Control" || event.key === "Alt" || event.key === "Meta") {
            return;
        }
        const bytes = engine.encodeKey({
            key: event.key,
            ctrl: event.ctrlKey,
            alt: event.altKey,
            shift: event.shiftKey,
            meta: event.metaKey,
        });
        if (bytes.byteLength > 0) {
            event.preventDefault();
            emit("input", bytes);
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
        const outcome = viewport.handleWheel(rawLines, altScreen);
        if (outcome.handledAsNormalScroll) {
            if (outcome.changed) {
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

    function onMouseDown(event) {
        if (disposed) {
            return;
        }
        root.focus();
        if (renderer.isInScrollbar(event.clientX, event.clientY)) {
            draggingScrollbar = true;
            const offset = renderer.clientYToScrollOffset(event.clientY);
            if (viewport.setScrollOffset(offset)) {
                scheduleRender(true);
            }
            event.preventDefault();
        }
    }

    function onWindowMouseMove(event) {
        if (!draggingScrollbar || disposed) {
            return;
        }
        const offset = renderer.clientYToScrollOffset(event.clientY);
        if (viewport.setScrollOffset(offset)) {
            scheduleRender(true);
        }
    }

    function onWindowMouseUp() {
        draggingScrollbar = false;
    }

    function applyExpandedStyle(expanded) {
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
    }

    const resizeObserver = new ResizeObserver(() => syncLayout());
    resizeObserver.observe(root);

    function onWindowResize() {
        if (viewport.expanded) {
            syncLayout();
        }
    }

    root.addEventListener("focus", onFocusIn);
    root.addEventListener("blur", onFocusOut);
    root.addEventListener("keydown", onKeyDown);
    root.addEventListener("wheel", onWheel, { passive: false });
    root.addEventListener("mousedown", onMouseDown);
    window.addEventListener("mousemove", onWindowMouseMove);
    window.addEventListener("mouseup", onWindowMouseUp);
    window.addEventListener("resize", onWindowResize);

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
            scheduleRender(false);
        },
        reset() {
            if (disposed) {
                return;
            }
            engine.reset();
            viewport.onScrollbackUpdated(0, false);
            viewport.scrollToBottom();
            scheduleRender(true);
        },
        scrollToBottom() {
            if (disposed) {
                return;
            }
            if (viewport.scrollToBottom()) {
                scheduleRender(true);
            }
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
        proposeFitSize() {
            const box = measureBox();
            return viewport.proposeFitSize(box.width, box.height, renderer.baseMetrics);
        },
        focus() {
            root.focus();
        },
        blur() {
            root.blur();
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
            resizeObserver.disconnect();
            root.removeEventListener("focus", onFocusIn);
            root.removeEventListener("blur", onFocusOut);
            root.removeEventListener("keydown", onKeyDown);
            root.removeEventListener("wheel", onWheel);
            root.removeEventListener("mousedown", onMouseDown);
            window.removeEventListener("mousemove", onWindowMouseMove);
            window.removeEventListener("mouseup", onWindowMouseUp);
            window.removeEventListener("resize", onWindowResize);
            engine.dispose();
            root.remove();
        },
    };
}
