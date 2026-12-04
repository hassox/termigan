import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";

const WASM_MAGIC = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);

function parseArgs(argv) {
    let esbuildBin = process.env.ESBUILD || null;
    let tarballPath = null;
    let requireEsbuild = process.env.CI === "true";

    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg.startsWith("--esbuild=")) {
            esbuildBin = arg.slice("--esbuild=".length);
        } else if (arg === "--esbuild" && i + 1 < argv.length) {
            esbuildBin = argv[++i];
        } else if (arg.startsWith("--tarball=")) {
            tarballPath = arg.slice("--tarball=".length);
        } else if (arg === "--tarball" && i + 1 < argv.length) {
            tarballPath = argv[++i];
        } else if (arg === "--require") {
            requireEsbuild = true;
        } else {
            throw new Error(`Unknown argument: ${arg}`);
        }
    }

    return { esbuildBin, tarballPath, requireEsbuild };
}

function resolveEsbuild(explicitBin) {
    const candidate = explicitBin || "esbuild";
    try {
        const version = execFileSync(candidate, ["--version"], {
            encoding: "utf8",
            stdio: ["ignore", "pipe", "pipe"],
        }).trim();
        return { bin: candidate, version };
    } catch {
        return null;
    }
}

function assertWasmMagic(bytes, label) {
    assert.ok(bytes.byteLength >= WASM_MAGIC.byteLength, `${label}: too small (${bytes.byteLength} bytes)`);
    for (let i = 0; i < WASM_MAGIC.byteLength; i++) {
        assert.equal(bytes[i], WASM_MAGIC[i], `${label}: invalid WASM header byte at index ${i}`);
    }
}

function extractImportMetaUrlSpecifiers(source) {
    const pattern = /new\s+URL\(\s*(["'])([^"']+\.wasm)\1\s*,\s*import\.meta\.url\s*\)/g;
    const matches = [];
    for (const match of source.matchAll(pattern)) {
        matches.push(match[2]);
    }
    return matches;
}

async function run() {
    const { esbuildBin, tarballPath, requireEsbuild } = parseArgs(process.argv.slice(2));
    const esbuild = resolveEsbuild(esbuildBin);

    if (!esbuild) {
        const detail = esbuildBin ? `at "${esbuildBin}"` : "on PATH";
        if (requireEsbuild) {
            throw new Error(`esbuild not found ${detail}`);
        }
        console.log(`Skipping bundler smoke test: esbuild not found ${detail}`);
        return;
    }

    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "termigan-bundler-"));
    try {
        let tgzPath = tarballPath ? path.resolve(tarballPath) : null;
        if (!tgzPath) {
            const packOutput = execFileSync("npm", ["pack", "--json", "--pack-destination", tmpRoot], {
                encoding: "utf8",
            });
            const [packMeta] = JSON.parse(packOutput);
            tgzPath = path.join(tmpRoot, packMeta.filename);
        }

        const consumerDir = path.join(tmpRoot, "consumer");
        const termiganDir = path.join(consumerDir, "node_modules", "termigan");
        fs.mkdirSync(termiganDir, { recursive: true });
        execFileSync("tar", ["-xzf", tgzPath, "--strip-components=1", "-C", termiganDir]);

        fs.writeFileSync(
            path.join(consumerDir, "package.json"),
            JSON.stringify({ name: "termigan-bundler-consumer", private: true, type: "module" }),
        );

        const defaultEntry = path.join(consumerDir, "entry-default.mjs");
        fs.writeFileSync(
            defaultEntry,
            [
                'import { createTermiganViewer, attachPtySocket, TermiganViewerElement } from "termigan";',
                "export { createTermiganViewer, attachPtySocket, TermiganViewerElement };",
                "",
            ].join("\n"),
        );

        const assetEntry = path.join(consumerDir, "entry-asset.mjs");
        fs.writeFileSync(
            assetEntry,
            [
                'import { createTermiganViewer, attachPtySocket, TermiganViewerElement } from "termigan";',
                'import wasmAssetUrl from "termigan/wasm";',
                "export { createTermiganViewer, attachPtySocket, TermiganViewerElement, wasmAssetUrl };",
                "",
            ].join("\n"),
        );

        const packagedWasmPath = path.join(termiganDir, "dist", "termigan.wasm");
        const packagedWasmBytes = fs.readFileSync(packagedWasmPath);
        assertWasmMagic(packagedWasmBytes, "packaged dist/termigan.wasm");

        const defaultOutDir = path.join(tmpRoot, "out-default", "web");
        const defaultBundlePath = path.join(defaultOutDir, "bundle.mjs");
        const defaultMetaPath = path.join(tmpRoot, "meta-default.json");
        execFileSync(
            esbuild.bin,
            [
                defaultEntry,
                "--bundle",
                "--format=esm",
                "--platform=browser",
                "--loader:.wasm=file",
                `--outfile=${defaultBundlePath}`,
                `--metafile=${defaultMetaPath}`,
            ],
            { cwd: consumerDir, stdio: "pipe" },
        );

        const metaDefault = JSON.parse(fs.readFileSync(defaultMetaPath, "utf8"));
        const inputKeys = Object.keys(metaDefault.inputs);
        assert.ok(
            inputKeys.some((k) => k.endsWith("node_modules/termigan/web/termigan.js")),
            `expected bundled input termigan/web/termigan.js, got: ${inputKeys.join(", ")}`,
        );

        const defaultBundleSource = fs.readFileSync(defaultBundlePath, "utf8");
        const wasmSpecifiers = extractImportMetaUrlSpecifiers(defaultBundleSource);
        assert.ok(
            wasmSpecifiers.length >= 1,
            "expected new URL(\"...wasm\", import.meta.url) reference in bundled output",
        );

        const specifier = wasmSpecifiers[0];
        const directFromBundleUrl = new URL(specifier, pathToFileURL(defaultBundlePath));
        let defaultResolutionMode = "rewritten-asset";
        if (fs.existsSync(directFromBundleUrl)) {
            const bundledWasm = fs.readFileSync(directFromBundleUrl);
            assertWasmMagic(bundledWasm, "rewritten bundle wasm");
            assert.ok(bundledWasm.equals(packagedWasmBytes), "rewritten wasm bytes differ from dist/termigan.wasm");
        } else {
            defaultResolutionMode = "preserved-relative-url";
            assert.equal(specifier, "../dist/termigan.wasm");
            const sourceEntryUrl = pathToFileURL(path.join(termiganDir, "web", "termigan.js"));
            const resolvedSourceWasm = new URL(specifier, sourceEntryUrl);
            assert.equal(path.resolve(resolvedSourceWasm.pathname), path.resolve(packagedWasmPath));
            const outDistDir = path.join(tmpRoot, "out-default", "dist");
            fs.mkdirSync(outDistDir, { recursive: true });
            fs.copyFileSync(packagedWasmPath, path.join(outDistDir, "termigan.wasm"));
            const resolvedOutputWasm = fs.readFileSync(directFromBundleUrl);
            assert.ok(resolvedOutputWasm.equals(packagedWasmBytes), "resolved relative wasm bytes mismatch");
        }

        assert.equal(typeof globalThis.HTMLElement, "undefined");
        const bundledDefaultMod = await import(pathToFileURL(defaultBundlePath).href);
        assert.equal(typeof bundledDefaultMod.createTermiganViewer, "function");
        assert.equal(typeof bundledDefaultMod.attachPtySocket, "function");
        assert.equal(typeof bundledDefaultMod.TermiganViewerElement, "function");

        const assetOutDir = path.join(tmpRoot, "out-asset");
        execFileSync(
            esbuild.bin,
            [
                assetEntry,
                "--bundle",
                "--format=esm",
                "--platform=browser",
                "--loader:.wasm=file",
                `--outdir=${assetOutDir}`,
                "--entry-names=bundle",
                "--out-extension:.js=.mjs",
                "--asset-names=[name]-[hash]",
            ],
            { cwd: consumerDir, stdio: "pipe" },
        );

        const emittedWasmFiles = fs.readdirSync(assetOutDir).filter((name) => name.endsWith(".wasm"));
        assert.equal(emittedWasmFiles.length, 1, `expected 1 emitted .wasm asset, got: ${emittedWasmFiles.join(", ")}`);
        const emittedWasmPath = path.join(assetOutDir, emittedWasmFiles[0]);
        const emittedWasmBytes = fs.readFileSync(emittedWasmPath);
        assertWasmMagic(emittedWasmBytes, emittedWasmFiles[0]);
        assert.ok(emittedWasmBytes.equals(packagedWasmBytes), "emitted subpath wasm differs from dist/termigan.wasm");

        const assetBundlePath = path.join(assetOutDir, "bundle.mjs");
        const bundledAssetMod = await import(pathToFileURL(assetBundlePath).href);
        assert.equal(typeof bundledAssetMod.createTermiganViewer, "function");
        assert.equal(typeof bundledAssetMod.attachPtySocket, "function");
        assert.equal(typeof bundledAssetMod.TermiganViewerElement, "function");
        assert.equal(typeof bundledAssetMod.wasmAssetUrl, "string");
        const resolvedSubpathWasm = new URL(bundledAssetMod.wasmAssetUrl, pathToFileURL(assetBundlePath));
        assert.equal(path.resolve(resolvedSubpathWasm.pathname), path.resolve(emittedWasmPath));

        const compiled = await WebAssembly.compile(emittedWasmBytes);
        assert.equal(WebAssembly.Module.imports(compiled).length, 0);

        console.log("esbuild bundler smoke test passed:", {
            esbuildVersion: esbuild.version,
            defaultWasmSpecifier: specifier,
            defaultResolutionMode,
            emittedWasmAsset: emittedWasmFiles[0],
            wasmSizeBytes: packagedWasmBytes.byteLength,
        });
    } finally {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
