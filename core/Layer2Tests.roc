import Color
import KeyEncoder
import Modes
import Terminal

row_text : Terminal, U32 -> Str
row_text = |term, row| {
	var $bytes = []
	for col in 0..<term.cols() {
		cell = term.cell_at({ row, col }) ?? crash "Layer2Tests.row_text: cell index out of bounds"
		if cell.width > 0 {
			if cell.cp < 128 {
				$bytes = $bytes.append(cell.cp.to_u8_wrap())
			} else {
				$bytes = $bytes.append('?')
			}
		}
	}
	(Str.from_utf8($bytes) ?? crash "Layer2Tests.row_text: ASCII bytes must be UTF-8").trim_end()
}

## CUP, CUU, and CUB position the cursor and overwrite targeted cells.
expect {
	t = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 50 })
		.write("ABCDE\u(001b)[2;3HX\u(001b)[1AY\u(001b)[2DZ".to_utf8())
	row_text(t, 0) == "ABZYE" and row_text(t, 1) == "  X"
}

## EL 0 erases from the cursor column through the end of the line.
expect {
	t = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 50 })
		.write("0123456789\u(001b)[1;5H\u(001b)[0K".to_utf8())
	row_text(t, 0) == "0123"
}

## DECSTBM restricts line-feed scrolling to rows within the scroll region.
expect {
	t = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 50 })
		.write("AAA\r\nBBB\r\nCCC\r\nDDD\u(001b)[2;3r\u(001b)[3;1H\nEEE".to_utf8())
	row_text(t, 0) == "AAA"
		and row_text(t, 1) == "CCC"
		and row_text(t, 2) == "EEE"
		and row_text(t, 3) == "DDD"
}

## Reverse index (ESC M) at top margin scrolls rows down and inserts a blank line.
expect {
	t = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 50 })
		.write("AAA\r\nBBB\r\nCCC\u(001b)[1;1H\u(001b)MTOP".to_utf8())
	row_text(t, 0) == "TOP" and row_text(t, 1) == "AAA" and row_text(t, 2) == "BBB"
}

## DCH (CSI P) deletes characters at cursor and shifts trailing cells left.
expect {
	t = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 50 })
		.write("ABCDEF\u(001b)[1;3H\u(001b)[2P".to_utf8())
	row_text(t, 0) == "ABEF"
}

## ICH (CSI @) inserts blank cells at cursor and shifts trailing cells right.
expect {
	t = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 50 })
		.write("ABEF\u(001b)[1;3H\u(001b)[2@CD".to_utf8())
	row_text(t, 0) == "ABCDEF"
}

## DECSET/DECRST 1049 switches to alt screen and restores normal grid and cursor.
expect {
	t1 = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 50 })
		.write("NORMAL\u(001b)[?1049hALT_CONTENT".to_utf8())
	t2 = t1.write("\u(001b)[?1049l".to_utf8())
	t1.modes().screen == Modes.ScreenBuffer.Alternate
		and row_text(t1, 0) == "ALT_CONTEN"
		and t2.modes().screen == Modes.ScreenBuffer.Normal
		and row_text(t2, 0) == "NORMAL"
		and t2.cursor().row == 0
		and t2.cursor().col == 6
}

## DEC private modes 1, 2004, 25 and OSC 2 update mode flags and title state.
expect {
	t = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 50 })
		.write("\u(001b)[?1h\u(001b)[?2004h\u(001b)[?25l\u(001b)]2;my-shell\u(0007)".to_utf8())
	t.modes().cursor_keys == Modes.CursorKeyMode.Application
		and t.modes().paste_mode == Modes.PasteMode.Bracketed
		and t.modes().cursor_visibility == Modes.CursorVisibility.Hidden
		and t.title() == "my-shell"
		and t.title_seq() == 1
}

## Invalid UTF-8 in OSC 2 leaves the previous valid title and sequence unchanged.
expect {
	t0 = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 50 })
		.write("\u(001b)]2;valid\u(0007)".to_utf8())
	bad_osc = List.join(["\u(001b)]2;".to_utf8(), [0xff, 0xfe], [0x07]])
	t1 = t0.write(bad_osc)
	t1.title() == "valid" and t1.title_seq() == 1
}

## DSR 6 queues CPR reply and take_replies drains the queue once.
expect {
	t0 = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 50 }).write("\u(001b)[2;4H\u(001b)[6n".to_utf8())
	taken = t0.take_replies()
	taken.replies == "\u(001b)[2;4R".to_utf8() and taken.terminal.take_replies().replies == []
}

## Widening reflow unwraps soft-wrapped lines and maps cursor onto the joined row.
expect {
	t = Terminal.init({ cols: 6, rows: 4, scrollback_cap: 50 })
		.write("abcdefghij".to_utf8())
		.resize({ cols: 10, rows: 4 })
	row_text(t, 0) == "abcdefghij" and t.cursor().row == 0 and t.cursor().col == 9
}

## Narrowing reflow wraps a long line across rows at the new column width.
expect {
	t = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 50 })
		.write("abcdefghij".to_utf8())
		.resize({ cols: 5, rows: 4 })
	row_text(t, 0) == "abcde" and row_text(t, 1) == "fghij"
}

## Repeated shrink and grow resizes keep cursor in bounds and grid length exact.
expect {
	t = Terminal.init({ cols: 6, rows: 3, scrollback_cap: 50 })
		.write("line1\r\nline2\r\nline3\r\nline4\r\nline5".to_utf8())
		.resize({ cols: 4, rows: 2 })
		.resize({ cols: 12, rows: 5 })
	t.cursor().row < 5 and t.cursor().col < 12 and t.grid_len() == 5
}

## extract_text joins soft-wrapped rows without newlines and separates hard newlines.
expect {
	t = Terminal.init({ cols: 6, rows: 3, scrollback_cap: 50 })
		.write("abcdefgh\r\nxy".to_utf8())
	t.extract_text({ start_row: 0, start_col: 0, end_row: 2, end_col: 1 }) == "abcdefgh\nxy".to_utf8()
}

## SGR truecolor foreground, 256-color background, and style bit flags combine cleanly.
expect {
	t = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 50 })
		.write("\u(001b)[38;2;12;34;56m\u(001b)[48;5;200m\u(001b)[1;3;4;7;9mQ".to_utf8())
	c = t.cell_at({ row: 0, col: 0 })?
	c.fg == Color.Rgb(12, 34, 56) and c.bg == Color.Indexed(200) and c.attrs == 173
}

## Wide CJK glyph occupies two cells with width 2 lead and width 0 continuation.
expect {
	t = Terminal.init({ cols: 6, rows: 3, scrollback_cap: 50 })
		.write("ab中cd".to_utf8())
	c2 = t.cell_at({ row: 0, col: 2 })?
	c3 = t.cell_at({ row: 0, col: 3 })?
	c4 = t.cell_at({ row: 0, col: 4 })?
	c5 = t.cell_at({ row: 0, col: 5 })?
	c2.cp == 20013 and c2.width == 2 and c3.width == 0 and c4.cp == 'c' and c5.cp == 'd'
}

## G0 DEC special graphics maps box-drawing letters until switched back to ASCII.
expect {
	t = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 50 })
		.write("\u(001b)(0lqqk\u(001b)(B".to_utf8())
	c0 = t.cell_at({ row: 0, col: 0 })?
	c1 = t.cell_at({ row: 0, col: 1 })?
	c3 = t.cell_at({ row: 0, col: 3 })?
	c0.cp == 0x250c and c1.cp == 0x2500 and c3.cp == 0x2510
}

## REP (CSI b) repeats the last printed codepoint N times.
expect {
	t = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 50 })
		.write("X\u(001b)[4b".to_utf8())
	row_text(t, 0) == "XXXXX"
}

## Resizing while in alt screen reflows the saved normal grid on exit.
expect {
	t1 = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 50 })
		.write("norm1\r\nnorm2\r\n\u(001b)[?1049halt\u(001b)[?1049l".to_utf8())
	t2 = t1
		.write("\u(001b)[?1049h".to_utf8())
		.resize({ cols: 6, rows: 3 })
		.write("\u(001b)[?1049l".to_utf8())
	t2.cols() == 6 and t2.rows() == 3 and row_text(t2, 0) == "norm1" and row_text(t2, 1) == "norm2"
}

## Alt screen activity and resize preserve normal scrollback cap and length.
expect {
	t0 = Terminal.init({ cols: 10, rows: 3, scrollback_cap: 5 })
		.write("L1\r\nL2\r\nL3\r\nL4\r\nL5\r\nL6\r\nL7\r\nL8".to_utf8())
	sb_before = t0.scrollback_len()
	t_alt = t0.write("\u(001b)[?1049hALT".to_utf8()).resize({ cols: 5, rows: 2 })
	sb_during = t_alt.scrollback_len()
	t_back = t_alt.write("\u(001b)[?1049l".to_utf8())
	sb_before == 5 and sb_during == 5 and t_back.modes().screen == Modes.ScreenBuffer.Normal and t_back.cols() == 5 and t_back.rows() == 2
}

## CSI, OSC 2, and OSC 8 sequences split across writes parse without corruption.
expect {
	t = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 50 })
		.write("\u(001b)[3".to_utf8())
		.write("1mR\u(001b)]2;sp".to_utf8())
		.write("lit\u(0007)\u(001b)]8;;https://ex\u(0007)H\u(001b)]8;;\u(0007)".to_utf8())
	c0 = t.cell_at({ row: 0, col: 0 })?
	c1 = t.cell_at({ row: 0, col: 1 })?
	c0.cp == 'R' and c0.fg == Color.Indexed(1) and c1.cp == 'H' and t.title() == "split"
}

## Primary DA (CSI c) queues VT220 device attributes reply.
expect {
	t0 = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 50 }).write("\u(001b)[c".to_utf8())
	t0.take_replies().replies == "\u(001b)[?62;22c".to_utf8()
}

## Shift Out (SO) and Shift In (SI) toggle G1 DEC line-drawing charset.
expect {
	t = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 50 })
		.write("\u(001b))0\u(000e)q\u(000f)q".to_utf8())
	c0 = t.cell_at({ row: 0, col: 0 })?
	c1 = t.cell_at({ row: 0, col: 1 })?
	c0.cp == 0x2500 and c1.cp == 'q'
}

## Terminal.reset clears screen, scrollback, modes, and cursor to origin.
expect {
	t = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 50 })
		.write("abc\r\n\u(001b)[?1h".to_utf8())
		.reset()
	row_text(t, 0) == ""
		and t.modes().cursor_keys == Modes.CursorKeyMode.Normal
		and t.scrollback_len() == 0
		and t.cursor().row == 0
		and t.cursor().col == 0
}

## SGR mouse press/release, unknown key suppression, and Ctrl+backtick encode accurately.
expect {
	t = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 50 }).write("\u(001b)[?1000;1006h".to_utf8())
	t.encode_mouse({ button: 0, col: 4, row: 2, event_kind: KeyEncoder.MouseEventKind.Press, mods: 0 }) == "\u(001b)[<0;5;3M".to_utf8()
		and t.encode_mouse({ button: 0, col: 4, row: 2, event_kind: KeyEncoder.MouseEventKind.Release, mods: 0 }) == "\u(001b)[<0;5;3m".to_utf8()
		and t.encode_key({ key: "ContextMenu", mods: 2 }) == []
		and t.encode_key({ key: "`", mods: 4 }) == [0]
}

## CursorStyle maps valid DECSCUSR params 0..6 and falls back to SteadyBlock past 6.
expect [
	(0, Modes.CursorStyle.Default, 0),
	(2, Modes.CursorStyle.SteadyBlock, 2),
	(6, Modes.CursorStyle.SteadyBar, 6),
	(7, Modes.CursorStyle.SteadyBlock, 2),
].all(|(param, style, wire)| Modes.CursorStyle.from_param(param) == style and style.to_byte() == wire)
