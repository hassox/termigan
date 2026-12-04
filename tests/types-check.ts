import {
    TermiganViewerElement,
    attachPtySocket,
    createTermiganViewer,
    type TermiganClipboardWriteEvent,
    type TermiganDetach,
    type TermiganKeyDecision,
    type TermiganKeySpec,
    type TermiganLinkClickEvent,
    type TermiganOptions,
    type TermiganPromptMark,
    type TermiganPromptMarkKind,
    type TermiganPtyMessage,
    type TermiganPtySocket,
    type TermiganPtySocketOptions,
    type TermiganScrollState,
    type TermiganSearchMatch,
    type TermiganSearchOptions,
    type TermiganSize,
    type TermiganSizeMode,
    type TermiganState,
    type TermiganTextRange,
    type TermiganTheme,
    type TermiganUnsubscribe,
    type TermiganViewer,
    type TermiganWasmSource,
} from "termigan";

export async function verifyPublicTypes(
    container: HTMLElement,
    wasmModule: WebAssembly.Module,
    webSocket: WebSocket,
): Promise<TermiganState> {
    const wasmSources: TermiganWasmSource[] = [
        "/dist/termigan.wasm",
        new URL("https://example.com/termigan.wasm"),
        wasmModule,
        new Uint8Array([0x00, 0x61, 0x73, 0x6d]),
        new ArrayBuffer(8),
    ];

    const sizeModes: TermiganSizeMode[] = ["mirror", "fit"];

    const theme: TermiganTheme = {
        background: "#0f1117",
        foreground: "#e6edf3",
        cursor: "#58a6ff",
        cursorAccent: "#0f1117",
        selection: "rgba(88, 166, 255, 0.35)",
        searchMatch: "rgba(210, 153, 34, 0.35)",
        searchMatchActive: "rgba(210, 153, 34, 0.72)",
        scrollbarTrack: "#161b22",
        scrollbarThumb: "#30363d",
        palette: ["#000000", "#ff0000"],
    };

    const minimalTheme: TermiganTheme = {};

    const keySpec: TermiganKeySpec = {
        key: "c",
        ctrl: true,
        alt: false,
        shift: false,
        meta: false,
    };

    const minimalKeySpec: TermiganKeySpec = {
        key: "Enter",
    };

    const keyInterceptor = (event: KeyboardEvent): TermiganKeyDecision =>
        event.ctrlKey && event.key === "`" ? "host" : "terminal";

    const options: TermiganOptions = {
        wasmUrl: wasmSources[0],
        cols: 80,
        rows: 24,
        scrollbackCap: 10000,
        fontSize: 13,
        minFontSize: 6,
        fontFamily: "monospace",
        theme,
        screenReaderMode: false,
        isMac: false,
        shouldHandleKey: keyInterceptor,
    };

    const defaultViewer: TermiganViewer = await createTermiganViewer(container);
    defaultViewer.dispose();

    const viewer: TermiganViewer = await createTermiganViewer(container, {
        ...options,
        theme: minimalTheme,
        wasmUrl: wasmSources[1],
    });

    const rootElement: HTMLDivElement = viewer.element;
    void rootElement;

    viewer.write("hello");
    viewer.write(new Uint8Array([65, 66]));
    viewer.write(new ArrayBuffer(4));
    viewer.write([67, 68]);
    viewer.reset();
    viewer.scrollToBottom();
    viewer.setRemoteSize(120, 40);
    viewer.setSizeMode(sizeModes[0]);
    viewer.setSizeMode(sizeModes[1]);
    viewer.setExpanded(true);
    viewer.setExpanded(false);
    viewer.setKeyInterceptor(keyInterceptor);
    viewer.setKeyInterceptor(null);
    viewer.sendKey(keySpec);
    viewer.sendKey(minimalKeySpec);

    const fitSize: TermiganSize = viewer.proposeFitSize();
    const fitCols: number = fitSize.cols;
    const fitRows: number = fitSize.rows;
    void fitCols;
    void fitRows;

    viewer.focus();
    viewer.blur();

    const unsubs: TermiganUnsubscribe[] = [
        viewer.onInput((bytes: Uint8Array) => {
            void bytes.byteLength;
        }),
        viewer.onFocus(() => {}),
        viewer.onBlur(() => {}),
        viewer.onResize((cols: number, rows: number) => {
            void cols;
            void rows;
        }),
        viewer.onExpandedChange((expanded: boolean) => {
            void expanded;
        }),
        viewer.onTitleChange((title: string) => {
            void title.length;
        }),
    ];

    const removed: boolean = unsubs[0]();
    void removed;
    for (const unsub of unsubs.slice(1)) {
        unsub();
    }

    const selectedText: string = viewer.getSelectedText();
    const copiedText: string = viewer.getLastCopiedText();
    void selectedText;
    void copiedText;

    const customSocket: TermiganPtySocket = {
        readyState: 1,
        OPEN: 1,
        binaryType: "arraybuffer",
        addEventListener(_type: "message", _listener: (event: MessageEvent) => void) {},
        removeEventListener(_type: "message", _listener: (event: MessageEvent) => void) {},
        send(_data: string | ArrayBufferLike | Blob | ArrayBufferView) {},
    };

    const socketOptions: TermiganPtySocketOptions = {
        bidirectional: true,
        decodeMessage(data: unknown): TermiganPtyMessage | null | undefined {
            if (typeof data === "string") {
                return { type: "output", bytes: data };
            }
            if (data instanceof Uint8Array) {
                return { type: "size", cols: 80, rows: 24 };
            }
            if (data === null) {
                return null;
            }
            return undefined;
        },
        encodeResize(cols: number, rows: number) {
            return JSON.stringify({ type: "resize", cols, rows });
        },
    };

    const detachCustom: TermiganDetach = attachPtySocket(viewer, customSocket, socketOptions);
    const detachWebSocket: TermiganDetach = attachPtySocket(viewer, webSocket, {
        bidirectional: false,
        encodeResize: null,
    });
    const detachPartial: TermiganDetach = attachPtySocket(
        {
            write: viewer.write,
            setRemoteSize: viewer.setRemoteSize,
            onInput: viewer.onInput,
            onResize: viewer.onResize,
        },
        customSocket,
    );
    detachCustom();
    detachWebSocket();
    detachPartial();

    const tagElement: TermiganViewerElement = document.createElement("termigan-viewer");
    const isInstance: boolean = tagElement instanceof TermiganViewerElement;
    void isInstance;
    const readyResult: Promise<TermiganViewer | null> | null = tagElement.ready();
    if (readyResult) {
        const resolvedViewer: TermiganViewer | null = await readyResult;
        if (resolvedViewer) {
            resolvedViewer.dispose();
        }
    }

    const state: TermiganState = viewer.getState();
    const stateCheck: {
        cols: number;
        rows: number;
        sizeMode: TermiganSizeMode;
        expanded: boolean;
        scrollOffset: number;
        scrollbackLen: number;
        fontSize: number;
        altScreen: boolean;
        focused: boolean;
    } = state;

    const unsubBell: TermiganUnsubscribe = viewer.onBell(() => {});
    unsubBell();
    const unsubLink: TermiganUnsubscribe = viewer.onLinkClick((detail: TermiganLinkClickEvent) => {
        const url: string = detail.url;
        const id: string = detail.id;
        const ev: MouseEvent = detail.event;
        void url;
        void id;
        void ev;
    });
    unsubLink();
    const unsubClip: TermiganUnsubscribe = viewer.onClipboardWrite((detail: TermiganClipboardWriteEvent) => {
        const sel: string = detail.selection;
        const txt: string = detail.text;
        void sel;
        void txt;
    });
    unsubClip();
    const unsubMark: TermiganUnsubscribe = viewer.onCommandMark((mark: TermiganPromptMark) => {
        const k: TermiganPromptMarkKind = mark.kind;
        const code: number | null = mark.exitCode;
        void k;
        void code;
    });
    unsubMark();
    const marks: TermiganPromptMark[] = viewer.getPromptMarks();
    void marks;
    const unsubScroll: TermiganUnsubscribe = viewer.onScroll((s: TermiganScrollState) => {
        void s.scrollOffset;
        void s.scrollbackLen;
    });
    unsubScroll();
    const unsubSel: TermiganUnsubscribe = viewer.onSelectionChange((hasSel: boolean) => {
        void hasSel;
    });
    unsubSel();
    viewer.scrollLines(-2);
    viewer.scrollPages(1);
    viewer.scrollToTop();
    viewer.scrollToOffset(0);
    viewer.refit();
    viewer.paste("hello");
    const range: TermiganTextRange = { startRow: 0, startCol: 0, endRow: 0, endCol: 4 };
    const bufText: string = viewer.getBufferText();
    const sliceText: string = viewer.getText(range);
    void bufText;
    void sliceText;
    viewer.selectAll();
    viewer.clearSelection();
    const searchOpts: TermiganSearchOptions = { caseSensitive: true, maxMatches: 50 };
    const found: TermiganSearchMatch[] = viewer.findText("hello", searchOpts);
    viewer.setSearchHighlights(found, 0);
    viewer.clearSearchHighlights();
    viewer.setScreenReaderMode(true);
    viewer.setScreenReaderMode(false);
    const observedAttrs = TermiganViewerElement.observedAttributes;
    void observedAttrs;
    viewer.setTheme({ background: "#111111", foreground: "#eeeeee" });
    viewer.setFontSize(14);
    viewer.setMinFontSize(7);
    viewer.setFontFamily("monospace");
    viewer.setBoldIsBright(false);

    viewer.dispose();
    return stateCheck;
}
