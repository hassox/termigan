import assert from "node:assert/strict";
import fs from "node:fs";
import { WasmTerminalEngine, loadTermiganModule, readCell } from "../web/wasm-bridge.js";

const wasmUrl = new URL("../dist/termigan.wasm", import.meta.url);
const wasmBytes = fs.readFileSync(wasmUrl);
const textDecoder = new TextDecoder();

function rowText(row) {
    let out = "";
    for (let i = 0; i < row.cols; i++) {
        const cell = readCell(row, i);
        if (cell.width > 0) {
            out += String.fromCodePoint(cell.cp);
        }
    }
    return out.trimEnd();
}

function rowTextRaw(row) {
    let out = "";
    for (let i = 0; i < row.cols; i++) {
        const cell = readCell(row, i);
        if (cell.width > 0) {
            out += String.fromCodePoint(cell.cp);
        }
    }
    return out;
}

function allRowsText(frame) {
    return frame.dirtyRows.map(rowText);
}

function cellAt(frame, row, col) {
    return readCell(frame.dirtyRows[row], col);
}

function replyString(engine) {
    return textDecoder.decode(engine.takeReplies());
}

async function withEngine(mod, opts, fn) {
    const engine = await WasmTerminalEngine.create(mod, opts);
    try {
        await fn(engine);
    } finally {
        engine.dispose();
    }
    assert.equal(engine.liveBytes(), 0, `expected liveBytes() === 0 after dispose, got ${engine.liveBytes()}`);
}

const cases = [];

function register(group, name, fn) {
    cases.push({ group, name, fn });
}

register("cursor", "CUP defaults to origin and treats 0 as 1", async (mod) => {
    await withEngine(mod, { cols: 10, rows: 5, scrollbackCap: 20 }, (e) => {
        e.write("\x1b[4;7H");
        let f = e.render(0, true);
        assert.equal(f.cursorRow, 3);
        assert.equal(f.cursorCol, 6);

        e.write("\x1b[H");
        f = e.render(0, false);
        assert.equal(f.cursorRow, 0);
        assert.equal(f.cursorCol, 0);

        e.write("\x1b[0;0H");
        f = e.render(0, false);
        assert.equal(f.cursorRow, 0);
        assert.equal(f.cursorCol, 0);

        e.write("\x1b[;5H");
        f = e.render(0, false);
        assert.equal(f.cursorRow, 0);
        assert.equal(f.cursorCol, 4);

        e.write("\x1b[3;H");
        f = e.render(0, false);
        assert.equal(f.cursorRow, 2);
        assert.equal(f.cursorCol, 0);
    });
});

register("cursor", "CUP and HVP clamp out-of-bounds coordinates", async (mod) => {
    await withEngine(mod, { cols: 10, rows: 5, scrollbackCap: 20 }, (e) => {
        e.write("\x1b[999;888H");
        let f = e.render(0, false);
        assert.equal(f.cursorRow, 4);
        assert.equal(f.cursorCol, 9);

        e.write("\x1b[2;4f");
        f = e.render(0, false);
        assert.equal(f.cursorRow, 1);
        assert.equal(f.cursorCol, 3);

        e.write("\x1b[500;500f");
        f = e.render(0, false);
        assert.equal(f.cursorRow, 4);
        assert.equal(f.cursorCol, 9);
    });
});

register("cursor", "CUU/CUD/CUF/CUB default, zero-as-one, and screen clamping", async (mod) => {
    await withEngine(mod, { cols: 10, rows: 6, scrollbackCap: 20 }, (e) => {
        e.write("\x1b[3;5H\x1b[A");
        let f = e.render(0, false);
        assert.equal(f.cursorRow, 1);
        assert.equal(f.cursorCol, 4);

        e.write("\x1b[0B\x1b[0C");
        f = e.render(0, false);
        assert.equal(f.cursorRow, 2);
        assert.equal(f.cursorCol, 5);

        e.write("\x1b[0D");
        f = e.render(0, false);
        assert.equal(f.cursorCol, 4);

        e.write("\x1b[99A\x1b[99D");
        f = e.render(0, false);
        assert.equal(f.cursorRow, 0);
        assert.equal(f.cursorCol, 0);

        e.write("\x1b[99B\x1b[99C");
        f = e.render(0, false);
        assert.equal(f.cursorRow, 5);
        assert.equal(f.cursorCol, 9);
    });
});

register("cursor", "CUU and CUD stop at scroll margins when inside, screen edges when outside", async (mod) => {
    await withEngine(mod, { cols: 10, rows: 8, scrollbackCap: 20 }, (e) => {
        e.write("\x1b[3;6r");
        e.write("\x1b[4;2H\x1b[50A");
        let f = e.render(0, false);
        assert.equal(f.cursorRow, 2);
        assert.equal(f.cursorCol, 1);

        e.write("\x1b[50B");
        f = e.render(0, false);
        assert.equal(f.cursorRow, 5);

        e.write("\x1b[2;2H\x1b[50A");
        f = e.render(0, false);
        assert.equal(f.cursorRow, 0);

        e.write("\x1b[7;2H\x1b[50B");
        f = e.render(0, false);
        assert.equal(f.cursorRow, 7);
    });
});

register("cursor", "CNL, CPL, CHA, HPA, and VPA positioning and clamping", async (mod) => {
    await withEngine(mod, { cols: 10, rows: 6, scrollbackCap: 20 }, (e) => {
        e.write("\x1b[2;6H\x1b[2E");
        let f = e.render(0, false);
        assert.equal(f.cursorRow, 3);
        assert.equal(f.cursorCol, 0);

        e.write("\x1b[99E");
        f = e.render(0, false);
        assert.equal(f.cursorRow, 5);
        assert.equal(f.cursorCol, 0);

        e.write("\x1b[5;8H\x1b[2F");
        f = e.render(0, false);
        assert.equal(f.cursorRow, 2);
        assert.equal(f.cursorCol, 0);

        e.write("\x1b[99F");
        f = e.render(0, false);
        assert.equal(f.cursorRow, 0);
        assert.equal(f.cursorCol, 0);

        e.write("\x1b[7G");
        f = e.render(0, false);
        assert.equal(f.cursorCol, 6);

        e.write("\x1b[99G");
        f = e.render(0, false);
        assert.equal(f.cursorCol, 9);

        e.write("\x1b[4`");
        f = e.render(0, false);
        assert.equal(f.cursorCol, 3);

        e.write("\x1b[5d");
        f = e.render(0, false);
        assert.equal(f.cursorRow, 4);
        assert.equal(f.cursorCol, 3);

        e.write("\x1b[0d\x1b[0G");
        f = e.render(0, false);
        assert.equal(f.cursorRow, 0);
        assert.equal(f.cursorCol, 0);
    });
});

register("controls", "C0 controls CR, LF, VT, FF, BS, HT and ESC IND/NEL/RI/RIS", async (mod) => {
    await withEngine(mod, { cols: 20, rows: 4, scrollbackCap: 20 }, (e) => {
        e.write("A\tB\t\tC");
        let f = e.render(0, true);
        assert.equal(cellAt(f, 0, 0).cp, 65);
        assert.equal(cellAt(f, 0, 8).cp, 66);
        assert.equal(cellAt(f, 0, 19).cp, 67);

        e.write("\r\b\bX\x0bY\x0cZ");
        f = e.render(0, true);
        assert.equal(cellAt(f, 0, 0).cp, 88);
        assert.equal(cellAt(f, 1, 1).cp, 89);
        assert.equal(cellAt(f, 2, 2).cp, 90);

        e.write("\x1b[1;1H\x1bMTOP\x1bE2ND\x1bD3RD");
        f = e.render(0, true);
        assert.equal(rowText(f.dirtyRows[0]), "TOP");
        assert.equal(rowText(f.dirtyRows[1]).startsWith("2ND"), true);
        assert.equal(cellAt(f, 2, 3).cp, 51);

        e.write("\x1b[?1h\x1b]2;before\x07\x1bc");
        f = e.render(0, true);
        assert.equal(f.cursorRow, 0);
        assert.equal(f.cursorCol, 0);
        assert.equal(f.appCursorKeys, false);
        assert.equal(e.getTitle(), "");
        assert.deepEqual(allRowsText(f), ["", "", "", ""]);
    });
});

register("margins", "DECSTBM scrolls only inside region and rejects invalid bounds", async (mod) => {
    await withEngine(mod, { cols: 10, rows: 6, scrollbackCap: 20 }, (e) => {
        e.write("R0\r\nR1\r\nR2\r\nR3\r\nR4\r\nR5");
        e.write("\x1b[2;5r");
        let f = e.render(0, false);
        assert.equal(f.cursorRow, 0);
        assert.equal(f.cursorCol, 0);

        e.write("\x1b[4;4r\x1b[5;2r");
        e.write("\x1b[5;1H\nNEW");
        f = e.render(0, true);
        assert.deepEqual(allRowsText(f), ["R0", "R2", "R3", "R4", "NEW", "R5"]);

        e.write("\x1b[2;1H\x1bMREV");
        f = e.render(0, true);
        assert.deepEqual(allRowsText(f), ["R0", "REV", "R2", "R3", "R4", "R5"]);

        e.write("\x1b[r\x1b[6;1H\nFULL");
        f = e.render(0, true);
        assert.deepEqual(allRowsText(f), ["REV", "R2", "R3", "R4", "R5", "FULL"]);
        assert.equal(f.scrollbackLen, 1);
    });
});

register("margins", "DECOM origin mode offsets and clamps CUP/HVP to scroll region", async (mod) => {
    await withEngine(mod, { cols: 10, rows: 6, scrollbackCap: 20 }, (e) => {
        e.write("\x1b[3;5r\x1b[?6h");
        let f = e.render(0, false);
        assert.equal(f.cursorRow, 2);
        assert.equal(f.cursorCol, 0);

        e.write("A\x1b[2;3HB\x1b[99;2HC");
        f = e.render(0, true);
        assert.equal(cellAt(f, 2, 0).cp, 65);
        assert.equal(cellAt(f, 3, 2).cp, 66);
        assert.equal(cellAt(f, 4, 1).cp, 67);
        assert.equal(f.cursorRow, 4);

        e.write("\x1b[2;4r");
        f = e.render(0, false);
        assert.equal(f.cursorRow, 1);
        assert.equal(f.cursorCol, 0);

        e.write("\x1b[?6l");
        f = e.render(0, false);
        assert.equal(f.cursorRow, 0);
        assert.equal(f.cursorCol, 0);

        e.write("\x1b[1;1HZ");
        f = e.render(0, true);
        assert.equal(cellAt(f, 0, 0).cp, 90);
    });
});

register("wrap", "DECAWM pending-wrap holds at last column until next printable", async (mod) => {
    await withEngine(mod, { cols: 5, rows: 3, scrollbackCap: 20 }, (e) => {
        e.write("ABCDE");
        let f = e.render(0, true);
        assert.equal(f.cursorRow, 0);
        assert.equal(f.cursorCol, 4);
        assert.equal(f.dirtyRows[0].wrapped, false);
        assert.equal(rowText(f.dirtyRows[0]), "ABCDE");
        assert.equal(rowText(f.dirtyRows[1]), "");

        e.write("F");
        f = e.render(0, true);
        assert.equal(f.cursorRow, 1);
        assert.equal(f.cursorCol, 1);
        assert.equal(f.dirtyRows[0].wrapped, true);
        assert.equal(f.dirtyRows[1].wrapped, false);
        assert.equal(rowText(f.dirtyRows[0]), "ABCDE");
        assert.equal(rowText(f.dirtyRows[1]), "F");
    });
});

register("wrap", "BS, CR, LF, and CUP clear pending-wrap without premature wrap", async (mod) => {
    await withEngine(mod, { cols: 5, rows: 4, scrollbackCap: 20 }, (e) => {
        e.write("ABCDE\bX");
        let f = e.render(0, true);
        assert.equal(rowText(f.dirtyRows[0]), "ABCXE");
        assert.equal(f.dirtyRows[0].wrapped, false);
        assert.equal(f.cursorRow, 0);
        assert.equal(f.cursorCol, 4);

        e.write("\x1b[2;1H12345\rZ");
        f = e.render(0, true);
        assert.equal(rowText(f.dirtyRows[1]), "Z2345");
        assert.equal(f.dirtyRows[1].wrapped, false);
        assert.equal(f.cursorRow, 1);
        assert.equal(f.cursorCol, 1);

        e.write("\x1b[3;1HPQRST\nW");
        f = e.render(0, true);
        assert.equal(rowText(f.dirtyRows[2]), "PQRST");
        assert.equal(f.dirtyRows[2].wrapped, false);
        assert.equal(cellAt(f, 3, 4).cp, 87);
        assert.equal(f.cursorRow, 3);

        e.write("\x1b[1;1HLMNOP\x1b[4;1HQ");
        f = e.render(0, true);
        assert.equal(rowText(f.dirtyRows[0]), "LMNOP");
        assert.equal(f.dirtyRows[0].wrapped, false);
        assert.equal(cellAt(f, 3, 0).cp, 81);
    });
});

register("wrap", "DECAWM disabled overwrites last column without wrapping or scrolling", async (mod) => {
    await withEngine(mod, { cols: 4, rows: 2, scrollbackCap: 20 }, (e) => {
        e.write("\x1b[?7lABCDEFG");
        let f = e.render(0, true);
        assert.equal(rowText(f.dirtyRows[0]), "ABCG");
        assert.equal(rowText(f.dirtyRows[1]), "");
        assert.equal(f.dirtyRows[0].wrapped, false);
        assert.equal(f.cursorRow, 0);
        assert.equal(f.cursorCol, 3);
        assert.equal(f.scrollbackLen, 0);

        e.write("\x1b[?7h\r\n12345");
        f = e.render(0, true);
        assert.equal(f.scrollbackLen, 1);
        assert.equal(rowText(f.dirtyRows[0]), "1234");
        assert.equal(f.dirtyRows[0].wrapped, true);
        assert.equal(rowText(f.dirtyRows[1]), "5");
    });
});

register("edit", "ICH, DCH, and ECH shift, erase, and manage wrap flags", async (mod) => {
    await withEngine(mod, { cols: 8, rows: 3, scrollbackCap: 20 }, (e) => {
        e.write("ABCDEFGHX");
        e.write("\x1b[1;3H\x1b[2X");
        let f = e.render(0, true);
        assert.equal(rowText(f.dirtyRows[0]), "AB  EFGH");
        assert.equal(f.dirtyRows[0].wrapped, true);
        assert.equal(f.cursorCol, 2);

        e.write("\x1b[1;3H\x1b[2@");
        f = e.render(0, true);
        assert.equal(rowText(f.dirtyRows[0]), "AB    EF");
        assert.equal(f.dirtyRows[0].wrapped, false);
        assert.equal(f.cursorCol, 2);

        e.write("\x1b[1;3H\x1b[4P");
        f = e.render(0, true);
        assert.equal(rowText(f.dirtyRows[0]), "ABEF");
        assert.equal(f.dirtyRows[0].wrapped, false);
        assert.equal(f.cursorCol, 2);
    });
});

register("edit", "IL and DL operate inside scroll region and ignore outside cursor", async (mod) => {
    await withEngine(mod, { cols: 8, rows: 6, scrollbackCap: 20 }, (e) => {
        e.write("L0\r\nL1\r\nL2\r\nL3\r\nL4\r\nL5");
        e.write("\x1b[2;5r");

        e.write("\x1b[3;1H\x1b[2L");
        let f = e.render(0, true);
        assert.deepEqual(allRowsText(f), ["L0", "L1", "", "", "L2", "L5"]);

        e.write("\x1b[3;1H\x1b[1M");
        f = e.render(0, true);
        assert.deepEqual(allRowsText(f), ["L0", "L1", "", "L2", "", "L5"]);

        e.write("\x1b[1;1H\x1b[2L\x1b[2M\x1b[6;1H\x1b[2L\x1b[2M");
        f = e.render(0, true);
        assert.deepEqual(allRowsText(f), ["L0", "L1", "", "L2", "", "L5"]);
    });
});

register("edit", "BCE fills erased and inserted cells with active SGR background", async (mod) => {
    await withEngine(mod, { cols: 6, rows: 3, scrollbackCap: 20 }, (e) => {
        e.write("ABCDEF\r\nGHIJKL\r\nMNOPQR");
        e.write("\x1b[42m\x1b[1;3H\x1b[2X\x1b[2;4H\x1b[K\x1b[3;1H\x1b[1@");
        const f = e.render(0, true);
        assert.equal(cellAt(f, 0, 2).bgKind, 1);
        assert.equal(cellAt(f, 0, 2).bgR, 2);
        assert.equal(cellAt(f, 0, 4).bgKind, 0);
        assert.equal(cellAt(f, 1, 3).bgKind, 1);
        assert.equal(cellAt(f, 1, 3).bgR, 2);
        assert.equal(cellAt(f, 2, 0).bgKind, 1);
        assert.equal(cellAt(f, 2, 0).bgR, 2);
    });
});

register("erase", "ED 0, 1, 2 erase screen segments without moving cursor or scrollback", async (mod) => {
    await withEngine(mod, { cols: 6, rows: 4, scrollbackCap: 20 }, (e) => {
        e.write("S0\r\nAAAA\r\nBBBB\r\nCCCC\r\nDDDD");
        e.write("\x1b[2;3H\x1b[0J");
        let f = e.render(0, true);
        assert.deepEqual(allRowsText(f), ["AAAA", "BB", "", ""]);
        assert.equal(f.cursorRow, 1);
        assert.equal(f.cursorCol, 2);
        assert.equal(f.scrollbackLen, 1);

        e.write("\x1b[1;1HAAAA\r\nBBBB\r\nCCCC\r\nDDDD\x1b[3;2H\x1b[1J");
        f = e.render(0, true);
        assert.deepEqual(allRowsText(f), ["", "", "  CC", "DDDD"]);
        assert.equal(f.cursorRow, 2);
        assert.equal(f.cursorCol, 1);

        e.write("\x1b[2J");
        f = e.render(0, true);
        assert.deepEqual(allRowsText(f), ["", "", "", ""]);
        assert.equal(f.cursorRow, 2);
        assert.equal(f.cursorCol, 1);
        assert.equal(f.scrollbackLen, 1);
    });
});

register("erase", "ED 3 clears normal scrollback and is ignored on alternate screen", async (mod) => {
    await withEngine(mod, { cols: 8, rows: 3, scrollbackCap: 20 }, (e) => {
        e.write("A\r\nB\r\nC\r\nD\r\nE");
        let f = e.render(0, false);
        assert.equal(f.scrollbackLen, 2);

        e.write("\x1b[?1049h\x1b[3J\x1b[?1049l");
        f = e.render(0, true);
        assert.equal(f.scrollbackLen, 2);

        e.write("\x1b[3J");
        f = e.render(0, false);
        assert.equal(f.scrollbackLen, 0);
    });
});

register("erase", "EL 0, 1, 2 erase line parts and handle wrap flags", async (mod) => {
    await withEngine(mod, { cols: 6, rows: 3, scrollbackCap: 20 }, (e) => {
        e.write("ABCDEFX");
        e.write("\x1b[1;2H\x1b[1K");
        let f = e.render(0, true);
        assert.equal(rowText(f.dirtyRows[0]), "  CDEF");
        assert.equal(f.dirtyRows[0].wrapped, true);

        e.write("\x1b[1;5H\x1b[K");
        f = e.render(0, true);
        assert.equal(rowText(f.dirtyRows[0]), "  CD");
        assert.equal(f.dirtyRows[0].wrapped, false);

        e.write("\x1b[2;1H123456\x1b[2;4H\x1b[2K");
        f = e.render(0, true);
        assert.equal(rowText(f.dirtyRows[1]), "");
        assert.equal(f.cursorRow, 1);
        assert.equal(f.cursorCol, 3);
    });
});

register("scroll", "SU and SD scroll active region and full-height SU pushes scrollback", async (mod) => {
    await withEngine(mod, { cols: 8, rows: 5, scrollbackCap: 20 }, (e) => {
        e.write("R0\r\nR1\r\nR2\r\nR3\r\nR4");
        e.write("\x1b[2S");
        let f = e.render(0, true);
        assert.deepEqual(allRowsText(f), ["R2", "R3", "R4", "", ""]);
        assert.equal(f.scrollbackLen, 2);

        e.write("\x1b[1T");
        f = e.render(0, true);
        assert.deepEqual(allRowsText(f), ["", "R2", "R3", "R4", ""]);

        e.write("\x1b[1;1HT0\r\nT1\r\nT2\r\nT3\r\nT4\x1b[2;4r\x1b[1S");
        f = e.render(0, true);
        assert.deepEqual(allRowsText(f), ["T0", "T2", "T3", "", "T4"]);

        e.write("\x1b[2T");
        f = e.render(0, true);
        assert.deepEqual(allRowsText(f), ["T0", "", "", "T2", "T4"]);
    });
});

register("scroll", "Scrollback enforces scrollbackCap eviction order", async (mod) => {
    await withEngine(mod, { cols: 8, rows: 3, scrollbackCap: 4 }, (e) => {
        for (let i = 0; i < 10; i++) {
            e.write(`L${i}\r\n`);
        }
        const f = e.render(4, true);
        assert.equal(f.scrollbackLen, 4);
        assert.equal(f.scrollOffset, 4);
        assert.equal(rowText(f.dirtyRows[0]), "L4");
        assert.equal(rowText(f.dirtyRows[1]), "L5");
        assert.equal(rowText(f.dirtyRows[2]), "L6");

        const clamped = e.render(999, false);
        assert.equal(clamped.scrollOffset, 4);
    });
});

register("edit", "REP repeats last printed codepoint, wraps, and clamps huge counts", async (mod) => {
    await withEngine(mod, { cols: 6, rows: 3, scrollbackCap: 20 }, (e) => {
        e.write("A\x1b[4b");
        let f = e.render(0, true);
        assert.equal(rowText(f.dirtyRows[0]), "AAAAA");

        e.write("B\x1b[b");
        f = e.render(0, true);
        assert.equal(rowText(f.dirtyRows[0]), "AAAAAB");
        assert.equal(f.dirtyRows[0].wrapped, true);
        assert.equal(rowText(f.dirtyRows[1]), "B");

        e.write("\x1b[1;1H\x1b[2J#\x1b[99999b");
        f = e.render(0, true);
        assert.equal(f.scrollbackLen, 1);
        assert.equal(rowText(f.dirtyRows[0]), "######");
        assert.equal(rowText(f.dirtyRows[1]), "######");
        assert.equal(rowText(f.dirtyRows[2]), "#");
    });
});

register("save", "DECSC/DECRC via ESC 7/8, CSI s/u, and DEC ?1048h/l save cursor and style", async (mod) => {
    await withEngine(mod, { cols: 12, rows: 6, scrollbackCap: 20 }, (e) => {
        e.write("\x1b[3;5H\x1b[1;31;44m\x1b7\x1b[1;1H\x1b[0m\x1b8A");
        let f = e.render(0, true);
        assert.equal(cellAt(f, 2, 4).cp, 65);
        assert.equal(cellAt(f, 2, 4).attrs, 1);
        assert.equal(cellAt(f, 2, 4).fgR, 1);
        assert.equal(cellAt(f, 2, 4).bgR, 4);

        e.write("\x1b[4;2H\x1b[0;3;32m\x1b[s\x1b[1;1H\x1b[0m\x1b[uB");
        f = e.render(0, true);
        assert.equal(cellAt(f, 3, 1).cp, 66);
        assert.equal(cellAt(f, 3, 1).attrs, 4);
        assert.equal(cellAt(f, 3, 1).fgR, 2);

        e.write("\x1b[5;10H\x1b[0;4;33m\x1b[?1048h");
        e.resize(6, 3);
        e.write("\x1b[1;1H\x1b[0m\x1b[?1048lC");
        f = e.render(0, true);
        assert.equal(cellAt(f, 2, 5).cp, 67);
        assert.equal(cellAt(f, 2, 5).attrs, 8 | (1 << 9));
        assert.equal(cellAt(f, 2, 5).fgR, 3);
    });
});

register("modes", "IRM insert mode shifts narrow and wide characters right", async (mod) => {
    await withEngine(mod, { cols: 8, rows: 2, scrollbackCap: 20 }, (e) => {
        e.write("ABCDEF");
        e.write("\x1b[1;3H\x1b[4h12");
        let f = e.render(0, true);
        assert.equal(rowText(f.dirtyRows[0]), "AB12CDEF");

        e.write("\x1b[1;2H\u4e2d");
        f = e.render(0, true);
        assert.equal(cellAt(f, 0, 1).cp, 0x4e2d);
        assert.equal(cellAt(f, 0, 1).width, 2);
        assert.equal(cellAt(f, 0, 2).width, 0);
        assert.equal(cellAt(f, 0, 3).cp, 66);

        e.write("\x1b[4l\x1b[1;1HXY");
        f = e.render(0, true);
        assert.equal(cellAt(f, 0, 0).cp, 88);
        assert.equal(cellAt(f, 0, 1).cp, 89);
        assert.equal(cellAt(f, 0, 2).cp, 32);
    });
});

register("charset", "DEC Special Graphics via G0/G1 designation and SO/SI shift", async (mod) => {
    await withEngine(mod, { cols: 24, rows: 3, scrollbackCap: 20 }, (e) => {
        e.write("\x1b(0lqkxmjntuvw\x1b(BA");
        let f = e.render(0, true);
        assert.equal(rowText(f.dirtyRows[0]), "\u250c\u2500\u2510\u2502\u2514\u2518\u253c\u251c\u2524\u2534\u252cA");

        e.write("\r\n\x1b)0A\x0elq`afgyz{|}~\x0fB");
        f = e.render(0, true);
        assert.equal(
            rowText(f.dirtyRows[1]),
            "A\u250c\u2500\u25c6\u2592\u00b0\u00b1\u2264\u2265\u03c0\u2260\u00a3\u00b7B",
        );

        e.write("\r\n\x1b)B\x0elq\x0f");
        f = e.render(0, true);
        assert.equal(rowText(f.dirtyRows[2]), "lq");
    });
});

register("wide", "Wide CJK cell layout, partial overwrite cleanup, and last-column wrap", async (mod) => {
    await withEngine(mod, { cols: 5, rows: 3, scrollbackCap: 20 }, (e) => {
        e.write("A\u4e2d\u754c");
        let f = e.render(0, true);
        assert.equal(cellAt(f, 0, 0).cp, 65);
        assert.equal(cellAt(f, 0, 1).cp, 0x4e2d);
        assert.equal(cellAt(f, 0, 1).width, 2);
        assert.equal(cellAt(f, 0, 2).width, 0);
        assert.equal(cellAt(f, 0, 3).cp, 0x754c);
        assert.equal(cellAt(f, 0, 3).width, 2);
        assert.equal(cellAt(f, 0, 4).width, 0);

        e.write("\x1b[1;3HX");
        f = e.render(0, true);
        assert.equal(cellAt(f, 0, 1).cp, 32);
        assert.equal(cellAt(f, 0, 1).width, 1);
        assert.equal(cellAt(f, 0, 2).cp, 88);

        e.write("\x1b[1;4HY");
        f = e.render(0, true);
        assert.equal(cellAt(f, 0, 3).cp, 89);
        assert.equal(cellAt(f, 0, 4).cp, 32);

        e.write("\x1b[2;1H1234\u4e2d");
        f = e.render(0, true);
        assert.equal(rowTextRaw(f.dirtyRows[1]), "1234 ");
        assert.equal(f.dirtyRows[1].wrapped, true);
        assert.equal(cellAt(f, 2, 0).cp, 0x4e2d);
        assert.equal(cellAt(f, 2, 0).width, 2);
        assert.equal(cellAt(f, 2, 1).width, 0);
        assert.equal(f.cursorRow, 2);
        assert.equal(f.cursorCol, 2);
    });
});

register("wide", "Wide CJK overlap during ICH/DCH and resize reflow across odd widths", async (mod) => {
    await withEngine(mod, { cols: 5, rows: 3, scrollbackCap: 20 }, (e) => {
        e.write("AB\u4e2dC");
        e.write("\x1b[1;1H\x1b[2@");
        let f = e.render(0, true);
        assert.equal(rowTextRaw(f.dirtyRows[0]), "  AB ");
        assert.equal(cellAt(f, 0, 4).width, 1);

        e.write("\x1b[1;1H\x1b[2JA\u4e2dB\x1b[1;2H\x1b[1P");
        f = e.render(0, true);
        assert.equal(rowText(f.dirtyRows[0]), "A B");
    });

    await withEngine(mod, { cols: 6, rows: 2, scrollbackCap: 20 }, (e) => {
        e.write("\u4e2d\u754c\x1b[1;2H\u65e5");
        const f = e.render(0, true);
        assert.equal(cellAt(f, 0, 0).cp, 32);
        assert.equal(cellAt(f, 0, 0).width, 1);
        assert.equal(cellAt(f, 0, 1).cp, 0x65e5);
        assert.equal(cellAt(f, 0, 1).width, 2);
        assert.equal(cellAt(f, 0, 2).width, 0);
        assert.equal(cellAt(f, 0, 3).cp, 32);
        assert.equal(cellAt(f, 0, 3).width, 1);
    });

    await withEngine(mod, { cols: 10, rows: 4, scrollbackCap: 20 }, (e) => {
        e.write("\u4e2d\u754c\u65e5\u672c");
        e.resize(4, 4);
        let f = e.render(0, true);
        assert.equal(rowText(f.dirtyRows[0]), "\u4e2d\u754c");
        assert.equal(f.dirtyRows[0].wrapped, true);
        assert.equal(rowText(f.dirtyRows[1]), "\u65e5\u672c");
        assert.equal(f.dirtyRows[1].wrapped, false);

        e.resize(10, 4);
        f = e.render(0, true);
        assert.equal(rowText(f.dirtyRows[0]), "\u4e2d\u754c\u65e5\u672c");
        assert.equal(f.dirtyRows[0].wrapped, false);

        e.resize(5, 4);
        f = e.render(0, true);
        assert.equal(rowText(f.dirtyRows[0]), "\u4e2d\u754c");
        assert.equal(f.dirtyRows[0].wrapped, true);
        assert.equal(cellAt(f, 0, 4).cp, 32);
        assert.equal(cellAt(f, 0, 4).width, 1);
        assert.equal(rowText(f.dirtyRows[1]), "\u65e5\u672c");
    });
});

register("altscreen", "DEC ?1049h/l saves and restores normal grid, cursor, style, and scrollback", async (mod) => {
    await withEngine(mod, { cols: 12, rows: 4, scrollbackCap: 20 }, (e) => {
        e.write("SB0\r\nN0\r\nN1\r\nN2\r\nN3\x1b[2;4H\x1b[1;35m");
        e.write("\x1b[?1049h");
        let f = e.render(0, true);
        assert.equal(f.altScreen, true);
        assert.equal(f.cursorRow, 0);
        assert.equal(f.cursorCol, 0);
        assert.deepEqual(allRowsText(f), ["", "", "", ""]);

        e.write("ALT0\r\nALT1\r\nALT2\r\nALT3\r\nALT4\x1b[0m");
        const scrolledAlt = e.render(5, false);
        assert.equal(scrolledAlt.scrollOffset, 0);

        e.write("\x1b[?1049h");
        f = e.render(0, true);
        assert.equal(rowText(f.dirtyRows[0]), "ALT1");

        e.write("\x1b[?1049l!");
        f = e.render(0, true);
        assert.equal(f.altScreen, false);
        assert.equal(f.scrollbackLen, 1);
        assert.equal(rowText(f.dirtyRows[0]), "N0");
        assert.equal(cellAt(f, 1, 3).cp, 33);
        assert.equal(cellAt(f, 1, 3).attrs, 1);
        assert.equal(cellAt(f, 1, 3).fgR, 5);
    });
});

register("altscreen", "DEC ?1049h -> resize -> ?1049l reflows saved normal screen and preserves scrollback", async (mod) => {
    await withEngine(mod, { cols: 12, rows: 4, scrollbackCap: 20 }, (e) => {
        e.write("S0\r\nS1\r\n0123456789AB\r\nL2\r\nL3");
        const before = e.render(0, false);
        const sbBefore = before.scrollbackLen;
        assert.equal(sbBefore, 1);

        e.write("\x1b[?1049hALT_CONTENT\r\nA\r\nB\r\nC\r\nD");
        e.resize(6, 4);
        e.write("\x1b[?1049l");
        const f = e.render(0, true);
        assert.equal(f.altScreen, false);
        assert.equal(f.cols, 6);
        assert.ok(f.cursorRow < 4 && f.cursorCol < 6);
        const fullText = e.getText(0, 0, f.scrollbackLen + 3, 5);
        assert.ok(fullText.includes("0123456789AB"), `expected reflowed line in "${fullText}"`);
        assert.equal(fullText.includes("ALT_CONTENT"), false);
    });
});

register("altscreen", "DEC ?47h/l and ?1047h/l preserve normal grid and idempotent exit on normal screen", async (mod) => {
    await withEngine(mod, { cols: 10, rows: 3, scrollbackCap: 20 }, (e) => {
        e.write("NORM0\r\nNORM1");
        e.write("\x1b[?47l");
        let f = e.render(0, true);
        assert.equal(f.altScreen, false);
        assert.equal(rowText(f.dirtyRows[0]), "NORM0");

        e.write("\x1b[?47hALT47\x1b[3;8H");
        f = e.render(0, true);
        assert.equal(f.altScreen, true);
        assert.equal(rowText(f.dirtyRows[0]), "ALT47");

        e.write("\x1b[?47l");
        f = e.render(0, true);
        assert.equal(f.altScreen, false);
        assert.equal(rowText(f.dirtyRows[0]), "NORM0");
        assert.equal(rowText(f.dirtyRows[1]), "NORM1");
        assert.equal(f.cursorRow, 2);
        assert.equal(f.cursorCol, 7);

        e.write("\x1b[?1047hALT1047\x1b[?1047l");
        f = e.render(0, true);
        assert.equal(f.altScreen, false);
        assert.equal(rowText(f.dirtyRows[0]), "NORM0");
    });
});

register("replies", "DA1, DA2, DSR, and CPR queue expected replies and drain on takeReplies", async (mod) => {
    await withEngine(mod, { cols: 20, rows: 10, scrollbackCap: 20 }, (e) => {
        e.write("\x1b[c");
        assert.equal(replyString(e), "\x1b[?62;22c");
        assert.equal(replyString(e), "");

        e.write("\x1b[0c\x1b[1c");
        assert.equal(replyString(e), "\x1b[?62;22c");

        e.write("\x1b[>c");
        assert.equal(replyString(e), "\x1b[>0;10;1c");

        e.write("\x1b[5n");
        assert.equal(replyString(e), "\x1b[0n");

        e.write("\x1b[7;13H\x1b[6n");
        assert.equal(replyString(e), "\x1b[7;13R");
    });
});

register("modes", "DECSCUSR cursor styles and multi-param DEC private modes", async (mod) => {
    await withEngine(mod, { cols: 10, rows: 3, scrollbackCap: 20 }, (e) => {
        for (let p = 0; p <= 6; p++) {
            e.write(`\x1b[${p} q`);
            assert.equal(e.render(0, false).cursorStyle, p);
        }
        e.write("\x1b[ q");
        assert.equal(e.render(0, false).cursorStyle, 2);

        e.write("\x1b[?1;1000;1006;2004h\x1b[?25l");
        let f = e.render(0, false);
        assert.equal(f.appCursorKeys, true);
        assert.equal(f.mouseActive, true);
        assert.equal(f.sgrMouse, true);
        assert.equal(f.bracketedPaste, true);
        assert.equal(f.cursorVisible, false);

        e.write("\x1b[?1;1000;1006;2004l\x1b[?25h");
        f = e.render(0, false);
        assert.equal(f.appCursorKeys, false);
        assert.equal(f.mouseActive, false);
        assert.equal(f.sgrMouse, false);
        assert.equal(f.bracketedPaste, false);
        assert.equal(f.cursorVisible, true);

        e.write("\x1b[?1002h");
        assert.equal(e.render(0, false).mouseActive, true);
        e.write("\x1b[?1002l\x1b[?1003h");
        assert.equal(e.render(0, false).mouseActive, true);
        e.write("\x1b[?1003l");
        assert.equal(e.render(0, false).mouseActive, false);
    });
});

register("sgr", "SGR attribute bits, individual resets, and full reset", async (mod) => {
    await withEngine(mod, { cols: 20, rows: 2, scrollbackCap: 20 }, (e) => {
        e.write("\x1b[1;2;3;4;5;7;8;9mA");
        e.write("\x1b[22mB\x1b[23mC\x1b[24mD\x1b[25mE\x1b[27mF\x1b[28mG\x1b[29mH");
        e.write("\x1b[1;6mI\x1b[mJ");
        const f = e.render(0, true);
        assert.equal(cellAt(f, 0, 0).attrs, 1 | 2 | 4 | 8 | (1 << 9) | 16 | 32 | 64 | 128);
        assert.equal(cellAt(f, 0, 1).attrs, 4 | 8 | (1 << 9) | 16 | 32 | 64 | 128);
        assert.equal(cellAt(f, 0, 2).attrs, 8 | (1 << 9) | 16 | 32 | 64 | 128);
        assert.equal(cellAt(f, 0, 3).attrs, 16 | 32 | 64 | 128);
        assert.equal(cellAt(f, 0, 4).attrs, 32 | 64 | 128);
        assert.equal(cellAt(f, 0, 5).attrs, 64 | 128);
        assert.equal(cellAt(f, 0, 6).attrs, 128);
        assert.equal(cellAt(f, 0, 7).attrs, 0);
        assert.equal(cellAt(f, 0, 8).attrs, 1 | 16);
        assert.equal(cellAt(f, 0, 9).attrs, 0);
    });
});

register("sgr", "SGR 16-color, bright, 256-color, truecolor, defaults, and truncated params", async (mod) => {
    await withEngine(mod, { cols: 20, rows: 2, scrollbackCap: 20 }, (e) => {
        e.write("\x1b[31;46mA\x1b[92;105mB\x1b[38;5;208;48;5;17mC\x1b[38;2;12;34;56;48;2;200;150;100mD\x1b[39;49mE");
        e.write("\x1b[38;5mF\x1b[38;2;1;2mG");
        const f = e.render(0, true);

        assert.deepEqual([cellAt(f, 0, 0).fgKind, cellAt(f, 0, 0).fgR, cellAt(f, 0, 0).bgKind, cellAt(f, 0, 0).bgR], [1, 1, 1, 6]);
        assert.deepEqual([cellAt(f, 0, 1).fgKind, cellAt(f, 0, 1).fgR, cellAt(f, 0, 1).bgKind, cellAt(f, 0, 1).bgR], [1, 10, 1, 13]);
        assert.deepEqual([cellAt(f, 0, 2).fgKind, cellAt(f, 0, 2).fgR, cellAt(f, 0, 2).bgKind, cellAt(f, 0, 2).bgR], [1, 208, 1, 17]);
        assert.deepEqual(
            [cellAt(f, 0, 3).fgKind, cellAt(f, 0, 3).fgR, cellAt(f, 0, 3).fgG, cellAt(f, 0, 3).fgB],
            [2, 12, 34, 56],
        );
        assert.deepEqual(
            [cellAt(f, 0, 3).bgKind, cellAt(f, 0, 3).bgR, cellAt(f, 0, 3).bgG, cellAt(f, 0, 3).bgB],
            [2, 200, 150, 100],
        );
        assert.deepEqual([cellAt(f, 0, 4).fgKind, cellAt(f, 0, 4).bgKind], [0, 0]);
        assert.deepEqual([cellAt(f, 0, 5).fgKind, cellAt(f, 0, 5).attrs], [0, 0]);
        assert.deepEqual([cellAt(f, 0, 6).fgKind, cellAt(f, 0, 6).attrs], [0, 0]);
    });
});

register("osc", "OSC 0 and 2 update titles with BEL and ST, OSC 8 leaves cells clean", async (mod) => {
    await withEngine(mod, { cols: 20, rows: 3, scrollbackCap: 20 }, (e) => {
        e.write("\x1b]0;Title Zero\x07");
        assert.equal(e.render(0, false).titleSeq, 1);
        assert.equal(e.getTitle(), "Title Zero");

        e.write("\x1b]0;Title ST\x1b\\");
        assert.equal(e.render(0, false).titleSeq, 2);
        assert.equal(e.getTitle(), "Title ST");

        e.write("\x1b]2;Two \u4e2d BEL\x07");
        assert.equal(e.render(0, false).titleSeq, 3);
        assert.equal(e.getTitle(), "Two \u4e2d BEL");

        e.write("\x1b]2;Two ST\x1b\\");
        assert.equal(e.render(0, false).titleSeq, 4);
        assert.equal(e.getTitle(), "Two ST");

        e.write("\x1b]8;;https://example.com\x1b\\link\x1b]8;;\x1b\\");
        const f = e.render(0, true);
        assert.equal(f.titleSeq, 4);
        assert.equal(rowText(f.dirtyRows[0]), "link");
    });
});

register("parser", "Oversized OSC, CSI param cap, DCS ignore, CAN/SUB abort, embedded C0", async (mod) => {
    await withEngine(mod, { cols: 20, rows: 4, scrollbackCap: 20 }, (e) => {
        e.write(`\x1b]2;${"x".repeat(5000)}\x07OK`);
        assert.equal(e.getTitle().length, 4094);
        let f = e.render(0, true);
        assert.equal(rowText(f.dirtyRows[0]), "OK");

        e.write("\x1b[1;2;3;4;5;6;7;8;9;10;11;12;13;14;15;16;17;18;31mZ\x1b[0m");
        f = e.render(0, true);
        assert.equal(cellAt(f, 0, 2).cp, 90);

        e.write("\x1bP1$r0m\x1b\\D");
        f = e.render(0, true);
        assert.equal(cellAt(f, 0, 3).cp, 68);

        e.write("\x1b[2\x18J\x1b[2\x1aK");
        f = e.render(0, true);
        assert.equal(rowText(f.dirtyRows[0]), "OKZDJK");

        e.write("\x1b[2;1H\x1b[3\n1mR");
        f = e.render(0, true);
        assert.equal(cellAt(f, 2, 0).cp, 82);
        assert.equal(cellAt(f, 2, 0).fgKind, 1);
        assert.equal(cellAt(f, 2, 0).fgR, 1);
    });
});

register("parser", "Chunk-split multibyte UTF-8, CSI, and OSC match single-chunk output", async (mod) => {
    const sample = new TextEncoder().encode(
        "A\u00e9\u4e2d\u{1f600}\x1b[1;38;2;12;34;56mZ\x1b[0m\x1b]2;Split Title\x1b\\",
    );
    await withEngine(mod, { cols: 16, rows: 2, scrollbackCap: 20 }, async (single) => {
        single.write(sample);
        const sf = single.render(0, true);

        await withEngine(mod, { cols: 16, rows: 2, scrollbackCap: 20 }, (chunked) => {
            for (let i = 0; i < sample.byteLength; i++) {
                chunked.write(sample.subarray(i, i + 1));
            }
            const cf = chunked.render(0, true);
            assert.equal(rowText(cf.dirtyRows[0]), rowText(sf.dirtyRows[0]));
            assert.equal(cf.cursorCol, sf.cursorCol);
            assert.deepEqual(cf.dirtyRows[0].data, sf.dirtyRows[0].data);
            assert.equal(chunked.getTitle(), "Split Title");
            assert.equal(cf.titleSeq, 1);
        });
    });
});

register("parser", "Invalid UTF-8 lead, lone continuation, and truncated sequence emit U+FFFD", async (mod) => {
    await withEngine(mod, { cols: 10, rows: 2, scrollbackCap: 20 }, (e) => {
        e.write(new Uint8Array([0xff, 0x80, 0xc3, 0x41]));
        const f = e.render(0, true);
        assert.equal(cellAt(f, 0, 0).cp, 0xfffd);
        assert.equal(cellAt(f, 0, 1).cp, 0xfffd);
        assert.equal(cellAt(f, 0, 2).cp, 0xfffd);
        assert.equal(cellAt(f, 0, 3).cp, 65);
    });
});

register("render", "Dirty-row tracking and logical getText extraction across wrapped lines", async (mod) => {
    await withEngine(mod, { cols: 6, rows: 4, scrollbackCap: 20 }, (e) => {
        e.write("ABCDEFGH\r\nIJ");
        let f = e.render(0, true);
        assert.equal(f.dirtyRows.length, 4);

        f = e.render(0, false);
        assert.equal(f.dirtyRows.length, 0);

        e.write("\x1b[4;1H!");
        f = e.render(0, false);
        assert.equal(f.dirtyRows.length, 1);
        assert.equal(f.dirtyRows[0].rowIndex, 3);

        assert.equal(e.getText(0, 0, 2, 5), "ABCDEFGH\nIJ");
        assert.equal(e.getText(2, 5, 0, 0), "ABCDEFGH\nIJ");
    });
});

async function main() {
    const mod = await loadTermiganModule(wasmBytes);
    let passed = 0;
    const failures = [];

    for (const tc of cases) {
        try {
            await tc.fn(mod);
            passed += 1;
        } catch (err) {
            failures.push({ group: tc.group, name: tc.name, err });
        }
    }

    if (failures.length > 0) {
        for (const f of failures) {
            console.error(`FAIL [${f.group}] ${f.name}`);
            console.error(f.err);
        }
        console.error(`VT conformance suite failed: ${passed}/${cases.length} passed, ${failures.length} failed.`);
        process.exit(1);
    }

    const groups = new Set(cases.map((c) => c.group));
    console.log(`VT conformance suite passed: ${passed}/${cases.length} cases across ${groups.size} groups (all liveBytes() === 0).`);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
