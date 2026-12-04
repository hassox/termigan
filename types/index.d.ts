export type TermiganWasmSource = string | URL | WebAssembly.Module | Uint8Array | ArrayBuffer;

export type TermiganSizeMode = "mirror" | "fit";

export type TermiganKeyDecision = "host" | "terminal";

export interface TermiganTheme {
	background?: string;
	foreground?: string;
	cursor?: string;
	cursorAccent?: string;
	selection?: string;
	searchMatch?: string;
	searchMatchActive?: string;
	scrollbarTrack?: string;
	scrollbarThumb?: string;
	palette?: string[];
}

export interface TermiganKeySpec {
	key: string;
	ctrl?: boolean;
	alt?: boolean;
	shift?: boolean;
	meta?: boolean;
}

export interface TermiganOptions {
	wasmUrl?: TermiganWasmSource;
	cols?: number;
	rows?: number;
	scrollbackCap?: number;
	fontSize?: number;
	minFontSize?: number;
	fontFamily?: string;
	theme?: TermiganTheme;
	boldIsBright?: boolean;
	screenReaderMode?: boolean;
	isMac?: boolean;
	shouldHandleKey?: (event: KeyboardEvent) => TermiganKeyDecision;
}

export interface TermiganSize {
	cols: number;
	rows: number;
}

export interface TermiganState {
	cols: number;
	rows: number;
	sizeMode: TermiganSizeMode;
	expanded: boolean;
	scrollOffset: number;
	scrollbackLen: number;
	fontSize: number;
	altScreen: boolean;
	focused: boolean;
}

export interface TermiganLinkClickEvent {
	url: string;
	id: string;
	event: MouseEvent;
}

export interface TermiganClipboardWriteEvent {
	selection: string;
	text: string;
}

export type TermiganPromptMarkKind = "A" | "B" | "C" | "D";

export interface TermiganPromptMark {
	kind: TermiganPromptMarkKind;
	exitCode: number | null;
	row: number;
	col: number;
}

export interface TermiganScrollState {
	scrollOffset: number;
	scrollbackLen: number;
}

export interface TermiganTextRange {
	startRow: number;
	startCol: number;
	endRow: number;
	endCol: number;
}

export interface TermiganSearchOptions {
	caseSensitive?: boolean;
	maxMatches?: number;
}

export type TermiganSearchMatch = TermiganTextRange;

export type TermiganUnsubscribe = () => boolean;

export type TermiganDetach = () => void;

export type TermiganPtyMessage =
	| { type: "output"; bytes: string | Uint8Array | ArrayBuffer | ArrayLike<number> }
	| { type: "size"; cols: number; rows: number };

export interface TermiganPtySocket {
	readonly readyState: number;
	readonly OPEN?: number;
	binaryType?: string;
	addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
	removeEventListener(type: "message", listener: (event: MessageEvent) => void): void;
	send(data: string | ArrayBufferLike | Blob | ArrayBufferView): void;
}

export interface TermiganPtySocketOptions {
	bidirectional?: boolean;
	decodeMessage?: (data: unknown) => TermiganPtyMessage | null | undefined;
	encodeResize?: ((cols: number, rows: number) => string | ArrayBufferLike | ArrayBufferView | null | undefined) | null;
}

export function attachPtySocket(
	viewer: Pick<TermiganViewer, "write" | "setRemoteSize" | "onInput" | "onResize">,
	socket: TermiganPtySocket,
	options?: TermiganPtySocketOptions,
): TermiganDetach;

export interface TermiganViewer {
	readonly element: HTMLDivElement;
	write(bytes: string | Uint8Array | ArrayBuffer | ArrayLike<number>): void;
	reset(): void;
	scrollLines(delta: number): void;
	scrollPages(delta: number): void;
	scrollToTop(): void;
	scrollToOffset(offset: number): void;
	scrollToBottom(): void;
	refit(): void;
	setRemoteSize(cols: number, rows: number): void;
	setSizeMode(mode: TermiganSizeMode): void;
	setExpanded(expanded: boolean): void;
	setTheme(theme?: TermiganTheme | null): void;
	setFontSize(px: number): void;
	setMinFontSize(px: number): void;
	setFontFamily(family: string): void;
	setBoldIsBright(enabled: boolean): void;
	setScreenReaderMode(enabled: boolean): void;
	setKeyInterceptor(fn: ((event: KeyboardEvent) => TermiganKeyDecision) | null): void;
	sendKey(keySpec: TermiganKeySpec): void;
	paste(text: string): void;
	proposeFitSize(): TermiganSize;
	focus(): void;
	blur(): void;
	onInput(fn: (bytes: Uint8Array) => void): TermiganUnsubscribe;
	onFocus(fn: () => void): TermiganUnsubscribe;
	onBlur(fn: () => void): TermiganUnsubscribe;
	onResize(fn: (cols: number, rows: number) => void): TermiganUnsubscribe;
	onExpandedChange(fn: (expanded: boolean) => void): TermiganUnsubscribe;
	onTitleChange(fn: (title: string) => void): TermiganUnsubscribe;
	onBell(fn: () => void): TermiganUnsubscribe;
	onLinkClick(fn: (detail: TermiganLinkClickEvent) => void): TermiganUnsubscribe;
	onClipboardWrite(fn: (detail: TermiganClipboardWriteEvent) => void): TermiganUnsubscribe;
	onCommandMark(fn: (mark: TermiganPromptMark) => void): TermiganUnsubscribe;
	onScroll(fn: (state: TermiganScrollState) => void): TermiganUnsubscribe;
	onSelectionChange(fn: (hasSelection: boolean) => void): TermiganUnsubscribe;
	getPromptMarks(): TermiganPromptMark[];
	getBufferText(): string;
	getText(range: TermiganTextRange): string;
	selectAll(): void;
	clearSelection(): void;
	findText(query: string, options?: TermiganSearchOptions): TermiganSearchMatch[];
	setSearchHighlights(matches: readonly TermiganSearchMatch[], activeIndex?: number): void;
	clearSearchHighlights(): void;
	getSelectedText(): string;
	getLastCopiedText(): string;
	getState(): TermiganState;
	dispose(): void;
}

export function createTermiganViewer(
	container: HTMLElement,
	options?: TermiganOptions,
): Promise<TermiganViewer>;

export class TermiganViewerElement extends HTMLElement {
	static readonly observedAttributes: readonly [
		"cols",
		"rows",
		"size-mode",
		"font-size",
		"min-font-size",
		"font-family",
		"expanded",
	];
	connectedCallback(): void;
	disconnectedCallback(): void;
	attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null): void;
	ready(): Promise<TermiganViewer | null> | null;
}

declare global {
	interface HTMLElementTagNameMap {
		"termigan-viewer": TermiganViewerElement;
	}
}
