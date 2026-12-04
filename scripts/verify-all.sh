#!/usr/bin/env bash
set -euo pipefail

scripts/verify-models.sh
roc fmt --check core platform app
roc check app/main.roc
roc check core/Layer2Tests.roc
roc check platform/glue_c_abi.roc
roc test core/Layer2Tests.roc
scripts/build-wasm.sh
node tests/layer1.test.mjs
node tests/layer2.test.mjs
node tests/conformance-vt.test.mjs
node tests/wave0-parser.test.mjs
node tests/wave0-terminal.test.mjs
node tests/wave0-allocator.test.mjs
node tests/wave0-paste.test.mjs
node tests/wave0-queries.test.mjs
node tests/wave1-parser.test.mjs
node tests/wave1-scrollback.test.mjs
node tests/wave1-kitty-keys.test.mjs
node tests/wave2-unicode-vt.test.mjs
node tests/wave2-osc.test.mjs
node tests/wave4-search.test.mjs
node tests/fuzz-wasm.test.mjs
node tests/layer3-viewport.test.mjs
node tests/layer4-input.test.mjs
node tests/pty-socket.test.mjs
node tests/wave0-web.test.mjs
node tests/wave1-modes.test.mjs
node tests/wave1-canvas-api.test.mjs
node tests/wave2-selection-element.test.mjs
node tests/wave2-box-cursor.test.mjs
node tests/wave2-web-integration.test.mjs
node tests/wave3-host-apis.test.mjs
node tests/wave4-touch-a11y.test.mjs
node tests/browser-layer1.mjs
node tests/browser-layer3.mjs
node tests/browser-layer4.mjs
node tests/browser-layer5-pty.mjs
