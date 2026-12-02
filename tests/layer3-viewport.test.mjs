import assert from "node:assert/strict";
import { ViewportController } from "../web/viewport-controller.js";

const baseMetrics = {
    fontSize: 13,
    cellWidth: 8,
    cellHeight: 18,
    padX: 6,
    padY: 6,
    scrollbarWidth: 8,
};

function run() {
    const vc = new ViewportController({
        remoteCols: 180,
        remoteRows: 80,
        baseFontSize: 13,
        minFontSize: 6,
    });

    assert.equal(vc.sizeMode, "mirror");
    assert.equal(vc.expanded, false);
    assert.equal(vc.scrollOffset, 0);

    const proposed = vc.proposeFitSize(600, 400, baseMetrics);
    assert.equal(proposed.cols, Math.floor((600 - 20) / 8));
    assert.equal(proposed.rows, Math.floor((400 - 12) / 18));

    const mirrorSmall = vc.computeLayout(600, 400, baseMetrics);
    assert.equal(mirrorSmall.cols, 180);
    assert.equal(mirrorSmall.rows, 80);
    assert.equal(mirrorSmall.emitResize, false);
    assert.ok(mirrorSmall.renderedWidth <= 600.5, `renderedWidth ${mirrorSmall.renderedWidth} exceeded 600`);
    assert.ok(mirrorSmall.renderedHeight <= 400.5, `renderedHeight ${mirrorSmall.renderedHeight} exceeded 400`);

    vc.setExpanded(true);
    assert.equal(vc.expanded, true);
    const mirrorLarge = vc.computeLayout(1920, 1080, baseMetrics);
    assert.equal(mirrorLarge.cols, 180);
    assert.equal(mirrorLarge.rows, 80);
    assert.equal(mirrorLarge.emitResize, false);
    assert.ok(mirrorLarge.renderedWidth > mirrorSmall.renderedWidth, "expanded mirror should scale up");

    vc.setExpanded(false);
    vc.setSizeMode("fit");
    const fitLayout = vc.computeLayout(600, 400, baseMetrics);
    assert.equal(fitLayout.cols, proposed.cols);
    assert.equal(fitLayout.rows, proposed.rows);
    assert.equal(fitLayout.fontSize, 13);
    assert.equal(fitLayout.cssScale, 1);
    assert.equal(fitLayout.emitResize, true);

    const fitSame = vc.computeLayout(600, 400, baseMetrics);
    assert.equal(fitSame.emitResize, false);

    vc.onScrollbackUpdated(10, false);
    assert.equal(vc.scrollOffset, 0);

    const wUp = vc.handleWheel(-3, false);
    assert.equal(wUp.handledAsNormalScroll, true);
    assert.equal(vc.scrollOffset, 3);

    vc.onScrollbackUpdated(15, false);
    assert.equal(vc.scrollOffset, 8);

    const wAlt = vc.handleWheel(-4, true);
    assert.equal(wAlt.handledAsNormalScroll, false);
    assert.equal(wAlt.forwardWheelLines, -4);
    assert.equal(vc.scrollOffset, 8);

    vc.scrollToBottom();
    assert.equal(vc.scrollOffset, 0);

    vc.onScrollbackUpdated(25, false);
    assert.equal(vc.scrollOffset, 0);

    console.log("Layer 3 ViewportController unit tests passed.");
}

run();
