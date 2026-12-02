import { WasmTerminalEngine } from "./wasm-bridge.js";
import { CanvasRenderer, DEFAULT_THEME } from "./canvas-renderer.js";

export async function createTermiganViewer(container, options = {}) {
    const wasmUrl = options.wasmUrl || "../dist/termigan.wasm";
    const cols = options.cols || 80;
    const rows = options.rows || 24;
    const scrollbackCap = options.scrollbackCap ?? 10000;
    const baseFontSize = options.fontSize || 13;

    const engine = await WasmTerminalEngine.create(wasmUrl, { cols, rows, scrollbackCap });

    const root = document.createElement("div");
    root.className = "termigan-root";
    root.tabIndex = 0;
    root.style.position = "relative";
    root.style.overflow = "hidden";
    root.style.width = "100%";
    root.style.height = "100%";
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

    function emit(kind, ...args) {
        for (const fn of listeners[kind]) {
            fn(...args);
        }
    }

    function flushRender() {
        rafId = 0;
        if (disposed) {
            return;
        }
        const frame = engine.render(0, forceFull);
        if (!frame) {
            return;
        }
        renderer.renderFrame(frame, forceFull);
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

    root.addEventListener("focus", onFocusIn);
    root.addEventListener("blur", onFocusOut);
    root.addEventListener("keydown", onKeyDown);
    root.addEventListener("mousedown", () => root.focus());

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
            scheduleRender(true);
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
        dispose() {
            if (disposed) {
                return;
            }
            disposed = true;
            if (rafId !== 0) {
                cancelAnimationFrame(rafId);
                rafId = 0;
            }
            root.removeEventListener("focus", onFocusIn);
            root.removeEventListener("blur", onFocusOut);
            root.removeEventListener("keydown", onKeyDown);
            engine.dispose();
            root.remove();
        },
    };
}
