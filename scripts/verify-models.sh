#!/usr/bin/env bash
set -euo pipefail

MODELS_DIR=".agents/brain/models"
for spec in VtParser TerminalScreen WasmMemoryBridge ViewportDisplay InputRouting PtySocketBridge; do
    everystate "${MODELS_DIR}/${spec}.tla" -config "${MODELS_DIR}/${spec}.cfg"
done
