export type TermiganWasmSource = string | URL | WebAssembly.Module | Uint8Array | ArrayBuffer;

export type TermiganSizeMode = "mirror" | "fit";

export type TermiganKeyDecision = "host" | "terminal";

export interface TermiganTheme {
	background?: string;
	foreground?: string;
	cursor?: string;
	cursorAccent?: string;
	selection?: string;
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

export type TermiganUnsubscribe = () => boolean;

export interface TermiganViewer {
	readonly element: HTMLDivElement;
	write(bytes: string | Uint8Array | ArrayBuffer | ArrayLike<number>): void;
	reset(): void;
	scrollToBottom(): void;
	setRemoteSize(cols: number, rows: number): void;
	setSizeMode(mode: TermiganSizeMode): void;
	setExpanded(expanded: boolean): void;
	setKeyInterceptor(fn: ((event: KeyboardEvent) => TermiganKeyDecision) | null): void;
	sendKey(keySpec: TermiganKeySpec): void;
	proposeFitSize(): TermiganSize;
	focus(): void;
	blur(): void;
	onInput(fn: (bytes: Uint8Array) => void): TermiganUnsubscribe;
	onFocus(fn: () => void): TermiganUnsubscribe;
	onBlur(fn: () => void): TermiganUnsubscribe;
	onResize(fn: (cols: number, rows: number) => void): TermiganUnsubscribe;
	onExpandedChange(fn: (expanded: boolean) => void): TermiganUnsubscribe;
	onTitleChange(fn: (title: string) => void): TermiganUnsubscribe;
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
	ready(): Promise<TermiganViewer | null> | null;
}

declare global {
	interface HTMLElementTagNameMap {
		"termigan-viewer": TermiganViewerElement;
	}
}
