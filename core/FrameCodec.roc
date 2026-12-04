import Cell
import Codepoint
import Color
import Cursor
import Graphemes
import Modes
import Row

grapheme_flag_bit : U32
grapheme_flag_bit = 0x8000_0000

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

push_cell_with_cp : List(U8), { cell : Cell, cp : U32 } -> List(U8)
push_cell_with_cp = |buf, { cell, cp }| {
	b1 = push_u32(buf, cp)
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
	f6 = match modes.sync_output {
		Synchronized => 64.U8
		Immediate => 0.U8
	}
	f7 = match modes.focus_reporting {
		Enabled => 128.U8
		Disabled => 0.U8
	}
	f0 + f1 + f2 + f3 + f4 + f5 + f6 + f7
}

mouse_mode_byte : Modes.MouseMode -> U8
mouse_mode_byte = |mouse_mode|
	match mouse_mode {
		Off => 0
		Click => 1
		ButtonMotion => 2
		AnyMotion => 3
	}

reverse_video_bit : Modes.ReverseVideo -> U8
reverse_video_bit = |reverse_video|
	match reverse_video {
		Reversed => 1
		Normal => 0
	}

FrameCodec :: [].{
	header_size : U64
	header_size = 44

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
		graphemes : Graphemes,
		scrollback_len : U32,
		scroll_offset : U32,
		title_seq : U32,
		bell_seq : U32,
		evicted_count : U32,
		mode : FrameCodec.RenderMode,
	} -> List(U8)
	encode_frame = |{ cols, rows, cursor, modes, visible_rows, graphemes, scrollback_len, scroll_offset, title_seq, bell_seq, evicted_count, mode }| {
		force_full = mode == FrameCodec.RenderMode.FullFrame
		var $dirty_count = 0.U32
		for row in visible_rows {
			if force_full or row.dirty {
				$dirty_count = $dirty_count + 1
			}
		}
		row_stride = 5 + cols.to_u64() * 16
		cap = FrameCodec.header_size + $dirty_count.to_u64() * row_stride
		base_ext_flags = reverse_video_bit(modes.reverse_video)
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
		$buf = $buf.append(base_ext_flags)
		$buf = push_u32($buf, title_seq)
		$buf = push_u32($buf, bell_seq)
		$buf = push_u32($buf, evicted_count)

		var $grapheme_count = 0.U32
		var $grapheme_buf = []
		var $ul_count = 0.U32
		var $ul_buf = []

		var $row_idx = 0.U32
		for row in visible_rows {
			if force_full or row.dirty {
				$buf = push_u32($buf, $row_idx)
				row_flag = if (row.wrapped) 1.U8 else 0.U8
				$buf = $buf.append(row_flag)
				var $col_idx = 0.U32
				for cell in row.cells {
					if $col_idx < cols {
						gid = cell.grapheme_id()
						encoded_cp = if gid == 0 {
							cell.cp
						} else {
							match graphemes.get(gid) {
								Ok(cluster) => {
									local_idx = $grapheme_count
									$grapheme_count = $grapheme_count + 1
									var $utf8 = List.with_capacity(cluster.len() * 4)
									for codepoint in cluster {
										$utf8 = Codepoint.append_utf8($utf8, codepoint)
									}
									$grapheme_buf = push_u16($grapheme_buf, $utf8.len().to_u16_wrap())
									for b in $utf8 {
										$grapheme_buf = $grapheme_buf.append(b)
									}
									U32.bitwise_or(grapheme_flag_bit, local_idx)
								}
								Err(NotFound) => cell.cp
							}
						}
						$buf = push_cell_with_cp($buf, { cell, cp: encoded_cp })
						$col_idx = $col_idx + 1
					}
				}
				if !row.ul_colors.is_empty() {
					for entry in row.ul_colors {
						if entry.col < cols and entry.color != Color.Default {
							has_width = match row.cells.get(entry.col.to_u64()) {
								Ok(c) => c.width > 0
								Err(OutOfBounds) => False
							}
							if has_width {
								$ul_count = $ul_count + 1
								$ul_buf = push_u16($ul_buf, $row_idx.to_u16_wrap())
								$ul_buf = push_u16($ul_buf, entry.col.to_u16_wrap())
								$ul_buf = push_color($ul_buf, entry.color)
							}
						}
					}
				}
				while $col_idx < cols {
					$buf = push_cell_with_cp($buf, { cell: Cell.blank, cp: Cell.blank.cp })
					$col_idx = $col_idx + 1
				}
			}
			$row_idx = $row_idx + 1
		}

		if $grapheme_count > 0 or $ul_count > 0 {
			g_bit = if ($grapheme_count > 0) 2.U8 else 0.U8
			u_bit = if ($ul_count > 0) 4.U8 else 0.U8
			$buf = $buf.set(31, base_ext_flags + g_bit + u_bit) ?? crash "FrameCodec.encode_frame: ext_flags out of bounds"
		}
		if $grapheme_count > 0 {
			$buf = push_u32($buf, $grapheme_count)
			for b in $grapheme_buf {
				$buf = $buf.append(b)
			}
		}
		if $ul_count > 0 {
			$buf = push_u32($buf, $ul_count)
			for b in $ul_buf {
				$buf = $buf.append(b)
			}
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
			graphemes: Graphemes.empty,
			scrollback_len: 0,
			scroll_offset: 0,
			title_seq: 0,
			bell_seq: 0,
			evicted_count: 0,
			mode: FrameCodec.RenderMode.DirtyOnly,
		})
		flag_byte = bytes.get(28) ?? 255
		mode_byte = bytes.get(30) ?? 255
		reserved_byte = bytes.get(31) ?? 255
		bytes.len() == 44
			and U8.bitwise_and(flag_byte, 16) == expected_flag
			and mode_byte == expected_mode
			and reserved_byte == 0
	},
)

expect {
	all_on = {
		..Modes.default,
		cursor_visibility: Modes.CursorVisibility.Visible,
		screen: Modes.ScreenBuffer.Alternate,
		cursor_keys: Modes.CursorKeyMode.Application,
		paste_mode: Modes.PasteMode.Bracketed,
		mouse_mode: Modes.MouseMode.AnyMotion,
		mouse_encoding: Modes.MouseEncoding.Sgr,
		sync_output: Modes.SyncOutput.Synchronized,
		focus_reporting: Modes.FocusReporting.Enabled,
	}
	bytes = FrameCodec.encode_frame({
		cols: 1,
		rows: 1,
		cursor: Cursor.origin,
		modes: all_on,
		visible_rows: [],
		graphemes: Graphemes.empty,
		scrollback_len: 0,
		scroll_offset: 0,
		title_seq: 0x01020304,
		bell_seq: 0x11223344,
		evicted_count: 0x55667788,
		mode: FrameCodec.RenderMode.DirtyOnly,
	})
	only_sync = FrameCodec.encode_frame({
		cols: 1,
		rows: 1,
		cursor: Cursor.origin,
		modes: { ..Modes.default, cursor_visibility: Modes.CursorVisibility.Hidden, sync_output: Modes.SyncOutput.Synchronized },
		visible_rows: [],
		graphemes: Graphemes.empty,
		scrollback_len: 0,
		scroll_offset: 0,
		title_seq: 0,
		bell_seq: 0,
		evicted_count: 0,
		mode: FrameCodec.RenderMode.DirtyOnly,
	})
	only_focus = FrameCodec.encode_frame({
		cols: 1,
		rows: 1,
		cursor: Cursor.origin,
		modes: { ..Modes.default, cursor_visibility: Modes.CursorVisibility.Hidden, focus_reporting: Modes.FocusReporting.Enabled },
		visible_rows: [],
		graphemes: Graphemes.empty,
		scrollback_len: 0,
		scroll_offset: 0,
		title_seq: 0,
		bell_seq: 0,
		evicted_count: 0,
		mode: FrameCodec.RenderMode.DirtyOnly,
	})
	bytes.len() == 44
		and bytes.get(28) == Ok(255)
		and bytes.get(31) == Ok(0)
		and bytes.get(36) == Ok(0x44)
		and bytes.get(37) == Ok(0x33)
		and bytes.get(38) == Ok(0x22)
		and bytes.get(39) == Ok(0x11)
		and bytes.get(40) == Ok(0x88)
		and bytes.get(41) == Ok(0x77)
		and bytes.get(42) == Ok(0x66)
		and bytes.get(43) == Ok(0x55)
		and only_sync.get(28) == Ok(64)
		and only_focus.get(28) == Ok(128)
}

expect {
	attached = Graphemes.empty.attach({ id: 0, base_cp: 'e', cp: 0x0301 })
	cell = { ..Cell.blank.with_grapheme_id(attached.id), attrs: 1544 }
	row = Row.{
		cells: [cell],
		ul_colors: [Row.UlColorEntry.{ col: 0, color: Color.Rgb(1, 2, 3) }],
		wrapped: False,
		wrap_pad: Row.WrapPad.NoPad,
		dirty: True,
	}
	bytes = FrameCodec.encode_frame({
		cols: 1,
		rows: 1,
		cursor: Cursor.origin,
		modes: { ..Modes.default, reverse_video: Modes.ReverseVideo.Reversed },
		visible_rows: [row],
		graphemes: attached.graphemes,
		scrollback_len: 0,
		scroll_offset: 0,
		title_seq: 0,
		bell_seq: 0,
		evicted_count: 0,
		mode: FrameCodec.RenderMode.FullFrame,
	})
	base_len = 44 + 5 + 16
	grapheme_table_len = 4 + 2 + 3
	ul_table_len = 4 + 8
	bytes.get(31) == Ok(7)
		and bytes.get(49) == Ok(0)
		and bytes.get(52) == Ok(0x80)
		and bytes.len() == base_len + grapheme_table_len + ul_table_len
}
