import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "termigan-pack-"));

try {
    const packOutput = execFileSync("npm", ["pack", "--json", "--pack-destination", tmpRoot], {
        encoding: "utf8",
    });
    const [packMeta] = JSON.parse(packOutput);
    const filePaths = new Set(packMeta.files.map((f) => f.path));

    const expected = [
        "package.json",
        "dist/termigan.wasm",
        "web/termigan.js",
        "web/wasm-bridge.js",
        "web/canvas-renderer.js",
        "web/viewport-controller.js",
        "web/input-controller.js",
        "web/pty-socket.js",
        "types/index.d.ts",
        "assets/logo.svg",
        "README.md",
        "LICENSE",
        "docs/api.md",
        "docs/architecture.md",
    ];
    for (const rel of expected) {
        assert.ok(filePaths.has(rel), `missing packaged file: ${rel}`);
    }

    const forbiddenPrefixes = [
        "host/",
        "tests/",
        ".agents/",
        "core/",
        "platform/",
        "models/",
        "docs/requirements/",
        "docs/decisions/",
        "docs/verification/",
    ];
    for (const rel of filePaths) {
        assert.ok(!rel.endsWith(".html"), `unexpected HTML demo file in npm package: ${rel}`);
        for (const prefix of forbiddenPrefixes) {
            assert.ok(!rel.startsWith(prefix), `unexpected source file in npm package: ${rel}`);
        }
    }

    const tgzPath = path.join(tmpRoot, packMeta.filename);
    const extractDir = path.join(tmpRoot, "unpacked");
    fs.mkdirSync(extractDir);
    execFileSync("tar", ["-xzf", tgzPath, "-C", extractDir]);

    const pkgDir = path.join(extractDir, "package");
    assert.equal(typeof globalThis.HTMLElement, "undefined");
    const termiganMod = await import(`file://${path.join(pkgDir, "web/termigan.js")}`);
    assert.equal(typeof termiganMod.createTermiganViewer, "function");
    assert.equal(typeof termiganMod.attachPtySocket, "function");
    assert.equal(typeof termiganMod.TermiganViewerElement, "function");
    const bridgeMod = await import(`file://${path.join(pkgDir, "web/wasm-bridge.js")}`);
    const ptySocketMod = await import(`file://${path.join(pkgDir, "web/pty-socket.js")}`);
    assert.equal(typeof ptySocketMod.attachPtySocket, "function");
    const resolvedWasmUrl = new URL("../dist/termigan.wasm", `file://${path.join(pkgDir, "web/termigan.js")}`);
    const wasmBytes = fs.readFileSync(resolvedWasmUrl);
    const engine = await bridgeMod.WasmTerminalEngine.create(wasmBytes, { cols: 20, rows: 4, scrollbackCap: 10 });
    engine.write("npm-pack-ok");
    const frame = engine.render(0, true);
    const text = engine.getText(0, 0, 0, 10);
    engine.dispose();

    assert.equal(frame.cols, 20);
    assert.equal(text, "npm-pack-ok");
    assert.equal(engine.liveBytes(), 0);

    console.log("npm pack bundle verification passed:", {
        tarball: packMeta.filename,
        packedSizeBytes: packMeta.size,
        unpackedSizeBytes: packMeta.unpackedSize,
        fileCount: packMeta.entryCount,
    });
} finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
}
