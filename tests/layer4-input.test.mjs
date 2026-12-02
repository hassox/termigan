import assert from "node:assert/strict";
import { InputController } from "../web/input-controller.js";

function keyEvent(overrides = {}) {
    return {
        key: "a",
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        metaKey: false,
        isComposing: false,
        keyCode: 0,
        ...overrides,
    };
}

function run() {
    const linux = new InputController({ isMac: false });
    assert.equal(linux.focusState, "unfocused");
    assert.equal(linux.routeKeyDown(keyEvent({ key: "c", ctrlKey: true }), { hasSelection: false }).action, "ignore");

    linux.onFocus();
    assert.equal(linux.focusState, "focused");

    assert.equal(linux.routeKeyDown(keyEvent({ key: "c", ctrlKey: true }), { hasSelection: false }).action, "encode_key");
    assert.equal(linux.routeKeyDown(keyEvent({ key: "c", ctrlKey: true }), { hasSelection: true }).action, "copy");
    assert.equal(linux.routeKeyDown(keyEvent({ key: "C", ctrlKey: true, shiftKey: true }), { hasSelection: false }).action, "copy");
    assert.equal(linux.routeKeyDown(keyEvent({ key: "V", ctrlKey: true, shiftKey: true }), { hasSelection: false }).action, "paste_clipboard");
    assert.equal(linux.routeKeyDown(keyEvent({ key: "Enter" }), { hasSelection: false }).action, "encode_key");
    assert.equal(linux.routeKeyDown(keyEvent({ key: " " }), { hasSelection: false }).action, "encode_key");
    assert.equal(linux.routeKeyDown(keyEvent({ key: "Tab" }), { hasSelection: false }).action, "encode_key");
    assert.equal(linux.routeKeyDown(keyEvent({ key: "a" }), { hasSelection: false }).action, "textarea");
    assert.equal(linux.routeKeyDown(keyEvent({ key: "Dead" }), { hasSelection: false }).action, "textarea");
    assert.equal(linux.routeKeyDown(keyEvent({ key: "b", altKey: true }), { hasSelection: false }).action, "encode_key");

    linux.setKeyInterceptor((ev) => (ev.ctrlKey && ev.key === "k" ? "host" : ev.key === "q" ? "host" : "terminal"));
    assert.equal(linux.routeKeyDown(keyEvent({ key: "k", ctrlKey: true }), { hasSelection: false }).action, "host");
    assert.equal(linux.routeKeyDown(keyEvent({ key: "q" }), { hasSelection: false }).action, "host");
    assert.equal(linux.shouldEmitTextareaInput(false), false, "host-claimed printable key must suppress textarea input");
    assert.equal(linux.shouldEmitTextareaInput(false), true, "suppression must clear after one input");
    assert.equal(linux.routeKeyDown(keyEvent({ key: "r", ctrlKey: true }), { hasSelection: false }).action, "encode_key");
    assert.equal(linux.routeKeyDown(keyEvent({ key: "\u20ac", ctrlKey: true, altKey: true }), { hasSelection: false }).action, "textarea");

    linux.onCompositionStart();
    assert.equal(linux.focusState, "composing");
    assert.equal(linux.routeKeyDown(keyEvent({ key: "Enter" }), { hasSelection: false }).action, "ignore");
    assert.equal(linux.shouldEmitTextareaInput(true), false);
    const compOut = linux.onCompositionEnd("\u65e5\u672c\u8a9e");
    assert.equal(linux.focusState, "focused");
    assert.equal(compOut, "\u65e5\u672c\u8a9e");
    assert.equal(linux.shouldEmitTextareaInput(false), true);

    linux.onBlur();
    assert.equal(linux.focusState, "unfocused");
    assert.equal(linux.routeKeyDown(keyEvent({ key: "Enter" }), { hasSelection: false }).action, "ignore");

    const mac = new InputController({ isMac: true });
    mac.onFocus();
    assert.equal(mac.routeKeyDown(keyEvent({ key: "c", ctrlKey: true }), { hasSelection: true }).action, "encode_key");
    assert.equal(mac.routeKeyDown(keyEvent({ key: "c", metaKey: true }), { hasSelection: true }).action, "copy");
    assert.equal(mac.routeKeyDown(keyEvent({ key: "v", metaKey: true }), { hasSelection: false }).action, "native_paste");
    assert.equal(mac.routeKeyDown(keyEvent({ key: "r", metaKey: true }), { hasSelection: false }).action, "ignore");

    console.log("Layer 4 InputController unit tests passed.");
}

run();
