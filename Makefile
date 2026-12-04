PORT ?= 8080
HOST ?= 127.0.0.1

.DEFAULT_GOAL := help

.PHONY: help install doctor build models fmt fmt-check check test-roc test-wasm test-unit test-browser test-pack test verify pack demo clean

help:
	@printf 'Termigan targets:\n'
	@printf '  make install       Install missing Roc 0.1.0 and everystate tools and check system deps\n'
	@printf '  make doctor        Verify all required tools are installed without modifying the system\n'
	@printf '  make build         Compile platform/host.c and Roc core to dist/termigan.wasm\n'
	@printf '  make models        Model-check all six TLA+ gateway specs with everystate\n'
	@printf '  make fmt           Format Roc sources in core/, platform/, and app/\n'
	@printf '  make fmt-check     Check Roc source formatting\n'
	@printf '  make check         Type-check app/main.roc and core/Layer2Tests.roc with zero warnings\n'
	@printf '  make test-roc      Run Roc unit tests\n'
	@printf '  make test-wasm     Build WASM and run Node WASM memory and reflow tests\n'
	@printf '  make test-unit     Run Node unit tests for viewport and input state machines\n'
	@printf '  make test-browser  Build WASM and run headless Chromium verification suites\n'
	@printf '  make test-pack     Build npm tarball in a temp dir and verify packaged files and WASM\n'
	@printf '  make test          Run models, formatting check, Roc tests, Node tests, and browser tests\n'
	@printf '  make verify        Run scripts/verify-all.sh end to end\n'
	@printf '  make pack          Build dist/termigan.wasm and create the npm tarball locally\n'
	@printf '  make demo          Build WASM and start local PTY demo host on http://$(HOST):$(PORT)\n'
	@printf '  make clean         Remove generated dist/ and platform/targets/ artifacts\n'

install:
	@./scripts/install-deps.sh

doctor:
	@./scripts/install-deps.sh --check

build:
	@./scripts/build-wasm.sh

models:
	@./scripts/verify-models.sh

fmt:
	@roc fmt core platform app

fmt-check:
	@roc fmt --check core platform app

check:
	@roc check app/main.roc
	@roc check core/Layer2Tests.roc
	@roc check platform/glue_c_abi.roc

test-roc:
	@roc test core/Layer2Tests.roc

test-wasm: build
	@node tests/layer1.test.mjs
	@node tests/layer2.test.mjs
	@node tests/conformance-vt.test.mjs
	@node tests/wave0-parser.test.mjs
	@node tests/wave0-terminal.test.mjs
	@node tests/wave0-allocator.test.mjs
	@node tests/wave0-paste.test.mjs
	@node tests/wave0-queries.test.mjs
	@node tests/wave1-parser.test.mjs
	@node tests/wave1-scrollback.test.mjs
	@node tests/wave1-kitty-keys.test.mjs
	@node tests/wave2-unicode-vt.test.mjs
	@node tests/wave2-osc.test.mjs
	@node tests/wave4-search.test.mjs
	@node tests/fuzz-wasm.test.mjs

test-unit:
	@node tests/layer3-viewport.test.mjs
	@node tests/layer4-input.test.mjs
	@node tests/pty-socket.test.mjs
	@node tests/wave0-web.test.mjs
	@node tests/wave1-modes.test.mjs
	@node tests/wave1-canvas-api.test.mjs
	@node tests/wave2-selection-element.test.mjs
	@node tests/wave2-box-cursor.test.mjs
	@node tests/wave2-web-integration.test.mjs
	@node tests/wave3-host-apis.test.mjs
	@node tests/wave4-touch-a11y.test.mjs

test-browser: build
	@node tests/browser-layer1.mjs
	@node tests/browser-layer3.mjs
	@node tests/browser-layer4.mjs
	@node tests/browser-layer5-pty.mjs

test-pack:
	@node tests/pack.test.mjs

test: models fmt-check check test-roc test-wasm test-unit test-browser

verify:
	@./scripts/verify-all.sh

pack:
	@npm pack

demo: build
	@python3 host/pty-server.py --host $(HOST) --port $(PORT) --root .

clean:
	@rm -rf dist platform/targets
