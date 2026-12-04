import Cell
import Codepoint
import Color
import Cursor
import Graphemes
import Modes
import Row

grapheme_flag_bit : U32
grapheme_flag_bit = 0x8000_0000

color_word : Color -> U32
color_word = |color|
	match color {
		Default => 0
		Indexed(idx) => 1 + idx.to_u32() * 256
		Rgb(r, g, b) => 2 + r.to_u32() * 256 + g.to_u32() * 65536 + b.to_u32() * 16777216
	}

pack_cell_lo : U32, Color -> U64
pack_cell_lo = |cp, fg| cp.to_u64() + color_word(fg).to_u64() * 4294967296

pack_cell_hi : Cell -> U64
pack_cell_hi = |cell|
	color_word(cell.bg).to_u64()
		+ cell.attrs.to_u64() * 4294967296
		+ cell.width.to_u64() * 281474976710656

push_u16 : List(U8), U16 -> List(U8)
push_u16 = |buf, val| {
	b0 = val.to_u8_wrap()
	b1 = (val // 256).to_u8_wrap()
	buf.append(b0).append(b1)
}

push_u32 : List(U8), U32 -> List(U8)
push_u32 = |buf, val| {
	b0 = val.to_u8_wrap()
	b1 = (val // 256).to_u8_wrap()
	b2 = (val // 65536).to_u8_wrap()
	b3 = (val // 16777216).to_u8_wrap()
	buf.append(b0).append(b1).append(b2).append(b3)
}

push_u64_bytes : List(U8), U64 -> List(U8)
push_u64_bytes = |buf, val| {
	lo = val.to_u32_wrap()
	hi = (val // 4294967296).to_u32_wrap()
	push_u32(push_u32(buf, lo), hi)
}

append_tail_words : List(U64), List(U8) -> List(U64)
append_tail_words = |words, bytes| {
	n = bytes.len()
	var $out = words
	var $i = 0.U64
	while $i < n {
		b0 = (bytes.get($i) ?? 0).to_u64()
		b1 = (bytes.get($i + 1) ?? 0).to_u64()
		b2 = (bytes.get($i + 2) ?? 0).to_u64()
		b3 = (bytes.get($i + 3) ?? 0).to_u64()
		b4 = (bytes.get($i + 4) ?? 0).to_u64()
		b5 = (bytes.get($i + 5) ?? 0).to_u64()
		b6 = (bytes.get($i + 6) ?? 0).to_u64()
		b7 = (bytes.get($i + 7) ?? 0).to_u64()
		w = b0
			+ b1 * 256
			+ b2 * 65536
			+ b3 * 16777216
			+ b4 * 4294967296
			+ b5 * 1099511627776
			+ b6 * 281474976710656
			+ b7 * 72057594037927936
		$out = $out.append(w)
		$i = $i + 8
	}
	$out
}

push_color : List(U8), Color -> List(U8)
push_color = |buf, color|
	match color {
		Default => buf.append(0).append(0).append(0).append(0)
		Indexed(idx) => buf.append(1).append(idx).append(0).append(0)
		Rgb(r, g, b) => buf.append(2).append(r).append(g).append(b)
	}

blank_cell_bytes : List(U8)
blank_cell_bytes = [32, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0]

unpack_words_to_bytes : List(U64) -> List(U8)
unpack_words_to_bytes = |words| {
	w0 = words.get(0) ?? crash "FrameCodec.unpack_words_to_bytes: missing w0"
	w1 = words.get(1) ?? crash "FrameCodec.unpack_words_to_bytes: missing w1"
	w2 = words.get(2) ?? crash "FrameCodec.unpack_words_to_bytes: missing w2"
	w3 = words.get(3) ?? crash "FrameCodec.unpack_words_to_bytes: missing w3"
	w4 = words.get(4) ?? crash "FrameCodec.unpack_words_to_bytes: missing w4"
	w5 = words.get(5) ?? crash "FrameCodec.unpack_words_to_bytes: missing w5"
	cols = w0.to_u32_wrap().to_u64()
	dirty_count = w3.to_u32_wrap().to_u64()
	evicted_count = w5.to_u32_wrap()
	tail_len = (w5 // 4294967296).to_u32_wrap().to_u64()
	total = 44 + dirty_count * (5 + cols * 16) + tail_len
	var $buf = List.with_capacity(total)
	$buf = push_u64_bytes($buf, w0)
	$buf = push_u64_bytes($buf, w1)
	$buf = push_u64_bytes($buf, w2)
	$buf = push_u64_bytes($buf, w3)
	$buf = push_u64_bytes($buf, w4)
	$buf = push_u32($buf, evicted_count)
	var $pos = 6.U64
	for _ in 0..<dirty_count {
		meta = words.get($pos) ?? crash "FrameCodec.unpack_words_to_bytes: missing row meta"
		$pos = $pos + 1
		row_idx = meta.to_u32_wrap()
		row_flag = (meta // 4294967296).to_u8_wrap()
		trimmed = meta // 1099511627776
		$buf = push_u32($buf, row_idx).append(row_flag)
		for _ in 0..<trimmed {
			lo = words.get($pos) ?? crash "FrameCodec.unpack_words_to_bytes: missing cell lo"
			hi = words.get($pos + 1) ?? crash "FrameCodec.unpack_words_to_bytes: missing cell hi"
			$buf = push_u64_bytes(push_u64_bytes($buf, lo), hi)
			$pos = $pos + 2
		}
		for _ in trimmed..<cols {
			$buf = $buf.concat(blank_cell_bytes)
		}
	}
	var $t = 0.U64
	while $t < tail_len {
		tw = words.get($pos) ?? crash "FrameCodec.unpack_words_to_bytes: missing tail word"
		$pos = $pos + 1
		var $shift = tw
		var $k = 0.U64
		while $k < 8 and $t < tail_len {
			$buf = $buf.append($shift.to_u8_wrap())
			$shift = $shift // 256
			$k = $k + 1
			$t = $t + 1
		}
	}
	$buf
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

	encode_frame_words : {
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
	} -> List(U64)
	encode_frame_words = |{ cols, rows, cursor, modes, visible_rows, graphemes, scrollback_len, scroll_offset, title_seq, bell_seq, evicted_count, mode }| {
		force_full = mode == FrameCodec.RenderMode.FullFrame
		cols64 = cols.to_u64()
		var $dirty_count = 0.U32
		var $cell_words_total = 0.U64
		for row in visible_rows {
			if force_full or row.dirty {
				$dirty_count = $dirty_count + 1
				$cell_words_total = $cell_words_total + U64.min(row.cells.len(), cols64) * 2
			}
		}
		cap = 6 + $dirty_count.to_u64() + $cell_words_total
		base_ext_flags = reverse_video_bit(modes.reverse_video)
		mflags = mode_flags(modes).to_u64()
		cstyle = modes.cursor_style.to_byte().to_u64()
		mmode = mouse_mode_byte(modes.mouse_mode).to_u64()
		flags_base = mflags + cstyle * 256 + mmode * 65536
		var $words = List.with_capacity(cap)
		$words = $words.append(cols.to_u64() + rows.to_u64() * 4294967296)
		$words = $words.append(cursor.row.to_u64() + cursor.col.to_u64() * 4294967296)
		$words = $words.append(scrollback_len.to_u64() + scroll_offset.to_u64() * 4294967296)
		$words = $words.append($dirty_count.to_u64() + (flags_base + base_ext_flags.to_u64() * 16777216) * 4294967296)
		$words = $words.append(title_seq.to_u64() + bell_seq.to_u64() * 4294967296)
		$words = $words.append(evicted_count.to_u64())

		var $grapheme_count = 0.U32
		var $grapheme_buf = []
		var $ul_count = 0.U32
		var $ul_buf = []

		var $row_idx = 0.U32
		for row in visible_rows {
			if force_full or row.dirty {
				row_flag = if (row.wrapped) 1.U64 else 0.U64
				trimmed = U64.min(Row.trimmed_len(row), cols64)
				$words = $words.append($row_idx.to_u64() + row_flag * 4294967296 + trimmed * 1099511627776)
				var $col_idx = 0.U64
				while $col_idx < trimmed {
					cell = row.cells.get($col_idx) ?? crash "FrameCodec.encode_frame_words: cell out of bounds"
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
								$grapheme_buf = push_u16($grapheme_buf, $utf8.len().to_u16_wrap()).concat($utf8)
								U32.bitwise_or(grapheme_flag_bit, local_idx)
							}
							Err(NotFound) => cell.cp
						}
					}
					$words = $words.append(pack_cell_lo(encoded_cp, cell.fg)).append(pack_cell_hi(cell))
					$col_idx = $col_idx + 1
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
			}
			$row_idx = $row_idx + 1
		}

		if $grapheme_count > 0 or $ul_count > 0 {
			g_bit = if ($grapheme_count > 0) 2.U64 else 0.U64
			u_bit = if ($ul_count > 0) 4.U64 else 0.U64
			ext = base_ext_flags.to_u64() + g_bit + u_bit
			$words = $words.set(3, $dirty_count.to_u64() + (flags_base + ext * 16777216) * 4294967296)
				?? crash "FrameCodec.encode_frame_words: w3 out of bounds"
			tail_cap = (if ($grapheme_count > 0) 4 + $grapheme_buf.len() else 0)
				+ (if ($ul_count > 0) 4 + $ul_buf.len() else 0)
			var $tail = List.with_capacity(tail_cap)
			if $grapheme_count > 0 {
				$tail = push_u32($tail, $grapheme_count).concat($grapheme_buf)
			}
			if $ul_count > 0 {
				$tail = push_u32($tail, $ul_count).concat($ul_buf)
			}
			$words = $words.set(5, evicted_count.to_u64() + $tail.len() * 4294967296)
				?? crash "FrameCodec.encode_frame_words: w5 out of bounds"
			$words = append_tail_words($words, $tail)
		}
		$words
	}

	unpack_words : List(U64) -> List(U8)
	unpack_words = |words| unpack_words_to_bytes(words)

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
	encode_frame = |args| unpack_words_to_bytes(FrameCodec.encode_frame_words(args))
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
