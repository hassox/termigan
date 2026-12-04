#!/usr/bin/env bash
set -euo pipefail

mkdir -p platform/targets/wasm32 dist
roc glue platform/glue_c_abi.roc platform/targets/wasm32 platform/main.roc
clang --target=wasm32 -Os -fno-builtin -c platform/host.c -o platform/targets/wasm32/host.o
roc build --target=wasm32 --opt=size --specialize=yes --wasm-stack-size=262144 app/main.roc --output=dist/termigan.wasm
