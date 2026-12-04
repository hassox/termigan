import Cell
import Color
import Cursor
import Modes
import Row

push_u16 : List(U8), U16 -> List(U8)
push_u16 = |buf, val| {
	b0 = (val % 256).to_u8_wrap()
	b1 = (val // 256).to_u8_wrap()
	buf.append(b0).append(b1)
}

push_u32 : List(U8), U32 -> List(U8)
push_u32 = |buf, val| {
	b0 = (val % 256).to_u8_wrap()
	b1 = ((val // 256) % 256).to_u8_wrap()
	b2 = ((val // 65536) % 256).to_u8_wrap()
	b3 = (val // 16777216).to_u8_wrap()
	buf.append(b0).append(b1).append(b2).append(b3)
}

push_color : List(U8), Color -> List(U8)
push_color = |buf, color|
	match color {
		Default => buf.append(0).append(0).append(0).append(0)
		Indexed(idx) => buf.append(1).append(idx).append(0).append(0)
		Rgb(r, g, b) => buf.append(2).append(r).append(g).append(b)
	}

push_cell : List(U8), Cell -> List(U8)
push_cell = |buf, cell| {
	b1 = push_u32(buf, cell.cp)
	b2 = push_color(b1, cell.fg)
	b3 = push_color(b2, cell.bg)
	b4 = push_u16(b3, cell.attrs)
	b4.append(cell.width).append(0)
}

mode_flags : Modes -> U8
mode_flags = |modes| {
	f0 = match modes.cursor_visibility {
		Visible => 1.U8
		Hidden => 0.U8
	}
	f1 = match modes.screen {
		Alternate => 2.U8
		Normal => 0.U8
	}
	f2 = match modes.cursor_keys {
		Application => 4.U8
		Normal => 0.U8
	}
	f3 = match modes.paste_mode {
		Bracketed => 8.U8
		Raw => 0.U8
	}
	f4 = if (modes.mouse_mode.is_active()) 16.U8 else 0.U8
	f5 = match modes.mouse_encoding {
		Sgr => 32.U8
		Legacy => 0.U8
	}
	f0 + f1 + f2 + f3 + f4 + f5
}

mouse_mode_byte : Modes.MouseMode -> U8
mouse_mode_byte = |mouse_mode|
	match mouse_mode {
		Off => 0
		Click => 1
		ButtonMotion => 2
		AnyMotion => 3
	}

FrameCodec :: [].{
	RenderMode := [
		DirtyOnly,
		FullFrame,
	].{
		is_eq : _
	}

	encode_frame : {
		cols : U32,
		rows : U32,
		cursor : Cursor,
		modes : Modes,
		visible_rows : List(Row),
		scrollback_len : U32,
		scroll_offset : U32,
		title_seq : U32,
		mode : FrameCodec.RenderMode,
	} -> List(U8)
	encode_frame = |{ cols, rows, cursor, modes, visible_rows, scrollback_len, scroll_offset, title_seq, mode }| {
		force_full = mode == FrameCodec.RenderMode.FullFrame
		var $dirty_count = 0.U32
		for row in visible_rows {
			if force_full or row.dirty {
				$dirty_count = $dirty_count + 1
			}
		}
		row_stride = 5 + cols.to_u64() * 16
		cap = 36 + $dirty_count.to_u64() * row_stride
		var $buf = List.with_capacity(cap)
		$buf = push_u32($buf, cols)
		$buf = push_u32($buf, rows)
		$buf = push_u32($buf, cursor.row)
		$buf = push_u32($buf, cursor.col)
		$buf = push_u32($buf, scrollback_len)
		$buf = push_u32($buf, scroll_offset)
		$buf = push_u32($buf, $dirty_count)
		$buf = $buf.append(mode_flags(modes))
		$buf = $buf.append(modes.cursor_style.to_byte())
		$buf = $buf.append(mouse_mode_byte(modes.mouse_mode))
		$buf = $buf.append(0)
		$buf = push_u32($buf, title_seq)
		var $row_idx = 0.U32
		for row in visible_rows {
			if force_full or row.dirty {
				$buf = push_u32($buf, $row_idx)
				row_flag = if (row.wrapped) 1.U8 else 0.U8
				$buf = $buf.append(row_flag)
				var $col_idx = 0.U32
				for cell in row.cells {
					if $col_idx < cols {
						$buf = push_cell($buf, cell)
						$col_idx = $col_idx + 1
					}
				}
				while $col_idx < cols {
					$buf = push_cell($buf, Cell.blank)
					$col_idx = $col_idx + 1
				}
			}
			$row_idx = $row_idx + 1
		}
		$buf
	}
}

expect [
	(Modes.MouseMode.Off, 0.U8, 0.U8),
	(Modes.MouseMode.Click, 1.U8, 16.U8),
	(Modes.MouseMode.ButtonMotion, 2.U8, 16.U8),
	(Modes.MouseMode.AnyMotion, 3.U8, 16.U8),
].all(
	|(mouse_mode, expected_mode, expected_flag)| {
		modes = { ..Modes.default, mouse_mode }
		bytes = FrameCodec.encode_frame({
			cols: 1,
			rows: 1,
			cursor: Cursor.origin,
			modes,
			visible_rows: [],
			scrollback_len: 0,
			scroll_offset: 0,
			title_seq: 0,
			mode: FrameCodec.RenderMode.DirtyOnly,
		})
		flag_byte = bytes.get(28) ?? 255
		mode_byte = bytes.get(30) ?? 255
		reserved_byte = bytes.get(31) ?? 255
		bytes.len() == 36
			and U8.bitwise_and(flag_byte, 16) == expected_flag
			and mode_byte == expected_mode
			and reserved_byte == 0
	},
)
