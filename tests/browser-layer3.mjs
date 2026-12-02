import assert from "node:assert/strict";
import { startStaticServer, launchChromium } from "./browser-layer1.mjs";

const { server, baseUrl } = await startStaticServer(process.cwd());
const session = await launchChromium(`${baseUrl}/web/layer3-test.html`, { width: 1280, height: 860 });
const errors = [];
session.cdp.on("Runtime.exceptionThrown", (p) => errors.push(JSON.stringify(p)));

try {
    const ready = await session.cdp.eval(`
        (async () => {
            for (let i = 0; i < 100; i++) {
                if (window.__viewer) {
                    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                    return true;
                }
                await new Promise((r) => setTimeout(r, 40));
            }
            return false;
        })()
    `);
    assert.equal(ready, true);

    const inlineCheck = await session.cdp.eval(`
        (() => {
            const el = window.__viewer.element;
            const canvas = el.querySelector("canvas");
            const elRect = el.getBoundingClientRect();
            const cRect = canvas.getBoundingClientRect();
            return {
                state: window.__viewer.getState(),
                elW: elRect.width,
                elH: elRect.height,
                cW: cRect.width,
                cH: cRect.height,
                overflowX: el.scrollWidth > el.clientWidth,
                overflowY: el.scrollHeight > el.clientHeight,
                resizes: window.__resizes.slice(),
            };
        })()
    `);

    assert.equal(inlineCheck.state.cols, 180);
    assert.equal(inlineCheck.state.rows, 80);
    assert.equal(inlineCheck.state.sizeMode, "mirror");
    assert.ok(inlineCheck.state.scrollbackLen >= 80, `expected scrollback >= 80, got ${inlineCheck.state.scrollbackLen}`);
    assert.equal(inlineCheck.overflowX, false, "mirror mode must have zero horizontal outer scroll");
    assert.equal(inlineCheck.overflowY, false, "mirror mode must have zero vertical outer scroll");
    assert.ok(inlineCheck.cW <= inlineCheck.elW + 1, `canvas width ${inlineCheck.cW} > container ${inlineCheck.elW}`);
    assert.ok(inlineCheck.cH <= inlineCheck.elH + 1, `canvas height ${inlineCheck.cH} > container ${inlineCheck.elH}`);
    assert.equal(inlineCheck.resizes.length, 0, "mirror mode must never emit onResize");

    const scrollCheck = await session.cdp.eval(`
        (async () => {
            const el = window.__viewer.element;
            el.dispatchEvent(new WheelEvent("wheel", { deltaY: -140, bubbles: true, cancelable: true }));
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            const afterWheel = window.__viewer.getState();

            window.__viewer.write("EXTRA-1\\r\\nEXTRA-2\\r\\nEXTRA-3\\r\\n");
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            const afterAppend = window.__viewer.getState();

            window.__viewer.scrollToBottom();
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            const afterBottom = window.__viewer.getState();

            window.__viewer.write("PINNED-1\\r\\n");
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            const afterPinned = window.__viewer.getState();

            return { afterWheel, afterAppend, afterBottom, afterPinned };
        })()
    `);

    assert.ok(scrollCheck.afterWheel.scrollOffset > 0, "wheel up should enter scrollback");
    assert.equal(
        scrollCheck.afterAppend.scrollOffset,
        scrollCheck.afterWheel.scrollOffset + (scrollCheck.afterAppend.scrollbackLen - scrollCheck.afterWheel.scrollbackLen),
        "scrolled-up viewport must stay anchored when output arrives",
    );
    assert.equal(scrollCheck.afterBottom.scrollOffset, 0);
    assert.equal(scrollCheck.afterPinned.scrollOffset, 0);

    const expandCheck = await session.cdp.eval(`
        (async () => {
            const beforeSb = window.__viewer.getState().scrollbackLen;
            window.__viewer.setExpanded(true);
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            const expandedCanvas = window.__viewer.element.querySelector("canvas").getBoundingClientRect();
            const expandedState = window.__viewer.getState();
            const sameNodeExpanded = window.__viewer.element === window.__origEl;

            window.__viewer.setExpanded(false);
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            const collapsedCanvas = window.__viewer.element.querySelector("canvas").getBoundingClientRect();
            const collapsedState = window.__viewer.getState();
            const sameNodeCollapsed = window.__viewer.element === window.__origEl;

            return {
                beforeSb,
                expandedW: expandedCanvas.width,
                expandedH: expandedCanvas.height,
                expandedState,
                collapsedW: collapsedCanvas.width,
                collapsedH: collapsedCanvas.height,
                collapsedState,
                sameNodeExpanded,
                sameNodeCollapsed,
                expandedEvents: window.__expandedEvents.slice(),
                resizes: window.__resizes.slice(),
            };
        })()
    `);

    assert.equal(expandCheck.sameNodeExpanded, true);
    assert.equal(expandCheck.sameNodeCollapsed, true);
    assert.ok(expandCheck.expandedW > inlineCheck.cW * 1.5, `expected expanded width ${expandCheck.expandedW} > ${inlineCheck.cW * 1.5}`);
    assert.ok(expandCheck.collapsedW <= 522);
    assert.equal(expandCheck.expandedState.scrollbackLen, expandCheck.beforeSb);
    assert.equal(expandCheck.collapsedState.scrollbackLen, expandCheck.beforeSb);
    assert.deepEqual(expandCheck.expandedEvents, [true, false]);
    assert.equal(expandCheck.resizes.length, 0, "expanding in mirror mode must still emit 0 onResize");

    const fitAndAlt = await session.cdp.eval(`
        (async () => {
            const proposed = window.__viewer.proposeFitSize();
            const resizesBefore = window.__resizes.length;
            window.__viewer.setSizeMode("fit");
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            const fitState = window.__viewer.getState();
            const resizesAfter = window.__resizes.slice();

            window.__viewer.write("\\x1b[?1049hALT_VIEW");
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            const el = window.__viewer.element;
            el.dispatchEvent(new WheelEvent("wheel", { deltaY: -56, bubbles: true, cancelable: true }));
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            const altState = window.__viewer.getState();

            return {
                proposed,
                resizesBefore,
                fitState,
                resizesAfter,
                altState,
                inputs: window.__inputs.slice(),
            };
        })()
    `);

    assert.equal(fitAndAlt.resizesBefore, 0);
    assert.equal(fitAndAlt.fitState.cols, fitAndAlt.proposed.cols);
    assert.equal(fitAndAlt.fitState.rows, fitAndAlt.proposed.rows);
    assert.deepEqual(fitAndAlt.resizesAfter[0], [fitAndAlt.proposed.cols, fitAndAlt.proposed.rows]);
    assert.equal(fitAndAlt.altState.altScreen, true);
    assert.equal(fitAndAlt.altState.scrollOffset, 0);
    assert.ok(fitAndAlt.inputs.length > 0, "wheel on alt screen should emit input bytes");
    assert.equal(errors.length, 0, `page exceptions: ${errors.join("; ")}`);

    console.log("Layer 3 Chromium verification passed:", {
        inlineCanvas: `${Math.round(inlineCheck.cW)}x${Math.round(inlineCheck.cH)}`,
        expandedCanvas: `${Math.round(expandCheck.expandedW)}x${Math.round(expandCheck.expandedH)}`,
        fitGrid: `${fitAndAlt.fitState.cols}x${fitAndAlt.fitState.rows}`,
        altWheelBytes: fitAndAlt.inputs[0],
    });
} finally {
    await session.close();
    server.close();
}
