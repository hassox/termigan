import Cell
import Color
import Cursor
import Modes
import Terminal

row_text : Terminal, U32 -> Str
row_text = |t, r| {
	var $bytes = []
	var $c = 0.U32
	while $c < t.cols {
		cell = t.cell_at(r, $c)
		if cell.width > 0 {
			if cell.cp < 128 {
				$bytes = $bytes.append(cell.cp.to_u8_wrap())
			} else {
				$bytes = $bytes.append(63)
			}
		}
		$c = $c + 1
	}
	(Str.from_utf8($bytes) ?? "").trim_end()
}

expect {
	t = Terminal.init(10, 4, 50)
		.write("ABCDE\u(001b)[2;3HX\u(001b)[1AY\u(001b)[2DZ".to_utf8())
	row_text(t, 0) == "ABZYE" and row_text(t, 1) == "  X"
}

expect {
	t = Terminal.init(10, 4, 50)
		.write("0123456789\u(001b)[1;5H\u(001b)[0K".to_utf8())
	row_text(t, 0) == "0123"
}

expect {
	t = Terminal.init(10, 4, 50)
		.write("AAA\r\nBBB\r\nCCC\r\nDDD\u(001b)[2;3r\u(001b)[3;1H\nEEE".to_utf8())
	row_text(t, 0) == "AAA" and
		row_text(t, 1) == "CCC" and
			row_text(t, 2) == "EEE" and
				row_text(t, 3) == "DDD"
}

expect {
	t = Terminal.init(10, 4, 50)
		.write("AAA\r\nBBB\r\nCCC\u(001b)[1;1H\u(001b)MTOP".to_utf8())
	row_text(t, 0) == "TOP" and row_text(t, 1) == "AAA" and row_text(t, 2) == "BBB"
}

expect {
	t = Terminal.init(10, 4, 50)
		.write("ABCDEF\u(001b)[1;3H\u(001b)[2P".to_utf8())
	row_text(t, 0) == "ABEF"
}

expect {
	t = Terminal.init(10, 4, 50)
		.write("ABEF\u(001b)[1;3H\u(001b)[2@CD".to_utf8())
	row_text(t, 0) == "ABCDEF"
}

expect {
	t1 = Terminal.init(10, 4, 50)
		.write("NORMAL\u(001b)[?1049hALT_CONTENT".to_utf8())
	t2 = t1.write("\u(001b)[?1049l".to_utf8())
	t1.modes.alt_screen == True and
		row_text(t1, 0) == "ALT_CONTEN" and
			t2.modes.alt_screen == False and
				row_text(t2, 0) == "NORMAL" and
					t2.cursor.row == 0 and
						t2.cursor.col == 6
}

expect {
	t = Terminal.init(10, 4, 50)
		.write("\u(001b)[?1h\u(001b)[?2004h\u(001b)[?25l\u(001b)]2;my-shell\u(0007)".to_utf8())
	t.modes.app_cursor_keys == True and
		t.modes.bracketed_paste == True and
			t.modes.cursor_visible == False and
				t.title == "my-shell" and
					t.title_seq == 1
}

expect {
	t0 = Terminal.init(10, 4, 50).write("\u(001b)[2;4H\u(001b)[6n".to_utf8())
	(_, replies) = t0.take_replies()
	replies == "\u(001b)[2;4R".to_utf8()
}

expect {
	t = Terminal.init(6, 4, 50)
		.write("abcdefghij".to_utf8())
		.resize(10, 4)
	row_text(t, 0) == "abcdefghij" and t.cursor.row == 0 and t.cursor.col == 9
}

expect {
	t = Terminal.init(10, 4, 50)
		.write("abcdefghij".to_utf8())
		.resize(5, 4)
	row_text(t, 0) == "abcde" and row_text(t, 1) == "fghij"
}

expect {
	t = Terminal.init(6, 3, 50)
		.write("line1\r\nline2\r\nline3\r\nline4\r\nline5".to_utf8())
		.resize(4, 2)
		.resize(12, 5)
	t.cursor.row < 5 and t.cursor.col < 12 and t.grid.len() == 5
}

expect {
	t = Terminal.init(6, 3, 50)
		.write("abcdefgh\r\nxy".to_utf8())
	t.extract_text(0, 0, 2, 1) == "abcdefgh\nxy".to_utf8()
}

expect {
	t = Terminal.init(10, 4, 50)
		.write("\u(001b)[38;2;12;34;56m\u(001b)[48;5;200m\u(001b)[1;3;4;7;9mQ".to_utf8())
	c = t.cell_at(0, 0)
	c.fg == Color.Rgb(12, 34, 56) and c.bg == Color.Indexed(200) and c.attrs == 173
}

expect {
	t = Terminal.init(6, 3, 50)
		.write("ab中cd".to_utf8())
	t.cell_at(0, 2).cp == 20013 and
		t.cell_at(0, 2).width == 2 and
			t.cell_at(0, 3).width == 0 and
				t.cell_at(0, 4).cp == 99 and
					t.cell_at(0, 5).cp == 100
}

expect {
	t = Terminal.init(10, 4, 50)
		.write("\u(001b)(0lqqk\u(001b)(B".to_utf8())
	t.cell_at(0, 0).cp == 0x250c and
		t.cell_at(0, 1).cp == 0x2500 and
			t.cell_at(0, 3).cp == 0x2510
}

expect {
	t = Terminal.init(10, 4, 50)
		.write("X\u(001b)[4b".to_utf8())
	row_text(t, 0) == "XXXXX"
}

expect {
	t1 = Terminal.init(10, 4, 50)
		.write("norm1\r\nnorm2\r\n\u(001b)[?1049halt\u(001b)[?1049l".to_utf8())
	t2 = t1.write("\u(001b)[?1049h".to_utf8()).resize(6, 3).write("\u(001b)[?1049l".to_utf8())
	t2.cols == 6 and t2.rows == 3 and row_text(t2, 0) == "norm1" and row_text(t2, 1) == "norm2"
}

expect {
	t0 = Terminal.init(10, 3, 5)
		.write("L1\r\nL2\r\nL3\r\nL4\r\nL5\r\nL6\r\nL7\r\nL8".to_utf8())
	sb_before = t0.scrollback.len()
	t_alt = t0.write("\u(001b)[?1049hALT".to_utf8()).resize(5, 2)
	sb_during = t_alt.scrollback.len()
	t_back = t_alt.write("\u(001b)[?1049l".to_utf8())
	sb_before == 5 and sb_during == 5 and t_back.modes.alt_screen == False and t_back.cols == 5 and t_back.rows == 2
}

expect {
	t = Terminal.init(10, 4, 50)
		.write("\u(001b)[3".to_utf8())
		.write("1mR\u(001b)]2;sp".to_utf8())
		.write("lit\u(0007)\u(001b)]8;;https://ex\u(0007)H\u(001b)]8;;\u(0007)".to_utf8())
	t.cell_at(0, 0).cp == 82 and
		t.cell_at(0, 0).fg == Color.Indexed(1) and
			t.cell_at(0, 1).cp == 72 and
				t.title == "split"
}

expect {
	t0 = Terminal.init(10, 4, 50).write("\u(001b)[c".to_utf8())
	(_, replies) = t0.take_replies()
	replies == "\u(001b)[?62;22c".to_utf8()
}

expect {
	t = Terminal.init(10, 4, 50)
		.write("\u(001b))0\u(000e)q\u(000f)q".to_utf8())
	t.cell_at(0, 0).cp == 0x2500 and t.cell_at(0, 1).cp == 113
}

expect {
	t = Terminal.init(10, 4, 50)
		.write("abc\r\n\u(001b)[?1h".to_utf8())
		.reset()
	row_text(t, 0) == "" and t.modes.app_cursor_keys == False and t.scrollback.len() == 0 and t.cursor.row == 0 and t.cursor.col == 0
}

expect {
	t = Terminal.init(10, 4, 50).write("\u(001b)[?1000;1006h".to_utf8())
	t.encode_mouse(0, 4, 2, 0, 0) == "\u(001b)[<0;5;3M".to_utf8() and
		t.encode_mouse(0, 4, 2, 1, 0) == "\u(001b)[<0;5;3m".to_utf8() and
			t.encode_key("ContextMenu", 2) == [] and
				t.encode_key("`", 4) == [0]
}
