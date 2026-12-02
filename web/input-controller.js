const MODIFIER_KEYS = new Set([
    "Shift",
    "Control",
    "Alt",
    "Meta",
    "CapsLock",
    "NumLock",
    "ScrollLock",
    "AltGraph",
]);

const SPECIAL_VT_KEYS = new Set([
    "Enter",
    "Tab",
    "Escape",
    "Backspace",
    " ",
    "ArrowUp",
    "ArrowDown",
    "ArrowLeft",
    "ArrowRight",
    "Home",
    "End",
    "Insert",
    "Delete",
    "PageUp",
    "PageDown",
    "F1",
    "F2",
    "F3",
    "F4",
    "F5",
    "F6",
    "F7",
    "F8",
    "F9",
    "F10",
    "F11",
    "F12",
]);

export class InputController {
    constructor({ isMac = false } = {}) {
        this._isMac = Boolean(isMac);
        this._focusState = "unfocused";
        this._interceptor = null;
        this._suppressNextInput = false;
    }

    get focusState() {
        return this._focusState;
    }

    get focused() {
        return this._focusState !== "unfocused";
    }

    setKeyInterceptor(fn) {
        this._interceptor = typeof fn === "function" ? fn : null;
    }

    onFocus() {
        if (this._focusState === "unfocused") {
            this._focusState = "focused";
            this._suppressNextInput = false;
            return true;
        }
        return false;
    }

    onBlur() {
        if (this._focusState !== "unfocused") {
            this._focusState = "unfocused";
            this._suppressNextInput = false;
            return true;
        }
        return false;
    }

    onCompositionStart() {
        if (this._focusState === "focused") {
            this._focusState = "composing";
            this._suppressNextInput = false;
        }
    }

    onCompositionEnd(data) {
        if (this._focusState === "composing") {
            this._focusState = "focused";
        }
        this._suppressNextInput = false;
        return typeof data === "string" ? data : "";
    }

    shouldEmitTextareaInput(eventIsComposing) {
        if (this._suppressNextInput) {
            this._suppressNextInput = false;
            return false;
        }
        if (this._focusState !== "focused") {
            return false;
        }
        if (eventIsComposing) {
            return false;
        }
        return true;
    }

    routeKeyDown(event, { hasSelection = false } = {}) {
        this._suppressNextInput = false;
        if (this._focusState === "unfocused") {
            return { action: "ignore" };
        }
        if (
            this._focusState === "composing" ||
            event.isComposing ||
            event.key === "Process" ||
            event.keyCode === 229
        ) {
            return { action: "ignore" };
        }
        if (this._interceptor && this._interceptor(event) === "host") {
            this._suppressNextInput = true;
            return { action: "host" };
        }
        if (MODIFIER_KEYS.has(event.key)) {
            return { action: "ignore" };
        }

        const isAltGraph = typeof event.getModifierState === "function" && event.getModifierState("AltGraph");
        if (isAltGraph || (!this._isMac && event.ctrlKey && event.altKey && typeof event.key === "string" && event.key.length === 1 && event.key.charCodeAt(0) >= 128)) {
            return { action: "textarea" };
        }

        const lower = typeof event.key === "string" ? event.key.toLowerCase() : "";

        if (this._isMac) {
            if (event.metaKey && !event.ctrlKey && !event.altKey) {
                if (lower === "c") {
                    return { action: "copy" };
                }
                if (lower === "v") {
                    return { action: "native_paste" };
                }
                return { action: "ignore" };
            }
        } else {
            if (event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey) {
                if (lower === "c") {
                    return { action: "copy" };
                }
                if (lower === "v") {
                    return { action: "paste_clipboard" };
                }
            }
            if (event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey && lower === "c" && hasSelection) {
                return { action: "copy" };
            }
            if (event.metaKey && !event.ctrlKey && !event.altKey) {
                return { action: "ignore" };
            }
        }

        if (event.key === "Dead") {
            return { action: "textarea" };
        }
        if (event.ctrlKey || event.altKey || SPECIAL_VT_KEYS.has(event.key)) {
            return {
                action: "encode_key",
                keySpec: {
                    key: event.key,
                    ctrl: Boolean(event.ctrlKey),
                    alt: Boolean(event.altKey),
                    shift: Boolean(event.shiftKey),
                    meta: Boolean(event.metaKey),
                },
            };
        }
        return { action: "textarea" };
    }
}
